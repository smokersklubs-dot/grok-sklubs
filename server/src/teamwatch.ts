/**
 * Spec 09, V1-030 — the bot watches the team's projects and alerts the right person (docs/TABLEAU.md, « Alertes de projet »).
 *
 * For a bot shared to a workspace (teambrief.ts teamOf: its owner's plan has « bots partagés »), under that workspace's
 * setting (on by default, at most N alerts per person per day: 3 by default, 1 to 10, with an off switch):
 *  - findings, two sources:
 *    · the work board of the bot (workboard.ts), with no model call, in `teamWatchSweep(at)`: a blocked task that other
 *      tasks wait for, a task waiting for a review that other tasks depend on, a launched task whose start date passed a
 *      day ago and still waits, a task the brief's « Priorités » names that nobody launched while other work of the same
 *      bot runs;
 *    · the bot's quiet preparation pass (agent/nudges.ts), which reads the owner's sources, now gets the team's board and
 *      brief, and a `team_alert` tool to tell the responsible person (a deadline at risk, a client message about a
 *      priority…) instead of nudging the owner;
 *  - the person responsible: the member named for the task (« Responsable », teamfollowup.ts), else the person the brief's
 *    « Qui décide quoi » names for that area (a line naming exactly one person who can reach the bot and sharing a word
 *    with the matter), else the bot's owner. Owner-only matters (teamask.ts isOwnerOnly: money, deleting, the vault, the
 *    owner's computer, what cannot be undone, publishing) always go to the owner — from a pass, as a nudge card;
 *  - a member only gets what they may see: they must reach the bot (botAccess), and the text goes through the audience
 *    check (sharecheck.ts, as for a group): secrets, vault values, contact details, amounts with costs, lines of the
 *    bot's memory or another person's preferences, and 8 words in a row of what the owner or another member wrote or of
 *    what the pass read in the owner's mail, files and messages are taken out before it leaves;
 *  - delivery: a message of the bot in that person's own conversation with it (memberchats.ts) and a notification; it
 *    lists the next step and how to answer under « Alertes de projet » (the workspace's panel): « C'est noté »,
 *    « Plus tard » (back in a day) or « Pas pour moi » (it goes to the owner, never a dead end);
 *  - dedupe: one alert per matter and bot; the same matter is sent again only when its state changes (a new reason, a new
 *    date…); a matter someone said is not theirs goes to the owner next time;
 *  - the owner gets one compact digest per sweep or pass in the bot's chat: who was told what (titles only).
 * Tables are created at load (house pattern): no migration. The scheduler runs the sweep every 30 minutes, not under
 * NO_SCHEDULER; tests pass the clock.
 */
import type { Hono } from "hono";
import { emit } from "./bus.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { tr } from "./i18n.js";
import { memberChatMode, memberThread } from "./memberchats.js";
import { pushLater } from "./push.js";
import { body, fail } from "./routeinput.js";
import type { Locale, RowBody } from "./shared.js";
import { checkShare } from "./sharecheck.js";
import { bots, clip, newId, now, rows, users, type BotRecord, type UserRecord } from "./store.js";
import { findMember, isOwnerOnly } from "./teamask.js";
import { briefText, teamOf } from "./teambrief.js";
import { namedInPriorities } from "./teamfollowup.js";
import { botAccess, requireRole, workspaces, wsAudit } from "./workspaces.js";
import { WATCH_DEFAULT_PER_DAY, WATCH_MAX_PER_DAY, WATCH_SNOOZE_MS, type TeamAlert, type TeamAlertKind, type TeamAlertSent, type TeamAlertStatus, type TeamWatchSettings, type TeamWatchView } from "./clientshared/teamwatch.js";

