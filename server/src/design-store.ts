/**
 * Design Studio (DS02/DS03): the owner's designs, their versions and the changes agents PROPOSE (never applied before
 * the owner accepts them). Every row belongs to one account (user_id) and every read filters on it: one account never
 * sees, changes or exports another's design (server/test/design-studio.test.ts « isolation »).
 *
 * A design is also a « Création » when the owner links it to one of their bots: each saved version is then drawn to PNG,
 * stored in that bot's library (designs/…) and recorded as a render of the creation (agent/creations.ts recordRender),
 * so the existing trajectory card, versions and side-by-side compare show it (design-routes.ts).
 *
 * Additive tables created at module load (house pattern, like creations.ts), deleted with the account (ON DELETE CASCADE).
 */
import { q } from "./db.js";
import { checkDoc, isStudio, type DesignStudio } from "./design-doc.js";
import { pageSvg, type DesignDocData, type DesignNode } from "./design-svg.js";
import { newId, now } from "./store.js";

q.run(`CREATE TABLE IF NOT EXISTS design_docs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, studio TEXT NOT NULL,
  system_id TEXT NOT NULL DEFAULT '', bot_id TEXT, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS design_docs_by_user ON design_docs (user_id, updated_at)");
q.run(`CREATE TABLE IF NOT EXISTS design_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL REFERENCES design_docs(id) ON DELETE CASCADE, n INTEGER NOT NULL,
  data TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT 'owner', creation_id TEXT, created_at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS design_versions_by_doc ON design_versions (doc_id, n)");
q.run(`CREATE TABLE IF NOT EXISTS design_proposals (
  id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES design_docs(id) ON DELETE CASCADE, base_version INTEGER NOT NULL,
  page_id TEXT NOT NULL, ops TEXT NOT NULL, summary TEXT NOT NULL, author TEXT NOT NULL, author_bot TEXT,
  status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, decided_at INTEGER)`);

export const DOCS_PER_USER = 300;
export const VERSIONS_KEPT = 60;

export interface DesignRow { id: string; user_id: string; title: string; studio: string; system_id: string; bot_id: string | null; data: string; version: number; created_at: number; updated_at: number }
export interface DesignView { id: string; title: string; studio: DesignStudio; systemId: string; botId: string | null; version: number; createdAt: number; updatedAt: number; doc: DesignDocData }
export interface VersionView { n: number; note: string; author: string; creationId: string | null; at: number }

/** One change an agent proposes, on one page. */
export type DesignOp =
  | { op: "update"; id: string; set: Partial<DesignNode> }
  | { op: "add"; node: Partial<DesignNode> & { type: DesignNode["type"] }; index?: number }
  | { op: "remove"; id: string }
  | { op: "reorder"; id: string; to: number }
  | { op: "background"; color: string };
export interface ProposalView { id: string; docId: string; baseVersion: number; pageId: string; ops: DesignOp[]; summary: string; author: string; authorBot: string | null; status: "pending" | "accepted" | "rejected" | "stale"; at: number }

const view = (r: DesignRow): DesignView => ({ id: r.id, title: r.title, studio: (isStudio(r.studio) ? r.studio : "graphic"), systemId: r.system_id, botId: r.bot_id, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at, doc: JSON.parse(r.data) as DesignDocData });
const title = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

export const designs = {
  /** The list, each with a light thumbnail: the first page drawn without its pictures (their bytes stay out). */
  list(userId: string): (Omit<DesignView, "doc"> & { thumb: string })[] {
    return q.all<DesignRow>("SELECT * FROM design_docs WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?", userId, DOCS_PER_USER)
      .map((r) => {
        const { doc, ...rest } = view(r);
        const light = { ...doc, pages: [{ ...doc.pages[0], nodes: doc.pages[0].nodes.map((x) => (x.type === "image" ? { ...x, src: undefined } : x)) }] };
        return { ...rest, thumb: pageSvg(light, 0) };
      });
  },
  get(userId: string, id: string): DesignView | null {
    const r = q.get<DesignRow>("SELECT * FROM design_docs WHERE user_id = ? AND id = ?", userId, id);
    return r ? view(r) : null;
  },
  /** A new design (version 1). The design is checked first (throws DesignDocError). */
  create(userId: string, input: { title?: unknown; studio?: unknown; systemId?: unknown; doc: unknown }): DesignView {
    const doc = checkDoc(input.doc);
    const studio = isStudio(input.studio) ? input.studio : "graphic";
    const count = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM design_docs WHERE user_id = ?", userId)!.n;
    if (count >= DOCS_PER_USER) throw new Error("design.err.too_many");
    const id = newId("dsg");
    const at = now();
    q.run("INSERT INTO design_docs (id, user_id, title, studio, system_id, data, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
      id, userId, title(input.title) || "Sans titre", studio, String(input.systemId ?? "").slice(0, 80), JSON.stringify(doc), at, at);
    q.run("INSERT INTO design_versions (doc_id, n, data, note, author, created_at) VALUES (?, 1, ?, ?, 'owner', ?)", id, JSON.stringify(doc), "", at);
    return designs.get(userId, id)!;
  },
  /** Saves a new version. `expected`: the version the editor started from (a newer one in between → "conflict"). */
  save(userId: string, id: string, input: { doc: unknown; note?: unknown; title?: unknown; systemId?: unknown; expected?: unknown; author?: string }): DesignView | "missing" | "conflict" {
    const cur = designs.get(userId, id);
    if (!cur) return "missing";
    if (input.expected !== undefined && Number(input.expected) !== cur.version) return "conflict";
    const doc = checkDoc(input.doc);
    const n = cur.version + 1;
    const at = now();
    q.tx(() => {
      q.run("UPDATE design_docs SET data = ?, version = ?, title = ?, system_id = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        JSON.stringify(doc), n, title(input.title) || cur.title, input.systemId === undefined ? cur.systemId : String(input.systemId).slice(0, 80), at, id, userId);
      q.run("INSERT INTO design_versions (doc_id, n, data, note, author, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, n, JSON.stringify(doc), String(input.note ?? "").slice(0, 200), input.author ?? "owner", at);
      q.run("DELETE FROM design_versions WHERE doc_id = ? AND n <= ?", id, n - VERSIONS_KEPT);
      // Proposals made against an older version can no longer be applied as they were reviewed.
      q.run("UPDATE design_proposals SET status = 'stale', decided_at = ? WHERE doc_id = ? AND status = 'pending' AND base_version < ?", at, id, n);
    });
    return designs.get(userId, id)!;
  },
  setBot(userId: string, id: string, botId: string | null) {
    return q.run("UPDATE design_docs SET bot_id = ? WHERE id = ? AND user_id = ?", botId, id, userId).changes > 0;
  },
  rename(userId: string, id: string, t: unknown) {
    const v = title(t);
    return !!v && q.run("UPDATE design_docs SET title = ? WHERE id = ? AND user_id = ?", v, id, userId).changes > 0;
  },
  remove(userId: string, id: string) {
    return q.run("DELETE FROM design_docs WHERE id = ? AND user_id = ?", id, userId).changes > 0;
  },
  versions(userId: string, id: string): VersionView[] {
    if (!designs.get(userId, id)) return [];
    return q.all<{ n: number; note: string; author: string; creation_id: string | null; created_at: number }>("SELECT n, note, author, creation_id, created_at FROM design_versions WHERE doc_id = ? ORDER BY n DESC", id)
      .map((v) => ({ n: v.n, note: v.note, author: v.author, creationId: v.creation_id, at: v.created_at }));
  },
  version(userId: string, id: string, n: number): DesignDocData | null {
    if (!designs.get(userId, id)) return null;
    const r = q.get<{ data: string }>("SELECT data FROM design_versions WHERE doc_id = ? AND n = ?", id, n);
    return r ? (JSON.parse(r.data) as DesignDocData) : null;
  },
  markCreation(id: string, n: number, creationId: string) {
    q.run("UPDATE design_versions SET creation_id = ? WHERE doc_id = ? AND n = ?", creationId, id, n);
  },
};

const pview = (r: { id: string; doc_id: string; base_version: number; page_id: string; ops: string; summary: string; author: string; author_bot: string | null; status: string; created_at: number }): ProposalView => ({
  id: r.id, docId: r.doc_id, baseVersion: r.base_version, pageId: r.page_id, ops: JSON.parse(r.ops) as DesignOp[], summary: r.summary,
  author: r.author, authorBot: r.author_bot, status: r.status as ProposalView["status"], at: r.created_at,
});

export const proposals = {
  add(userId: string, docId: string, p: { pageId: string; ops: DesignOp[]; summary: string; author: string; authorBot?: string | null }): ProposalView | null {
    const d = designs.get(userId, docId);
    if (!d) return null;
    const id = newId("dsp");
    q.run("INSERT INTO design_proposals (id, doc_id, base_version, page_id, ops, summary, author, author_bot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, docId, d.version, p.pageId, JSON.stringify(p.ops), p.summary.slice(0, 300), p.author.slice(0, 60), p.authorBot ?? null, now());
    return proposals.get(userId, id);
  },
  get(userId: string, id: string): ProposalView | null {
    const r = q.get<Parameters<typeof pview>[0]>("SELECT p.* FROM design_proposals p JOIN design_docs d ON d.id = p.doc_id WHERE p.id = ? AND d.user_id = ?", id, userId);
    return r ? pview(r) : null;
  },
  list(userId: string, docId: string): ProposalView[] {
    return q.all<Parameters<typeof pview>[0]>("SELECT p.* FROM design_proposals p JOIN design_docs d ON d.id = p.doc_id WHERE p.doc_id = ? AND d.user_id = ? ORDER BY p.created_at DESC LIMIT 50", docId, userId).map(pview);
  },
  decide(userId: string, id: string, status: "accepted" | "rejected") {
    return !!proposals.get(userId, id) && q.run("UPDATE design_proposals SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'", status, now(), id).changes > 0;
  },
};
