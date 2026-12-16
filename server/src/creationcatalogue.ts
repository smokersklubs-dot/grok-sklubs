import type { DatabaseSync } from "node:sqlite";
import { CREATION_GROUPS, type CreationGroup, type CreationKind, type CreationCatalogue, type CreationSummary } from "./missiontypes.js";

/**
 * Lightweight, account-scoped catalogue. The owner sees a page from chat immediately, without
 * inserting a creation, copying a snapshot or pinning its revision. Workspace access to a bot
 * never grants access to the bot owner's private pages. Invitations use their own access check.
 * Read only metadata here. Load full versions and covers for the requested window afterwards.
 */
const records = `
WITH visible AS (
  SELECT c.id, c.title, c.bot_id, c.mission_id, c.current_version_id, c.updated_at, c.created_at,
         c.kind, coalesce(c.status, CASE WHEN c.stage='ready' THEN 'review' ELSE 'draft' END) AS status,
         (SELECT r.id FROM creation_renders r WHERE r.creation_id=c.id ORDER BY r.n DESC LIMIT 1) AS last_render
  FROM creations c JOIN bots b ON c.bot_id=b.id
  WHERE b.user_id=? OR b.id IN (SELECT value FROM json_each(?))
),
mission_links AS MATERIALIZED (
  SELECT coalesce(l.current_token,w.ref) AS token, m.id AS mission_id, w.id AS link_id
  FROM work_links w JOIN missions m ON m.id=w.object_id
  LEFT JOIN page_workshop_links l ON l.old_digest=workshop_digest(w.ref)
  WHERE ?=1 AND w.kind='page' AND w.object_kind='mission' AND m.user_id=?
),
owned AS (
  SELECT p.token, p.title, p.bot_id, p.path, p.created_at, p.visibility,
         count(v.id) AS versions, coalesce(max(v.created_at),p.created_at) AS updated_at,
         (SELECT w.mission_id FROM mission_links w WHERE w.token=p.token ORDER BY w.link_id DESC LIMIT 1) AS mission_id
  FROM pages p JOIN bots b ON p.bot_id=b.id AND b.user_id=p.user_id
  LEFT JOIN page_versions v ON v.bot_id=p.bot_id AND v.path=p.path AND p.created_at<=v.created_at
    AND v.id NOT IN (SELECT version_id FROM creation_page_pins)
  WHERE ?=1 AND p.user_id=? AND b.hidden=0 AND p.path GLOB 'artifacts/*'
  GROUP BY p.token
),
pins AS (
  SELECT c.id, c.bot_id, r.path, r.page_version AS version FROM visible c JOIN creation_renders r ON r.id=c.last_render
  WHERE c.current_version_id IS NULL AND r.kind='page' AND r.page_token IS NOT NULL AND r.page_version IS NOT NULL
  UNION
  SELECT c.id, c.bot_id, json_extract(f.value,'$.path'), json_extract(f.value,'$.pageVersion') FROM visible c
  JOIN creation_versions v ON v.id=c.current_version_id AND v.creation_id=c.id
  JOIN json_each(CASE WHEN json_valid(v.files) THEN v.files ELSE '[]' END) f
  WHERE f.type='object' AND json_extract(f.value,'$.kind')='page'
        AND json_type(f.value,'$.pageToken')='text' AND json_extract(f.value,'$.pageVersion') IS NOT NULL
),
linked AS (
  SELECT pins.id, owned.token, owned.title FROM pins JOIN owned
  ON owned.bot_id=pins.bot_id AND owned.path=pins.path
  JOIN page_versions pv ON pv.id=pins.version AND pv.bot_id=owned.bot_id AND pv.path=owned.path AND owned.created_at<=pv.created_at
)
SELECT c.id AS id, c.title, c.bot_id, c.mission_id, c.updated_at AS updated_at, c.created_at, c.status,
       coalesce(c.kind, CASE WHEN r.kind IN ('image','video','page') THEN r.kind ELSE 'other' END) AS kind,
       NULL AS token, 0 AS versions, (SELECT group_concat(l.title) FROM linked l WHERE l.id=c.id) AS aliases
FROM visible c LEFT JOIN creation_renders r ON r.id=c.last_render
UNION ALL
SELECT 'artifact:'||p.token, p.title, p.bot_id, p.mission_id, p.updated_at, p.created_at,
       CASE WHEN p.visibility='link' THEN 'published' ELSE 'draft' END, 'artifact', p.token, p.versions, NULL
FROM owned p WHERE NOT EXISTS (SELECT 1 FROM linked l WHERE l.token=p.token)
ORDER BY updated_at DESC, id ASC`;