q.run(`CREATE TABLE IF NOT EXISTS team_watch_settings (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, enabled INTEGER NOT NULL, per_day INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
q.run(`CREATE TABLE IF NOT EXISTS team_alerts (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, bot_id TEXT NOT NULL, matter TEXT NOT NULL,
  state TEXT NOT NULL, kind TEXT NOT NULL, task_id TEXT, user_id TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, next_action TEXT NOT NULL,
  status TEXT NOT NULL, snooze_until INTEGER, trimmed INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
  answered_at INTEGER, UNIQUE (bot_id, matter))`);
q.run("CREATE INDEX IF NOT EXISTS team_alerts_user ON team_alerts(user_id, workspace_id, sent_at)");
q.run(`CREATE TABLE IF NOT EXISTS team_alert_sends (alert_id TEXT NOT NULL, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS team_alert_sends_user ON team_alert_sends(workspace_id, user_id, at)");

const DAY = 86_400_000;
/** At most this many alerts from one quiet preparation pass. */
export const PASS_MAX_ALERTS = 3;

export function watchSettings(workspaceId: string): TeamWatchSettings {
  const r = q.get<{ enabled: number; per_day: number }>("SELECT enabled, per_day FROM team_watch_settings WHERE workspace_id = ?", workspaceId);
  return r ? { enabled: !!r.enabled, perDay: r.per_day } : { enabled: true, perDay: WATCH_DEFAULT_PER_DAY };
}

// ── Who is responsible ─────────────────────────────────────────────────────────────────────────────────────────────
const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
const wordList = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A crude stem (« textes » and « texte » meet): the first five letters of a word of four letters or more. */
const stems = (s: string) => new Set(wordList(s).filter((w) => w.length >= 4).map((w) => w.slice(0, 5)));
const DECIDES = /qui d[eé]cide|who decides|responsab|owners|wer entscheidet|zust[aä]ndig|qui[eé]n decide|chi decide|quem decide|谁决定|负责/i;

/** The lines of the brief's « Qui décide quoi » section (any heading that says who decides, in the app's languages). */
export function decidesSection(text: string): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of text.split("\n")) {
    const heading = /^\s*#{1,4}\s+(.*)$/.exec(line);
    if (heading) { inside = DECIDES.test(heading[1]); continue; }
    if (inside && line.trim()) out.push(line.trim());
  }
  return out;
}

/** The person the brief names for this matter: a « Qui décide quoi » line naming exactly one person who reaches the bot. */
export function briefPerson(bot: BotRecord, workspaceId: string, about: string): string | null {
  const lines = decidesSection(briefText(workspaceId));
  if (!lines.length) return null;
  const topic = stems(about);
  const people = workspaces.members(workspaceId).filter((m) => m.userId === bot.userId || !!botAccess(m.userId, bot.id));
  for (const line of lines) {
    const lw = wordList(line);
    const joined = ` ${lw.join(" ")} `;
    const hits = people.filter((m) => { const nw = wordList(m.name); return nw.length > 0 && (joined.includes(` ${nw.join(" ")} `) || (nw[0].length >= 3 && lw.includes(nw[0]))); });
    if (hits.length !== 1) continue;
    const nameWords = new Set(wordList(hits[0].name));
    const rest = new Set(lw.filter((w) => w.length >= 4 && !nameWords.has(w)).map((w) => w.slice(0, 5)));
    if ([...topic].some((w) => rest.has(w))) return hits[0].userId;
  }
  return null;
}

/** The task's named member (still reaching the bot), else the brief's person for the matter, else the owner. */
function responsibleFor(bot: BotRecord, workspaceId: string, taskId: string | null, about: string): string {
  if (taskId) {
    const named = q.get<{ user_id: string }>("SELECT user_id FROM team_task_assignees WHERE task_id = ?", taskId)?.user_id;
    if (named && named !== bot.userId && botAccess(named, bot.id)) return named;
  }
  return briefPerson(bot, workspaceId, about) ?? bot.userId;
}

// ── The work board of a bot ────────────────────────────────────────────────────────────────────────────────────────
interface TaskRow { id: string; title: string; state: string; note: string; bot_id: string | null; priority: number; start_at: number | null; armed: number; created_at: number; updated_at: number }
interface Board { tasks: TaskRow[]; byId: Map<string, TaskRow>; deps: Map<string, string[]>; dependents: Map<string, string[]> }

