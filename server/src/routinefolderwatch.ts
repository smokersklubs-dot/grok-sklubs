import { q } from "./db.js";
import { listFiles } from "./computer.js";

/**
 * « Surveiller un dossier »: a watch routine can look at a folder of the bot's library (uploads/, rushs/…) instead of a
 * web page or one file. Each check lists the folder (and its subfolders, a few levels down) and compares it with the
 * files seen last time. The routine runs only when a file arrives that was not there before, or is replaced by a new
 * version; a file that is removed changes nothing. The first look only records what is there. No model call while
 * nothing new arrives. The files seen are kept in a table of their own (created at load, house pattern).
 */
const MAX_DEPTH = 3;
const MAX_FILES = 2000;
/** At most this many new file names are handed to the run (the rest is counted). */
export const NEW_FILES_SHOWN = 30;

q.run("CREATE TABLE IF NOT EXISTS routine_folder_seen (routine_id TEXT PRIMARY KEY REFERENCES routines(id) ON DELETE CASCADE, files TEXT NOT NULL, updated_at INTEGER NOT NULL)");

/** path → last modified time (ms, rounded) of every plain file under the folder. Links and hidden files are left out (listFiles). */
export function folderSnapshot(botId: string, folder: string): Record<string, number> {
  const out: Record<string, number> = {};
  let count = 0;
  const walk = (rel: string, depth: number) => {
    for (const e of listFiles(botId, rel)) {
      if (count >= MAX_FILES) return;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.dir) { if (depth < MAX_DEPTH) walk(p, depth + 1); continue; }
      out[p] = Math.round(e.modifiedAt);
      count++;
    }
  };
  walk(folder.replace(/(?<!\/)\/+$/, ""), 0);
  return out;
}

const seenOf = (routineId: string): Record<string, number> | null => {
  const row = q.get<{ files: string }>("SELECT files FROM routine_folder_seen WHERE routine_id = ?", routineId);
  if (!row) return null;
  try { return JSON.parse(row.files) as Record<string, number>; } catch { return null; }
};

/**
 * Compares the folder with last time and records what is there now. `first`: nothing was recorded yet (no run).
 * `added`: files that are new or were replaced since the last look, newest first.
 */
export function checkFolder(routineId: string, botId: string, folder: string, at = Date.now()): { first: boolean; added: string[] } {
  const cur = folderSnapshot(botId, folder);
  const before = seenOf(routineId);
  q.run("INSERT INTO routine_folder_seen (routine_id, files, updated_at) VALUES (?, ?, ?) ON CONFLICT (routine_id) DO UPDATE SET files = excluded.files, updated_at = excluded.updated_at",
    routineId, JSON.stringify(cur), at);
  if (!before) return { first: true, added: [] };
  const added = Object.keys(cur).filter((p) => before[p] !== cur[p]).sort((a, b) => cur[b] - cur[a]);
  return { first: false, added };
}

/** What the run receives: the folder and the new files (a few dozen names at most). */
export function folderPayload(folder: string, added: string[]) {
  return {
    folder,
    newFiles: added.slice(0, NEW_FILES_SHOWN),
    ...(added.length > NEW_FILES_SHOWN ? { moreFiles: added.length - NEW_FILES_SHOWN } : {}),
  };
}
