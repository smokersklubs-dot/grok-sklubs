import { randomBytes } from "node:crypto";
import { copyIntoBot, pageSource } from "./artifactdata.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { RateWindow } from "./hardening.js";
import { isOperator } from "./hosted.js";
import { findSecrets } from "./shared-secrets.js";
import { skillMeta } from "./skillhealth.js";
import { scanSkill, scanText } from "./skillscan.js";
import type { ScanFinding } from "./skillscantypes.js";
import { audit, bots, pages, redactSecrets, skills, type BotRecord, type UserRecord } from "./store.js";
import type { CommunityDetail, CommunityItem, CommunityKind } from "./clientshared/community.js";

/**
 * « Communauté » — the public marketplace of one Sklubot server. An account publishes one of its own skills or apps,
 * on purpose (explicit consent), and every other signed-in account of the same server can read it and install a
 * private copy into one of its bots. Moderation: reports (hidden after 3 different accounts) and the server operator
 * (hosted.ts isOperator) who can hide, restore or delete. `COMMUNITY=off` turns the whole thing off (every route 404).
 *
 * What is stored is a frozen snapshot of text or code only: for a skill its name, "when", steps and short fields; for an
 * app the served source and its local files. Never its data (records, values), comments, roles, memory or history; later
 * edits of the source never reach it (publishing again makes a new version). The same security gate runs when
 * publishing and when installing: the skill check (skillscan.ts) must find no danger and no embedded secret, and no
 * known key shape (shared-secrets.ts) nor any value of the author's vault (store.ts redactSecrets) may appear.
 * Nothing here is read by an agent tool, put in memory, search indexes, Deep Scanner or the collective memory, and other
 * accounts never see an author's email, account id or source id.
 */
