// F18 hard block (docs/STUDIO-VIDEO.md): while a studio plan waits for the owner's approval, the paid generation tools
// refuse anything for that video (no price card, no reservation, no call), with a French remedy; after the owner's
// approval they work again, and paid tools away from a pending plan are never affected.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-paid-"));
process.env.SESSION_SECRET = "paid-guard-tests-local-secret-0000";
process.env.NO_SCHEDULER = "1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["XAI_API_KEY", "VIDEO_XAI_API_KEY", "GEMINI_API_KEY", "VIDEO_PROVIDER", "OPENAI_API_KEY", "IMAGE_API_KEY", "VIDEO_PRICE_USD", "IMAGE_PRICE_USD", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

// A fake picture service: it counts the calls, so the test sees that nothing reached it while the plan waited.
let calls = 0;
const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
const server = createServer((req, res) => {
  calls++;
  req.resume();
  req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data: [{ b64_json: png.toString("base64") }] })); });
});
await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
process.env.IMAGE_API_KEY = "sk-fake-for-tests";
process.env.IMAGE_BASE_URL = `${base}/img`;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { pageVersions } = await import("../src/pagefiles.js");
const { studioPlanTool } = await import("../src/studioplantools.js");
const { imageTool } = await import("../src/agent/tools-media.js");
const { imageEditTools } = await import("../src/agent/tools-imageedit.js");
const { pendingPlanBlock, RECENT_MS } = await import("../src/studiopaidguard.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

const signup = await call("POST", "/auth/signup", { email: "paid@example.com", name: "Paid", password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
assert.equal(signup.status, 200, signup.text);
const owner = users.byId(signup.json.user.id)!;
const bot = bots.list(owner.id).find(x => x.kind === "agent")!;
const other = bots.create(owner.id, { name: "Autre" });
const context = (b = bot) => ({ bot: b, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" as const });
const shots = [
  { narration: "Un jardin partagé pour tout le quartier.", visual: "Le jardin", source: "graphic", preset: "title-pop", values: { title: "Le jardin" } },
  { narration: "Des familles qui récoltent ensemble.", visual: "Familles au jardin", source: "ai" },
];
const spend = () => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM tool_spend")!.n;

test("a pending plan blocks paid pictures for its video, without a card, a reservation or a call; approval lifts it", async () => {
  const made = await studioPlanTool.run({ title: "Jardin", aspect: "vertical", target_seconds: 15, hook: "Un jardin", presenter: "none", music: false, shots }, context() as any);
  assert.ok(!made.isError, String(made.content));
  const name = /artifact-video-[a-f0-9-]{36}/.exec(String(made.content))![0];
  const before = spend();

  // Named or not, the paid picture is refused while the plan waits: no price card is shown, nothing is reserved.
  assert.equal(imageTool.gate!({ prompt: "familles", studio_project: name }, { botId: bot.id, tainted: false }), null, "no price card");
  for (const args of [{ prompt: "familles", studio_project: name }, { prompt: "familles" }]) {
    const out = await imageTool.run(args, context() as any);
    assert.equal(out.isError, true);
    assert.match(String(out.content), /Valide d'abord le scénario/);
    assert.equal(out.summary, "valide d'abord le scénario");
  }
  const edit = imageEditTools(owner.id)[0];
  assert.equal(edit.gate!({ prompt: "x", image: "images/a.png" }, { botId: bot.id, tainted: false }), null);
  assert.match(String((await edit.run({ prompt: "x", image: "images/a.png" }, context() as any)).content), /Valide d'abord le scénario/);
  assert.equal(calls, 0, "the picture service was never called");
  assert.equal(spend(), before, "nothing reserved");

  // Another bot of the same owner, with no studio project, is not affected (and its card still shows the price).
  assert.ok(imageTool.gate!({ prompt: "un renard" }, { botId: other.id, tainted: false }), "price card away from the plan");
  const free = await imageTool.run({ prompt: "un renard", filename: "renard" }, context(other) as any);
  assert.ok(!free.isError, String(free.content));
  assert.equal(calls, 1);

  // The owner approves the plan in the studio: the paid picture goes through again (with its card).
  const key = name.slice("artifact-video-".length);
  const head = pageVersions.list(bot.id, "artifacts/" + name + ".html")[0].id;
  const approved = await call("POST", `/bots/${bot.id}/video-studio/plan`, { key, version: head, action: "approve" });
  assert.equal(approved.status, 200, approved.text);
  assert.equal(pendingPlanBlock(bot.id, name), null);
  assert.ok(imageTool.gate!({ prompt: "familles", studio_project: name }, { botId: bot.id, tainted: false }), "the price card is back");
  const after = await imageTool.run({ prompt: "familles", filename: "familles", studio_project: name }, context() as any);
  assert.ok(!after.isError, String(after.content));
  assert.equal(calls, 2);
});

test("the recent-project rule: a pending plan saved long ago only blocks when the bot names it", async () => {
  const made = await studioPlanTool.run({ title: "Vieux", aspect: "vertical", target_seconds: 15, hook: "Vieux", presenter: "none", music: false, shots }, context(other) as any);
  const name = /artifact-video-[a-f0-9-]{36}/.exec(String(made.content))![0];
  assert.ok(pendingPlanBlock(other.id), "just saved: the conversation is about it");
  const later = Date.now() + RECENT_MS + 60_000;
  assert.equal(pendingPlanBlock(other.id, undefined, later), null, "hours later, an unrelated picture is not blocked");
  assert.equal(pendingPlanBlock(other.id, name, later)?.project, name, "named, it is still blocked");
  assert.equal(pendingPlanBlock(other.id, "artifact-video-not-a-project", later), null, "an unknown name is ignored");
  server.close();
});
