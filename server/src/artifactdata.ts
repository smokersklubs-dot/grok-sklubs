import type { Context, Hono } from "hono";
import { db, q } from "./db.js";
import { config } from "./config.js";
import { audit, bots, pages, randomToken, type BotRecord, type PageRecord, type UserRecord } from "./store.js";
import { jsonTooDeep, RateWindow, readBodyWithinLimit } from "./hardening.js";
import { fail } from "./routeinput.js";
import { tr } from "./i18n.js";
import { countExportSecretMatches } from "./shared-secrets.js";
import { pageVersions } from "./pagefiles.js";
import { publishPage, pathOf } from "./agent/pagetools.js";
import { parseReactProject, REACT_PROJECT_FILE, ReactArtifactError } from "./reactartifact-compiler.js";
import { saveReactArtifact } from "./reactartifacts.js";
import { artifactPreview } from "./artifacts/invited-view.js";
import {
  installArtifactData, grant, guestRole, canContribute, readValue, writeValue, SOURCE_BYTES,
  type ArtifactRole, type GuestRole, type Scope, collections, deleteRecord, exportRecords, getRecord, listRecords, NAME, putRecord, RECORD_ID,
} from "./artifacts/data-store.js";
import { notifyArtifactData, type ArtifactDataChange } from "./artifacts/live-sync.js";
import { refusalText } from "./apierrors.js";

interface Access { page: PageRecord; user: UserRecord; role: ArtifactRole; nonce?: string }
const writes = new RateWindow(120, 60_000);
const copies = new RateWindow(10, 60_000);
const missing = (): never => fail(404, "Artifact not found.");
const stale = (): never => fail(409, "This version has changed. Reload before saving.");

function access(c: Context): Access {
  c.header("Cache-Control", "private, no-store");
  const user = c.get("user") as UserRecord;
  const page = pages.byToken(c.req.param("token") ?? "", config.publicUrl);
  if (!page?.path.startsWith("artifacts/")) return missing();
  if (page.userId === user.id) return { user, page, role: "owner" };
  const entry = q.get<{ role: GuestRole; nonce: string }>(
    "SELECT role,nonce FROM artifact_grants WHERE page=? AND owner=? AND member=?",
    page.token, page.userId, user.id,
  );
  if (!entry || !guestRole(entry.role)) return missing();
  return { page, user, ...entry };
}

/** Authorize before parsing, then repeat access() after the await and before any mutation.
 * The app's session + same-origin guard apply. A signed preview is never a data credential. */
async function input(c: Context, limit = 16_384): Promise<Record<string, unknown>> {
  const { user } = access(c);
  if (writes.over(user.id)) return fail(429, "Too many changes. Wait a minute.");
  const text = await readBodyWithinLimit(c.req.raw, limit);
  if (text === null) return fail(413, "Request too large.");
  if (jsonTooDeep(text, 32)) return fail(400, "JSON is nested too deeply.");
  let data;
  try { data = JSON.parse(text); } catch { return fail(400, "Invalid JSON."); }
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail(400, "Expected an object.");
  return data;
}

function dataAccess(c: Context) {
  const a = access(c);
  const version = c.req.query("version");
  if (version !== undefined) {
    const current = pageVersions.list(a.page.botId, a.page.path)[0]?.id;
    if (!current || String(current) !== version) return stale();
  }
  return a;
}

function checkContent(value: unknown) {
  if (countExportSecretMatches(value)) fail(400, "Potential secret detected. Remove it before saving.");
}

const protectedFields = new Set([
  "prototype", "proto", "constructor", "password", "passwd", "pwd", "passcode", "secret",
  "clientsecret", "apikey", "accesskey", "secretkey", "token", "authtoken", "accesstoken",
  "refreshtoken", "sessiontoken", "authorization", "cookie", "privatekey", "bearertoken",
]);

