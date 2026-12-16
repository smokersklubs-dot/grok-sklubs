import { q } from "./db.js";
import { maskSecrets } from "./shared.js";
import { newId, now } from "./store.js";

/**
 * Spec 09, V1-040: the lines a shared bot keeps about ONE person of the workspace (« réponses courtes », « tutoiement »,
 * « m'envoyer les comptes rendus le lundi »…), table member_prefs (migration 037). Storage only: who may read or change
 * them is decided in memberprefs.ts (routes, the bot's tools, the note in the person's turns). Kept apart so that
 * workspaces.ts can delete a person's lines when they leave without importing the routes.
 */
export const PREF_MAX = 40;
export const PREF_CHARS = 300;

export interface MemberPref { id: string; text: string; source: "member" | "bot"; createdAt: number; updatedAt: number }
interface PrefRow { id: string; bot_id: string; user_id: string; text: string; source: string; created_at: number; updated_at: number }
const toPref = (r: PrefRow): MemberPref => ({ id: r.id, text: r.text, source: r.source === "bot" ? "bot" : "member", createdAt: r.created_at, updatedAt: r.updated_at });

/** Why a line was not kept (English: the message of the error; the routes translate it). */
export class PrefError extends Error { constructor(public status: 400 | 404 | 409, message: string) { super(message); } }

/** One clean line: spaces folded, invisible characters out, secrets masked. Empty or too long: an error. */
export function cleanPref(raw: unknown): string {
  const flat = String(raw ?? "").replace(/[​-‍⁠﻿]/g, "").replace(/\s+/g, " ").trim();
  if (!flat) throw new PrefError(400, "Write the preference first.");
  if (flat.length > PREF_CHARS) throw new PrefError(400, "A preference is 300 characters at most.");
  return maskSecrets(flat, "•••").text;
}

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export const memberPrefs = {
  list: (botId: string, userId: string): MemberPref[] =>
    q.all<PrefRow>("SELECT * FROM member_prefs WHERE bot_id = ? AND user_id = ? ORDER BY created_at, id", botId, userId).map(toPref),
  get: (botId: string, userId: string, id: string): MemberPref | null => {
    const r = q.get<PrefRow>("SELECT * FROM member_prefs WHERE id = ? AND bot_id = ? AND user_id = ?", id, botId, userId);
    return r ? toPref(r) : null;
  },
  /** How many lines each person has with this bot (the owner's view: counts, never the text). */
  counts: (botId: string): { userId: string; count: number }[] =>
    q.all<{ user_id: string; n: number }>("SELECT user_id, COUNT(*) AS n FROM member_prefs WHERE bot_id = ? GROUP BY user_id", botId).map((r) => ({ userId: r.user_id, count: r.n })),
  /** Adds a line (the same text again: the line already there, unchanged). */
  add(botId: string, userId: string, workspaceId: string | null, raw: unknown, source: "member" | "bot"): { pref: MemberPref; created: boolean } {
    const text = cleanPref(raw);
    const list = memberPrefs.list(botId, userId);
    const dup = list.find((p) => same(p.text, text));
    if (dup) return { pref: dup, created: false };
    if (list.length >= PREF_MAX) throw new PrefError(409, "This bot already keeps 40 preferences for you: delete one first.");
    const t = now(), id = newId("mp");
    q.run("INSERT INTO member_prefs (id, bot_id, user_id, workspace_id, text, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, botId, userId, workspaceId, text, source, t, t);
    return { pref: memberPrefs.get(botId, userId, id)!, created: true };
  },
  update(botId: string, userId: string, id: string, raw: unknown, source: "member" | "bot"): MemberPref {
    const text = cleanPref(raw);
    if (!memberPrefs.get(botId, userId, id)) throw new PrefError(404, "That preference does not exist.");
    q.run("UPDATE member_prefs SET text = ?, source = ?, updated_at = ? WHERE id = ? AND bot_id = ? AND user_id = ?", text, source, now(), id, botId, userId);
    return memberPrefs.get(botId, userId, id)!;
  },
  remove: (botId: string, userId: string, id: string): boolean =>
    Number(q.run("DELETE FROM member_prefs WHERE id = ? AND bot_id = ? AND user_id = ?", id, botId, userId).changes) > 0,
  clear: (botId: string, userId: string): number =>
    Number(q.run("DELETE FROM member_prefs WHERE bot_id = ? AND user_id = ?", botId, userId).changes),
  /** The person left (or was removed from) the workspace: their lines with its bots go. */
  forgetInWorkspace: (workspaceId: string, userId: string): number =>
    Number(q.run("DELETE FROM member_prefs WHERE user_id = ? AND (workspace_id = ? OR bot_id IN (SELECT bot_id FROM bot_shares WHERE workspace_id = ?))", userId, workspaceId, workspaceId).changes),
  /** The bot stopped being shared (or moved to another workspace): the lines saved through the old sharing go. */
  forgetBotOutside: (botId: string, keepWorkspaceId: string | null): number =>
    Number(q.run("DELETE FROM member_prefs WHERE bot_id = ? AND (? IS NULL OR workspace_id IS NULL OR workspace_id <> ?)", botId, keepWorkspaceId, keepWorkspaceId).changes),
};
