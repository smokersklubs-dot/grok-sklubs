import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// The media combiner (docs/COMBINEUR-MEDIAS.md): kie.ai and OpenRouter next to the existing picture and video services,
// cheapest first, a clean failure moving on to the next one, the real cost settled on the account. Fake providers only;
// a fresh data folder (the repo's own database is never opened).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-combiner-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.VIDEO_POLL_MS = "20";
process.env.KIE_POLL_MS = "20";
for (const k of ["XAI_API_KEY", "VIDEO_XAI_API_KEY", "GEMINI_API_KEY", "VIDEO_PROVIDER", "VIDEO_PROVIDERS", "IMAGE_PROVIDERS", "OPENAI_API_KEY", "IMAGE_API_KEY", "VIDEO_PRICE_USD", "IMAGE_PRICE_USD", "HOSTED_MODE",
  "KIE_API_KEY", "KIE_VIDEO_MODEL", "KIE_IMAGE_MODEL", "OPENROUTER_API_KEY", "OPENROUTER_MEDIA_API_KEY", "OPENROUTER_VIDEO_MODEL", "OPENROUTER_IMAGE_MODEL", "KIE_USD_PER_CREDIT"]) delete process.env[k];

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from("ftypisom"), Buffer.from([0, 0, 2, 0]), Buffer.from([0, 0, 0, 12]), Buffer.from("mdat"), Buffer.from("abcd")]);

const kie = { tasks: [] as any[], auth: [] as string[], fail: false, polls: 0 };
const or = { videos: [] as any[], images: [] as any[], contentAuth: [] as string[] };
const local = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString();
  const json = (v: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  // kie.ai (docs.kie.ai: createTask, recordInfo)
  if (url.pathname === "/api/v1/jobs/createTask") { const b = JSON.parse(raw); kie.tasks.push(b); kie.auth.push(String(req.headers.authorization)); return json({ code: 200, msg: "success", data: { taskId: `task_${kie.tasks.length}` } }); }
  if (url.pathname === "/api/v1/jobs/recordInfo") {
    kie.polls++;
    const id = url.searchParams.get("taskId")!;
    const task = kie.tasks[Number(id.split("_")[1]) - 1];
    if (kie.fail) return json({ code: 200, data: { taskId: id, state: "fail", failMsg: "content policy" } });
    if (kie.polls % 2 === 1) return json({ code: 200, data: { taskId: id, state: "generating", progress: 50 } });
    const file = /video|seedance/.test(task.model) ? "clip.mp4" : "pic.png";
    return json({ code: 200, data: { taskId: id, state: "success", resultJson: JSON.stringify({ resultUrls: [`${base}/files/${file}`] }), creditsConsumed: 40 } });
  }
  if (url.pathname === "/files/clip.mp4") { res.setHeader("content-type", "video/mp4"); return res.end(MP4); }
  if (url.pathname === "/files/pic.png") { res.setHeader("content-type", "image/png"); return res.end(PNG); }
  // OpenRouter (docs: POST /videos, GET /videos/{id}, GET /videos/{id}/content; POST /images)
  if (url.pathname === "/or/videos" && req.method === "POST") { or.videos.push(JSON.parse(raw)); return json({ id: "vid1", polling_url: `${base}/or/videos/vid1`, status: "pending" }, 202); }
  if (url.pathname === "/or/videos/vid1") return json({ id: "vid1", status: "completed", usage: { cost: 0.42, is_byok: false } });
  if (url.pathname === "/or/videos/vid1/content") { or.contentAuth.push(String(req.headers.authorization)); res.setHeader("content-type", "video/mp4"); return res.end(MP4); }
  if (url.pathname === "/or/images") { or.images.push(JSON.parse(raw)); return json({ created: 1, data: [{ b64_json: PNG.toString("base64"), media_type: "image/png" }], usage: { cost: 0.04 } }); }
  res.statusCode = 404; res.end();
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
const base = `http://127.0.0.1:${(local.address() as { port: number }).port}`;
after(() => { local.closeAllConnections(); local.close(); });

const sharp = (await import("sharp")).default;
const PNG = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#33aa66" } }).png().toBuffer();
const { videoServices, generateVideo } = await import("../src/video.js");
const { imageServices, imageService, imageEditService, generateImage } = await import("../src/images.js");
const { KieSkip } = await import("../src/kie.js");
const { outcomeUnknown } = await import("../src/agent/executions.js");
const { videoCost } = await import("../src/mediacost.js");
const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, Row } from "../src/shared.js";