function snapshot(page: PageRecord) {
  const version = pageVersions.list(page.botId, page.path)[0]?.id;
  if (!version) return missing();
  const saved = pageVersions.get(page.botId, page.path, version);
  if (!saved) return missing();
  const project = saved.files.find(f => f.file === REACT_PROJECT_FILE);
  const text = project?.content ?? saved.html;
  const editable = page.visibility === "private" && Buffer.byteLength(text) <= SOURCE_BYTES &&
    !saved.files.some(f => f.file === "studio.json") && /^artifacts\/artifact-[\w-]+\.html$/.test(page.path);
  return { version, saved, format: editable ? project ? "react" : "html" : null, text };
}

function members(page: PageRecord) {
  return q.all(`SELECT DISTINCT u.id,u.name,g.role FROM workspace_members a
    JOIN workspace_members b ON a.workspace_id=b.workspace_id JOIN users u ON u.id=b.user_id
    LEFT JOIN artifact_grants g ON g.member=u.id AND g.page=?
    WHERE a.user_id=? AND b.user_id<>a.user_id AND a.role IN ('owner','admin','member')
    ORDER BY u.name,u.id`, page.token, page.userId);
}

function collaboration(c: Context) {
  const { page, role, nonce, user } = access(c);
  const { version, text, format } = snapshot(page);
  const allowEdit = role === "owner" || role === "editor";
  const comments = q.all(`SELECT u.name,a.text,a.at FROM artifact_comments a JOIN users u ON u.id=a.author
    WHERE a.page=? ORDER BY a.id`, page.token);
  const proposals = allowEdit ? q.all(`SELECT p.id,u.name,p.text,p.version FROM artifact_proposals p
    JOIN users u ON u.id=p.author WHERE p.page=? AND (?=1 OR p.author=?) ORDER BY p.id DESC`,
    page.token, role === "owner" ? 1 : 0, user.id) : [];
  return c.json({
    title: page.title, role, version, comments, proposals, members: role === "owner" ? members(page) : [],
    preview: artifactPreview(page, version, nonce), format: allowEdit ? format : null,
    source: allowEdit && format ? text : null,
  });
}

function invited(c: Context) {
  c.header("Cache-Control", "private, no-store");
  const user = c.get("user") as UserRecord;
  const number = (key: string, fallback: number) => {
    const n = Number(c.req.query(key));
    return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
  };
  const offset = number("offset", 0);
  const limit = Math.max(1, Math.min(200, number("limit", 100)));
  const artifacts = q.all(`SELECT p.token,p.title,g.role,g.created_at AS createdAt
    FROM artifact_grants g JOIN pages p ON p.token=g.page AND p.user_id=g.owner
    WHERE g.member=? AND p.path LIKE 'artifacts/%' AND instr(lower(p.title),lower(?))>0
    ORDER BY g.created_at DESC,p.token LIMIT ? OFFSET ?`, user.id, c.req.query("q") ?? "", limit + 1, offset);
  return c.json({ artifacts: artifacts.slice(0, limit), hasMore: artifacts.length > limit });
}

function principal(a: Access, scope: Scope) {
  return scope === "personal" ? a.user.id : a.page.userId;
}

/** ART-13: runs a write transaction, then (only once it is committed) tells those who see the app that it changed. */
function committed(change: (done: (c: ArtifactDataChange) => void) => Response): Response {
  const changes: ArtifactDataChange[] = [];
  const res = q.tx(() => change(c => changes.push(c)));
  for (const c of changes) notifyArtifactData(c);
  return res;
}

/** JSON for storage: no protected field name, no unsafe number, no secret-looking text (same rules as values). */
function serialize(value: unknown): string {
  checkContent(value);
  try {
    return JSON.stringify(value, (key, v) => {
      if (protectedFields.has(key.replace(/[_ -]/g, "").toLowerCase()) ||
        (typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))))) throw new Error();
      return v;
    });
  } catch { return fail(400, "Invalid data or sensitive field."); }
}

