/**
 * Refonte, lot D — the Connaissances destination (docs/experience/MISE-EN-OEUVRE.md « Lot D »): the sources the team can
 * consult, as distinct from what it produced (Créations). Read from the existing stores, nothing copied:
 *  - each agent's memory (store.ts memories, docs/MEMOIRE.md), with where a note came from (provenance below);
 *  - archives imported from other assistants (portablearchives.ts, docs/IMPORT-CHATGPT-DOT.md);
 *  - each agent's library of files (computer.ts) and the team folder (~/team on the team's Linux computers);
 *  - document bases, an agent's or a project's « collection » (agent/memoryplaces.ts doc_base);
 *  - team notes of a workspace or a project (teammemory.ts);
 *  - and which agent reads what (always, only when asked, family switched off, not at all).
 *
 *   GET /api/knowledge                       { sources }
 *   GET /api/knowledge/sources/:id?q=&offset=&path=   { source, items, total, offset, limit } (404: not this account's)
 *   GET /api/knowledge/search?q=             { hits } — memory (server ranking), team notes, archives, files, documents
 *
 * Provenance of a note: a note said in a conversation keeps the user's words (`quote`); the message holding those words,
 * written before the note, is looked up in the agent's conversations and given as a `message:<bot>:<generation>:<seq>`
 * reference the resolver opens (GET /api/resolve). When no message holds them (older notes, summarised conversations), the
 * page says the origin is not kept — never a guess. Only the account's own agents and spaces: a member sees their own.
 */
import type { Context, Hono } from "hono";
import { listFiles, listTeamFiles, teamEnabledFor, teamFolderState } from "./computer.js";
import { creationAccess, creationRow, getCreationVersionRow, missionAccess, missionRow, originTarget } from "./missionroutes.js";
import { q } from "./db.js";
import { searchFiles } from "./globalsearch.js";
import { tr } from "./i18n.js";
import type { KnowledgeHit, KnowledgeItem, KnowledgeSource, KnowledgeSourcePage, Provenance } from "./knowledgetypes.js";
import { listDocs } from "./agent/memoryplaces.js";
import { listPortableArchives, searchPortableArchives } from "./portablearchives.js";
import { searchBotNotes } from "./memorysearchroutes.js";
import type { Memory } from "./shared.js";
import { approvals, bots, rows, sections, type BotRecord, type UserRecord } from "./store.js";
import type { ResolvedRef } from "./missiontypes.js";
import { workPathOf } from "./clientshared/workpaths.js";
import { spacesOf, teamNotes, type Scope } from "./teammemory.js";
import { workspaces } from "./workspaces.js";

type Env = { Variables: { user: UserRecord } };
export const PAGE = 50;
const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const safe = <T>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
const agentsOf = (userId: string) => bots.list(userId).filter((b) => b.kind === "agent" && !b.hidden);
const off = (b: BotRecord, family: string) => ((b.disabledTools ?? []) as string[]).includes(family);
const ok = (id: string): KnowledgeSource["capability"] => ({ id: `app:${id}`, state: "available", reason: "ready", action: null });

/** The message a note was said in, found by the user's own words (its quote) in the agent's conversations, before the note. */
export function provenanceOf(note: Pick<Memory, "botId" | "source" | "quote" | "createdAt">): Provenance {
  const quote = (note.quote ?? "").trim();
  if (note.source === "import") return { kind: "import", ref: null, at: null, quote };
  // FIN03: a repeated quote or an assistant echo is not evidence of the original user message.
  // Search only the exact quote, in earlier user messages of this bot, and decline ambiguous matches.
  if (quote.length >= 8) {
    const matches = q.all<{ generation: number; seq: number; created_at: number }>(
      "SELECT generation, seq, created_at FROM rows WHERE bot_id = ? AND kind = 'message' AND created_at <= ? AND json_extract(body, '$.role') = 'user' AND COALESCE(json_extract(body, '$.deleted'), 0) = 0 AND instr(json_extract(body, '$.text'), ?) > 0 ORDER BY created_at DESC LIMIT 2",
      note.botId, note.createdAt, quote);
    if (matches.length === 1) {
      const row = matches[0]!;
      return { kind: "message", ref: `message:${note.botId}:${row.generation}:${row.seq}`, at: row.created_at, quote };
    }
  }
  return { kind: note.source === "learned" ? "learned" : "unknown", ref: null, at: null, quote };
}

