import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// MED03 (image edit with mask and references), daily image cap, MED08 (video resolution), MED09 (several reference
// images). Every provider call goes to a fake fetch: the request bodies are checked against the documented shapes.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-media-edit-"));
process.env.SESSION_SECRET = "media-edit-secret-media-edit-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const k of ["IMAGE_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "IMAGE_BASE_URL", "IMAGE_EDIT_API", "IMAGE_DAILY_MAX", "VIDEO_PROVIDER", "GEMINI_API_KEY", "HOSTED_MODE"]) delete process.env[k];

const { editApiOf, editImage, EditRefused, XAI_EDIT_REFS_MAX } = await import("../src/imageedit.js");
const { imageCapLeft, countImage, IMAGE_DAILY_DEFAULT } = await import("../src/imagecap.js");
const { imageEditTools } = await import("../src/agent/tools-imageedit.js");
const { imageTool, videoTools } = await import("../src/agent/tools-media.js");
const { generateVideo, videoRefsMax } = await import("../src/video.js");
const { users, bots } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");
import type { ToolContext } from "../src/agent/tools.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const realFetch = globalThis.fetch;
const sent: { url: string; body: any; headers: Record<string, string> }[] = [];
let reply: (url: string, body: any) => Response = () => Response.json({ data: [{ b64_json: PNG.toString("base64") }] });
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  sent.push({ url, body, headers: init?.headers ?? {} });
  return reply(url, body);
}) as typeof fetch;
after(() => { globalThis.fetch = realFetch; });

const alice = users.create("alice-edit@example.test", "Alice", "x", "fr");
const bot = bots.create(alice.id, { name: "Ada" });
const ctx = (): ToolContext => ({ bot: bots.byId(bot.id)!, user: users.byId(alice.id)!, depth: 0, signal: new AbortController().signal });
storeBytes(bot.id, "images", "photo.png", PNG);
storeBytes(bot.id, "images", "masque.png", PNG);
storeBytes(bot.id, "images", "ref1.png", PNG);
storeBytes(bot.id, "images", "ref2.png", PNG);
const xai = { baseUrl: "https://api.x.ai/v1", apiKey: "sk-fake-for-tests", model: "grok-imagine-image-2.0" };
const openai = { baseUrl: "https://api.openai.com/v1", apiKey: "sk-fake-for-tests", model: "gpt-image-2.5-flare" };
const img = { mime: "image/png", data: PNG };

test("MED03: which edit API a configured image service speaks; an unknown gateway has none unless told", () => {
  assert.equal(editApiOf(xai), "xai");
  assert.equal(editApiOf({ ...xai, baseUrl: "https://us.api.x.ai/v1" }), "xai");
  assert.equal(editApiOf(openai), "openai");
  assert.equal(editApiOf({ ...openai, baseUrl: "https://gateway.example/v1" }), null);
  process.env.IMAGE_EDIT_API = "openai";
  assert.equal(editApiOf({ ...openai, baseUrl: "https://gateway.example/v1" }), "openai");
  delete process.env.IMAGE_EDIT_API;
});

test("MED03: OpenAI edit = JSON images[] + mask; xAI edit = image / images[] and a clean refusal for a mask", async () => {
  sent.length = 0;
  const out = await editImage({ prompt: "remplace le ciel", image: img, mask: img, references: [img] }, openai);
  assert.ok(out.bytes.length > 0);
  const o = sent[0];
  assert.equal(o.url, "https://api.openai.com/v1/images/edits");
  assert.equal(o.body.images.length, 2);
  assert.match(o.body.images[0].image_url, /^data:image\/png;base64,/);
  assert.match(o.body.mask.image_url, /^data:image\/png;base64,/);
  assert.equal(o.body.prompt, "remplace le ciel");
  sent.length = 0;
  await editImage({ prompt: "en croquis", image: img }, xai);
  assert.equal(sent[0].url, "https://api.x.ai/v1/images/edits");
  assert.equal(sent[0].body.model, "grok-imagine-image-2.0");
  assert.match(sent[0].body.image.url, /^data:image\/png;base64,/);
  assert.equal(sent[0].body.images, undefined);
  assert.equal(sent[0].body.response_format, "b64_json");
  sent.length = 0;
  await editImage({ prompt: "<IMAGE_0> avec le chapeau de <IMAGE_1>", image: img, references: [img] }, xai);
  assert.equal(sent[0].body.images.length, 2);
  assert.equal(sent[0].body.image, undefined, "image and images are mutually exclusive");
  sent.length = 0;
  await assert.rejects(editImage({ prompt: "x", image: img, mask: img }, xai), (e: unknown) => e instanceof EditRefused && /mask/.test((e as Error).message));
  assert.equal(sent.length, 0, "nothing sent, nothing billed");
  await assert.rejects(editImage({ prompt: "x", image: img, references: Array(XAI_EDIT_REFS_MAX + 1).fill(img) }, xai), EditRefused);
  reply = () => new Response("bad", { status: 400 });
  await assert.rejects(editImage({ prompt: "x", image: img }, openai), /answered 400/);
  reply = () => Response.json({ data: [{ b64_json: PNG.toString("base64") }] });
});