async function changeValue(c: Context, scope: Scope) {
  const { value, revision } = await input(c, 96 * 1024);
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || value === undefined)
    return fail(400, "A value and revision are required.");
  checkContent(value);
  let payload: string;
  try {
    payload = JSON.stringify(value, (key, v) => {
      if (protectedFields.has(key.replace(/[_ -]/g, "").toLowerCase()) ||
        (typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))))) throw new Error();
      return v;
    });
  } catch { return fail(400, "Invalid data or sensitive field."); }
  return committed(done => {
    const a = dataAccess(c);
    if (scope === "shared" && !canContribute(a.role)) return fail(403, "Shared data is read-only.");
    const result = writeValue(db, a.page.token, principal(a, scope), scope, revision, payload);
    if (result === "quota") return fail(413, "Artifact data quota exceeded (64 KiB per value, 8 MiB per account).");
    if (result === "conflict") return stale();
    done({ token: a.page.token, principal: principal(a, scope), scope, revision: revision + 1 });
    return c.json({ value, revision: revision + 1 });
  });
}

async function changeRole(c: Context) {
  const { userId, role } = await input(c);
  return q.tx(() => {
    const a = access(c);
    if (a.role !== "owner") return missing();
    if (typeof userId !== "string" || (role !== null && !guestRole(role))) return fail(400, "Invalid member or role.");
    if (!grant(db, a.page.token, a.user.id, userId, role)) return fail(403, "Check workspace membership, role or the 50-person limit.");
    audit(a.user.id, "account", `Artifact access for ${userId}: ${role ?? "revoked"}`, a.page.botId);
    return c.json({ ok: true });
  });
}

async function comment(c: Context) {
  const { text } = await input(c);
  const { page, user, role } = access(c);
  if (role === "viewer") return fail(403, "Commenting is disabled.");
  if (typeof text !== "string" || !text.trim() || text.length > 2000) return fail(400, "Write 1 to 2000 characters.");
  checkContent(text);
  q.tx(() => {
    q.run("INSERT INTO artifact_comments(page,author,text,at) VALUES (?,?,?,?)", page.token, user.id, text.trim(), Date.now());
    q.run(`DELETE FROM artifact_comments WHERE page=? AND id NOT IN
      (SELECT id FROM artifact_comments WHERE page=? ORDER BY id DESC LIMIT 100)`, page.token, page.token);
  });
  return c.json({ ok: true });
}

async function duplicate(c: Context) {
  const { botId } = await input(c);
  const { page, user } = access(c);
  const bot = typeof botId === "string" && bots.owned(user.id, botId);
  if (!bot || bot.kind !== "agent" || bot.hidden) return missing();
  if (copies.over(user.id)) return fail(429, "Too many copies. Wait a minute.");
  const copy = copyIntoBot(bot, user, `${page.title} ${tr(user.locale, "(copy)")}`, snapshot(page).saved);
  return c.json({ token: copy.token, botId: copy.botId, title: copy.title });
}

/** The latest saved source of one of the account's apps (code and local assets only), for the public marketplace. */
export function pageSource(page: PageRecord) {
  if (!/^artifacts\/artifact-[\w-]+\.html$/.test(page.path)) return missing();
  return snapshot(page).saved;
}

/** One copy engine for « Copie privée » and the public marketplace: a new private app in `bot`, from source only. */
export function copyIntoBot(bot: BotRecord, user: UserRecord, title: string, saved: { html: string; files: { file: string; content: string }[] }) {
  const name = (saved.files.some(f => f.file === REACT_PROJECT_FILE) ? "artifact-react-" : "artifact-") + randomToken(12);
  const path = pathOf(bot.id, name, true);
  if (pages.forPath(bot.id, path, config.publicUrl)) return stale();
  // Only the already-served source and local assets. No state, comments, roles, links or history.
  const result = publishPage({ name, title, html: saved.html, files: saved.files, visibility: "private" }, { bot, user }, true);
  if (result.isError) return fail(413, result.content);
  return pages.forPath(bot.id, path, config.publicUrl) ?? missing();
}

