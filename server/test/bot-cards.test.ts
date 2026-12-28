import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Tableau de bord tenu par les bots » (botcards.ts, agent/tools-dashboard.ts, docs/TABLEAU-DE-BORD.md): a bot keeps
// cards on its owner's dashboard with `dashboard_card` — checked and size-limited input, plain text only, one card per
// key (a second call updates it), its own cards only, limits per bot; the owner lists and removes them; another account
// never sees them; each change is pushed on the live channel; a routine keeps a card fresh.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-botcards-"));
process.env.SESSION_SECRET = "test-secret-test-secret-bot-cards-01";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { checkCard, keyFrom, botCards } = await import("../src/botcards.js");
const { subscribe } = await import("../src/bus.js");
const { routines } = await import("../src/routines.js");
const { bots } = await import("../src/store.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const textOf = (blocks: Block[]) => blocks.map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content.map((c) => (c.type === "text" ? c.text : "")).join(" ") : "")).join("\n");
const seen: string[] = [];
const results: string[] = [];
let sales = 1000;
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    if (req.system.startsWith("You check whether a piece of unattended work is really finished.")) {
      assert.deepEqual(req.tools, [], "the independent review cannot perform the dashboard action");
      // A review reads the same task marker. It must not increment the worker's synthetic sales counter.
      return { content: [{ type: "text", text: JSON.stringify({ verdict: "blocked", reason: "This fixture does not independently certify the delivered work." }) }], stopReason: "end", model: "script-1", usage };
    }
    const last = req.messages[req.messages.length - 1];
    const said = textOf(last.content);
    seen.push(said);
    const use = (input: unknown): TurnResult => ({ content: [{ type: "tool_use", id: `c_${Math.random().toString(36).slice(2, 8)}`, name: "dashboard_card", input: input as Record<string, unknown> }], stopReason: "tool_use", model: "script-1", usage });
    if (last.content.some((b) => b.type === "tool_result")) { results.push(said); return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage }; }
    // The end-of-work checker (endcheck.ts) replays the task text to VERIFY the report: that call is not
    // the worker carrying the task out, so it must not count as another VENTESDUJOUR execution.
    if (/unattended work is really finished/.test(req.system)) return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage };
    if (/VENTESDUJOUR/.test(said)) { sales += 240; return use({ action: "set", title: "Ventes du jour", value: `${sales} €`, note: "Source : boutique, aujourd'hui", trend: { dir: "up", label: "+12 % vs hier" }, chart: { kind: "line", points: [800, 900, sales] } }); }
    if (/CARDHTML/.test(said)) return use({ action: "set", key: "devis", title: "<b>Devis</b>", value: "<img src=x onerror=alert(1)>" });
    if (/CARDBAD/.test(said)) return use({ action: "set", title: "Mauvais", value: "1", chart: { points: [1, "NaN"] } });
    if (/CARDLIST/.test(said)) return use({ action: "list" });
    if (/CARDREMOVE/.test(said)) return use({ action: "remove", key: "devis" });
    return { content: [{ type: "text", text: "hello" }], stopReason: "end", model: "script-1", usage };
  },
});

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string, tries = 400): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await probe(); if (v) return v; await sleep(25); }
  throw new Error(`timed out waiting for ${label}`);
}
const idle = (id: string) => until(async () => !(await call("a", "GET", "/bots")).json.live[id]?.running, "idle");
const say = async (id: string, text: string) => { const before = seen.length; await call("a", "POST", `/bots/${id}/messages`, { text }); await until(() => seen.length > before, `turn ${text}`); await idle(id); };

test("checkCard: required fields, sizes, keys, trend and chart checked; control characters dropped", () => {
  const ok = checkCard({ title: "  Ventes\u0000 du   jour ", value: 1240, trend: "up", chart: [1, "2", 3] });
  assert.deepEqual(ok, { key: "ventes-du-jour", title: "Ventes du jour", value: "1240", trend: { dir: "up" }, chart: { kind: "line", points: [1, 2, 3] } });
  assert.match((checkCard({ value: "1" }) as any).error, /title/);
  assert.match((checkCard({ title: "x" }) as any).error, /main value/);
  assert.match((checkCard({ title: "x", value: "1", key: "Pas Bon!" }) as any).error, /lower-case/);
  assert.match((checkCard({ title: "x", value: "1", trend: { dir: "sideways" } }) as any).error, /trend\.dir/);
  assert.match((checkCard({ title: "x", value: "1", chart: { points: [1] } }) as any).error, /2 to 30/);
  assert.match((checkCard({ title: "x", value: "1", chart: { points: [1, Infinity] } }) as any).error, /finite/);
  const long = checkCard({ title: "t".repeat(500), value: "v".repeat(500), note: "n".repeat(900) }) as any;
  assert.equal(long.title.length, 60); assert.equal(long.value.length, 60); assert.equal(long.note.length, 160);
  assert.equal(keyFrom("Été : chiffre d'affaires !"), "ete-chiffre-d-affaires");
});