test("MED03: image_edit tool — library pictures in, the edit saved and shown, refusal without an edit API", async () => {
  process.env.XAI_API_KEY = "sk-fake-for-tests";
  const tool = imageEditTools(alice.id).find((t) => t.spec.name === "image_edit")!;
  assert.ok(tool, "offered when an image service is set up");
  sent.length = 0;
  const r = await tool.run({ prompt: "<IMAGE_0> avec <IMAGE_1>", image: "~/files/images/photo.png", references: ["images/ref1.png"], filename: "retouche" }, ctx());
  assert.equal(r.isError, undefined, String(r.content));
  assert.match(String(r.content), /retouche/);
  assert.match(String(r.content), /photo\.png/, "provenance: which picture was edited");
  const masked = await tool.run({ prompt: "x", image: "images/photo.png", mask: "images/masque.png" }, ctx());
  assert.equal(masked.isError, true);
  assert.match(String(masked.content), /mask/i);
  const missing = await tool.run({ prompt: "x", image: "images/nope.png" }, ctx());
  assert.equal(missing.isError, true);
  delete process.env.XAI_API_KEY;
  process.env.IMAGE_API_KEY = "sk-fake-for-tests"; process.env.IMAGE_BASE_URL = "https://gateway.example/v1";
  const none = await tool.run({ prompt: "x", image: "images/photo.png" }, ctx());
  assert.equal(none.isError, true);
  assert.match(String(none.content), /cannot edit pictures/);
  delete process.env.IMAGE_API_KEY; delete process.env.IMAGE_BASE_URL;
});

test("daily image cap: counted per account, refused cleanly when reached (generate and edit)", async () => {
  process.env.IMAGE_DAILY_MAX = "2";
  const bob = users.create("bob-cap@example.test", "Bob", "x", "en");
  assert.equal(imageCapLeft(bob.id), 2);
  countImage(bob.id); countImage(bob.id);
  assert.equal(imageCapLeft(bob.id), 0);
  process.env.XAI_API_KEY = "sk-fake-for-tests";
  const bobBot = bots.create(bob.id, { name: "Bea" });
  const c = { bot: bobBot, user: bob, depth: 0, signal: new AbortController().signal } as ToolContext;
  const gen = await imageTool.run({ prompt: "un chat" }, c);
  assert.equal(gen.isError, true);
  assert.match(String(gen.content), /daily limit of 2 pictures/);
  delete process.env.IMAGE_DAILY_MAX;
  assert.equal(imageCapLeft(bob.id), IMAGE_DAILY_DEFAULT - 2);
  process.env.IMAGE_DAILY_MAX = "0";
  assert.equal(imageCapLeft(bob.id), Infinity, "0 = no daily limit");
  delete process.env.IMAGE_DAILY_MAX; delete process.env.XAI_API_KEY;
});

test("MED08 / MED09: xAI video gets the resolution and several reference images in the documented fields", async () => {
  process.env.VIDEO_POLL_MS = "1";
  reply = (url) => url.endsWith("/videos/generations") ? Response.json({ request_id: "req_1" })
    : url.includes("/videos/req_1") ? Response.json({ status: "done", video: { url: "https://vidgen.x.ai/v.mp4" }, usage: { cost_in_usd_ticks: 8_000_000_000 } })
    : new Response(Buffer.from("mp4data"), { status: 200 });
  sent.length = 0;
  const svc = { id: "xai" as const, label: "xAI", model: "grok-imagine-video-1.5", baseUrl: "https://api.x.ai/v1", apiKey: "sk-fake-for-tests" };
  const v = await generateVideo({ prompt: "<IMAGE_0> danse avec <IMAGE_1>", resolution: "720p", references: [img, img] }, svc).catch((e) => e);
  const start = sent.find((s) => s.url.endsWith("/videos/generations"))!;
  assert.equal(start.body.resolution, "720p");
  assert.equal(start.body.reference_images.length, 2);
  assert.match(start.body.reference_images[0].url, /^data:image\/png;base64,/);
  assert.ok(!(v instanceof Error) || /download/.test(v.message), String(v));
  assert.equal(videoRefsMax("grok-imagine-video-1.5"), 14);
  assert.equal(videoRefsMax("grok-imagine-video"), 7);
  // Too many references, or 1080p with references (docs: up to 720p): refused before anything is sent.
  sent.length = 0;
  await assert.rejects(generateVideo({ prompt: "x", references: Array(8).fill(img) }, { ...svc, model: "grok-imagine-video" }), /7 reference pictures/);
  await assert.rejects(generateVideo({ prompt: "x", resolution: "1080p", references: [img] }, svc), /720p/);
  assert.equal(sent.length, 0);
  const tool = videoTools.find((t) => t.spec.name === "video_generate")!;
  const props = tool.spec.inputSchema.properties as Record<string, any>;
  assert.deepEqual(props.resolution.enum, ["480p", "720p", "1080p"]);
  assert.equal(props.reference_images.type, "array");
  delete process.env.VIDEO_POLL_MS;
});