function reactInput(text: string) {
  if (jsonTooDeep(text, 20)) return fail(400, "Invalid React project.");
  try { return parseReactProject(JSON.parse(text)); }
  catch { return fail(400, "Invalid React project."); }
}

async function propose(c: Context) {
  const { version, text } = await input(c, 1024 * 1024);
  const { page, user, role } = access(c);
  if (role !== "editor") return fail(403, "Only invited editors can propose changes.");
  const current = snapshot(page);
  if (!current.format || current.version !== version) return stale();
  if (typeof text !== "string" || !text.trim() || Buffer.byteLength(text) > SOURCE_BYTES || text === current.text)
    return fail(400, "Provide changed source up to 512 KiB.");
  checkContent(text);
  if (current.format === "react") reactInput(text);
  q.tx(() => {
    // IDs are immutable so consent to one draft cannot apply to a later replacement.
    q.run("DELETE FROM artifact_proposals WHERE page=? AND author=?", page.token, user.id);
    if (q.get("SELECT 1 FROM artifact_proposals WHERE page=? LIMIT 1 OFFSET 4", page.token))
      return fail(409, "The owner must review existing proposals first.");
    q.run("INSERT INTO artifact_proposals(page,author,version,text) VALUES (?,?,?,?)", page.token, user.id, version, text);
  });
  return c.json({ ok: true });
}

async function review(c: Context) {
  const { accept } = await input(c);
  const { page, user, role } = access(c);
  if (role !== "owner") return missing();
  const id = Number(c.req.param("key"));
  if (!Number.isSafeInteger(id) || typeof accept !== "boolean") return fail(400, "Invalid review.");
  const find = () => q.get<{ text: string; version: number }>(`SELECT p.text,p.version FROM artifact_proposals p
    JOIN artifact_grants g ON g.page=p.page AND g.member=p.author AND g.role='editor' WHERE p.page=? AND p.id=?`, page.token, id);
  const change = find() ?? missing();
  if (accept) {
    const bot = bots.owned(user.id, page.botId) ?? missing();
    const current = snapshot(page);
    if (!current.format || current.version !== change.version) return stale();
    const name = page.path.slice("artifacts/".length, -5);
    if (pathOf(bot.id, name, true) !== page.path) return stale();
    if (current.format === "react") {
      try {
        await saveReactArtifact({ name, expectedVersionId: change.version, project: reactInput(change.text) },
          { bot, user, signal: c.req.raw.signal, beforePublish: () => { if (!find()) stale(); } });
      } catch (e) {
        if (e instanceof ReactArtifactError) return c.json({ error: refusalText(c, e.message) }, e.status);
        throw e;
      }
    } else {
      const result = publishPage({ name, title: page.title, html: change.text, files: current.saved.files, visibility: "private" }, { bot, user }, true);
      if (result.isError) return fail(413, result.content);
    }
    const latest = pageVersions.list(bot.id, page.path)[0];
    if (latest) pageVersions.label(bot.id, page.path, latest.id, "accepted editor proposal", "owner");
  }
  q.run("DELETE FROM artifact_proposals WHERE page=? AND id=?", page.token, id);
  audit(user.id, "account", `Artifact proposal ${id} ${accept ? "accepted" : "declined"}`, page.botId);
  return c.json({ ok: true });
}

// ───────────── ART-10: structured records (artifacts/data-store.ts) ─────────────
const recordStatus = (status: "conflict" | "quota" | "missing"): never =>
  status === "quota" ? fail(413, "Artifact data quota exceeded (64 KiB per entry, 64 MiB per account, 50,000 entries per app).")
    : status === "missing" ? fail(404, "Entry not found.") : stale();

