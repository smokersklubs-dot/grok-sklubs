/**
 * A message being typed survives a page reload (sweep reports, Hermes / OpenClaw / Agent Zero « brouillon gardé »).
 * Kept on THIS device only (localStorage), one draft per account, bot and conversation (its generation): the words, and the files
 * already sent to the bot's uploads (name, size, type and their path on the server — never the file itself). Brought
 * back when that chat opens again with an empty box; cleared when the message is sent or the box is emptied. Old drafts
 * go after 30 days, and at most 30 are kept (the oldest go first). Our own code.
 */
import type { Attachment } from "../types";

export const DRAFT_PREFIX = "sklubot.draft.";
export const DRAFT_MAX_AGE = 30 * 86_400_000;
export const DRAFT_MAX_COUNT = 30;
const MAX_TEXT = 100_000;

export interface KeptDraft { text: string; files: Attachment[]; at: number }

const accountPrefix = (userId: string) => `${DRAFT_PREFIX}v2:${encodeURIComponent(userId)}:`;
export const draftKey = (userId: string, botId: string, generation: number) => `${accountPrefix(userId)}${botId}:${generation}`;

/** A file kept with a draft: only what the server gave back for one of the bot's uploads. */
function cleanFile(f: unknown): Attachment | null {
  if (!f || typeof f !== "object") return null;
  const a = f as Record<string, unknown>;
  if (typeof a.path !== "string" || !a.path.startsWith("uploads/") || a.path.includes("..")) return null;
  return { name: String(a.name ?? "").slice(0, 200) || a.path.split("/").pop()!, path: a.path, mime: String(a.mime ?? "application/octet-stream").slice(0, 120), size: Math.max(0, Number(a.size) || 0) };
}

/** What a stored value holds, or null when it is empty, unreadable or too old. */
export function parseDraft(raw: string | null, at = Date.now()): KeptDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const text = typeof v.text === "string" ? v.text.slice(0, MAX_TEXT) : "";
    const files = (Array.isArray(v.files) ? v.files : []).map(cleanFile).filter((f): f is Attachment => !!f).slice(0, 10);
    const when = Number(v.at) || 0;
    if ((!text.trim() && !files.length) || at - when > DRAFT_MAX_AGE) return null;
    return { text, files, at: when };
  } catch { return null; }
}

/** The value to store for this draft, or null to remove it (nothing written, nothing attached). */
export function serializeDraft(text: string, files: Attachment[], at = Date.now()): string | null {
  const kept = files.map(cleanFile).filter((f): f is Attachment => !!f);
  if (!text.trim() && !kept.length) return null;
  return JSON.stringify({ text: text.slice(0, MAX_TEXT), files: kept, at });
}

/** The draft keys to remove so that at most `max` stay and none is older than the limit. */
export function draftsToPrune(entries: { key: string; at: number }[], at = Date.now(), max = DRAFT_MAX_COUNT): string[] {
  const fresh = entries.filter((e) => at - e.at <= DRAFT_MAX_AGE).sort((a, b) => b.at - a.at);
  const keep = new Set(fresh.slice(0, max).map((e) => e.key));
  return entries.filter((e) => !keep.has(e.key)).map((e) => e.key);
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const store = (): Storage | null => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };

export function loadDraft(userId: string | undefined, botId: string, generation: number, s: Storage | null = store()): KeptDraft | null {
  if (!userId) return null;
  try { return parseDraft(s?.getItem(draftKey(userId, botId, generation)) ?? null); } catch { return null; }
}

export function saveDraft(userId: string | undefined, botId: string, generation: number, text: string, files: Attachment[], s: Storage | null = store()) {
  if (!userId || !s) return;
  try {
    const key = draftKey(userId, botId, generation);
    const prefix = accountPrefix(userId);
    const v = serializeDraft(text, files);
    if (v === null) { s.removeItem(key); return; }
    s.setItem(key, v);
    const entries: { key: string; at: number }[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(prefix)) { let when = 0; try { when = Number(JSON.parse(s.getItem(k) ?? "{}").at) || 0; } catch { /* broken: pruned */ } entries.push({ key: k, at: when }); }
    }
    for (const k of draftsToPrune(entries)) s.removeItem(k);
  } catch { /* the browser keeps nothing: the draft lives as long as the page */ }
}

export function clearDraft(userId: string | undefined, botId: string, generation: number, s: Storage | null = store()) {
  if (!userId) return;
  try { s?.removeItem(draftKey(userId, botId, generation)); } catch { /* nothing kept */ }
}

/** A kept draft's files (already on the server) back in the box as ready attachments; files already there are skipped. */
export function restoredUploads(files: Attachment[], have: { attachment: Attachment | null }[], room: number) {
  const paths = new Set(have.map((u) => u.attachment?.path));
  return files.filter((f) => !paths.has(f.path)).slice(0, Math.max(0, room)).map((f, i) => ({
    id: `kept-${Date.now().toString(36)}-${i}`, name: f.name, size: f.size, mime: f.mime, status: "ready" as const, preview: null, attachment: f, error: null,
  }));
}