const setKie = () => { process.env.KIE_API_KEY = "kie-fake"; process.env.KIE_BASE_URL = base; process.env.KIE_VIDEO_MODEL = "bytedance/seedance-1.5-pro"; process.env.KIE_IMAGE_MODEL = "bytedance/seedream"; };
const setOr = () => { process.env.OPENROUTER_API_KEY = "or-fake"; process.env.OPENROUTER_BASE_URL = `${base}/or`; process.env.OPENROUTER_VIDEO_MODEL = "google/veo-3.1"; process.env.OPENROUTER_IMAGE_MODEL = "bytedance-seed/seedream-4.5"; };

test("a key alone never turns a new paid service on: its model must be set too", () => {
  process.env.KIE_API_KEY = "kie-fake"; process.env.OPENROUTER_API_KEY = "or-fake";
  assert.deepEqual(videoServices(), []);
  assert.deepEqual(imageServices(), []);
  delete process.env.KIE_API_KEY; delete process.env.OPENROUTER_API_KEY;
});

test("cheapest first by default (kie.ai, OpenRouter, xAI), VIDEO_PROVIDERS / IMAGE_PROVIDERS change the order", () => {
  setKie(); setOr(); process.env.XAI_API_KEY = "xai-fake";
  assert.deepEqual(videoServices().map((v) => v.id), ["kie", "openrouter", "xai"]);
  process.env.VIDEO_PROVIDERS = "xai, openrouter"; assert.deepEqual(videoServices().map((v) => v.id), ["xai", "openrouter"]);
  process.env.VIDEO_PROVIDERS = "nonsense"; assert.deepEqual(videoServices().map((v) => v.id), ["kie", "openrouter", "xai"], "unknown names: the default order");
  delete process.env.VIDEO_PROVIDERS;
  process.env.VIDEO_PROVIDER = "openrouter"; assert.deepEqual(videoServices().map((v) => v.id), ["openrouter"], "VIDEO_PROVIDER still picks one");
  delete process.env.VIDEO_PROVIDER;
  assert.deepEqual(imageServices().map((s) => s.kind), ["kie", "openrouter", "api"]);
  assert.equal(imageService()?.kind, "kie");
  assert.equal(imageEditService()?.label, "xAI", "edits stay on the OpenAI-compatible service");
  process.env.IMAGE_PROVIDERS = "api,kie"; assert.deepEqual(imageServices().map((s) => s.kind), ["api", "kie"]);
  delete process.env.IMAGE_PROVIDERS; delete process.env.XAI_API_KEY;
  assert.equal(videoCost("kie", 8).usd, 1.2); assert.equal(videoCost("openrouter", 8).usd, 4.8, "ceilings above the dearest list prices");
});

test("kie.ai video: task, polling, download, real cost from the credits used", async () => {
  setKie(); kie.tasks.length = 0; kie.polls = 0;
  const v = await generateVideo({ prompt: "a paper boat", duration: 8, aspect: "9:16", resolution: "720p" }, videoServices()[0]);
  assert.equal(v.provider, "kie");
  assert.equal(v.costUsd, 0.2, "40 credits × 0.005 $");
  assert.deepEqual(kie.tasks[0], { model: "bytedance/seedance-1.5-pro", input: { prompt: "a paper boat", generate_audio: true, aspect_ratio: "9:16", resolution: "720p", duration: 8 } });
  assert.equal(kie.auth[0], "Bearer kie-fake");
  process.env.KIE_USD_PER_CREDIT = "0.004"; kie.polls = 0;
  assert.equal((await generateVideo({ prompt: "x" }, videoServices()[0])).costUsd, 0.16); delete process.env.KIE_USD_PER_CREDIT;
});

test("kie.ai: a start picture skips it cleanly (nothing sent, not an unknown outcome), a failed task says why", async () => {
  setKie(); const before = kie.tasks.length;
  const err = await generateVideo({ prompt: "x", image: { mime: "image/png", data: PNG } }, videoServices()[0]).catch((e) => e);
  assert.ok(err instanceof KieSkip); assert.equal(kie.tasks.length, before, "nothing sent");
  assert.equal(outcomeUnknown(err, false), false, "the next service may run");
  kie.fail = true;
  await assert.rejects(generateVideo({ prompt: "x" }, videoServices()[0]), /content policy/);
  kie.fail = false;
});