/** Every source of the account, with who reads it. */
export async function sourcesOf(user: Pick<UserRecord, "id" | "name">): Promise<KnowledgeSource[]> {
  const agents = agentsOf(user.id);
  const out: KnowledgeSource[] = [];
  const reader = (b: BotRecord, reads: KnowledgeSource["readers"][number]["reads"]) => ({ botId: b.id, name: b.name, reads });
  for (const b of agents) {
    const n = q.get<{ n: number; at: number | null }>("SELECT COUNT(*) AS n, MAX(created_at) AS at FROM memories WHERE bot_id = ? AND status != 'archived'", b.id)!;
    out.push({ id: `memory-${b.id}`, kind: "memory", name: b.name, botId: b.id, count: n.n, updatedAt: n.at, capability: ok("memory"), readers: [reader(b, off(b, "memory") ? "off" : "always")] });
    const a = safe(() => listPortableArchives(user.id, b.id, 0), null);
    if (a && a.total) out.push({ id: `archives-${b.id}`, kind: "archives", name: b.name, botId: b.id, count: a.total, updatedAt: null, capability: ok("archives"), readers: [reader(b, off(b, "memory") ? "off" : "onRequest")] });
    const docs = safe(() => listDocs(user.id, { kind: "bot", id: b.id }), []);
    if (docs.length) out.push({ id: `docs-bot-${b.id}`, kind: "docs", name: b.name, botId: b.id, count: docs.length, updatedAt: docs[0]?.createdAt ?? null, capability: ok("docs"), readers: [reader(b, off(b, "memory") ? "off" : "always")] });
    out.push({ id: `files-${b.id}`, kind: "files", name: b.name, botId: b.id, count: safe(() => listFiles(b.id, "").length, null), updatedAt: null, capability: ok("files"), readers: [reader(b, off(b, "files") ? "off" : "always")] });
  }
  for (const s of safe(() => sections.list(user.id), [])) {
    const members = agents.filter((b) => b.sectionId === s.id);
    const docs = safe(() => listDocs(user.id, { kind: "section", id: s.id }), []);
    if (docs.length) out.push({ id: `docs-section-${s.id}`, kind: "docs", name: s.name, botId: null, count: docs.length, updatedAt: docs[0]?.createdAt ?? null, capability: ok("docs"), readers: members.map((b) => reader(b, off(b, "memory") ? "off" : "always")) });
    const notes = safe(() => teamNotes.list(user.id, { kind: "section", id: s.id }), []);
    if (notes.length) out.push({ id: `team-section-${s.id}`, kind: "team", name: s.name, botId: null, count: notes.length, updatedAt: notes[0]?.createdAt ?? null, capability: ok("team"), readers: members.map((b) => reader(b, "always")) });
  }
  for (const w of safe(() => workspaces.listFor(user.id), [])) {
    const notes = safe(() => teamNotes.list(user.id, { kind: "workspace", id: w.id }), null);
    if (notes === null) continue;
    const scope: Scope = { kind: "workspace", id: w.id };
    out.push({ id: `team-workspace-${w.id}`, kind: "team", name: w.name, botId: null, count: notes.length, updatedAt: notes[0]?.createdAt ?? null, capability: ok("team"),
      readers: agents.map((b) => reader(b, spacesOf(b).some((x) => x.kind === scope.kind && x.id === scope.id) ? "always" : "no")) });
  }
  const team = await teamFolderState(user.id).catch(() => null);
  out.push({
    id: "team-folder", kind: "teamFolder", name: "~/team", botId: null, count: null, updatedAt: team?.since ?? null,
    capability: !team ? { id: "app:teamFolder", state: "temporarily_unavailable", reason: "loadFailed", action: { kind: "retry" } }
      : !team.available ? { id: "app:teamFolder", state: "not_supported", reason: "computerNone", action: null }
      : !team.enabled ? { id: "app:teamFolder", state: "needs_setup", reason: "ready", action: { kind: "settings", section: "computer" } }
      : ok("teamFolder"),
    readers: agents.map((b) => reader(b, team?.enabled && safe(() => teamEnabledFor(b), false) ? (off(b, "computer") ? "off" : "always") : "no")),
  });
  return out;
}

const noteItem = (m: Memory, withOrigin: boolean): KnowledgeItem => ({ id: m.id, title: "", text: m.text, at: m.createdAt, tag: m.source, ...(withOrigin ? { provenance: provenanceOf(m) } : {}) });