function recordKey(c: Context, scope: Scope, write: boolean, named?: string) {
  const a = dataAccess(c);
  if (write && scope === "shared" && !canContribute(a.role)) return fail(403, "Shared data is read-only.");
  const collection = named ?? c.req.param("collection") ?? "";
  if (!NAME.test(collection)) return fail(400, "Invalid collection name.");
  return { page: a.page.token, principal: principal(a, scope), scope, collection };
}
const recordId = (v: unknown) => (typeof v === "string" && RECORD_ID.test(v) ? v : fail(400, "Invalid entry id."));
const revisionOf = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : fail(400, "A revision is required."));
const newRecordId = () => randomToken().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16) || String(Date.now());

function listRecordsRoute(c: Context, scope: Scope) {
  const k = recordKey(c, scope, false);
  const query = c.req.query();
  const where: Record<string, string | number | boolean> = {};
  for (const [key, v] of Object.entries(query)) if (key.startsWith("where.")) where[key.slice(6)] = v === "true" ? true : v === "false" ? false : /^-?\d{1,15}(\.\d+)?$/.test(v) ? Number(v) : v;
  c.header("Cache-Control", "private, no-store");
  return c.json(listRecords(db, k, { q: query.q, where, order: query.order === "created" ? "created" : "updated", desc: query.dir !== "asc", limit: Number(query.limit) || 100, offset: Number(query.offset) || 0 }));
}

async function writeRecordRoute(c: Context, scope: Scope, mode: "create" | "update") {
  const b = await input(c, 96 * 1024);
  const payload = serialize(b.value === undefined ? fail(400, "A value is required.") : b.value);
  return committed(done => {
    const k = recordKey(c, scope, true);
    const id = mode === "create" ? (b.id === undefined ? newRecordId() : recordId(b.id)) : recordId(c.req.param("id"));
    const r = putRecord(db, k, id, mode === "create" ? 0 : revisionOf(b.revision), payload);
    if (r.status !== "ok") return recordStatus(r.status);
    done({ token: k.page, principal: k.principal, scope, collections: [k.collection], revision: r.revision });
    return c.json({ id, revision: r.revision, value: b.value }, mode === "create" ? 201 : 200);
  });
}

/** Several changes at once: all of them or none (one SQLite transaction). */
async function batchRoute(c: Context, scope: Scope) {
  const b = await input(c, 1024 * 1024);
  const ops = Array.isArray(b.ops) ? b.ops : fail(400, "Expected ops.");
  if (!ops.length || ops.length > 50) return fail(400, "Send 1 to 50 changes.");
  const prepared = ops.map((o: any) => {
    if (!o || typeof o !== "object") return fail(400, "Invalid change.");
    if (!["create", "update", "delete"].includes(o.op)) return fail(400, "Invalid change.");
    return { op: o.op as "create" | "update" | "delete", collection: String(o.collection ?? ""), id: o.id, revision: o.revision, payload: o.op === "delete" ? "" : serialize(o.value) };
  });
  return committed(done => {
    const results: { id: string; revision: number | null }[] = [];
    let key: ReturnType<typeof recordKey> | undefined;
    for (const o of prepared) {
      const k = key = recordKey(c, scope, true, o.collection);
      if (o.op === "delete") {
        const r = deleteRecord(db, k, recordId(o.id), revisionOf(o.revision));
        if (r !== "ok") return recordStatus(r);
        results.push({ id: o.id, revision: null });
        continue;
      }
      const id = o.op === "create" ? (o.id === undefined ? newRecordId() : recordId(o.id)) : recordId(o.id);
      const r = putRecord(db, k, id, o.op === "create" ? 0 : revisionOf(o.revision), o.payload);
      if (r.status !== "ok") return recordStatus(r.status);
      results.push({ id, revision: r.revision });
    }
    if (key) done({ token: key.page, principal: key.principal, scope, collections: prepared.map(o => o.collection) });
    return c.json({ results });
  });
}

