import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * Spec 09 V1-020 « rejoindre une réunion à une heure donnée » and V1-024 « liste des décisions pendant la réunion, puis
 * suivi »: the approval card with the time, the joins kept for later (listed, cancelled, started by the sweep after
 * checking the plan and the bot again, refused when late), the meeting found in a calendar (links taken out of Google
 * and Outlook events, several matches), the running list during a meeting, the end card and the work-board tasks it
 * creates — the owner's alone. Local data in a temporary folder; no meeting service or calendar is contacted.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-meetingplan-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "http://127.0.0.1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";

const { api } = await import("../src/routes.js");
const { meetings, setMeetingDeps } = await import("../src/meetingbot/session.js");
const { meetingBotTools } = await import("../src/meetingbot/tools.js");
const { parseItems, liveItems, mapWho } = await import("../src/meetingbot/live.js");
const { scheduled, scheduledSweep, setPlanCheck, setCalendarSource, meetingLinkOf, findMeetings, readTime } = await import("../src/meetingbot/schedule.js");
const { setMediaTestHooks } = await import("../src/media.js");
const { tr } = await import("../src/i18n.js");
const { bots, rows, settings } = await import("../src/store.js");
const { q } = await import("../src/db.js");
import type { MeetingHands } from "../src/meetingbot/helper.js";
import type { PageLook } from "../src/meetingbot/driver.js";

setMediaTestHooks({ linux: true });
after(() => { setMediaTestHooks(null); setMeetingDeps(null); setPlanCheck(null); setCalendarSource(null); // On Windows the database is still open here and cannot be removed: the temporary folder stays.
  try { rmSync(process.env.DATA_DIR!, { recursive: true, force: true }); } catch (e) { if (process.platform !== "win32") throw e; } });

const jars: Record<string, string> = { a: "", b: "" };
async function call(who: "a" | "b", method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
let botId = "", userId = "", writerId = "";
const ctx = (over: Record<string, unknown> = {}) => ({ bot: bots.byId(botId)!, user: { id: userId, locale: "fr" }, signal: new AbortController().signal, tainted: false, origin: "user", thread: 0, ...over }) as any;
const tool = (name: string) => meetingBotTools.find((t) => t.spec.name === name)!;
const lastText = () => { const r = rows.recentMessages(botId, bots.byId(botId)!.generation, 5, 0); const b = r[r.length - 1]?.body; return b && b.kind === "message" ? b.text : ""; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function tone(seconds: number): Buffer {
  const n = 16000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / 16000)), 44 + i * 2);
  return b;
}
function scripted() {
  const log: string[] = [];
  let joined = false;
  const hands: MeetingHands = {
    async open(url) { log.push("open " + url); return { tab: "t" }; },
    async look() {
      const base: PageLook = { url: "", title: "", login: false, lobby: false, inMeeting: false, ended: false, nameField: !joined, joinButton: joined ? null : "Ask to join", chatInput: true, chat: "" };
      return joined ? { ...base, inMeeting: true } : base;
    },
    async act(_t, op, what) { log.push(`${op} ${what}`); if (what === "join") joined = true; return what !== "browser"; },
    async close() { log.push("close"); },
    async record(_s, signal) { await new Promise((r) => { const t = setTimeout(r, 30); signal?.addEventListener("abort", () => { clearTimeout(t); r(null); }); }); return tone(1); },
  };
  return { hands, log };
}
const LIST = JSON.stringify([
  { kind: "decision", text: "Le budget est validé", who: "", when: "" },
  { kind: "action", text: "Envoyer le devis", who: "Marie", when: "vendredi" },
  { kind: "action", text: "Écrire le compte rendu", who: "Rédacteur", when: "?" },
]);
const fast = { chunkSeconds: 1, pollMs: 15, stepMs: 5, joinMs: 1500, lobbyMs: 300, liveEvery: 1 };
const quiet = { stt: () => "free" as const, transcribe: async () => "On valide le budget. Marie envoie le devis vendredi.", summarize: async () => "Résumé : budget validé.", extract: async () => LIST, sleep, timing: fast };

