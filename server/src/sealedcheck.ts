/**
 * Do this server's keys open what its database holds? A server started with another SESSION_SECRET (or DATA_KEYS) than the
 * one its data was sealed with — the usual slip after a restore — works, but the vault and every connection read as empty.
 * This opens a few values of each sealed column (the oldest and the newest: no scan of the whole database), at start-up
 * (index.ts: one loud line in the log, the server starts all the same) and for /api/health (monitor.ts, `secrets`).
 *
 * The wrong key opens (almost) nothing. So a key is a problem when it fails at least as often as it opens; a few values
 * left from a secret changed long ago are only counted. A damaged value says nothing about the key: not counted.
 * Only names (table.column), key ids and counts come out of here, never a value or a key.
 */
import type { DatabaseSync } from "node:sqlite";
import { keyring, LEGACY_KEY_ID, openValue, type Keyring } from "./datakey.js";
import { JSON_FIELDS, quote, sealedColumns } from "./datakeyrotate.js";
import { db } from "./db.js";

const PER_END = 3;
/** Sign-ins and set-ups in progress (minutes, a day): what an unfinished one leaves behind says nothing useful. */
const SHORT_LIVED = new Set(["oauth_pending.verifier_enc", "native_pending.verifier_enc", "social_oauth_pending.verifier_enc", "two_factor.pending_enc", "routine_hooks.prev_secret_enc"]);

export interface KeyProblem { key: string; reason: "unknown-key" | "wrong-key"; opened: number; unreadable: number; where: string[] }
export interface SealedReport { checked: number; unreadable: number; problems: KeyProblem[] }

export function sealedCheck(d: DatabaseSync = db, ring: Keyring = keyring()): SealedReport {
  const byKey = new Map<string, KeyProblem>();
  const note = (where: string, sealed: string) => {
    const o = openValue(sealed, ring);
    if (!o.ok && o.reason === "malformed") return;
    const id = o.keyId ?? LEGACY_KEY_ID;
    const k = byKey.get(id) ?? { key: id, reason: "wrong-key" as const, opened: 0, unreadable: 0, where: [] };
    byKey.set(id, k);
    if (o.ok) { k.opened++; return; }
    k.reason = o.reason as KeyProblem["reason"]; k.unreadable++;
    if (!k.where.includes(where)) k.where.push(where);
  };
  /** The first and the last filled rows of a column, each once. */
  const sample = (table: string, column: string, filled: string): string[] => {
    const rows = new Map<number, string>();
    for (const way of ["ASC", "DESC"]) for (const r of d.prepare(`SELECT rowid AS rid, ${quote(column)} AS v FROM ${quote(table)} WHERE ${filled} ORDER BY rowid ${way} LIMIT ${PER_END}`).all() as { rid: number; v: unknown }[]) if (typeof r.v === "string") rows.set(r.rid, r.v);
    return [...rows.values()];
  };
  for (const { table, column } of sealedColumns(d)) {
    const where = `${table}.${column}`;
    if (!SHORT_LIVED.has(where)) for (const v of sample(table, column, `${quote(column)} IS NOT NULL AND ${quote(column)} <> ''`)) note(where, v);
  }
  for (const f of JSON_FIELDS) {
    if (!(d.prepare(`PRAGMA table_info(${quote(f.table)})`).all() as { name: string }[]).some((c) => c.name === f.column)) continue;
    for (const v of sample(f.table, f.column, f.keys.map((k) => `instr(${quote(f.column)}, '"${k}"') > 0`).join(" OR "))) {
      let o: Record<string, unknown>;
      try { o = JSON.parse(v) ?? {}; } catch { continue; }
      for (const k of f.keys) if (typeof o[k] === "string" && o[k]) note(`${f.table}.${f.column}`, o[k] as string);
    }
  }
  const all = [...byKey.values()];
  return {
    checked: all.reduce((n, k) => n + k.opened + k.unreadable, 0), unreadable: all.reduce((n, k) => n + k.unreadable, 0),
    problems: all.filter((k) => k.unreadable > 0 && k.unreadable >= k.opened),
  };
}

/** What the log says at start-up, or null when the keys are the right ones. */
export function sealedWarning(r: SealedReport): string | null {
  if (!r.problems.length) return null;
  const list = r.problems.map((p) => {
    const n = `${p.unreadable}/${p.unreadable + p.opened}`;
    const at = p.where.slice(0, 6).join(", ") + (p.where.length > 6 ? "…" : "");
    return p.key === LEGACY_KEY_ID
      ? `  - SESSION_SECRET (SKLUBOT_SESSION_SECRET) n'est pas celui de ces données : ${n} valeurs essayées ne s'ouvrent pas (${at}).`
      : `  - DATA_KEYS (SKLUBOT_DATA_KEYS) : la clé « ${p.key} » ${p.reason === "unknown-key" ? "manque" : "n'est pas la bonne"}, ${n} valeurs essayées ne s'ouvrent pas (${at}).`;
  });
  return `\n[data-key] ATTENTION : des secrets enregistrés ne s'ouvrent pas avec les clés de ce serveur.\n${list.join("\n")}\n`
    + "  Le coffre et les connexions concernés se lisent comme vides. Rien n'est effacé : remets la clé d'avant (après une restauration, elle est dans la sauvegarde : docs/SAUVEGARDE.md) et redémarre, avant de ressaisir quoi que ce soit.\n"
    + "  (Stored secrets do not open with this server's keys: put back the SESSION_SECRET / DATA_KEYS they were sealed with, then restart. Nothing was erased.)\n";
}