/** One source's page. Throws a 404 note when the source is not this account's. */
export async function sourcePage(user: Pick<UserRecord, "id" | "name">, id: string, o: { q?: string; offset?: number; path?: string }): Promise<KnowledgeSourcePage | null> {
  const source = (await sourcesOf(user)).find((s) => s.id === id);
  if (!source) return null;
  const offset = typeof o.offset === "number" && Number.isSafeInteger(o.offset) && o.offset >= 0 ? o.offset : 0, query = (o.q ?? "").trim().slice(0, 300);
  const page = (items: KnowledgeItem[], total = items.length): KnowledgeSourcePage => ({ source, items, total, offset, limit: PAGE });
  if (source.kind === "memory" && source.botId) {
    const { list } = searchBotNotes(source.botId, { q: query, status: "active,contested" });
    return page(list.slice(offset, offset + PAGE).map((m) => noteItem(m, true)), list.length);
  }
  if (source.kind === "archives" && source.botId) {
    if (query) {
      const r = safe(() => searchPortableArchives(user.id, source.botId!, query, 0) as unknown as { hits: { source: { archiveId: string; title: string }; nodeId: string; excerpt: string; createdAt: string | number | null }[] }, { hits: [] });
      return page(r.hits.map((h) => ({ id: `${h.source.archiveId}:${h.nodeId}`, title: h.source.title, text: h.excerpt, at: typeof h.createdAt === "number" ? h.createdAt : null, tag: "hit" })));
    }
    const l = listPortableArchives(user.id, source.botId, offset);
    return { ...page(l.records.map((r) => ({ id: r.id, title: r.title, text: `${r.messages}`, at: typeof r.createdAt === "number" ? r.createdAt : null, tag: r.provider })), l.total), limit: l.limit };
  }
  if (source.kind === "files" || source.kind === "teamFolder") {
    const rel = (o.path ?? "").replace(/^\/+/, "").slice(0, 500);
    const entries = source.kind === "files" ? safe(() => listFiles(source.botId!, rel), []) : source.capability.state === "available" ? safe(() => listTeamFiles(user.id, rel), []) : [];
    const shown = entries.filter((e) => !query || fold(e.name).includes(fold(query)));
    return page(shown.slice(offset, offset + PAGE).map((e) => ({ id: `${rel}/${e.name}`, title: e.name, text: "", at: e.modifiedAt, tag: e.dir ? "dir" : "file", path: rel ? `${rel}/${e.name}` : e.name, bytes: e.size })), shown.length);
  }
  if (source.kind === "docs") {
    const [, kind, ...rest] = source.id.split("-");
    const docs = safe(() => listDocs(user.id, { kind: kind === "section" ? "section" : "bot", id: rest.join("-") }), []).filter((d) => !query || fold(d.name).includes(fold(query)));
    return page(docs.slice(offset, offset + PAGE).map((d) => ({ id: d.id, title: d.name, text: "", at: d.createdAt, tag: "doc", bytes: d.chars })), docs.length);
  }
  if (source.kind === "team") {
    const [, kind, ...rest] = source.id.split("-");
    const notes = safe(() => teamNotes.list(user.id, { kind: kind === "section" ? "section" : "workspace", id: rest.join("-") }), []).filter((n) => !query || fold(n.text).includes(fold(query)));
    return page(notes.slice(offset, offset + PAGE).map((n) => ({ id: n.id, title: n.authorName, text: n.text, at: n.createdAt, tag: n.status })), notes.length);
  }
  return page([]);
}

/** One search across the sources (each with its own existing search), best first per source, a few hits each. */
export async function searchKnowledge(user: Pick<UserRecord, "id" | "name">, query: string): Promise<KnowledgeHit[]> {
  const needle = query.trim().slice(0, 300);
  if (needle.length < 2) return [];
  const sources = await sourcesOf(user);
  const fileSources = new Map(sources.filter((s) => s.kind === "files").map((s) => [s.botId, s]));
  const hits: KnowledgeHit[] = [];
  for (const s of sources) {
    if (s.kind === "memory" && s.botId) {
      for (const m of searchBotNotes(s.botId, { q: needle, status: "active,contested" }).list.slice(0, 5)) hits.push({ sourceId: s.id, kind: "memory", sourceName: s.name, title: "", excerpt: m.text, at: m.createdAt, provenance: provenanceOf(m) });
    } else if (s.kind === "archives" && s.botId) {
      const r = safe(() => searchPortableArchives(user.id, s.botId!, needle, 0) as unknown as { hits: { source: { title: string }; excerpt: string; createdAt: string | number | null }[] }, { hits: [] });
      for (const h of r.hits.slice(0, 5)) hits.push({ sourceId: s.id, kind: "archives", sourceName: s.name, title: h.source.title, excerpt: h.excerpt, at: typeof h.createdAt === "number" ? h.createdAt : null });
    } else if (s.kind === "team") {
      const page = await sourcePage(user, s.id, { q: needle });
      for (const i of page?.items.slice(0, 5) ?? []) hits.push({ sourceId: s.id, kind: "team", sourceName: s.name, title: i.title, excerpt: i.text, at: i.at });
    } else if (s.kind === "docs") {
      const page = await sourcePage(user, s.id, { q: needle });
      for (const i of page?.items.slice(0, 5) ?? []) hits.push({ sourceId: s.id, kind: "docs", sourceName: s.name, title: i.title, excerpt: "", at: i.at });
    }
  }
  for (const f of safe(() => searchFiles(user.id, needle), [])) {
    const source = fileSources.get(f.botId);
    if (source) hits.push({ sourceId: source.id, kind: "files", sourceName: source.name, title: f.path.split("/").pop() ?? f.path, excerpt: f.path, at: f.modifiedAt, path: f.path });
  }
  return hits;
}

