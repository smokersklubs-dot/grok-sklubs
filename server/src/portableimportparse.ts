import { createHash } from "node:crypto";
import { maskSecrets, findSecrets } from "./shared.js";
import { looksSecret } from "./agent/sensitive.js";
import { PORTABLE_IMPORT_LIMITS as LIMITS, type ArchiveMessage, type ArchiveNode, type ArchiveSource, type ArchiveSummary, type PortableArchiveRecord, type SourceTimestamp } from "./clientshared/portablearchives.js";

export class PortableImportError extends Error {
  constructor(public status: 400 | 404 | 409 | 413 | 429, message: string) { super(message); }
}
const problem = (message: string): never => { throw new PortableImportError(400, message); };
const tooLarge = (message: string): never => { throw new PortableImportError(413, message); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const MASK = "[REDACTED SECRET]";

/** Mask before anything enters a preview, database, response or log. Detection is conservative, not infallible. */
function cleanText(value: string): { text: string; redacted: boolean } {
  const first = maskSecrets(value, MASK);
  let redacted = first.secrets.length > 0;
  const text = first.text.split(/\r?\n/).map(line => {
    if (looksSecret(line) || /\b(?:authorization|cookie|set-cookie)\s*:\s*\S+/i.test(line)) {
      redacted = true;
      return MASK;
    }
    return line;
  }).join("\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return { text, redacted };
}
function label(value: unknown, fallback: string, max = 200): string {
  const raw = typeof value === "string" && value.trim() ? value.trim() : fallback;
  return cleanText(raw).text.slice(0, max);
}
function identifier(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !value || value.length > 512 || /[\u0000-\u001f\u007f]/.test(value)) return problem(`Invalid ${field}: expected a non-empty identifier of at most 512 characters.`);
  if (findSecrets(value).length) return problem(`Sensitive value in ${field}: remove it from the source file first.`);
  return value;
}
function stamp(value: unknown, field: string): SourceTimestamp {
  if (value === undefined || value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.length <= 80 && Number.isFinite(Date.parse(value))) return value;
  return problem(`Invalid ${field}: expected a timestamp, ISO date or null.`);
}
function strings(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIMITS.nodes) return problem(`Invalid ${field}: expected an array of identifiers.`);
  return value.map(v => identifier(v, field) ?? problem(`Invalid ${field}.`));
}

function message(value: unknown, context: string): ArchiveMessage | null {
  if (value === undefined || value === null) return null;
  if (!object(value)) return problem(`${context}: invalid message.`);
  const author = object(value.author) ? value.author : {};
  const content = object(value.content) ? value.content : {};
  const metadata = object(value.metadata) ? value.metadata : {};
  const pieces: string[] = [];
  let omittedParts = 0, attachmentReferences = Array.isArray(metadata.attachments) ? metadata.attachments.length : 0;
  if (Array.isArray(content.parts)) {
    for (const part of content.parts) {
      if (typeof part === "string") pieces.push(part);
      else { omittedParts++; if (object(part) && (part.asset_pointer || part.image_url || part.content_type)) attachmentReferences++; }
    }
  } else if (typeof content.text === "string") pieces.push(content.text);
  else if (Object.keys(content).length) omittedParts++;
  const cleaned = cleanText(pieces.join("\n"));
  return {
    id: identifier(value.id, `${context} message id`),
    role: label(author.role, "unknown", 64),
    authorName: typeof author.name === "string" ? label(author.name, "", 200) : null,
    createdAt: stamp(value.create_time, `${context} create_time`),
    updatedAt: stamp(value.update_time, `${context} update_time`),
    contentType: label(content.content_type, "unknown", 100),
    text: cleaned.text, redacted: cleaned.redacted, omittedParts, attachmentReferences,
  };
}

function finish(record: Omit<PortableArchiveRecord, "digest">): PortableArchiveRecord {
  // Files may be renamed or mapping keys reordered in a new export: content identity remains stable.
  const { sources: _sources, warnings: _warnings, ...identity } = record;
  const canonical = { ...identity, nodes: [...record.nodes].sort((a, b) => a.id.localeCompare(b.id)) };
  const result = { ...record, digest: sha256(JSON.stringify(canonical)) };
  if (Buffer.byteLength(JSON.stringify(result)) > LIMITS.recordBytes) tooLarge("One archive exceeds 2 MiB. Split this conversation before importing it.");
  return result;
}

