/**
 * Missions and Créations — the durable web paths of the resolver (server/src/missionroutes.ts `resolveRef`,
 * docs/experience/MISSIONS-CREATIONS.md §4): `/missions/<id>`, `/creations/<id>`, `/creations/<id>/versions/<vid>`,
 * `/decisions/<approval id>`, `/conversations/<bot>/<generation>/<seq>`. The server answers them with the app (200, not
 * the « page introuvable » 404) and the app opens the right screen (web/src/lib/workRoute.ts). Pure: shared by both.
 */
export type WorkPath =
  | { kind: "mission"; missionId: string }
  | { kind: "creation"; creationId: string; versionId: string | null }
  | { kind: "decision"; approvalId: string }
  | { kind: "conversation"; botId: string; generation: number; seq: number };

/** An id as the server makes them (letters, digits, `_` and `-`), never a path or a query. */
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const part = (s: string | undefined): string | null => {
  if (!s) return null;
  try { const d = decodeURIComponent(s); return ID.test(d) ? d : null; } catch { return null; }
};
const int = (s: string | undefined): number | null => (s && /^\d{1,9}$/.test(s) ? Number(s) : null);

/** Read once, from the end: an address may be thousands of slashes (no lookbehind here, older iPhones refuse the whole file). */
const noEndSlash = (path: string) => { let end = path.length; while (end && path[end - 1] === "/") end--; return path.slice(0, end); };

/** What a resolver path opens, or null for any other path. A trailing slash is accepted. */
export function parseWorkPath(path: string): WorkPath | null {
  const p = noEndSlash(path).split("/").slice(1);
  if (p[0] === "missions" && p.length === 2) { const id = part(p[1]); return id ? { kind: "mission", missionId: id } : null; }
  if (p[0] === "creations" && (p.length === 2 || (p.length === 4 && p[2] === "versions"))) {
    const id = part(p[1]), v = p.length === 4 ? part(p[3]) : null;
    return id && (p.length === 2 || v) ? { kind: "creation", creationId: id, versionId: v } : null;
  }
  if (p[0] === "decisions" && p.length === 2) { const id = part(p[1]); return id ? { kind: "decision", approvalId: id } : null; }
  if (p[0] === "conversations" && p.length === 4) {
    const bot = part(p[1]), gen = int(p[2]), seq = int(p[3]);
    return bot && gen !== null && seq !== null ? { kind: "conversation", botId: bot, generation: gen, seq } : null;
  }
  return null;
}

export const isWorkPath = (path: string): boolean => parseWorkPath(path) !== null;

/** The resolver path of a work object (the reverse of `parseWorkPath`). */
export function workPathOf(w: WorkPath): string {
  const e = encodeURIComponent;
  if (w.kind === "mission") return `/missions/${e(w.missionId)}`;
  if (w.kind === "creation") return `/creations/${e(w.creationId)}${w.versionId ? `/versions/${e(w.versionId)}` : ""}`;
  if (w.kind === "decision") return `/decisions/${e(w.approvalId)}`;
  return `/conversations/${e(w.botId)}/${w.generation}/${w.seq}`;
}