test("setup: two accounts, a second bot of Léa's", async () => {
  assert.equal((await call("a", "POST", "/auth/signup", { email: "lea@example.com", name: "Léa", password: "mot-de-passe-test", locale: "fr" })).status, 200);
  assert.equal((await call("b", "POST", "/auth/signup", { email: "paul@example.com", name: "Paul", password: "mot-de-passe-test", locale: "fr" })).status, 200);
  const b = (await call("a", "GET", "/bots")).json.bots.find((x: any) => x.primary);
  botId = b.id; userId = bots.byId(botId)!.userId;
  writerId = (await call("a", "POST", "/bots", { name: "Rédacteur" })).json.bot.id;
  settings.saveProfile(userId, { timezone: "Europe/Paris" });
});

// ── V1-024: the running list ──
test("parseItems: the array only, broken answers give nothing, actions get « ? » when not said", () => {
  assert.deepEqual(parseItems("Voici :\n" + LIST + "\nVoilà."), [
    { kind: "decision", text: "Le budget est validé", who: "", when: "" },
    { kind: "action", text: "Envoyer le devis", who: "Marie", when: "vendredi" },
    { kind: "action", text: "Écrire le compte rendu", who: "Rédacteur", when: "?" },
  ]);
  assert.deepEqual(parseItems("[{\"kind\":\"action\",\"text\":\"Relancer\"}]"), [{ kind: "action", text: "Relancer", who: "?", when: "?" }]);
  assert.deepEqual(parseItems("pas de JSON"), []);
  assert.deepEqual(parseItems("[{broken"), []);
  assert.deepEqual(parseItems("[{\"kind\":\"decision\",\"text\":\"  \"}]"), []);
  assert.equal(parseItems(JSON.stringify(Array.from({ length: 50 }, (_x, i) => ({ kind: "decision", text: `d${i}` })))).length, 30);
});

test("mapWho: one of the owner's bots by name; nobody for an unknown name or « ? »", () => {
  const bot = bots.byId(botId)!;
  assert.deepEqual(mapWho(bot, "rédacteur"), { botId: writerId, botName: "Rédacteur", memberId: null, memberName: "" });
  assert.equal(mapWho(bot, "Marie").botId, null);
  assert.equal(mapWho(bot, "?").botId, null);
});

let cardSeq = 0, sessionId = "";
test("during the meeting the running list is shown to the owner; at the end one card lists the actions", async () => {
  const h = scripted();
  let calls = 0;
  setMeetingDeps({ ...quiet, hands: () => h.hands, extract: async () => { calls++; return LIST; } });
  const s = meetings.start(bots.byId(botId)!, { platform: "meet", url: "https://meet.google.com/abc-defg-hij" });
  assert.equal(typeof s, "object", String(s));
  sessionId = (s as { id: string }).id;
  for (let i = 0; i < 200 && !liveItems.get(sessionId).length; i++) await sleep(10);
  const info = await call("a", "GET", `/bots/${botId}/meeting-bots`);
  const live = info.json.sessions.find((x: any) => x.id === sessionId);
  assert.equal(live.status, "live");
  assert.equal(live.items.length, 3, "the list is there while the meeting runs");
  assert.ok(meetings.leave(userId, sessionId));
  await meetings.settled(botId);
  assert.ok(calls >= 2, "running passes, then a last one");
  const all = rows.list(botId, bots.byId(botId)!.generation, 50);
  const card = all.filter((r) => r.body.kind === "card" && (r.body as any).card.type === "meetingactions").at(-1)!;
  assert.ok(card, "the end card is in the chat");
  cardSeq = card.seq;
  const c = (card.body as any).card;
  assert.equal(c.status, "pending");
  assert.deepEqual(c.decisions, ["Le budget est validé"]);
  assert.deepEqual(c.actions.map((a: any) => [a.text, a.who, a.when, a.botId]), [["Envoyer le devis", "Marie", "vendredi", null], ["Écrire le compte rendu", "Rédacteur", "?", writerId]]);
  assert.equal(tr("fr", "Meeting actions to approve: {n}", { n: 2 }), "Actions de la réunion à valider : 2");
  // The stranger sees nothing of it and cannot answer it.
  assert.equal((await call("b", "POST", `/bots/${botId}/rows/${cardSeq}/meetingactions`, { action: "create" })).status, 404);
  setMeetingDeps(null);
});