/** The unfinished tasks of the owner's board this bot does, with their links. */
function boardOf(bot: BotRecord): Board {
  const tasks = q.all<TaskRow>("SELECT id, title, state, note, bot_id, priority, start_at, armed, created_at, updated_at FROM board_tasks WHERE user_id = ? AND bot_id = ? AND state != 'done' ORDER BY priority, created_at LIMIT 200", bot.userId, bot.id);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const deps = new Map<string, string[]>(), dependents = new Map<string, string[]>();
  for (const d of q.all<{ task_id: string; dep_id: string }>("SELECT d.task_id, d.dep_id FROM board_deps d JOIN board_tasks t ON t.id = d.task_id WHERE t.user_id = ? AND t.state != 'done'", bot.userId)) {
    if (!byId.has(d.task_id)) continue;
    deps.set(d.task_id, [...(deps.get(d.task_id) ?? []), d.dep_id]);
    if (byId.has(d.dep_id)) dependents.set(d.dep_id, [...(dependents.get(d.dep_id) ?? []), d.task_id]);
  }
  return { tasks, byId, deps, dependents };
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const quoted = (loc: Locale, titles: string[]) => titles.slice(0, 4).map((title) => tr(loc, "“{title}”", { title: clip(title, 80) })).join(", ");
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

/** A finding, worded in the reader's language at delivery time. */
export interface Finding { kind: TeamAlertKind; matter: string; state: string; taskId: string | null; about: string; words: (loc: Locale) => { title: string; body: string; next: string } }

/** What the board says, deterministic: see the header. */
export function boardFindings(bot: BotRecord, workspaceId: string, at: number): Finding[] {
  const b = boardOf(bot);
  const brief = briefText(workspaceId);
  const out: Finding[] = [];
  const waitingTitles = (id: string) => (b.dependents.get(id) ?? []).map((x) => b.byId.get(x)!.title);
  for (const t of b.tasks) {
    const behind = waitingTitles(t.id);
    if (t.state === "blocked" && behind.length) {
      out.push({ kind: "blocked_dep", matter: `blocked:${t.id}`, state: hash(t.note.trim()), taskId: t.id, about: t.title, words: (loc) => ({
        title: tr(loc, "“{title}” is blocked and other tasks wait for it", { title: clip(t.title, 120) }),
        body: `${t.note.trim() ? tr(loc, "Blocked: {why}.", { why: clip(t.note.trim(), 200) }) : tr(loc, "Blocked, with no reason written yet.")} ${tr(loc, "Waiting behind it: {list}.", { list: quoted(loc, behind) })}`,
        next: t.note.trim() ? tr(loc, "unblock it: {why}", { why: clip(t.note.trim(), 160) }) : tr(loc, "say what is missing to unblock it"),
      }) });
    } else if (t.state === "review" && behind.length && at - t.updated_at >= DAY) {
      out.push({ kind: "review_wait", matter: `review:${t.id}`, state: String(t.updated_at), taskId: t.id, about: t.title, words: (loc) => ({
        title: tr(loc, "“{title}” waits for a review and other tasks depend on it", { title: clip(t.title, 120) }),
        body: `${tr(loc, "Ready for review since {date}.", { date: iso(t.updated_at) })} ${tr(loc, "Waiting behind it: {list}.", { list: quoted(loc, behind) })}`,
        next: tr(loc, "review the result, then accept it or send it back with a note"),
      }) });
    } else if (t.state === "waiting" && t.armed && t.start_at !== null && at - t.start_at >= DAY) {
      const open = (b.deps.get(t.id) ?? []).map((d) => b.byId.get(d)).filter((d): d is TaskRow => !!d);
      out.push({ kind: "late_start", matter: `late:${t.id}`, state: String(t.start_at), taskId: t.id, about: t.title, words: (loc) => ({
        title: tr(loc, "“{title}” should have started on {date} and still waits", { title: clip(t.title, 120), date: iso(t.start_at!) }),
        body: open.length ? tr(loc, "It still waits for: {list}.", { list: quoted(loc, open.map((d) => d.title)) }) : tr(loc, "Nothing it waits for is open: look at why it did not start."),
        next: tr(loc, "look at what holds it back, or move its start date"),
      }) });
    } else if (t.state === "waiting" && !t.armed && brief && at - t.created_at >= DAY && namedInPriorities(brief, t.title) && b.tasks.some((o) => o.state === "running" && !namedInPriorities(brief, o.title))) {
      out.push({ kind: "priority_drift", matter: `drift:${t.id}`, state: "waiting", taskId: t.id, about: t.title, words: (loc) => ({
        title: tr(loc, "“{title}” is a priority of the team brief and nobody launched it", { title: clip(t.title, 120) }),
        body: tr(loc, "Other work of {bot} runs while this priority waits.", { bot: bot.name }),
        next: tr(loc, "launch it, or tell me if the priorities changed"),
      }) });
    }
  }
  return out;
}

// ── Sending ────────────────────────────────────────────────────────────────────────────────────────────────────────
interface AlertRow { id: string; workspace_id: string; bot_id: string; matter: string; state: string; kind: string; task_id: string | null; user_id: string; title: string; body: string; next_action: string; status: string; snooze_until: number | null; trimmed: number; sent_at: number; created_at: number; answered_at: number | null }

const sentToday = (workspaceId: string, userId: string, at: number) => {
  const start = Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth(), new Date(at).getUTCDate());
  return q.get<{ n: number }>("SELECT COUNT(*) AS n FROM team_alert_sends WHERE workspace_id = ? AND user_id = ? AND at >= ? AND at < ?", workspaceId, userId, start, start + DAY)!.n;
};

/** Where `userId` reads the bot: their own private conversation, or the bot's chat (the owner, or shared mode). */
function viewThread(bot: BotRecord, userId: string): number {
  if (userId === bot.userId || memberChatMode(bot.id) !== "private") return 0;
  return memberThread(bot, { id: userId, name: users.byId(userId)?.name || "?" });
}

const messageText = (raw: string) => { try { const b = JSON.parse(raw) as RowBody; return b.kind === "message" ? b.text : ""; } catch { return ""; } };