interface Item {
  id: string; title: string; bot_id: string; mission_id: string | null;
  updated_at: number; created_at: number; status: string; kind: string;
  token: string | null; versions: number; aliases: string | null;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function windowStart(period: string | undefined, now: number) {
  const days = period === "day" ? 1 : period === "week" ? 7 : period === "month" ? 31 : 0;
  return days ? now - days * 86_400_000 : -Infinity;
}

export function creationCatalogue(
  db: DatabaseSync, userId: string, readableSharedBots: string[], query: Record<string, string>,
  summarize: (id: string) => CreationSummary, now = Date.now(),
): CreationCatalogue {
  const expanded = query.catalogue === "1";
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(query.limit)) || 100));
  const offset = Number.isSafeInteger(Number(query.offset)) ? Math.max(0, Number(query.offset)) : 0;
  const needle = fold((query.q || "").trim());
  const since = windowStart(query.period, now);
  const groups = { all: 0, pages: 0, documents: 0, visuals: 0 };
  const group = Object.hasOwn(CREATION_GROUPS, query.group) ? CREATION_GROUPS[query.group as CreationGroup] : null;
  const stats = { total: 0, draft: 0, review: 0, published: 0, groups };
  const botIds = new Set<string>(), missionIds = new Set<string>();
  const window: Item[] = [];
  let matches = 0;
  // Filter before slicing. Only retain one window, even for thousands of results. Stable
  // ordering for simultaneous writes and identical timestamps comes from the SQL tie-breaker.
  const include = expanded ? 1 : 0;
  const cursor = db.prepare(records).iterate(userId, JSON.stringify(readableSharedBots), include, userId, include, userId);
  for (const raw of cursor) {
    const row = raw as unknown as Item;
    stats.total++;
    for (const [key, kinds] of Object.entries(CREATION_GROUPS)) {
      if (!kinds || kinds.includes(row.kind as CreationKind)) groups[key as CreationGroup]++;
    }
    botIds.add(row.bot_id);
    if (row.mission_id) missionIds.add(row.mission_id);
    if (row.status === "draft") stats.draft++;
    if (row.status === "review") stats.review++;
    if (row.status === "published" || row.status === "approved") stats.published++;
    if (query.missionId && (query.missionId === "none" ? !!row.mission_id : row.mission_id !== query.missionId)) continue;
    if (query.botId && row.bot_id !== query.botId) continue;
    if (query.kind && row.kind !== query.kind && !(query.kind === "artifact" && row.aliases != null)) continue;
    if (group && !group.includes(row.kind as CreationKind)) continue;
    if (query.status && row.status !== query.status) continue;
    if (row.updated_at < since) continue;
    if (needle && !fold(row.title).includes(needle) && !fold(row.aliases ?? "").includes(needle)) continue;
    if (matches++ >= offset && window.length < limit) window.push(row);
  }
  const creations = window.map((row): CreationSummary => row.token ? {
    id: row.id, workshopToken: row.token, botId: row.bot_id, missionId: row.mission_id,
    title: row.title, kind: "artifact", status: row.status === "published" ? "published" : "draft",
    createdAt: row.created_at, updatedAt: row.updated_at, currentVersionId: null,
    stage: "", versionCount: row.versions, rev: 0, cover: null,
  } : summarize(row.id));
  return { creations, offset, limit, matches, stats, botIds: [...botIds], missionIds: [...missionIds] };
}