test("the end card: the owner edits and unticks, then the kept actions become board tasks (a bot's to that bot), once", async () => {
  assert.equal((await call("a", "POST", `/bots/${botId}/rows/${cardSeq}/meetingactions`, { action: "create", items: [{ keep: false }, { keep: false }] })).status, 400);
  const r = await call("a", "POST", `/bots/${botId}/rows/${cardSeq}/meetingactions`, { action: "create", items: [{ text: "Envoyer le devis signé", when: "lundi" }, {}] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.card.status, "created");
  assert.equal(r.json.card.launched, false);
  const ids: string[] = r.json.card.taskIds;
  assert.equal(ids.filter(Boolean).length, 2);
  const tasks = q.all<any>("SELECT * FROM board_tasks WHERE user_id = ? ORDER BY created_at", userId);
  const devis = tasks.find((t) => t.id === ids[0]);
  assert.equal(devis.title, "Envoyer le devis signé");
  assert.equal(devis.bot_id, null);
  assert.equal(devis.armed, 0, "nothing starts by itself");
  assert.match(devis.description, /^Action décidée pendant la réunion Google Meet du .+ : Marie — Envoyer le devis signé — lundi\.$/);
  assert.equal(tasks.find((t) => t.id === ids[1]).bot_id, writerId);
  assert.equal((await call("a", "POST", `/bots/${botId}/rows/${cardSeq}/meetingactions`, { action: "create" })).status, 409, "answered once");
  assert.equal((await call("a", "POST", `/bots/${botId}/rows/1/meetingactions`, { action: "create" })).status, 404, "not that card");
});

test("the end card: « Non merci » creates nothing; « lancer » launches only the bots' tasks", async () => {
  const bot = bots.byId(botId)!;
  const { actionsCard } = await import("../src/meetingbot/live.js");
  const card = actionsCard(bot, "mtg_x", "Zoom", Date.now(), parseItems(LIST))!;
  const seq1 = rows.append(bot, { kind: "card", card }, 0).seq;
  const before = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM board_tasks WHERE user_id = ?", userId)!.n;
  assert.equal((await call("a", "POST", `/bots/${botId}/rows/${seq1}/meetingactions`, { action: "dismiss" })).json.card.status, "dismissed");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM board_tasks WHERE user_id = ?", userId)!.n, before);
  const seq2 = rows.append(bot, { kind: "card", card }, 0).seq;
  const r = await call("a", "POST", `/bots/${botId}/rows/${seq2}/meetingactions`, { action: "create", launch: true });
  assert.equal(r.json.card.launched, true);
  const [personTask, botTask] = r.json.card.taskIds.map((id: string) => q.get<any>("SELECT * FROM board_tasks WHERE id = ?", id));
  assert.equal(personTask.armed, 0);
  assert.equal(botTask.armed, 1);
});

// ── V1-020: later joins ──
test("readTime: ISO with offset only; not past, not over 30 days", () => {
  const now = Date.parse("2030-01-31T10:00:00Z");
  assert.deepEqual(readTime("2030-01-31T14:00:00+01:00", now), { at: Date.parse("2030-01-31T13:00:00Z") });
  assert.ok("error" in readTime("à 14 h", now));
  assert.ok("error" in readTime("2030-01-30T14:00:00Z", now));
  assert.ok("error" in readTime("2030-04-30T14:00:00Z", now));
});

test("meeting_join with a time: the card shows it; the join is kept, listed, cancelled by the owner alone", async () => {
  const at = new Date(Date.now() + 3 * 3600_000);
  const iso = at.toISOString();
  const card = tool("meeting_join").gate!({ url: "https://zoom.us/j/81234567890", at: iso }, { botId, tainted: false })!;
  assert.ok(card.vars.when);
  assert.match(tr("fr", card.title, { bot: "Nova", ...card.vars }), /^Envoyer Nova dans cette réunion Zoom le .+ pour prendre des notes \? https:\/\/zoom\.us\/wc\/81234567890\/join$/);
  assert.equal(tool("meeting_join").gate!({ url: "https://zoom.us/j/81234567890", at: "demain" }, { botId, tainted: false }), null, "a bad time: the tool explains");
  assert.match(String((await tool("meeting_join").run({ url: "https://zoom.us/j/81234567890", at: "demain" }, ctx())).content), /ISO 8601/);
  for (const origin of ["routine", "bot", "member"]) assert.equal((await tool("meeting_join").run({ url: "https://zoom.us/j/81234567890", at: iso }, ctx({ origin }))).isError, true);
  const r = await tool("meeting_join").run({ url: "https://zoom.us/j/81234567890", at: iso, title: "Point hebdo" }, ctx());
  assert.equal(r.isError, undefined, String(r.content));
  assert.match(String(r.content), /^Planned:/);
  assert.equal(meetings.active(botId), null, "nothing joined now");
  const info = await call("a", "GET", `/bots/${botId}/meeting-bots`);
  const p = info.json.scheduled.find((x: any) => x.status === "waiting");
  assert.deepEqual([p.title, p.platform, p.at], ["Point hebdo", "zoom", at.getTime()]);
  assert.match(String((await tool("meeting_scheduled").run({}, ctx())).content), new RegExp(p.id));
  // The stranger cannot cancel it; the owner can, once.
  assert.equal((await call("b", "POST", `/bots/${botId}/meeting-bots/scheduled/${p.id}/cancel`)).status, 404);
  assert.equal((await call("a", "POST", `/bots/${botId}/meeting-bots/scheduled/${p.id}/cancel`)).status, 200);
  assert.equal((await call("a", "POST", `/bots/${botId}/meeting-bots/scheduled/${p.id}/cancel`)).status, 404);
  assert.equal(scheduled.waiting(botId).length, 0);
  // By chat too.
  await tool("meeting_join").run({ url: "https://meet.google.com/abc-defg-hij", at: iso }, ctx());
  const id = scheduled.waiting(botId)[0].id;
  assert.match(String((await tool("meeting_scheduled").run({ cancel: id }, ctx())).content), /Cancelled/);
  assert.match(String((await tool("meeting_scheduled").run({ cancel: id }, ctx())).content), /no such planned meeting/);
});

test("the sweep: at its time the bot joins (and says so); the plan, the bot's tools and lateness are checked again", async () => {
  const bot = bots.byId(botId)!;
  const h = scripted();
  setMeetingDeps({ ...quiet, hands: () => h.hands });
  const t = Date.now() + 10 * 60_000;
  const p = scheduled.add(bot, { platform: "meet", url: "https://meet.google.com/abc-defg-hij", at: t, title: "Point hebdo" });
  assert.equal(typeof p, "object");
  assert.deepEqual(scheduledSweep(t - 5 * 60_000), [], "not yet");
  // The plan no longer includes meetings at that time: refused, told.
  setPlanCheck(() => false);
  assert.deepEqual(scheduledSweep(t), []);
  assert.equal(scheduled.get(userId, (p as any).id)!.status, "failed");
  assert.match(lastText(), /Je n'ai pas rejoint la réunion Google Meet « Point hebdo » prévue le .+ : Ton offre ne comprend pas les réunions/);
  setPlanCheck(null);
  // Meetings switched off for this bot: refused.
  const p2 = scheduled.add(bot, { platform: "meet", url: "https://meet.google.com/abc-defg-hij", at: t + 1 }) as any;
  bots.patch(botId, { disabledTools: ["computer"] });
  scheduledSweep(t);
  assert.equal(scheduled.get(userId, p2.id)!.reason, "not_allowed");
  bots.patch(botId, { disabledTools: [] });
  // Too late (the server was off): not joined.
  const p3 = scheduled.add(bot, { platform: "meet", url: "https://meet.google.com/abc-defg-hij", at: t + 2 }) as any;
  scheduledSweep(t + 2 + 31 * 60_000);
  assert.equal(scheduled.get(userId, p3.id)!.reason, "missed");
  // On time: started once, even if two sweeps run.
  const p4 = scheduled.add(bot, { platform: "meet", url: "https://meet.google.com/abc-defg-hij", at: t + 3, title: "Point hebdo" }) as any;
  assert.deepEqual(scheduledSweep(t + 3 - 30_000), [p4.id], "a minute early at most");
  assert.deepEqual(scheduledSweep(t + 3), []);
  assert.ok(rows.recentMessages(botId, bots.byId(botId)!.generation, 10, 0).some((r) => r.body.kind === "message" && /^C'est l'heure : je rejoins la réunion Google Meet « Point hebdo »/.test(r.body.text)));
  assert.ok(meetings.active(botId));
  meetings.leave(userId, meetings.active(botId)!.id);
  await meetings.settled(botId);
  assert.ok(h.log.includes("open https://meet.google.com/abc-defg-hij"));
  setMeetingDeps(null);
});

test("meeting_join now refuses when the plan does not include meetings", async () => {
  setPlanCheck(() => false);
  const r = await tool("meeting_join").run({ url: "https://meet.google.com/abc-defg-hij" }, ctx());
  assert.equal(r.isError, true);
  assert.match(String(r.content), /Your plan does not include meetings/);
  assert.doesNotMatch(String(r.content), /[Cc]hange plan/, "no plan may include them: the plans say so themselves");
  setPlanCheck(null);
});

// ── V1-020: the meeting from the calendar ──
test("meetingLinkOf: Google's own fields, Outlook's joinUrl, else a link in the text; only joinable links", () => {
  assert.deepEqual(meetingLinkOf("gcalendar", { hangoutLink: "https://meet.google.com/abc-defg-hij" }), { url: "https://meet.google.com/abc-defg-hij", platform: "meet" });
  assert.deepEqual(meetingLinkOf("gcalendar", { conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:+33-1" }, { entryPointType: "video", uri: "https://us02web.zoom.us/j/81234567890?pwd=abc" }] } }), { url: "https://us02web.zoom.us/wc/81234567890/join?pwd=abc", platform: "zoom" });
  assert.deepEqual(meetingLinkOf("gcalendar", { description: "Rejoindre : https://meet.jit.si/EquipeVente." }), { url: "https://meet.jit.si/EquipeVente#config.startWithAudioMuted=true&config.startWithVideoMuted=true", platform: "jitsi" });
  assert.equal(meetingLinkOf("outlook", { onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0" } })?.platform, "teams");
  assert.equal(meetingLinkOf("outlook", { location: { displayName: "Salle 3" }, bodyPreview: "voir https://example.com/agenda" }), null);
});

test("findMeetings / meeting_find: by time and title; several matches → ask which one; no calendar → ask for the link", async () => {
  const at = Math.ceil((Date.now() + 86_400_000) / 3600_000) * 3600_000;
  const iso = new Date(at).toISOString();
  const ev = (title: string, start: number, url: string | null) => ({ title, start, end: start + 3600_000, url, platform: url ? ("meet" as const) : null, account: "Google Calendar" });
  setCalendarSource(async () => ({ accounts: 1, errors: [], events: [ev("Point hebdo", at, "https://meet.google.com/abc-defg-hij"), ev("Client Dupont", at + 15 * 60_000, "https://meet.google.com/xyz-abcd-efg"), ev("Déjeuner", at, null), ev("Point hebdo", at + 5 * 3600_000, "https://meet.google.com/aaa-bbbb-ccc")] }));
  const bot = bots.byId(botId)!;
  const both = await findMeetings(bot, { at });
  assert.deepEqual(both.matches.map((m) => m.title), ["Point hebdo", "Client Dupont"]);
  assert.equal(both.noLink, 1);
  assert.deepEqual((await findMeetings(bot, { at, query: "point" })).matches.map((m) => m.url), ["https://meet.google.com/abc-defg-hij"]);
  const several = await tool("meeting_find").run({ at: iso }, ctx());
  assert.match(String(several.content), /Several events match: ask the owner which one/);
  const one = await tool("meeting_find").run({ at: iso, query: "hebdo" }, ctx());
  assert.match(String(one.content), new RegExp(`^1\\. Point hebdo — starts ${iso.replace(/\./g, "\\.")}`));
  assert.match(String(one.content), /Call meeting_join with this link/);
  assert.match(String((await tool("meeting_find").run({ query: "hebdo" }, ctx({ origin: "routine" }))).content), /Only your owner/);
  setCalendarSource(async () => ({ accounts: 0, errors: [], events: [] }));
  assert.match(String((await tool("meeting_find").run({}, ctx())).content), /No calendar is connected/);
  setCalendarSource(null);
});
