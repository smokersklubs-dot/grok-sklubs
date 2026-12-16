/**
 * The Atelier of a création (refonte lot C, docs/experience/BRIEF-REALISATION.md « Atelier et créations »): Aperçu, Code
 * and Versions on ONE editing context — the draft of the person, made on one base version. This module holds the rules,
 * kept pure so they can be tested (web/scripts/atelier.test.mjs):
 *  - which files can be edited here (the library's text files) and the file tree of a version;
 *  - the local draft, kept across reloads (one per création and base version, cleared after a save);
 *  - the save state the bar shows (enregistré, modifications non enregistrées, enregistrement…, conflit, hors ligne);
 *  - what a save sends (every file of the base, the edited ones written first) and, after a conflict, the draft put on
 *    the latest version (« garder mes modifications ») — nothing of the latest version is lost, only the person's files
 *    replace theirs;
 *  - what a version that arrives while the person edits does: followed when nothing is edited, a banner otherwise;
 *  - a line diff for the comparison, readable on a phone (stacked, with the unchanged parts folded).
 */
import type { CreationDetail, CreationVersion, VersionFile } from "../types";
import { fileShape } from "./missionView.ts";

// ── Files ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A file the Code tab can edit: a text file of the bot's library that is still there. */
export const isEditable = (f: VersionFile): boolean => f.kind === "library" && f.available !== false && fileShape(f) === "text";

export interface TreeNode { name: string; path: string; children: TreeNode[]; file: boolean }
/** The folders and files of a version, folders first then files, each in alphabetical order (the Code tab's tree). */
export function fileTree(paths: readonly string[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [], file: false };
  for (const p of [...paths].sort()) {
    const parts = p.split("/").filter(Boolean);
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const file = i === parts.length - 1;
      let next = node.children.find((c) => c.name === part && c.file === file);
      if (!next) { next = { name: part, path, children: [], file }; node.children.push(next); }
      node = next;
    });
  }
  const order = (n: TreeNode): TreeNode => ({ ...n, children: n.children.map(order).sort((a, b) => Number(a.file) - Number(b.file) || a.name.localeCompare(b.name)) });
  return order(root).children;
}

// ── The local draft ──────────────────────────────────────────────────────────────────────────────────────────────────
/** One edited file: its text now, and the library version it was opened on (the base of PUT …/files/text). */
export interface DraftFile { text: string; original: string; libraryVersion: string | null }
export interface AtelierDraft { creationId: string; baseVersionId: string | null; files: Record<string, DraftFile>; summary: string; at: number }

const PREFIX = "atelier:";
export const draftKey = (creationId: string, baseVersionId: string | null): string => `${PREFIX}${creationId}:${baseVersionId ?? "none"}`;

/** The files whose text differs from what was opened (the draft is « modifié » only then). */
export const changedPaths = (d: AtelierDraft | null): string[] => (d ? Object.keys(d.files).filter((p) => d.files[p].text !== d.files[p].original).sort() : []);
export const isDirty = (d: AtelierDraft | null): boolean => changedPaths(d).length > 0;

interface StorageLike { readonly length: number; key(i: number): string | null; getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

function valid(x: unknown, creationId: string): x is AtelierDraft {
  if (!x || typeof x !== "object") return false;
  const d = x as Partial<AtelierDraft>;
  return d.creationId === creationId && (d.baseVersionId === null || typeof d.baseVersionId === "string") && !!d.files && typeof d.files === "object"
    && Object.values(d.files).every((f) => !!f && typeof f.text === "string" && typeof f.original === "string") && typeof d.at === "number";
}

/** The draft kept for this création (the newest when there are several bases), or null. Storage may be missing or refuse. */
export function readDraft(storage: StorageLike | null, creationId: string): AtelierDraft | null {
  if (!storage) return null;
  try {
    let best: AtelierDraft | null = null;
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.startsWith(`${PREFIX}${creationId}:`)) continue;
      try { const d = JSON.parse(storage.getItem(k) ?? "null") as unknown; if (valid(d, creationId) && (!best || d.at > best.at)) best = d; } catch { /* a broken entry is ignored */ }
    }
    return best && isDirty(best) ? { ...best, summary: typeof best.summary === "string" ? best.summary : "" } : null;
  } catch { return null; }
}

/** Keep the draft (only while something is changed; otherwise the création's drafts are removed). */
export function writeDraft(storage: StorageLike | null, d: AtelierDraft): boolean {
  if (!storage) return false;
  if (!isDirty(d)) { clearDrafts(storage, d.creationId); return true; }
  try {
    clearDrafts(storage, d.creationId, draftKey(d.creationId, d.baseVersionId));
    storage.setItem(draftKey(d.creationId, d.baseVersionId), JSON.stringify(d));
    return true;
  } catch { return false; }
}

/** Remove the drafts of a création (after a save or « abandonner »), except `keep`. */
export function clearDrafts(storage: StorageLike | null, creationId: string, keep?: string): void {
  if (!storage) return;
  try {
    const gone: string[] = [];
    for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(`${PREFIX}${creationId}:`) && k !== keep) gone.push(k); }
    for (const k of gone) storage.removeItem(k);
  } catch { /* nothing to do */ }
}