test("in a turn: the bot sets, updates, lists and removes its own cards; the owner sees and removes them; others never", async () => {
  await call("a", "POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
  const botId = (await call("a", "GET", "/bots")).json.bots[0].id;
  const userId = bots.byId(botId)!.userId;
  const events: string[] = [];
  const off = subscribe(userId, (ev) => { if ((ev as { type: string }).type === "dashboardCards") events.push("x"); });

  await say(botId, "VENTESDUJOUR");
  assert.match(results.at(-1)!, /Card added to the dashboard \(key "ventes-du-jour"\)/);
  await say(botId, "VENTESDUJOUR");
  assert.match(results.at(-1)!, /Card updated/);
  let list = (await call("a", "GET", "/dashboard/cards")).json.cards;
  assert.equal(list.length, 1, "the same key updates, it does not add");
  assert.equal(list[0].value, "1480 €");
  assert.deepEqual(list[0].trend, { dir: "up", label: "+12 % vs hier" });
  assert.deepEqual(list[0].chart, { kind: "line", points: [800, 900, 1480] });
  assert.equal(list[0].botId, botId);
  assert.ok(events.length >= 2, "each change is pushed on the live channel");

  await say(botId, "CARDHTML");
  list = (await call("a", "GET", "/dashboard/cards")).json.cards;
  const devis = list.find((c: any) => c.key === "devis");
  assert.equal(devis.value, "<img src=x onerror=alert(1)>", "kept as plain text: the app draws it as text, never as HTML");
  await say(botId, "CARDBAD");
  assert.match(results.at(-1)!, /finite numbers\. Nothing was changed/);
  await say(botId, "CARDLIST");
  assert.match(results.at(-1)!, /- devis: <b>Devis<\/b>/);
  assert.match(results.at(-1)!, /- ventes-du-jour: Ventes du jour = 1480 €/);
  await say(botId, "CARDREMOVE");
  assert.match(results.at(-1)!, /removed from the dashboard/);
  assert.equal((await call("a", "GET", "/dashboard/cards")).json.cards.length, 1);

  await call("b", "POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-234", locale: "fr" });
  assert.deepEqual((await call("b", "GET", "/dashboard/cards")).json.cards, []);
  const id = (await call("a", "GET", "/dashboard/cards")).json.cards[0].id;
  const refused = await call("b", "DELETE", `/dashboard/cards/${id}`);
  assert.equal(refused.status, 404);
  assert.equal(refused.json.error, "Cette carte du tableau de bord n'existe pas.");
  // Another account's bot cannot touch this card even with the same key: cards belong to their bot.
  const otherBot = bots.byId((await call("b", "GET", "/bots")).json.bots[0].id)!;
  assert.equal(botCards.remove(otherBot, "ventes-du-jour"), false);
  assert.equal((await call("a", "GET", "/dashboard/cards")).json.cards.length, 1);
  assert.equal((await call("a", "DELETE", `/dashboard/cards/${id}`)).json.cards.length, 0);
  off();
});

test("limits: at most 8 cards per bot; a ninth is refused with a reason, an update still works", async () => {
  const bot = bots.byId((await call("a", "GET", "/bots")).json.bots[0].id)!;
  for (let i = 0; i < 8; i++) botCards.set(bot, { key: `k${i}`, title: `Carte ${i}`, value: String(i) });
  assert.throws(() => botCards.set(bot, { key: "k8", title: "Carte 8", value: "8" }), /already keep 8 cards/);
  assert.equal(botCards.set(bot, { key: "k0", title: "Carte 0", value: "mise à jour" }).created, false);
  for (let i = 0; i < 8; i++) botCards.remove(bot, `k${i}`);
  assert.equal(botCards.ofBot(bot).length, 0);
});

test("a routine keeps its card fresh", async () => {
  const botId = (await call("a", "GET", "/bots")).json.bots[0].id;
  const r = routines.create(botId, { name: "Ventes du jour", prompt: "VENTESDUJOUR : mets à jour la carte du tableau de bord.", trigger: "cron", schedule: "0 19 * * *", timezone: "Europe/Paris" });
  const before = sales;
  assert.equal((await call("a", "POST", `/routines/${r.id}/run`)).status, 200);
  await until(async () => (await call("a", "GET", "/dashboard/cards")).json.cards.some((c: any) => c.value === `${before + 240} €`), "the routine's card");
  await idle(botId);
  const run2 = await until(async () => { const x = await call("a", "POST", `/routines/${r.id}/run`); return x.status === 200 ? x : null; }, "second run");
  void run2;
  await until(async () => (await call("a", "GET", "/dashboard/cards")).json.cards.some((c: any) => c.value === `${before + 480} €`), "updated again");
  assert.equal((await call("a", "GET", "/dashboard/cards")).json.cards.length, 1);
});