q.run(`CREATE TABLE IF NOT EXISTS community_items (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('skill','app')), title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '',
  author_label TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL, source_ref TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'listed' CHECK (status IN ('listed','hidden')), hidden_reason TEXT NOT NULL DEFAULT '',
  installs INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
q.run("CREATE UNIQUE INDEX IF NOT EXISTS community_items_source ON community_items (user_id, source_ref)");
q.run(`CREATE TABLE IF NOT EXISTS community_reports (
  item_id TEXT NOT NULL REFERENCES community_items(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (item_id, user_id))`);

export const MAX_PER_ACCOUNT = 20;
export const REPORTS_TO_HIDE = 3;
const MAX_PAYLOAD = 2 * 1024 * 1024;
const publishes = new RateWindow(10, 3_600_000);
const installsRate = new RateWindow(30, 3_600_000);
const reportsRate = new RateWindow(20, 3_600_000);

export class CommunityError extends Error { constructor(public status: 400 | 404 | 413 | 429, message: string) { super(message); } }
const notFound = (): never => { throw new CommunityError(404, "This item is not in the community."); };
export const communityEnabled = () => (process.env.COMMUNITY ?? "").toLowerCase() !== "off";

interface Row {
  id: string; user_id: string; kind: CommunityKind; title: string; summary: string; author_label: string; payload: string;
  source_ref: string; version: number; status: "listed" | "hidden"; hidden_reason: string; installs: number; created_at: number; updated_at: number;
}
interface SkillPayload { name: string; description: string; body: string; extras: Record<string, string> }
interface AppPayload { html: string; files: { file: string; content: string }[] }

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const payloadOf = (r: Row): SkillPayload | AppPayload => JSON.parse(r.payload);
/** Text files only are scanned (pictures and fonts carry no instructions); binary-looking content is skipped. */
const textsOf = (kind: CommunityKind, p: SkillPayload | AppPayload): string[] => kind === "skill"
  ? [(p as SkillPayload).name, (p as SkillPayload).description, (p as SkillPayload).body, ...Object.values((p as SkillPayload).extras ?? {})]
  : [(p as AppPayload).html, ...(p as AppPayload).files.filter((f) => /\.(html?|js|mjs|jsx|tsx?|css|json|md|txt|svg)$/i.test(f.file)).map((f) => f.content)];

function findingsOf(kind: CommunityKind, p: SkillPayload | AppPayload): ScanFinding[] {
  if (kind === "skill") { const s = p as SkillPayload; return scanSkill({ name: s.name, description: s.description, body: s.body, ...s.extras }).findings; }
  return textsOf(kind, p).flatMap((t) => scanText(t));
}

/** Refuses, with no « accept anyway »: a danger, an embedded secret, a known key shape, or a value of `userId`'s vault. */
function gate(kind: CommunityKind, p: SkillPayload | AppPayload, userId: string) {
  const f = findingsOf(kind, p);
  if (f.some((x) => x.severity === "danger")) throw new CommunityError(400, "The security check found a danger: this cannot be shared.");
  const texts = textsOf(kind, p);
  if (f.some((x) => x.code === "embedded-secret") || texts.some((t) => findSecrets(t).length > 0) || texts.some((t) => redactSecrets(userId, t) !== t))
    throw new CommunityError(400, "This contains a key, a password or a secret: remove it before sharing.");
}

function visible(user: UserRecord, r: Row | undefined): Row {
  if (!r || !communityEnabled()) return notFound();
  if (r.status === "listed" || r.user_id === user.id || isOperator(user.id)) return r;
  return notFound();
}

function toItem(user: UserRecord, r: Row, moderator: boolean): CommunityItem {
  const mine = r.user_id === user.id;
  const reported = !!q.get("SELECT 1 FROM community_reports WHERE item_id = ? AND user_id = ?", r.id, user.id);
  return {
    id: r.id, kind: r.kind, title: r.title, summary: r.summary, author: r.author_label, version: r.version, installs: r.installs,
    updatedAt: r.updated_at, mine, reported, status: r.status,
    hiddenReason: mine || moderator ? r.hidden_reason : "",
    reports: moderator ? q.get<{ n: number }>("SELECT COUNT(*) AS n FROM community_reports WHERE item_id = ?", r.id)?.n ?? 0 : 0,
  };
}

export const community = {
  list(user: UserRecord, kind?: string, search?: string): { items: CommunityItem[]; moderator: boolean; max: number } {
    if (!communityEnabled()) return notFound();
    const moderator = isOperator(user.id);
    const rows = q.all<Row>(`SELECT * FROM community_items WHERE (status = 'listed' OR user_id = ? OR ?) ORDER BY updated_at DESC LIMIT 500`, user.id, moderator ? 1 : 0);
    const words = clip(search, 80).toLowerCase().split(" ").filter(Boolean);
    const items = rows
      .filter((r) => (kind === "skill" || kind === "app" ? r.kind === kind : true))
      .filter((r) => words.every((w) => `${r.title} ${r.summary} ${r.author_label}`.toLowerCase().includes(w)))
      .map((r) => toItem(user, r, moderator));
    return { items, moderator, max: MAX_PER_ACCOUNT };
  },

  /** Everything that would be installed, with the security check, to read before installing. */
  detail(user: UserRecord, id: string): CommunityDetail {
    const r = visible(user, q.get<Row>("SELECT * FROM community_items WHERE id = ?", id));
    const p = payloadOf(r);
    const item = toItem(user, r, isOperator(user.id));
    return r.kind === "skill"
      ? { item, skill: { name: (p as SkillPayload).name, description: (p as SkillPayload).description, body: (p as SkillPayload).body }, findings: findingsOf(r.kind, p) }
      : { item, app: { html: (p as AppPayload).html, files: (p as AppPayload).files.map((f) => f.file) }, findings: findingsOf(r.kind, p) };
  },

  publish(user: UserRecord, b: Record<string, unknown>): CommunityItem {
    if (!communityEnabled()) return notFound();
    if (b.consent !== true) throw new CommunityError(400, "Confirm that you want to share this with every account of this server.");
    const title = clip(b.title, 80);
    if (!title) throw new CommunityError(400, "Give it a title.");
    if (publishes.over(user.id)) throw new CommunityError(429, "Too many publications. Try again in a while.");
    let kind: CommunityKind; let payload: SkillPayload | AppPayload; let sourceRef: string; let botId = "";
    if (b.kind === "skill") {
      const s = skills.owned(user.id, String(b.skillId ?? ""));
      if (!s) throw new CommunityError(404, "That skill does not exist.");
      if (s.draft) throw new CommunityError(400, "Activate this skill before sharing it.");
      kind = "skill"; sourceRef = `skill:${s.id}`; botId = s.botId;
      payload = { name: s.name, description: s.description, body: s.body, extras: Object.fromEntries(Object.entries({ needs: s.needs, check: s.check, output: s.output, approvals: s.approvals }).filter(([, v]) => typeof v === "string" && v)) as Record<string, string> };
    } else if (b.kind === "app") {
      const page = pages.byToken(String(b.token ?? ""), config.publicUrl);
      if (!page || page.userId !== user.id || !page.path.startsWith("artifacts/")) throw new CommunityError(404, "That app does not exist.");
      const saved = pageSource(page);
      kind = "app"; sourceRef = `app:${page.token}`; botId = page.botId;
      payload = { html: saved.html, files: saved.files.map((f) => ({ file: f.file, content: f.content })) };
    } else throw new CommunityError(400, "Choose a skill or an app to share.");
    const json = JSON.stringify(payload);
    if (Buffer.byteLength(json) > MAX_PAYLOAD) throw new CommunityError(413, "This is too large to share (2 MB at most).");
    gate(kind, payload, user.id);
    const summary = clip(b.summary, 300);
    const author = clip(b.authorLabel, 60);
    const t = Date.now();
    const cur = q.get<Row>("SELECT * FROM community_items WHERE user_id = ? AND source_ref = ?", user.id, sourceRef);
    let id: string;
    if (cur) {
      id = cur.id;
      q.run("UPDATE community_items SET title = ?, summary = ?, author_label = ?, payload = ?, version = version + 1, updated_at = ? WHERE id = ?", title, summary, author, json, t, id);
    } else {
      if ((q.get<{ n: number }>("SELECT COUNT(*) AS n FROM community_items WHERE user_id = ?", user.id)?.n ?? 0) >= MAX_PER_ACCOUNT)
        throw new CommunityError(400, "You already share 20 items. Remove one first.");
      id = `cmi-${randomBytes(12).toString("base64url")}`;
      q.run(`INSERT INTO community_items (id, user_id, kind, title, summary, author_label, payload, source_ref, version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`, id, user.id, kind, title, summary, author, json, sourceRef, t, t);
    }
    audit(user.id, "account", `Shared with the community: ${title}`, botId || undefined);
    return toItem(user, q.get<Row>("SELECT * FROM community_items WHERE id = ?", id)!, isOperator(user.id));
  },

  /** A private copy in one of the installer's own bots: a skill as a draft to switch on, an app as a new private app. */
  install(user: UserRecord, id: string, botId: string): { kind: CommunityKind; skillId?: string; token?: string; botId: string } {
    const r = visible(user, q.get<Row>("SELECT * FROM community_items WHERE id = ?", id));
    if (r.status !== "listed" && r.user_id !== user.id) return notFound();
    const bot = bots.owned(user.id, botId);
    if (!bot || bot.kind !== "agent" || bot.hidden) throw new CommunityError(404, "That bot does not exist.");
    if (installsRate.over(user.id)) throw new CommunityError(429, "Too many installations. Try again in a while.");
    const p = payloadOf(r);
    gate(r.kind, p, r.user_id);
    let out: { kind: CommunityKind; skillId?: string; token?: string; botId: string };
    if (r.kind === "skill") {
      const s = p as SkillPayload;
      if (skills.list(bot.id).some((k) => k.name.toLowerCase() === s.name.toLowerCase())) throw new CommunityError(400, "This bot already has a skill with that name.");
      const made = skills.create(bot.id, s.name, s.description, s.body, false, { outside: true, draft: true }, s.extras);
      skillMeta.setMadeBy(made.id, "import");
      out = { kind: "skill", skillId: made.id, botId: bot.id };
    } else {
      const copy = copyIntoBot(bot as BotRecord, user, r.title, p as AppPayload);
      out = { kind: "app", token: copy.token, botId: bot.id };
    }
    q.run("UPDATE community_items SET installs = installs + 1 WHERE id = ?", r.id);
    audit(user.id, "account", `Installed from the community: ${r.title}`, bot.id);
    return out;
  },

  /** The author, or the server operator. Copies already installed stay. */
  remove(user: UserRecord, id: string) {
    const r = visible(user, q.get<Row>("SELECT * FROM community_items WHERE id = ?", id));
    if (r.user_id !== user.id && !isOperator(user.id)) return notFound();
    q.run("DELETE FROM community_items WHERE id = ?", r.id);
    audit(user.id, "account", `Removed from the community: ${r.title}`);
  },

  /** One report per account; hidden automatically once 3 different accounts reported it. */
  report(user: UserRecord, id: string, reason: unknown): { hidden: boolean } {
    const r = visible(user, q.get<Row>("SELECT * FROM community_items WHERE id = ?", id));
    if (r.user_id === user.id) throw new CommunityError(400, "You cannot report your own item.");
    if (reportsRate.over(user.id)) throw new CommunityError(429, "Too many reports. Try again in a while.");
    q.run("INSERT OR IGNORE INTO community_reports (item_id, user_id, reason, at) VALUES (?, ?, ?, ?)", r.id, user.id, clip(reason, 500), Date.now());
    const n = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM community_reports WHERE item_id = ?", r.id)?.n ?? 0;
    if (n >= REPORTS_TO_HIDE && r.status === "listed") q.run("UPDATE community_items SET status = 'hidden', hidden_reason = 'reports' WHERE id = ?", r.id);
    return { hidden: n >= REPORTS_TO_HIDE };
  },

  /** Server operator only (everyone else: 404, as if the route did not exist). */
  moderate(user: UserRecord, id: string, action: unknown) {
    if (!communityEnabled() || !isOperator(user.id)) return notFound();
    const r = q.get<Row>("SELECT * FROM community_items WHERE id = ?", id) ?? notFound();
    if (action === "hide") q.run("UPDATE community_items SET status = 'hidden', hidden_reason = 'operator' WHERE id = ?", r.id);
    else if (action === "restore") { q.run("UPDATE community_items SET status = 'listed', hidden_reason = '' WHERE id = ?", r.id); q.run("DELETE FROM community_reports WHERE item_id = ?", r.id); }
    else if (action === "delete") q.run("DELETE FROM community_items WHERE id = ?", r.id);
    else throw new CommunityError(400, "Unknown action.");
    audit(user.id, "account", `Community moderation (${action}): ${r.title}`);
  },
};