test("OpenRouter video: job, completed, content downloaded with the key, usage.cost kept", async () => {
  delete process.env.KIE_API_KEY; setOr();
  const v = await generateVideo({ prompt: "a fox", duration: 6, image: { mime: "image/png", data: PNG } }, videoServices()[0]);
  assert.equal(v.provider, "openrouter"); assert.equal(v.costUsd, 0.42);
  assert.equal(or.videos[0].model, "google/veo-3.1"); assert.equal(or.videos[0].duration, 6);
  assert.equal(or.videos[0].frame_images[0].frame_type, "first_frame");
  assert.match(or.videos[0].frame_images[0].image_url.url, /^data:image\/png;base64,/);
  assert.equal(or.contentAuth[0], "Bearer or-fake");
});

test("pictures: kie.ai and OpenRouter return the picture and its real cost", async () => {
  setKie(); setOr(); kie.polls = 0;
  const [k, o] = imageServices();
  const a = await generateImage("a red fox", undefined, k);
  assert.equal(a.mime, "image/png"); assert.equal(a.costUsd, 0.2);
  assert.deepEqual(kie.tasks.at(-1), { model: "bytedance/seedream", input: { prompt: "a red fox" } });
  const b = await generateImage("a blue fox", undefined, o);
  assert.equal(b.costUsd, 0.04); assert.deepEqual(or.images[0], { model: "bytedance-seed/seedream-4.5", prompt: "a blue fox" });
});

// ── End to end: the image tool tries kie.ai, which fails, then OpenRouter, and settles OpenRouter's real cost ──
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
    const last = req.messages[req.messages.length - 1];
    const results = last.content.filter((b) => b.type === "tool_result");
    const texts = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text);
    let content: Block[];
    if (results.length && !texts.length) { const r = results[0]; content = [{ type: "text", text: `Tool said: ${r.type === "tool_result" ? r.content.map((c) => (c.type === "text" ? c.text : "")).join(" ") : ""}` }]; }
    else {
      const said = (texts[texts.length - 1] ?? "").replace(/^(\[[^\]\n]*\]\n)+/, "");
      const m = /call (\w+) (\{.*\})\s*$/.exec(said);
      content = m ? [{ type: "tool_use", id: `c${Date.now()}`, name: m[1], input: JSON.parse(m[2]) }] : [{ type: "text", text: `Echo: ${said}` }];
    }
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: "script-1", usage };
  },
});
let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const rowsOf = async (botId: string): Promise<Row[]> => (await call("GET", `/bots/${botId}/rows`)).json.rows;
async function until<T>(probe: () => Promise<T | undefined | false | null>, label: string): Promise<T> {
  for (let i = 0; i < 1200; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}

test("image_generate: kie.ai fails, OpenRouter takes over, the account is charged OpenRouter's real cost only", async () => {
  setKie(); setOr(); kie.fail = true; const orBefore = or.images.length;
  const r = await call("POST", "/auth/signup", { email: "noa@example.com", name: "Noa", password: "mot-de-passe-test", locale: "fr" });
  assert.equal(r.status, 200, r.text);
  const bot: Bot = (await call("GET", "/bots")).json.bots.find((b: Bot) => b.primary);
  await call("PATCH", `/bots/${bot.id}`, { model: "script:script-1" });
  await call("POST", `/bots/${bot.id}/messages`, { text: 'call image_generate {"prompt": "a green fox", "filename": "renard"}' });
  const card = await until(async () => { const x = (await rowsOf(bot.id)).find((y) => y.body.kind === "card" && y.body.card.type === "approval" && y.body.card.status === "pending"); return x?.body.kind === "card" && x.body.card.type === "approval" ? x.body.card : null; }, "approval card");
  await call("POST", `/approvals/${card.approvalId}`, { decision: "allow" });
  const reply = await until(async () => { const x = [...(await rowsOf(bot.id))].reverse().find((y) => y.body.kind === "message" && y.body.role === "assistant" && y.body.text.includes("Tool said")); return x?.body.kind === "message" ? x.body.text : null; }, "tool reply");
  assert.match(reply, /Created and shown/);
  assert.match(reply, /kie\.ai: kie\.ai could not make it: content policy/);
  assert.equal(or.images.length, orBefore + 1);
  const spends = q.all<{ provider: string; status: string; actual: number | null }>("SELECT provider, status, actual_micros AS actual FROM tool_spend WHERE tool = 'image' ORDER BY created_at");
  assert.deepEqual(spends.map((s) => [s.provider, s.status]), [["kie", "released"], ["openrouter", "settled"]]);
  assert.equal(spends[1].actual, 40_000, "0.04 $ in micro-dollars");
  kie.fail = false;
});
