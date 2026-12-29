import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// UAI-01, first adaptive journey (fictitious data): « étudiant + musique ». A scripted model plays the bot through the
// ordinary chat; it plans real tracked tasks (task_add, task_schedule), the owner moves one slot himself, then a
// correction (« plus dispo le mercredi ») re-plans only what the bot planned; a second server process finds it all again.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-lifeplan-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
delete process.env.FALLBACK_MODELS;
delete process.env.FALLBACK_MODEL;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const loop = await import("../src/agent/loop.js");
import type { Block, LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";

const DAY = 86_400_000;
// Next week's Monday, 00:00 UTC: slots are written with the user's offset (+01:00), as the tool requires.
const monday = (() => { const d = new Date(Date.now() + 7 * DAY); d.setUTCHours(0, 0, 0, 0); return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY; })();
const at = (day: number, hour: number) => new Date(monday + day * DAY + (hour - 1) * 3_600_000).toISOString().replace(".000Z", "+00:00");
const slot = (day: number, from: number, to: number) => ({ starts_at: at(day, from), ends_at: at(day, to) });
const MON = 0, WED = 2, THU = 3, SAT = 5;

/** The scripted bot. It reads the ids the tools return and the plan it lists, as a model would. */
const seen: { tool: string; text: string }[] = [];
let script: ((last: string) => { name: string; input: Record<string, unknown> } | string)[] = [];
const ids: string[] = [];
const scripted: LlmProvider = {
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const result = last.content.find((b) => b.type === "tool_result");
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    const resultText = result && result.type === "tool_result" ? result.content.map((c) => (c.type === "text" ? c.text : "")).join(" ") : "";
    if (result) seen.push({ tool: "result", text: resultText });
    if (/"id":"[^"]+"/.test(resultText) && resultText.startsWith("{")) ids.push(JSON.parse(resultText).id);
    if (/Organise-moi ça/.test(said)) script = journey();
    else if (/plus disponible le mercredi/.test(said)) script = correction();
    const next = script.shift();
    const step = next ? next(resultText) : "D'accord.";
    const content: Block[] = typeof step === "string" ? [{ type: "text", text: step }] : [{ type: "tool_use", id: `call_${seen.length}_${Math.random()}`, name: step.name, input: step.input }];
    if (typeof step !== "string") seen.push({ tool: step.name, text: JSON.stringify(step.input) });
    for (const b of content) if (b.type === "text") req.onText?.(b.text);
    return { content, stopReason: typeof step === "string" ? "end" : "tool_use", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
};
registerProvider(scripted);

const EXAM = at(SAT, 9);
function journey() {
  ids.length = 0;
  return [
    () => ({ name: "task_add", input: { title: "Réviser l'analyse (examen)", next: "Chapitres 1 à 3" } }),
    () => ({ name: "task_add", input: { title: "Réviser l'algèbre (examen)", next: "Exercices types" } }),
    () => ({ name: "task_add", input: { title: "Répétition du groupe", next: "Morceaux du concert" } }),
    () => ({ name: "task_schedule", input: { id: ids[0], due: EXAM, ...slot(MON, 18, 20) } }),
    () => ({ name: "task_schedule", input: { id: ids[1], due: EXAM, ...slot(WED, 18, 20) } }),
    () => ({ name: "task_schedule", input: { id: ids[2], ...slot(WED, 20, 22) } }),
    () => "Planning prêt : révisions lundi et mercredi, répétition mercredi soir, examen samedi.",
  ];
}
let listed: { id: string; starts_at: string | null; owner_set?: boolean }[] = [];
let planText = "";
function correction() {
  return [
    () => ({ name: "availability_set", input: { day: "wednesday", off: true } }),
    () => ({ name: "task_plan_list", input: {} }),
    (r: string) => {
      planText = r;
      listed = JSON.parse(r.split("\n").at(-1)!);
      const wed = listed.filter((t) => t.starts_at && new Date(t.starts_at).getTime() >= monday + WED * DAY - 3_600_000 && new Date(t.starts_at).getTime() < monday + THU * DAY - 3_600_000);
      script.unshift(...wed.slice(1).map((t, i) => () => ({ name: "task_schedule", input: { id: t.id, ...slot(THU, 20 + 2 * (i + 1), 21 + 2 * (i + 1)) } })));
      return { name: "task_schedule", input: { id: wed[0].id, ...slot(THU, 18, 20) } };
    },
    () => "J'ai déplacé ce qui était le mercredi au jeudi. La répétition, tu l'avais placée toi-même : je ne l'ai pas changée.",
  ];
}

const jar: { cookie?: string } = {};
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar.cookie ?? "", origin: "http://127.0.0.1", host: "127.0.0.1" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jar.cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function idle(id: string) { for (let i = 0; i < 500 && loop.isBusy(id); i++) await sleep(20); await sleep(50); }
type Rec = { id: string; title: string; due: number | null; start: number | null; end: number | null; ownerPlanned: boolean; rev: number; updated: number };
const tasksNow = async (): Promise<Rec[]> => (await call("GET", "/continuity")).json.items;

test("étudiant + musique: planned from the chat, corrected, the owner's change kept, found again after a restart", async () => {
  await call("POST", "/auth/signup", { email: "etudiant@example.com", password: "password-123", locale: "fr" });
  const bot = (await call("POST", "/bots", { name: "Organisation" })).json.bot;

  // 1–3. The request in the ordinary chat: real tasks, due dates and slots.
  await call("POST", `/bots/${bot.id}/messages`, { text: "Je suis étudiant, je fais de la musique et je veux préparer mes examens tout en gardant mes répétitions. Cours lundi et mercredi, examen samedi, libre le soir. Organise-moi ça." });
  await idle(bot.id);
  let list = await tasksNow();
  assert.equal(list.length, 3, JSON.stringify(seen.slice(-4)));
  const by = (title: RegExp) => list.find((t) => title.test(t.title))!;
  assert.equal(by(/analyse/).start, Date.parse(at(MON, 18)));
  assert.equal(by(/algèbre/).due, Date.parse(EXAM));
  assert.equal(by(/Répétition/).start, Date.parse(at(WED, 20)));
  assert.ok(list.every((t) => !t.ownerPlanned));

  // The owner moves the rehearsal himself (still on Wednesday, one hour later): from now on it is his.
  const rep = by(/Répétition/);
  const moved = await call("POST", `/continuity/tasks/${rep.id}`, { action: "slot", rev: rep.rev, updated: rep.updated, start: Date.parse(at(WED, 21)), end: Date.parse(at(WED, 23)) });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));

  // 5–6. The correction: only what the bot planned on Wednesday moves; the owner's slot stays, and the bot says so.
  await call("POST", `/bots/${bot.id}/messages`, { text: "Finalement, je ne suis plus disponible le mercredi." });
  await idle(bot.id);
  list = await tasksNow();
  assert.ok(listed.some((t) => t.owner_set), "the bot sees which plan the owner set");
  assert.equal((await call("GET", "/continuity/availability")).json.days[WED], "off", "the agenda shows Wednesday as unavailable");
  assert.match(planText, /wednesday: unavailable/, "the bot reads the availability before re-planning");
  assert.equal(by(/algèbre/).start, Date.parse(at(THU, 18)), "the bot's Wednesday revision moved to Thursday");
  assert.equal(by(/analyse/).start, Date.parse(at(MON, 18)), "Monday is untouched");
  assert.equal(by(/Répétition/).start, Date.parse(at(WED, 21)), "the owner's own change is kept");
  assert.ok(seen.some((s) => s.text.includes("The owner set this task's plan themselves")), "the tool refused to move the owner's slot");
  const replies = (await call("GET", `/bots/${bot.id}/rows?limit=200`)).json.rows.filter((r: any) => r.body.kind === "message" && r.body.role === "assistant").map((r: any) => r.body.text);
  assert.match(replies.at(-1), /je ne l'ai pas changée/);

  // 7. A second server process on the same data finds the same plan (closing and reopening the app).
  const probe = `process.env.NO_SCHEDULER="1";const {q}=await import("./src/db.js");console.log(JSON.stringify(q.get("SELECT days FROM owner_availability")));console.log(JSON.stringify(q.all("SELECT t.title,c.deadline,p.starts_at,p.owner_at FROM tasks t JOIN task_continuity c ON c.task=t.id LEFT JOIN task_plan p ON p.task=t.id ORDER BY t.title")));`;
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", probe], { cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), env: { ...process.env }, encoding: "utf8" });
  const again = JSON.parse(out.trim().split("\n").at(-1)!) as { title: string; deadline: number | null; starts_at: number | null; owner_at: number | null }[];
  assert.equal(again.length, 3);
  assert.equal(JSON.parse(JSON.parse(out.trim().split("\n").at(-2)!).days)[WED], "off", "the availability is kept too");
  assert.equal(again.find((r) => /algèbre/.test(r.title))!.starts_at, Date.parse(at(THU, 18)));
  assert.ok(again.find((r) => /Répétition/.test(r.title))!.owner_at);
});

test("task plan guard rails: explicit offsets, sane slots, another bot's task refused, an owner's date change locks too", async () => {
  const { parseMoment, slotProblem } = await import("../src/taskplan.js");
  assert.equal(parseMoment("2027-01-12T18:00"), "invalid", "no offset: the time zone is never guessed");
  assert.equal(parseMoment("demain 18h"), "invalid");
  assert.equal(parseMoment("2027-01-12T18:00:00+01:00"), Date.parse("2027-01-12T17:00:00Z"));
  const t0 = Date.now() + DAY;
  assert.match(slotProblem(t0, null)!, /both/);
  assert.match(slotProblem(t0, t0 - 1)!, /after/);
  assert.match(slotProblem(t0, t0 + 2 * DAY)!, /24 hours/);
  assert.equal(slotProblem(t0, t0 + 3_600_000), null);

  const other = (await call("POST", "/bots", { name: "Autre" })).json.bot;
  const mine = (await tasksNow()).find((t) => /analyse/.test(t.title))!;
  script = [() => ({ name: "task_schedule", input: { id: mine.id, ...slot(SAT, 10, 11) } }), () => "fini"];
  await call("POST", `/bots/${other.id}/messages`, { text: "planifie" });
  await idle(other.id);
  assert.ok(seen.some((s) => s.text.includes("No task of yours has that id.")), "a bot cannot plan another bot's task");
  assert.equal((await tasksNow()).find((t) => t.id === mine.id)!.start, Date.parse(at(MON, 18)));

  // The owner changes only the due date: the task is his from now on as well.
  const cur = (await tasksNow()).find((t) => t.id === mine.id)!;
  assert.equal((await call("POST", `/continuity/tasks/${mine.id}`, { action: "plan", rev: cur.rev, updated: cur.updated, next: "Chapitres 1 à 3", due: Date.parse(at(SAT, 8)), resume: null })).json?.ok, true);
  assert.equal((await tasksNow()).find((t) => t.id === mine.id)!.ownerPlanned, true);
});

test("availability: the owner edits the seven days in the agenda, with checks", async () => {
  const put = (b: unknown) => call("PUT", "/continuity/availability", b);
  assert.equal((await put({ days: [null] })).status, 400, "the seven days are required");
  assert.equal((await put({ days: [[1200, 1100], null, null, null, null, null, null] })).status, 400, "a window ends after it starts");
  assert.equal((await put({ days: Array(7).fill(null), tz: "Mars/Olympus" })).status, 400, "unknown time zone");
  const days = [[1080, 1320], [1200, 1380], "off", [1080, 1380], [1020, 1200], null, null];
  const ok = await put({ days, tz: "Europe/Paris" });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const got = (await call("GET", "/continuity/availability")).json;
  assert.deepEqual(got.days, days);
  assert.equal(got.tz, "Europe/Paris");

  // The server, not the model, keeps a bot's slots inside this week: no slot on a day off, none outside the window.
  const { slotOutsideAvailability, availabilityOf } = await import("../src/availability.js");
  const week = { days: days as never, tz: "Europe/Paris", updatedAt: 1 };
  const paris = (iso: string) => Date.parse(`${iso}+01:00`);
  assert.match(slotOutsideAvailability(week, paris("2027-01-13T18:00:00"), paris("2027-01-13T19:00:00"))!, /unavailable on wednesday/);
  assert.match(slotOutsideAvailability(week, paris("2027-01-11T17:00:00"), paris("2027-01-11T19:00:00"))!, /18:00–22:00/);
  assert.match(slotOutsideAvailability(week, paris("2027-01-11T21:00:00"), paris("2027-01-11T23:00:00"))!, /18:00–22:00/);
  assert.match(slotOutsideAvailability(week, paris("2027-01-12T23:00:00"), paris("2027-01-13T00:30:00"))!, /tuesday/, "a slot that runs past midnight");
  assert.equal(slotOutsideAvailability(week, paris("2027-01-11T18:00:00"), paris("2027-01-11T22:00:00")), null);
  const lateTuesday = { ...week, days: [days[0], [1200, 1440], ...days.slice(2)] as never };
  assert.equal(slotOutsideAvailability(lateTuesday, paris("2027-01-12T22:00:00"), paris("2027-01-13T00:00:00")), null, "ends at midnight");
  assert.match(slotOutsideAvailability(week, paris("2027-01-12T22:00:00"), paris("2027-01-13T00:00:00"))!, /20:00–23:00/);
  assert.equal(slotOutsideAvailability(week, paris("2027-01-16T06:00:00"), paris("2027-01-16T07:00:00")), null, "a day not given is not checked");
  assert.equal(availabilityOf("nobody").days.every((d) => d === null), true);

  // Through the tool: the refused slots leave the task unplanned; the one inside the window is kept.
  const planner = (await call("POST", "/bots", { name: "Planning" })).json.bot;
  const before = seen.length;
  const task = () => ids.at(-1)!;
  script = [
    () => ({ name: "task_add", input: { title: "Lire le chapitre 4", next: "Pages 1 à 20" } }),
    () => ({ name: "task_schedule", input: { id: task(), ...slot(WED, 19, 20) } }),
    () => ({ name: "task_schedule", input: { id: task(), ...slot(MON, 10, 11) } }),
    () => ({ name: "task_schedule", input: { id: task(), ...slot(MON, 19, 20) } }),
    () => "fini",
  ];
  await call("POST", `/bots/${planner.id}/messages`, { text: "planifie la lecture" });
  await idle(planner.id);
  const results = seen.slice(before).filter((r) => r.tool === "result").map((r) => r.text);
  assert.match(results[1], /unavailable on wednesday/, JSON.stringify(results));
  assert.match(results[2], /18:00–22:00/);
  assert.equal(results[3], "Planned.");
  assert.equal((await tasksNow()).find((t) => t.title === "Lire le chapitre 4")!.start, Date.parse(at(MON, 19)));
});