/** Restores a JSON backup (GET …/_export): adds the entries that do not exist yet, all or nothing. */
async function importRoute(c: Context, scope: Scope) {
  const b = await input(c, 4 * 1024 * 1024);
  const data = b.collections && typeof b.collections === "object" && !Array.isArray(b.collections) ? b.collections as Record<string, unknown> : fail(400, "Expected collections.");
  const entries: { collection: string; id: string; payload: string }[] = [];
  for (const [name, list] of Object.entries(data)) {
    if (!NAME.test(name) || !Array.isArray(list)) return fail(400, "Invalid collection name.");
    for (const e of list) entries.push({ collection: name, id: recordId((e as any)?.id), payload: serialize((e as any)?.value) });
  }
  if (entries.length > 5000) return fail(413, "Import at most 5,000 entries at once.");
  return committed(done => {
    let added = 0, skipped = 0;
    const touched = new Set<string>();
    let key: ReturnType<typeof recordKey> | undefined;
    for (const e of entries) {
      const k = recordKey(c, scope, true, e.collection);
      if (getRecord(db, k, e.id)) { skipped++; continue; }
      const r = putRecord(db, k, e.id, 0, e.payload);
      if (r.status !== "ok") return recordStatus(r.status);
      added++; key = k; touched.add(e.collection);
    }
    if (key) done({ token: key.page, principal: key.principal, scope, collections: touched });
    return c.json({ added, skipped });
  });
}

export function registerArtifactData(api: Hono<any>) {
  q.tx(() => installArtifactData(db));
  api.get("/artifact-invitations", invited);
  api.get("/pages/:token/collaboration", collaboration);
  api.post("/pages/:token/collaboration", changeRole);
  api.post("/pages/:token/comments", comment);
  api.post("/pages/:token/duplicate", duplicate);
  api.post("/pages/:token/proposals", propose);
  api.post("/pages/:token/proposals/:key", review);
  for (const scope of ["personal", "shared"] as const) {
    api.get(`/pages/:token/data/${scope}`, c => {
      const a = dataAccess(c);
      return c.json(readValue(db, a.page.token, principal(a, scope), scope));
    });
    api.put(`/pages/:token/data/${scope}`, c => changeValue(c, scope));
    // ART-10: structured records. `_` paths cannot clash with a collection (names start with a letter).
    const root = `/pages/:token/records/${scope}`;
    api.get(root, c => { const a = dataAccess(c); c.header("Cache-Control", "private, no-store"); return c.json({ collections: collections(db, a.page.token, principal(a, scope), scope) }); });
    api.get(`${root}/_export`, c => {
      const a = dataAccess(c);
      c.header("Cache-Control", "private, no-store");
      return c.json({ format: "sklubot-records-1", scope, exportedAt: new Date().toISOString(), collections: exportRecords(db, a.page.token, principal(a, scope), scope) });
    });
    api.post(`${root}/_import`, c => importRoute(c, scope));
    api.post(`${root}/_batch`, c => batchRoute(c, scope));
    api.get(`${root}/:collection`, c => listRecordsRoute(c, scope));
    api.get(`${root}/:collection/:id`, c => {
      const k = recordKey(c, scope, false);
      const r = getRecord(db, k, recordId(c.req.param("id")));
      c.header("Cache-Control", "private, no-store");
      return r ? c.json(r) : fail(404, "Entry not found.");
    });
    api.post(`${root}/:collection`, c => writeRecordRoute(c, scope, "create"));
    api.put(`${root}/:collection/:id`, c => writeRecordRoute(c, scope, "update"));
    api.delete(`${root}/:collection/:id`, c => committed(done => {
      const k = recordKey(c, scope, true);
      const r = deleteRecord(db, k, recordId(c.req.param("id")), revisionOf(Number(c.req.query("revision"))));
      if (r !== "ok") return recordStatus(r);
      done({ token: k.page, principal: k.principal, scope, collections: [k.collection] });
      return c.json({ ok: true });
    }));
  }
}