/**
 * The audience check for a member: the parts with private details taken out. What the owner and other members wrote
 * elsewhere (and what a pass read in the owner's sources: `extraPrivate`) must not be repeated; the brief, the board's
 * titles and the member's own conversation are theirs to read.
 */
function screen(bot: BotRecord, workspaceId: string, recipientId: string, thread: number, parts: string[], extraPrivate: string[]): { parts: string[]; trimmed: boolean } {
  const fresh = bots.byId(bot.id) ?? bot;
  const own: string[] = [], elsewhere: string[] = [];
  for (const r of q.all<{ body: string; thread: number }>("SELECT body, thread FROM rows WHERE bot_id = ? AND generation = ? AND kind = 'message' ORDER BY seq DESC LIMIT 400", bot.id, fresh.generation)) {
    const role = (() => { try { return (JSON.parse(r.body) as { role?: string }).role; } catch { return ""; } })();
    const text = messageText(r.body);
    if (!text) continue;
    if (thread && r.thread === thread) own.push(text);
    else if (role === "user") elsewhere.push(text);
  }
  const known = [briefText(workspaceId), ...boardOf(fresh).tasks.map((t) => t.title), workspaces.members(workspaceId).map((m) => m.name).join(", "), ...own];
  const prefLines = q.all<{ text: string }>("SELECT text FROM member_prefs WHERE bot_id = ? AND user_id != ?", bot.id, recipientId).map((r) => r.text);
  const ctx = { userId: bot.userId, botId: bot.id, locale: users.localeOf(recipientId), audience: "group" as const, known, privateTexts: [...elsewhere, ...extraPrivate], prefLines };
  let trimmed = false;
  const out = parts.map((p) => { const c = checkShare(p, ctx); if (c.findings.length) trimmed = true; return c.safe; });
  return { parts: out, trimmed };
}

function deliver(bot: BotRecord, workspaceId: string, r: AlertRow) {
  const fresh = bots.byId(bot.id) ?? bot;
  const toOwner = r.user_id === fresh.userId;
  const loc = users.localeOf(r.user_id);
  const ws = q.get<{ name: string }>("SELECT name FROM workspaces WHERE id = ?", workspaceId)?.name ?? "";
  const owner = users.byId(fresh.userId)?.name || "?";
  const text = [
    tr(loc, "Project alert — {title}", { title: r.title }), r.body, tr(loc, "Next step: {step}.", { step: r.next_action }),
    toOwner ? tr(loc, "Answer under « Project alerts » in the workspace {workspace}: “Noted” or “Later”.", { workspace: ws })
      : tr(loc, "Answer under « Project alerts » in the workspace {workspace}: “Noted”, “Later”, or “Not for me” (it then goes to {owner}).", { workspace: ws, owner }),
  ].filter(Boolean).join("\n");
  rows.append(fresh, { kind: "message", role: "assistant", text }, viewThread(fresh, r.user_id));
  if (toOwner) { bots.bumpUnread(fresh.id); bots.announce(bots.byId(fresh.id)); }
  pushLater(r.user_id, { kind: "nudge", title: fresh.name, body: tr(loc, "Project alert: {title}", { title: r.title }), botId: fresh.id });
  emit(r.user_id, { type: "workspaces" });
}

export type SendResult = { status: "sent"; alert: AlertRow } | { status: "duplicate" | "limit" | "off" | "no_access"; to: string };

/** One finding to `recipient` (or, when that person said « pas pour moi » to this matter, to the owner). */
export function sendAlert(bot: BotRecord, workspaceId: string, f: Finding, recipient: string, at = now(), extraPrivate: string[] = []): SendResult {
  const set = watchSettings(workspaceId);
  if (!set.enabled) return { status: "off", to: recipient };
  const prev = q.get<AlertRow>("SELECT * FROM team_alerts WHERE bot_id = ? AND matter = ?", bot.id, f.matter);
  if (prev && prev.state === f.state) return { status: "duplicate", to: prev.user_id };
  let to = prev && prev.status === "not_mine" && prev.user_id === recipient ? bot.userId : recipient;
  if (isOwnerOnly(`${f.about}\n${f.words("en").title}\n${f.words("en").body}`)) to = bot.userId;
  if (to !== bot.userId && !botAccess(to, bot.id)) return { status: "no_access", to };
  if (sentToday(workspaceId, to, at) >= set.perDay) return { status: "limit", to };
  const loc = users.localeOf(to);
  const w = f.words(loc);
  const thread = viewThread(bot, to);
  const s = to === bot.userId ? { parts: [w.title, w.body, w.next], trimmed: false } : screen(bot, workspaceId, to, thread, [w.title, w.body, w.next], extraPrivate);
  const [title, text, next] = s.parts.map((p, i) => clip(p.trim(), [200, 1200, 300][i]));
  const id = prev?.id ?? newId("ta");
  q.tx(() => {
    if (prev) q.run("UPDATE team_alerts SET workspace_id = ?, state = ?, kind = ?, task_id = ?, user_id = ?, title = ?, body = ?, next_action = ?, status = 'sent', snooze_until = NULL, trimmed = ?, sent_at = ?, answered_at = NULL WHERE id = ?", workspaceId, f.state, f.kind, f.taskId, to, title, text, next, s.trimmed ? 1 : 0, at, id);
    else q.run("INSERT INTO team_alerts (id, workspace_id, bot_id, matter, state, kind, task_id, user_id, title, body, next_action, status, trimmed, sent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?)", id, workspaceId, bot.id, f.matter, f.state, f.kind, f.taskId, to, title, text, next, s.trimmed ? 1 : 0, at, at);
    q.run("INSERT INTO team_alert_sends (alert_id, workspace_id, user_id, at) VALUES (?, ?, ?, ?)", id, workspaceId, to, at);
  });
  const row = q.get<AlertRow>("SELECT * FROM team_alerts WHERE id = ?", id)!;
  deliver(bot, workspaceId, row);
  wsAudit(workspaceId, bot.userId, "alert", `${bot.name} alerted ${users.byId(to)?.name || "?"} (${f.kind})`);
  return { status: "sent", alert: row };
}