/** Resolve only existing owner-scoped message and decision rows. Other work kinds await the canonical engine bridge. */
export function resolveKnowledgeRef(userId: string, ref: string): ResolvedRef | null {
  // Missions et Créations (missionroutes.ts, MISSIONS-CREATIONS.md §4): the same access rules as their routes.
  const missionRef = /^mission:([A-Za-z0-9_-]{1,80})$/.exec(ref);
  if (missionRef) {
    const m = missionRow(missionRef[1]!);
    if (!m || !missionAccess(userId, m).read) return null;
    return { ref, kind: "mission", path: "/missions/" + m.id, conversation: m.origin_kind === "conversation" ? originTarget(m) : null, missionId: m.id, creationId: null, versionId: null };
  }
  const creationRef = /^creation:([A-Za-z0-9_-]{1,80})$/.exec(ref);
  if (creationRef) {
    const cr = creationRow(creationRef[1]!);
    if (!cr || !creationAccess(userId, cr).read) return null;
    return { ref, kind: "creation", path: "/creations/" + cr.id, conversation: null, missionId: cr.mission_id, creationId: cr.id, versionId: cr.current_version_id };
  }
  const versionRef = /^version:([A-Za-z0-9_-]{1,80})$/.exec(ref);
  if (versionRef) {
    const v = getCreationVersionRow(versionRef[1]!);
    if (!v) return null;
    const cr = creationRow(v.creation_id);
    if (!cr || !creationAccess(userId, cr).read) return null;
    return { ref, kind: "version", path: `/creations/${cr.id}/versions/${v.id}`, conversation: null, missionId: cr.mission_id, creationId: cr.id, versionId: v.id };
  }
  const m = /^message:([A-Za-z0-9_-]{1,80}):(\d{1,9}):(\d{1,9})$/.exec(ref);
  const d = /^decision:([A-Za-z0-9_-]{1,80})$/.exec(ref);
  if (!m && !d) return null;
  const decision = d ? approvals.byId(d[1]!) : null;
  if (d && (!decision || decision.userId !== userId)) return null;
  const botId = m ? m[1]! : decision!.botId;
  const generation = m ? Number(m[2]) : decision!.generation;
  const seq = m ? Number(m[3]) : decision!.seq;
  const bot = bots.owned(userId, botId);
  if (!bot || bot.hidden || generation < 1 || generation > bot.generation || seq < 1) return null;
  const row = rows.get(botId, generation, seq);
  if (!row || (m && (row.body.kind !== "message" || row.body.deleted))) return null;
  const conversation = { botId, generation, seq, thread: row.thread ?? 0 };
  return {
    ref, kind: m ? "message" : "decision",
    path: decision ? workPathOf({ kind: "decision", approvalId: decision.id }) : workPathOf({ kind: "conversation", botId, generation, seq }),
    conversation, missionId: null, creationId: null, versionId: null,
    ...(decision ? { decision: { approvalId: decision.id, status: decision.status } } : {}),
  };
}

export function registerKnowledgeRoutes(api: Hono<Env>): void {
  const user = (c: Context<Env>) => c.get("user");
  api.get("/resolve", (c) => {
    c.header("Cache-Control", "no-store");
    const result = resolveKnowledgeRef(user(c).id, c.req.query("ref") ?? "");
    return result ? c.json(result) : c.json({ error: tr(user(c).locale, "That source does not exist.") }, 404);
  });
  api.get("/knowledge", async (c) => { c.header("Cache-Control", "no-store"); return c.json({ sources: await sourcesOf(user(c)) }); });
  api.get("/knowledge/search", async (c) => { c.header("Cache-Control", "no-store"); return c.json({ hits: await searchKnowledge(user(c), String(c.req.query("q") ?? "")) }); });
  api.get("/knowledge/sources/:sourceId", async (c) => {
    c.header("Cache-Control", "no-store");
    const p = await sourcePage(user(c), c.req.param("sourceId"), { q: c.req.query("q") ?? "", offset: Number(c.req.query("offset") ?? 0) || 0, path: c.req.query("path") ?? "" });
    return p ? c.json(p) : c.json({ error: tr(user(c).locale, "That source does not exist.") }, 404);
  });
}