/** The person typed in `path`. */
export function editFile(d: AtelierDraft, path: string, text: string, opened: { text: string; libraryVersion: string | null }): AtelierDraft {
  const cur = d.files[path] ?? { text: opened.text, original: opened.text, libraryVersion: opened.libraryVersion };
  return { ...d, files: { ...d.files, [path]: { ...cur, text } }, at: Date.now() };
}

// ── Save state ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type SaveState = "saved" | "unsaved" | "saving" | "conflict" | "error" | "offline" | "readonly";
export function saveState(o: { dirty: boolean; saving: boolean; conflict: boolean; error: boolean; online: boolean; canEdit: boolean }): SaveState {
  if (!o.canEdit) return "readonly";
  if (o.saving) return "saving";
  if (o.conflict) return "conflict";
  if (o.dirty && !o.online) return "offline";
  if (o.dirty && o.error) return "error";
  return o.dirty ? "unsaved" : "saved";
}
/** Icon and tone of each save state (the word is `atelier.save.<state>`): never a colour alone. */
export const SAVE_STATE: Record<SaveState, { icon: "check" | "edit" | "refresh" | "alert" | "plug" | "lock"; tone: "ok" | "warn" | "danger" | "info" | "neutral" }> = {
  saved: { icon: "check", tone: "ok" }, unsaved: { icon: "edit", tone: "warn" }, saving: { icon: "refresh", tone: "info" },
  conflict: { icon: "alert", tone: "danger" }, error: { icon: "alert", tone: "danger" }, offline: { icon: "plug", tone: "warn" }, readonly: { icon: "lock", tone: "neutral" },
};

// ── What a save sends ────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The files of the new version: every file of the base that can be named by its path (library files and published pages
 * — a render of the trajectory cannot be re-referenced by path and stays in the older versions), then any edited file the
 * base did not have, in the base's order.
 */
export function versionPaths(base: readonly VersionFile[], edited: readonly string[]): string[] {
  const out = base.filter((f) => f.kind === "library" || f.kind === "page").map((f) => f.path);
  for (const p of edited) if (!out.includes(p)) out.push(p);
  return out;
}

/**
 * « Garder mes modifications » after a conflict: the draft moved onto the latest version. The person's edited files keep
 * their text (written over the latest), the latest version's other files are kept as they are; `libraryVersion` of each
 * edited file is refreshed by the caller before writing (the bot may have written the file).
 */
export function rebase(d: AtelierDraft, latest: CreationVersion): AtelierDraft {
  const files: Record<string, DraftFile> = {};
  for (const p of changedPaths(d)) files[p] = d.files[p];
  return { ...d, baseVersionId: latest.id, files, at: Date.now() };
}

// ── A version that arrives while the person edits ────────────────────────────────────────────────────────────────────
export type Incoming = { kind: "none" } | { kind: "follow"; version: CreationVersion } | { kind: "banner"; version: CreationVersion };
/**
 * The création read again shows a current version other than the base of the editing context: with nothing edited the
 * Atelier simply moves to it (nothing to lose); with edits, a banner says who made it and offers to compare or adopt —
 * the person's draft is never replaced without their gesture.
 */
export function incoming(cr: Pick<CreationDetail, "currentVersionId" | "versions">, baseVersionId: string | null, dirty: boolean): Incoming {
  if (!cr.currentVersionId || cr.currentVersionId === baseVersionId) return { kind: "none" };
  const version = cr.versions.find((v) => v.id === cr.currentVersionId);
  if (!version) return { kind: "none" };
  return dirty ? { kind: "banner", version } : { kind: "follow", version };
}

// ── Comparison ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type DiffLine = { op: "same" | "add" | "del"; text: string; a: number | null; b: number | null };
const MAX_CELLS = 4_000_000;

/**
 * The lines of `a` and `b`, aligned: unchanged, removed (in A only), added (in B only). Common start and end are matched
 * first; the middle by longest common subsequence when it is small enough, else as one block removed then added (a
 * huge rewrite stays readable and never freezes the page).
 */
export function lineDiff(aText: string, bText: string): DiffLine[] {
  const a = aText.split("\n"), b = bText.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const out: DiffLine[] = [];
  for (let i = 0; i < start; i++) out.push({ op: "same", text: a[i], a: i + 1, b: i + 1 });
  const ma = a.slice(start, endA), mb = b.slice(start, endB);
  if (ma.length * mb.length > MAX_CELLS) {
    ma.forEach((text, i) => out.push({ op: "del", text, a: start + i + 1, b: null }));
    mb.forEach((text, j) => out.push({ op: "add", text, a: null, b: start + j + 1 }));
  } else {
    const n = ma.length, m = mb.length;
    const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = ma[i] === mb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && ma[i] === mb[j]) { out.push({ op: "same", text: ma[i], a: start + i + 1, b: start + j + 1 }); i++; j++; }
      // Removed before added, as a reader expects (« − old », then « + new »).
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { out.push({ op: "del", text: ma[i], a: start + i + 1, b: null }); i++; }
      else { out.push({ op: "add", text: mb[j], a: null, b: start + j + 1 }); j++; }
    }
  }
  for (let i = endA, j = endB; i < a.length; i++, j++) out.push({ op: "same", text: a[i], a: i + 1, b: j + 1 });
  return out;
}