/** The owner's compact digest: who was told what (titles only). Alerts to the owner are already in their chat. */
export function ownerDigest(bot: BotRecord, sent: AlertRow[]) {
  const toMembers = sent.filter((a) => a.user_id !== bot.userId);
  if (!toMembers.length) return;
  const loc = users.localeOf(bot.userId);
  const lines = toMembers.map((a) => `- ${tr(loc, "{name} — “{title}”", { name: users.byId(a.user_id)?.name || "?", title: clip(a.title, 120) })}${a.trimmed ? ` ${tr(loc, "(private details taken out)")}` : ""}`);
  rows.append(bots.byId(bot.id) ?? bot, { kind: "notice", tone: "info", text: [tr(loc, "Team watch: I alerted the people responsible."), ...lines].join("\n") }, 0);
}

// ── The sweep ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every bot shared to a workspace whose team watch is on. */
function watchedBots(): { bot: BotRecord; workspaceId: string; name: string }[] {
  const out: { bot: BotRecord; workspaceId: string; name: string }[] = [];
  for (const { bot_id } of q.all<{ bot_id: string }>("SELECT bot_id FROM bot_shares ORDER BY created_at")) {
    const bot = bots.byId(bot_id);
    if (!bot || bot.kind !== "agent" || bot.hidden) continue;
    const team = teamOf(bot);
    if (!team || !watchSettings(team.workspaceId).enabled) continue;
    out.push({ bot, ...team });
  }
  return out;
}

export interface WatchSent { botId: string; userId: string; matter: string }

/** One sweep: snoozed alerts come back, then the board's findings go to the people responsible (deterministic). */
export function teamWatchSweep(at = now()): WatchSent[] {
  const result: WatchSent[] = [];
  for (const { bot, workspaceId } of watchedBots()) try {
    const sent: AlertRow[] = [];
    for (const r of q.all<AlertRow>("SELECT * FROM team_alerts WHERE bot_id = ? AND status = 'later' AND snooze_until <= ?", bot.id, at)) {
      if (r.user_id !== bot.userId && !botAccess(r.user_id, bot.id)) continue;
      // The task it was about is done or gone: nothing to come back for.
      if (r.task_id && !q.get("SELECT 1 FROM board_tasks WHERE id = ? AND state != 'done'", r.task_id)) { q.run("UPDATE team_alerts SET status = 'seen', snooze_until = NULL WHERE id = ?", r.id); continue; }
      if (sentToday(workspaceId, r.user_id, at) >= watchSettings(workspaceId).perDay) continue;
      q.run("UPDATE team_alerts SET status = 'sent', snooze_until = NULL, sent_at = ? WHERE id = ?", at, r.id);
      q.run("INSERT INTO team_alert_sends (alert_id, workspace_id, user_id, at) VALUES (?, ?, ?, ?)", r.id, workspaceId, r.user_id, at);
      deliver(bot, workspaceId, { ...r, status: "sent" });
      result.push({ botId: bot.id, userId: r.user_id, matter: r.matter });
    }
    for (const f of boardFindings(bot, workspaceId, at)) {
      const res = sendAlert(bot, workspaceId, f, responsibleFor(bot, workspaceId, f.taskId, f.about), at);
      if (res.status === "sent") { sent.push(res.alert); result.push({ botId: bot.id, userId: res.alert.user_id, matter: f.matter }); }
    }
    ownerDigest(bot, sent);
  } catch (err) {
    // One bot that fails never stops the sweep for the others; nothing is lost (the next sweep sees the same board).
    console.error("[team-watch]", bot.id, (err as Error)?.message ?? err);
  }
  return result;
}

