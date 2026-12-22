import { lstatSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { q } from "./db.js";
import { storageLimitOf } from "./hosted.js";
import { bots, type BotRecord } from "./store.js";

/**
 * Hosted mode: the copies this server keeps outside the bots' libraries — the earlier versions of a file (botfileops.ts)
 * and the renders of a creation (agent/creations.ts) — are on the same disk. They do not count in the plan's storage,
 * since saving and deleting make them and deleting must stay possible when it is full. Instead, an account's copies
 * together take at most as much room as its plan's storage: past it, the oldest go first, never the one just made.
 * No limit where the plan has none (storageLimitOf: self-hosted servers, operators, plans without that limit).
 */
const FOLDERS = ["file-versions", "creations"] as const;
/** A copy on the disk: whole blocks, and one for each of the two entries that come with a version (its folder, its path). */
const room = (bytes: number) => Math.ceil(bytes / 4096) * 4096 + 8192;
/** What an account's copies take, by account: read from the disk the first time, and again before anything is removed. */
const taken = new Map<string, number>();

interface Copy { full: string; name: string; render: boolean; at: number; bytes: number }
function copiesOf(userId: string): Copy[] {
  const out: Copy[] = [];
  const walk = (dir: string, render: boolean) => {
    let entries: import("node:fs").Dirent[];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, render);
      else if (e.isFile() && e.name !== "path.txt") { try { const s = lstatSync(full); out.push({ full, name: e.name, render, at: s.mtimeMs, bytes: room(s.size) }); } catch { /* gone meanwhile */ } }
    }
  };
  for (const b of bots.list(userId, true)) for (const f of FOLDERS) walk(path.join(config.dataDir, f, b.id.replace(/[^\w-]/g, "_")), f === "creations");
  return out.sort((a, b) => a.at - b.at);
}

/** A copy of `bytes` was just kept for this bot: makes room among its account's oldest copies when they take too much. */
export function copyKept(bot: Pick<BotRecord, "userId">, bytes: number): void {
  const limit = storageLimitOf(bot.userId);
  if (limit === null) return;
  const known = taken.get(bot.userId);
  if (known !== undefined && known + room(bytes) <= limit) return void taken.set(bot.userId, known + room(bytes));
  const copies = copiesOf(bot.userId);
  let total = copies.reduce((n, c) => n + c.bytes, 0);
  if (total > limit) for (const c of copies.slice(0, -1)) {
    if (total <= limit * 0.9) break; // a little more than needed: not the whole folder read again at the next copy
    rmSync(c.full, { force: true });
    total -= c.bytes;
    if (c.render) q.run("UPDATE creation_renders SET copy = NULL WHERE creation_id = ? AND copy = ?", c.name.replace(/-\d+(\.\w*)?$/, ""), c.name);
    else if (readdirSync(path.dirname(c.full)).every((n) => n === "path.txt")) rmSync(path.dirname(c.full), { recursive: true, force: true });
  }
  taken.set(bot.userId, total);
}
