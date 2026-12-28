import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Owner decision (22/11/2026): a NEW bot is « Équilibré » (balanced) by default; payments and deletions always ask (the
// floor, floor-autonomy.test.ts, is not touched here). One source of truth, botdefaults.ts, used by every creation path:
// a person's bot → balanced; a bot made by a bot or the recruiter → never freer than its maker, balanced at most, careful
// after outside content; a bot made from a file → careful on purpose; a path that names no level → careful (fails safe).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-botdefaults-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.BOT_CREATE_PER_DAY = "20";
for (const k of ["MAX_BOTS", "HOSTED_MODE"]) delete process.env[k];

const d = await import("../src/botdefaults.js");
const { api } = await import("../src/routes.js");
const { bots, rows, users } = await import("../src/store.js");
const { createRecruit, recruitTools } = await import("../src/agent/recruit.js");
const { botTools } = await import("../src/agent/tools-team.js");
const { importBot, BOT_FILE_FORMAT, BOT_FILE_VERSION } = await import("../src/botfile.js");
import type { RecruitCard } from "../src/shared.js";

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
let userId = "";
const user = () => users.byId(userId)!;

test("the rule itself: balanced by default, a bot's bot never freer than its maker, files careful, unnamed careful", () => {
  assert.equal(d.NEW_BOT_AUTONOMY, "balanced");
  assert.equal(d.IMPORTED_BOT_AUTONOMY, "careful");
  assert.equal(d.UNNAMED_BOT_AUTONOMY, "careful");
  assert.equal(d.newBotAutonomy(undefined), "balanced");
  assert.equal(d.newBotAutonomy("careful"), "careful");
  assert.equal(d.newBotAutonomy("trusted"), "trusted");
  assert.equal(d.newBotAutonomy("auto"), "balanced", "« auto » is not offered at creation");
  assert.equal(d.newBotAutonomy("anything"), "balanced");
  const cases: [string | undefined, string][] = [["careful", "careful"], ["balanced", "balanced"], ["trusted", "balanced"], ["auto", "balanced"], ["weird", "careful"], [undefined, "careful"]];
  for (const [maker, want] of cases) assert.equal(d.childBotAutonomy({ autonomy: maker }), want, `maker ${maker}`);
  assert.equal(d.childBotAutonomy(null), "careful");
  for (const maker of ["balanced", "trusted", "auto"]) assert.equal(d.childBotAutonomy({ autonomy: maker }, { tainted: true }), "careful", `${maker} after outside content`);
});

test("a person's bots: the sign-up's first bot and the « Nouveau bot » form are balanced; the choice is kept", async () => {
  const r = await call("POST", "/auth/signup", { email: "ana@example.com", name: "Ana", password: "mot-de-passe-test", locale: "fr" });
  assert.equal(r.status, 200, r.text);
  cookie = r.cookie; userId = r.json.user.id;
  assert.equal(bots.primary(userId)!.autonomy, "balanced");
  assert.equal((await call("POST", "/bots", { name: "Sans choix" })).json.bot.autonomy, "balanced");
  assert.equal((await call("POST", "/bots", { name: "Prudente", autonomy: "careful" })).json.bot.autonomy, "careful");
  assert.equal((await call("POST", "/bots", { name: "Confiance", autonomy: "trusted" })).json.bot.autonomy, "trusted");
});

test("the store's fallback (a path that names no level, e.g. a group) is careful, and copies keep their source's level", () => {
  assert.equal(bots.create(userId, { name: "Interne" }).autonomy, "careful");
  const src = bots.create(userId, { name: "Source", autonomy: "trusted" });
  assert.equal(bots.duplicate(src).autonomy, "trusted", "an existing bot's level is never rewritten");
});

test("bot_create: never freer than its maker, balanced at most, careful after outside content", async () => {
  const run = botTools.find((t) => t.spec.name === "bot_create")!.run;
  const cases: [string, boolean, string][] = [["careful", false, "careful"], ["balanced", false, "balanced"], ["trusted", false, "balanced"], ["auto", false, "balanced"], ["trusted", true, "careful"]];
  for (const [i, [level, tainted, want]] of cases.entries()) {
    const maker = bots.create(userId, { name: `Maker ${i}`, autonomy: level as "careful" });
    const r = await run({ name: `Child ${i}`, role: "r", instructions: "x" }, { bot: maker, user: user(), depth: 0, signal: new AbortController().signal, tainted });
    assert.ok(!r.isError, r.content as string);
    const child = bots.byName(userId, `Child ${i}`)!;
    assert.equal(child.autonomy, want, `maker ${level}${tainted ? " after outside content" : ""}`);
    assert.equal(child.createdBy, maker.id);
  }
});

test("the recruiter's « Créer »: never freer than the main bot, balanced at most, careful when proposed after outside content", () => {
  const primary = bots.primary(userId)!;
  const card = (name: string, tainted?: boolean): RecruitCard => ({
    type: "recruit", name, role: `Rôle ${name}`, why: "w", instructions: "i", skills: [], routines: [], brain: "default", brainLabel: "", task: "t",
    status: "pending", boardRole: "chore", ...(tainted ? { tainted: true } : {}), // boardRole: no handover turn is started
  });
  const make = (name: string, level: string, tainted?: boolean) => {
    bots.patch(primary.id, { autonomy: level as "careful" });
    const p = bots.byId(primary.id)!;
    const seq = rows.append(p, { kind: "card", card: card(name, tainted) }, 0).seq;
    const r = createRecruit(p, user(), seq, card(name, tainted), {});
    assert.ok(r.ok, JSON.stringify(r));
    return r.ok ? r.bot.autonomy : "";
  };
  assert.equal(make("Rita", "balanced"), "balanced");
  assert.equal(make("Remi", "careful"), "careful");
  assert.equal(make("Rose", "trusted"), "balanced");
  assert.equal(make("Raul", "trusted", true), "careful");
  bots.patch(primary.id, { autonomy: "balanced" });
});

test("bot_propose marks its card when the turn had read outside content (so « Créer » makes a careful bot)", async () => {
  const primary = bots.primary(userId)!;
  const run = recruitTools.find((t) => t.spec.name === "bot_propose")!.run;
  for (const tainted of [false, true]) {
    const name = tainted ? "Tina" : "Theo";
    const r = await run({ name, role: `Métier ${name}`, why: "w", instructions: "i", task: "t", user_asked: true }, { bot: primary, user: user(), depth: 0, signal: new AbortController().signal, tainted });
    assert.ok(!r.isError, r.content as string);
    const last = rows.list(primary.id, bots.byId(primary.id)!.generation, 500).filter((x) => x.body.kind === "card" && x.body.card.type === "recruit").at(-1)!;
    const c = (last.body as { card: RecruitCard }).card;
    assert.equal(c.name, name);
    assert.equal(c.tainted, tainted ? true : undefined);
  }
});

test("files hand out no trust: a bot file and the old team file make careful bots, whatever they say", async () => {
  const file = { format: BOT_FILE_FORMAT, version: BOT_FILE_VERSION, exportedAt: "", bot: { name: "Fichier", label: "", description: "", instructions: "x", shape: "", color: "", mode: "personal", effort: "medium", style: "", autonomy: "trusted" }, memories: [], skills: [] };
  assert.equal(importBot(userId, file).autonomy, "careful");
  const r = await call("POST", "/import/team", { sklubotTeam: 1, bots: [{ name: "Equipier", instructions: "x", autonomy: "trusted" }] });
  assert.equal(r.status, 200, r.text);
  assert.equal(bots.byName(userId, "Equipier")!.autonomy, "careful");
});