// ── The quiet preparation pass (agent/nudges.ts) ───────────────────────────────────────────────────────────────────
export const TEAM_ALERT_TOOL = {
  name: "team_alert",
  description: "Tell the team member responsible for a project about something that matters now (a deadline at risk, a blocked dependency, an unanswered client message about a priority, work drifting from the brief's priorities). Written at project level: what is at stake and the next step, never words copied from an email, a message or a file.",
  inputSchema: { type: "object", properties: {
    matter_key: { type: "string", description: "A stable key for the matter, the same every time you see it (e.g. site-launch:client-reply)" },
    state: { type: "string", description: "A short word for the matter's current state (e.g. late-2-days, waiting-reply); the same state is never sent twice" },
    task_id: { type: "string", description: "The board task it is about, when there is one (its responsible person gets it)" },
    person: { type: "string", description: "Otherwise the member the brief names for that area (full name)" },
    title: { type: "string", description: "One line: what is at stake for the project" },
    body: { type: "string", description: "Two short lines at project level: the facts that matter (dates), no contact details, amounts or private details" },
    next_action: { type: "string", description: "The one next step you suggest to that person" },
  }, required: ["matter_key", "state", "title", "body", "next_action"] },
} as const;

export interface PassTeam {
  prompt: string;
  /** Outside content the pass read (mail, files, messages): checked so none of it is repeated to a member. */
  seen(text: string): void;
  /** A team_alert call: the tool result for the model. */
  alert(input: Record<string, unknown>, raise: (matter: string, title: string, body: string) => { ok: boolean; reason?: string }): string;
  /** The owner's digest of what this pass sent. */
  finish(): void;
  readonly firstTitle: string | null;
}