function conversation(value: unknown, source: ArchiveSource, position: number): PortableArchiveRecord {
  if (!object(value) || !object(value.mapping)) return problem(`Conversation ${position + 1}: expected a ChatGPT mapping object.`);
  const entries = Object.entries(value.mapping);
  if (!entries.length) return problem(`Conversation ${position + 1}: the mapping is empty.`);
  if (entries.length > LIMITS.nodes) tooLarge("Too many conversation nodes in this batch (10,000 maximum).");
  const nodes: ArchiveNode[] = entries.map(([key, raw]) => {
    if (!object(raw)) return problem(`Conversation ${position + 1}: invalid mapping node.`);
    return {
      id: identifier(key, "mapping key")!,
      sourceNodeId: identifier(raw.id, "node id"),
      parent: identifier(raw.parent, "parent"),
      children: strings(raw.children, "children"),
      message: message(raw.message, `Conversation ${position + 1}`),
    };
  });
  const currentNode = identifier(value.current_node, "current_node");
  const known = new Set(nodes.map(n => n.id));
  const warnings: string[] = [];
  if (nodes.some(n => (n.parent && !known.has(n.parent)) || n.children.some(c => !known.has(c))) || (currentNode && !known.has(currentNode))) warnings.push("Some branch references point to nodes absent from this export; they are preserved as references.");
  if (nodes.some(n => n.message?.attachmentReferences || n.message?.omittedParts)) warnings.push("Attachments and non-text content are not transferred. Only available text and reference counts are archived.");
  if (nodes.some(n => n.message?.redacted)) warnings.push("Detected secrets were masked before the preview. Review the remaining text before importing.");
  const sourceId = identifier(value.id ?? value.conversation_id, "conversation id") ?? `missing-id-${sha256(JSON.stringify([...nodes].sort((a, b) => a.id.localeCompare(b.id))))}`;
  if (!value.id && !value.conversation_id) warnings.push("The source has no conversation identifier; a stable content identifier was assigned.");
  return finish({
    kind: "conversation", provider: "chatgpt", sourceId, title: label(value.title, "Untitled conversation"),
    createdAt: stamp(value.create_time, "conversation create_time"), updatedAt: stamp(value.update_time, "conversation update_time"),
    currentNode, nodes, sourceConversationId: sourceId, sourceMessageId: null, sources: [source], warnings, trust: "untrusted_archive",
  });
}

function notes(value: Record<string, unknown>, file: ArchiveSource): PortableArchiveRecord[] {
  if (value.version !== 1 || !Array.isArray(value.notes) || !value.notes.length) return problem("Portable notes need version 1 and a non-empty notes array.");
  if (value.notes.length > LIMITS.records) tooLarge("Too many records in this batch (200 maximum).");
  const provenance = object(value.source) ? value.source : {};
  const provider = provenance.provider === "chatgpt" || provenance.provider === "dot" ? provenance.provider : "other";
  const source = { ...file, label: label(provenance.label, "User-supplied portable notes"), exportedAt: stamp(provenance.exportedAt, "source exportedAt") };
  return value.notes.map((note, index) => {
    if (!object(note) || typeof note.text !== "string" || !note.text.trim()) return problem(`Note ${index + 1}: text is required.`);
    const cleaned = cleanText(note.text);
    const sourceId = identifier(note.id, "note id") ?? `missing-id-${sha256(note.text)}`;
    const createdAt = stamp(note.createdAt, "note createdAt");
    const warnings = ["This is Sklubot's portable-notes format, not a verified official dot export. Source labels and authors are supplied by the file."];
    if (cleaned.redacted) warnings.push("Detected secrets were masked before the preview. Review the remaining text before importing.");
    return finish({
      kind: "note", provider, sourceId, title: label(note.title, "Untitled note"), createdAt,
      updatedAt: stamp(note.updatedAt, "note updatedAt"), currentNode: sourceId,
      nodes: [{ id: sourceId, sourceNodeId: sourceId, parent: null, children: [], message: {
        id: identifier(note.sourceMessageId, "sourceMessageId"), role: label(note.role, "unknown", 64), authorName: null,
        createdAt, updatedAt: stamp(note.updatedAt, "note updatedAt"), contentType: "text", text: cleaned.text,
        redacted: cleaned.redacted, omittedParts: 0, attachmentReferences: 0,
      } }],
      sourceConversationId: identifier(note.sourceConversationId, "sourceConversationId"),
      sourceMessageId: identifier(note.sourceMessageId, "sourceMessageId"), sources: [source], warnings, trust: "untrusted_archive",
    });
  });
}