export type DiffChunk = { kind: "lines"; lines: DiffLine[] } | { kind: "fold"; count: number };
/** The diff with long unchanged runs folded (« 12 lignes identiques »), `context` lines kept around each change. */
export function foldDiff(lines: readonly DiffLine[], context = 3): DiffChunk[] {
  const keep = lines.map((l) => l.op !== "same");
  const near = lines.map((_, i) => keep.slice(Math.max(0, i - context), i + context + 1).some(Boolean));
  const out: DiffChunk[] = [];
  let i = 0;
  while (i < lines.length) {
    if (near[i]) {
      const run: DiffLine[] = [];
      while (i < lines.length && near[i]) run.push(lines[i++]);
      out.push({ kind: "lines", lines: run });
    } else {
      let count = 0;
      while (i < lines.length && !near[i]) { count++; i++; }
      out.push({ kind: "fold", count });
    }
  }
  return out;
}

export const diffStats = (lines: readonly DiffLine[]): { added: number; removed: number } =>
  ({ added: lines.filter((l) => l.op === "add").length, removed: lines.filter((l) => l.op === "del").length });

// ── The code editor's keys ───────────────────────────────────────────────────────────────────────────────────────────
export const INDENT = "  ";
/**
 * Tab and Shift+Tab in the editor: indent or outdent the selected lines (or insert two spaces at the caret). Returns the
 * new text and selection. Escape is left to the browser, so the keyboard can always leave the editor (Échap, then Tab).
 */
export function indent(text: string, selStart: number, selEnd: number, outdent: boolean): { text: string; start: number; end: number } {
  const lineStart = text.lastIndexOf("\n", selStart - 1) + 1;
  if (!outdent && selStart === selEnd) return { text: text.slice(0, selStart) + INDENT + text.slice(selEnd), start: selStart + INDENT.length, end: selStart + INDENT.length };
  const endLineBreak = text.indexOf("\n", selEnd > selStart && text[selEnd - 1] === "\n" ? selEnd - 1 : selEnd);
  const blockEnd = endLineBreak === -1 ? text.length : endLineBreak;
  const lines = text.slice(lineStart, blockEnd).split("\n");
  let first = 0, total = 0;
  const changed = lines.map((l, i) => {
    if (!outdent) { if (i === 0) first = INDENT.length; total += INDENT.length; return INDENT + l; }
    const cut = l.startsWith(INDENT) ? INDENT.length : l.startsWith(" ") || l.startsWith("\t") ? 1 : 0;
    if (i === 0) first = -cut;
    total -= cut;
    return l.slice(cut);
  });
  const next = text.slice(0, lineStart) + changed.join("\n") + text.slice(blockEnd);
  return { text: next, start: Math.max(lineStart, selStart + first), end: Math.max(lineStart, selEnd + total) };
}

// ── The first version of an empty création ───────────────────────────────────────────────────────────────────────────
/**
 * « Nouvelle création » makes a création with no version; the Atelier then offers to write its first file. That file is
 * a text file at the root of the agent's library (PUT /bots/:id/files/text with no base: a file already there is refused),
 * then version 1 pins it with the digest the write returned (POST /creations/:id/versions on no base), so the version
 * reads its own text exactly — the same two calls as « Enregistrer », no other route.
 */
const HTML_KINDS: readonly string[] = ["page", "app", "artifact", "code"];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The proposed file name: the title as a slug, `.html` for the kinds made of a page, `.md` otherwise. */
export function firstVersionPath(title: string, kind: string): string {
  const slug = title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "creation";
  return `${slug}${HTML_KINDS.includes(kind) ? ".html" : ".md"}`;
}

/** The text the editor starts from: a heading with the title, as HTML or Markdown after the file's extension. */
export function firstVersionText(title: string, path: string): string {
  return /\.html?$/i.test(path) ? `<!doctype html>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n<h1>${esc(title)}</h1>\n` : `# ${title}\n\n`;
}

/** A name the first version can use: a text file of the library's root, no folder, no `..`. Returns it trimmed, or null. */
export function firstVersionName(raw: string): string | null {
  const p = raw.trim();
  if (!p || p.includes("/") || p.includes("\\") || p.startsWith(".") || p.length > 120) return null;
  return isEditable({ kind: "library", path: p, name: p, bytes: 0, digest: null }) ? p : null;
}

/** The file version 1 records, pinned to the text just written (its digest is the library version the write returned). */
export function firstVersionFile(path: string, written: { version: string; size: number }): VersionFile {
  return { kind: "library", path, name: path, bytes: written.size, digest: written.version };
}
