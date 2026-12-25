import { closeSync, fstatSync } from "node:fs";
import { openLibraryFile } from "../computer.js";
import { q } from "../db.js";
import { creationRow, getCreationVersionRow, versionOut, type MissionRow } from "../missionroutes.js";
import { resolveTurnMission } from "./missionlinks.js";

type ProofLink = { kind: string; ref: string; target_bot_id: string | null };

/** A link is a pointer, never proof in itself. Check the actual object again at closure.
 * Require the mission's bot, account and time range even on previously attached links.
 * This establishes existence and provenance, not semantic quality (still reviewed by the supervisor). */
export function missionResultExists(m: MissionRow, botId: string, helpers: string[], link?: ProofLink): boolean {
  const members = new Set([m.bot_id, ...helpers]);
  const hasMember = (id: string) => members.has(id) && !!q.get("SELECT 1 FROM bots WHERE id = ? AND user_id = ?", id, m.user_id);
  const freshFile = (id: string, ref: string) => {
    const rel = ref.replace(/^(?:~|\/root)\/files\//, "");
    if (!rel || rel.startsWith("/") || rel.includes("\\") || rel.split("/").includes("..")) return false;
    try {
      const file = openLibraryFile(id, rel);
      try {
        // FS timestamps can round down to the last millisecond.
        return file.size > 0 && Math.ceil(fstatSync(file.fd).mtimeMs) >= m.created_at;
      } finally { closeSync(file.fd); }
    } catch { return false; }
  };
  const valid = ({ kind, ref, target_bot_id }: ProofLink): boolean => {
    const id = target_bot_id ?? botId;
    if (!hasMember(id)) return false;
    if (kind === "file") return freshFile(id, ref);
    if (kind === "page") {
      const page = q.get<{path: string}>("SELECT path FROM pages WHERE user_id = ? AND bot_id = ? AND token = ?", m.user_id, id, ref);
      return !!page && freshFile(id, page.path);
    }
    if (kind === "creation") {
      const c = creationRow(ref);
      if (!c || c.mission_id !== m.id || !hasMember(c.bot_id) || !c.current_version_id) return false;
      const v = getCreationVersionRow(c.current_version_id);
      if (!v || v.creation_id !== c.id || v.created_at < m.created_at) return false;
      const files = versionOut(c, v, m.user_id).files;
      return files.length > 0 && files.every(f => f.available);
    }
    if (kind === "execution" || kind === "decision") {
      // Permission to act is not evidence that the effect took place.
      const key = kind === "decision" ? "approval_id" : "id";
      const e = q.get<{bot_id:string; generation:number; thread:number}>(`SELECT bot_id, generation, thread FROM executions
        WHERE ${key} = ? AND user_id = ? AND status = 'done' AND started_at >= ? AND finished_at IS NOT NULL`, ref, m.user_id, m.created_at);
      return !!e && hasMember(e.bot_id) && resolveTurnMission(e.bot_id, e.generation, e.thread)?.id === m.id;
    }
    return false;
  };
  // Do not silently substitute an old link for the proof just supplied.
  if (link) return valid(link);
  return q.all<ProofLink>(`SELECT kind, ref, target_bot_id FROM work_links
    WHERE object_kind = 'mission' AND object_id = ? AND kind IN ('execution','decision','page','creation','file')
    ORDER BY id DESC`, m.id).some(valid);
}