export function parsePortableFiles(files: unknown): { records: PortableArchiveRecord[]; inputRecords: number; duplicatesInBatch: number; warnings: string[] } {
  if (!Array.isArray(files) || !files.length || files.length > LIMITS.files) return problem("Choose between 1 and 10 JSON files.");
  const unique = new Map<string, PortableArchiveRecord>();
  let totalBytes = 0, totalNodes = 0, inputRecords = 0;
  for (const input of files) {
    if (!object(input) || typeof input.text !== "string") return problem("Each file needs a name and JSON text.");
    totalBytes += Buffer.byteLength(input.text);
    if (totalBytes > LIMITS.bytes) tooLarge("The JSON files exceed 10 MiB in total. Import smaller batches.");
    let data: unknown;
    try { data = JSON.parse(input.text.replace(/^\uFEFF/, "")); }
    catch { return problem("Invalid JSON. Use an unmodified JSON export; markdown, ZIP files and truncated JSON are not accepted."); }
    const source: ArchiveSource = { filename: label(input.name, "pasted-export.json"), sha256: sha256(input.text), bytes: Buffer.byteLength(input.text), label: "ChatGPT JSON export supplied by the user", exportedAt: null };
    let parsed: PortableArchiveRecord[];
    if (object(data) && data.format === "sklubot-portable-notes") parsed = notes(data, source);
    else {
      const list = Array.isArray(data) ? data : object(data) && Array.isArray(data.conversations) ? data.conversations : object(data) && object(data.mapping) ? [data] : null;
      if (!list || !list.length) return problem("Unrecognised format. Supply ChatGPT conversation JSON or Sklubot portable notes version 1.");
      if (list.length > LIMITS.records) tooLarge("Too many records in this batch (200 maximum).");
      parsed = list.map((item, i) => conversation(item, source, i));
    }
    for (const record of parsed) {
      inputRecords++; totalNodes += record.nodes.length;
      if (inputRecords > LIMITS.records || totalNodes > LIMITS.nodes) tooLarge("A batch supports at most 200 records and 10,000 conversation nodes.");
      const previous = unique.get(record.digest);
      if (previous) {
        for (const s of record.sources) if (!previous.sources.some(p => p.sha256 === s.sha256 && p.filename === s.filename)) previous.sources.push(s);
        if (Buffer.byteLength(JSON.stringify(previous)) > LIMITS.recordBytes) tooLarge("One archive with its source references exceeds 2 MiB. Import fewer files at a time.");
      } else unique.set(record.digest, record);
    }
  }
  return { records: [...unique.values()], inputRecords, duplicatesInBatch: inputRecords - unique.size, warnings: [
    "Archives remain reference data. No memories, instructions, tools, connections or scheduled tasks are activated, and no model is called.",
    "Attachments, audio, images, binary files, hidden dot state, settings and credentials are not imported. Unrecognised metadata is omitted.",
    "Secret masking is best-effort. Inspect the preview; importing an archive does not establish that its contents are true.",
  ] };
}

export function summarizeArchive(record: PortableArchiveRecord, id = record.digest, duplicate = false): ArchiveSummary {
  const messages = record.nodes.flatMap(n => n.message ? [n.message] : []);
  return {
    id, digest: record.digest, kind: record.kind, provider: record.provider, sourceId: record.sourceId, title: record.title, createdAt: record.createdAt,
    messages: messages.length, nodes: record.nodes.length, characters: messages.reduce((n, m) => n + m.text.length, 0),
    attachmentReferences: messages.reduce((n, m) => n + m.attachmentReferences, 0), omittedParts: messages.reduce((n, m) => n + m.omittedParts, 0),
    redactedMessages: messages.filter(m => m.redacted).length, sources: record.sources, warnings: record.warnings, duplicate,
  };
}