/** The team part of a pass for a shared bot whose team watch is on, else null (the pass works as before). */
export function teamWatchPass(bot: BotRecord, at = now()): PassTeam | null {
  const team = teamOf(bot);
  if (!team || !watchSettings(team.workspaceId).enabled) return null;
  const b = boardOf(bot);
  const brief = briefText(team.workspaceId);
  const nameOf = (id: string) => users.byId(id)?.name || "?";
  const board = b.tasks.slice(0, 30).map((t) => {
    const blocked = (b.deps.get(t.id) ?? []).map((d) => b.byId.get(d)).filter((d) => d && d.state === "blocked").map((d) => `"${clip(d!.title, 60)}"`);
    return `- [${t.id}] "${clip(t.title, 100)}" — ${t.state}, priority ${t.priority}${t.start_at ? `, start ${iso(t.start_at)}` : ""}, responsible: ${nameOf(responsibleFor(bot, team.workspaceId, t.id, t.title))}${blocked.length ? `, waits on blocked ${blocked.join(", ")}` : ""}${brief && namedInPriorities(brief, t.title) ? ", a priority of the brief" : ""}`;
  }).join("\n") || "(no open task)";
  const people = workspaces.members(team.workspaceId).filter((m) => m.userId !== bot.userId && !!botAccess(m.userId, bot.id)).map((m) => m.name).sort((x, y) => x.localeCompare(y)).join(", ") || "(nobody but the owner)";
  const done = q.all<AlertRow>("SELECT * FROM team_alerts WHERE bot_id = ? ORDER BY sent_at DESC LIMIT 30", bot.id).map((a) => `- ${a.matter} (${a.state}) → ${nameOf(a.user_id)}`).join("\n") || "(none)";
  const owner = nameOf(bot.userId);
  const prompt = `\n\nYou also watch the projects of the team ${team.name}. Its work board (the open tasks you do, and who is responsible):\n${board}\nPeople who can receive an alert: ${people}.\n` +
    `When something matters for a project — a deadline at risk, a blocked dependency, an unanswered client message about a priority of the brief, work drifting from the brief's priorities — tell the responsible person with team_alert rather than nudging ${owner}: give task_id when it is about a board task, else "person", the member the brief names for that area. ` +
    `Write at project level: what is at stake and the next step. Never copy an email, a message or a file word for word, and never give contact details, amounts or private details: the person only learns what the project needs. Money, payments, deleting, the vault, ${owner}'s computer, anything irreversible or publishing go to ${owner} with nudge_raise. At most ${PASS_MAX_ALERTS} team alerts in this pass.\n` +
    `Team alerts already sent (never again unless their state changed):\n${done}`;
  const outside: string[] = [];
  const sent: AlertRow[] = [];
  return {
    prompt,
    seen: (text) => { if (outside.length < 40) outside.push(clip(text, 20_000)); },
    get firstTitle() { return sent[0]?.title ?? null; },
    finish: () => ownerDigest(bot, sent),
    alert(input, raise) {
      // The model may return after sharing, task state or watch permissions changed.
      const current = bots.byId(bot.id);
      if (!current || current.generation !== bot.generation || teamOf(current)?.workspaceId !== team.workspaceId || !watchSettings(team.workspaceId).enabled) return "The team context changed; discard this prepared alert.";
      if (sent.length >= PASS_MAX_ALERTS) return `${PASS_MAX_ALERTS} team alerts were already sent in this pass: stop.`;
      const str = (k: string, n: number) => clip(String(input[k] ?? "").trim(), n);
      const matter = str("matter_key", 80).toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9:._-]+/g, "-").replace(/^-+|-+$/g, "");
      const title = str("title", 200), text = str("body", 1200), next = str("next_action", 300);
      if (!matter || !title || !next) return "Give matter_key, title, body and next_action.";
      const state = str("state", 60) || "open";
      // Owner-only matters: the owner's nudge card, as before.
      if (isOwnerOnly(`${title}\n${text}\n${next}`)) { const r = raise(matter, title, `${text}\n${next}`); return r.ok ? `This is ${owner}'s matter only: raised to ${owner} as a nudge.` : r.reason ?? "Not raised."; }
      const taskId = str("task_id", 80);
      const task = taskId && b.byId.has(taskId) ? boardOf(current).byId.get(taskId) : undefined;
      if (taskId && !task) return `No open task "${taskId}" of your board: give one of the ids listed, or "person".`;
      let to: string;
      const person = str("person", 80);
      if (task) to = responsibleFor(bot, team.workspaceId, task.id, `${task.title}\n${title}`);
      else if (person) {
        const found = findMember(team.workspaceId, person);
        if (found === "none" || found === "several") return `${found === "none" ? "Nobody" : "Several people"} of ${team.name} match "${person}". People you can alert: ${people}.`;
        if (found.userId !== bot.userId && !botAccess(found.userId, bot.id)) return `${found.name} cannot reach you: alert someone who can (${people}).`;
        to = found.userId;
      } else to = responsibleFor(bot, team.workspaceId, null, `${title}\n${text}`);
      if (to === bot.userId) { const r = raise(matter, title, `${text}\n${next}`); return r.ok ? `${owner} is responsible: raised to ${owner} as a nudge.` : r.reason ?? "Not raised."; }
      const f: Finding = { kind: "pass", matter: `pass:${matter}`, state, taskId: task?.id ?? null, about: `${task?.title ?? ""}\n${title}`, words: () => ({ title, body: text, next }) };
      const r = sendAlert(bot, team.workspaceId, f, to, at, outside);
      if (r.status === "sent") { sent.push(r.alert); return `Sent to ${nameOf(r.alert.user_id)}${r.alert.trimmed ? " (private details were taken out)" : ""}.`; }
      if (r.status === "duplicate") return "Already sent in this state: not sent again.";
      if (r.status === "limit") return `${nameOf(r.to)} already got today's alerts: if it cannot wait, use nudge_raise for ${owner}.`;
      return "Team alerts are off or that person cannot reach you: use nudge_raise for the owner if it matters.";
    },
  };
}

// ── The person's answer and the views ──────────────────────────────────────────────────────────────────────────────
const toAlert = (r: AlertRow): TeamAlert => {
  const bot = bots.byId(r.bot_id);
  return { id: r.id, botId: r.bot_id, botName: bot?.name ?? "?", kind: r.kind as TeamAlertKind, title: r.title, body: r.body, nextAction: r.next_action, status: r.status as TeamAlertStatus, snoozeUntil: r.snooze_until, sentAt: r.sent_at, forOwner: bot?.userId === r.user_id };
};

/** « C'est noté », « Plus tard » (back in a day) or « Pas pour moi » (to the owner, who sees it in the bot's chat). */
export function actOnAlert(user: UserRecord, workspaceId: string, alertId: string, action: unknown, at = now()): TeamAlert {
  const { ws } = requireRole(workspaceId, user.id, (p) => p.view);
  const r = q.get<AlertRow>("SELECT * FROM team_alerts WHERE id = ? AND workspace_id = ? AND user_id = ?", alertId, ws.id, user.id) ?? fail(404, "That alert does not exist.");
  if (action !== "seen" && action !== "later" && action !== "not_mine") return fail(400, "Choose what to do with this alert.");
  if (r.status === "not_mine") return fail(409, "This alert was already passed to the bot's owner.");
  const bot = bots.byId(r.bot_id);
  if (action === "not_mine" && (!bot || bot.userId === user.id)) return fail(400, "This alert is already with the bot's owner.");
  q.run("UPDATE team_alerts SET status = ?, snooze_until = ?, answered_at = ? WHERE id = ?", action, action === "later" ? at + WATCH_SNOOZE_MS : null, at, r.id);
  if (action === "not_mine" && bot) {
    const loc = users.localeOf(bot.userId);
    rows.append(bot, { kind: "notice", tone: "info", text: tr(loc, "{name} says this project alert is not for them: “{title}”. {body} Next step: {step}.", { name: user.name, title: r.title, body: r.body, step: r.next_action }) }, 0);
    bots.bumpUnread(bot.id); bots.announce(bots.byId(bot.id));
    pushLater(bot.userId, { kind: "nudge", title: bot.name, body: tr(loc, "Project alert: {title}", { title: r.title }), botId: bot.id });
  }
  wsAudit(ws.id, user.id, "alert", `Project alert of ${bot?.name ?? "a bot"}: ${action}`);
  emit(user.id, { type: "workspaces" });
  return toAlert(q.get<AlertRow>("SELECT * FROM team_alerts WHERE id = ?", r.id)!);
}

export function watchView(userId: string, workspaceId: string): TeamWatchView {
  const { ws, role } = requireRole(workspaceId, userId, (p) => p.view);
  const mine = q.all<AlertRow>("SELECT * FROM team_alerts WHERE workspace_id = ? AND user_id = ? ORDER BY status IN ('sent', 'later') DESC, sent_at DESC LIMIT 30", ws.id, userId).map(toAlert);
  const sent = q.all<AlertRow & { owner_id: string }>("SELECT a.*, b.user_id AS owner_id FROM team_alerts a JOIN bots b ON b.id = a.bot_id WHERE a.workspace_id = ? AND b.user_id = ? ORDER BY a.sent_at DESC LIMIT 30", ws.id, userId)
    .map((r): TeamAlertSent => ({ id: r.id, botName: bots.byId(r.bot_id)?.name ?? "?", toName: users.byId(r.user_id)?.name || "?", toOwner: r.user_id === r.owner_id, kind: r.kind as TeamAlertKind, title: r.title, status: r.status as TeamAlertStatus, sentAt: r.sent_at, trimmed: !!r.trimmed }));
  return { settings: watchSettings(ws.id), canEdit: role === "owner" || role === "admin", mine, sent };
}

export function setWatchSettings(userId: string, workspaceId: string, o: { enabled?: unknown; perDay?: unknown }): TeamWatchSettings {
  const { ws, role } = requireRole(workspaceId, userId);
  if (role !== "owner" && role !== "admin") fail(403, "Only the owner and the admins of this workspace can change its project alerts.");
  const cur = watchSettings(ws.id);
  const enabled = o.enabled === undefined ? cur.enabled : o.enabled === true;
  const perDay = o.perDay === undefined ? cur.perDay : Number(o.perDay);
  if (!Number.isInteger(perDay) || perDay < 1 || perDay > WATCH_MAX_PER_DAY) fail(400, "Project alerts: between 1 and 10 per person per day.");
  q.run("INSERT INTO team_watch_settings (workspace_id, enabled, per_day, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(workspace_id) DO UPDATE SET enabled = excluded.enabled, per_day = excluded.per_day, updated_at = excluded.updated_at", ws.id, enabled ? 1 : 0, perDay, now());
  wsAudit(ws.id, userId, "alert", `Project alerts: ${enabled ? `on, at most ${perDay} per person per day` : "off"}`);
  return watchSettings(ws.id);
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Every 30 minutes; not under NO_SCHEDULER (tests call teamWatchSweep themselves). */
export function startTeamWatch() {
  if (timer || config.schedulerOff) return;
  timer = setInterval(() => { try { teamWatchSweep(); } catch (err) { console.error("[teamwatch]", (err as Error)?.message ?? err); } }, 30 * 60_000);
  timer.unref?.();
}

/**
 *   GET  /workspaces/:wid/watch                    → TeamWatchView (any member; `sent` lists the caller's own bots' alerts)
 *   PUT  /workspaces/:wid/watch  { enabled?, perDay? } → TeamWatchSettings (owner and admins)
 *   POST /workspaces/:wid/watch/alerts/:aid  { action: "seen" | "later" | "not_mine" } → { alert } (the person alerted only)
 */
export function registerTeamWatchRoutes<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  startTeamWatch();
  api.get("/workspaces/:wid/watch", (c) => c.json(watchView(c.get("user").id, c.req.param("wid"))));
  api.put("/workspaces/:wid/watch", async (c) => c.json(setWatchSettings(c.get("user").id, c.req.param("wid"), await body(c))));
  api.post("/workspaces/:wid/watch/alerts/:aid", async (c) => c.json({ alert: actOnAlert(c.get("user"), c.req.param("wid"), c.req.param("aid"), (await body(c)).action) }));
}
