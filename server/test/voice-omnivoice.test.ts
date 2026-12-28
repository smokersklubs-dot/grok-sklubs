import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * OmniVoice as a speech provider (server/src/voice/omnivoice.ts, routes.ts): design presets and the account's
 * own clones from the self-hosted sidecar (docker/omnivoice/), per-bot voice, preview, clone create/delete and
 * the video-studio take. The sidecar is a local fake that records every request; clone ownership is by the
 * account tag the server stamps on registration.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-omnivoice-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENAI_API_KEY", "VOICE_STT_URL", "VOICE_TTS_URL", "VOICE_KOKORO_URL"]) delete process.env[k];

const SR = 24000;
let ownerTag = "";
interface Seen { method: string; url: string; body: Buffer }
const seen: Seen[] = [];
const wavOk = () => {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + 4800, 4); h.write("WAVE", 8); h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(4800, 40);
  return Buffer.concat([h, Buffer.alloc(4800)]);
};
const sidecar = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  seen.push({ method: req.method!, url: req.url!, body });
  const json = (o: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
  if (req.url === "/") { json({ status: "ready", model_loaded: true, sample_rate: SR }); return; }
  if (req.url === "/v1/audio/voices") {
    json({ voices: [
      { id: "design:female, young, british accent", name: "Young British woman", gender: "female", language: "", kind: "design" },
      { id: "clone:aaaaaaaaaaaaaaaa", name: "Mine", gender: "", language: "", kind: "clone", owner: ownerTag },
      { id: "clone:bbbbbbbbbbbbbbbb", name: "Someone else's", gender: "", language: "", kind: "clone", owner: "u-stranger" },
    ] });
    return;
  }
  if (req.url === "/v1/audio/speech" && req.method === "POST") {
    res.setHeader("content-type", "audio/wav");
    res.setHeader("x-sample-rate", String(SR));
    res.end(wavOk());
    return;
  }
  if (req.url === "/v1/voices/clone" && req.method === "POST") { json({ id: "0123456789abcdef", name: "Mine" }); return; }
  if (req.url?.startsWith("/v1/voices/clone/") && req.method === "DELETE") { json({ deleted: "x" }); return; }
  res.statusCode = 404; res.end();
});
await new Promise<void>((r) => sidecar.listen(0, "127.0.0.1", r));
const port = (sidecar.address() as { port: number }).port;
process.env.VOICE_OMNIVOICE_URL = `http://127.0.0.1:${port}`;
after(() => sidecar.close());

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { validOmniVoice, omniOwnerTag } = await import("../src/voice/omnivoice.js");

const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const stranger = users.create("moi@ailleurs.fr", "Moi", hashPassword("mot-de-passe-test"), "fr");
ownerTag = omniOwnerTag(owner.id);
const cookieOf = (u: typeof owner) => `${SESSION_COOKIE}=${createSession(u.id).token}`;
const bot = bots.create(owner.id, { name: "Plume" });

async function call(method: string, url: string, who: typeof owner | null, body?: unknown, form?: FormData) {
  const res = await api.request(url, {
    method,
    headers: { ...(form ? {} : { "content-type": "application/json" }), ...(who ? { cookie: cookieOf(who) } : {}), origin: "https://sklubot.example", host: "sklubot.example" },
    body: form ? form : body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* audio */ }
  return { status: res.status, text, json, headers: res.headers };
}
const speechBodies = () => seen.filter((s) => s.url === "/v1/audio/speech").map((s) => JSON.parse(s.body.toString()) as any);

test("voice ids: design and clone shapes accepted, junk refused", () => {
  assert.equal(validOmniVoice("design:female, young, british accent"), true);
  assert.equal(validOmniVoice("clone:0123456789abcdef"), true);
  assert.equal(validOmniVoice("clone:XYZ"), false);
  assert.equal(validOmniVoice("design:bad\nline"), false);
  assert.equal(validOmniVoice("af_heart"), false);
  assert.equal(validOmniVoice(""), false);
});

test("voices list: designs for all, clones only the caller's; per-bot choice + preview reach the sidecar with the owner tag", async () => {
  const list = await call("GET", "/voice/omnivoice/voices", owner);
  assert.equal(list.status, 200, list.text);
  const ids = list.json.voices.map((v: any) => v.id);
  assert.ok(ids.includes("design:female, young, british accent"));
  assert.ok(ids.includes("clone:aaaaaaaaaaaaaaaa"), "own clone listed");
  assert.ok(!ids.includes("clone:bbbbbbbbbbbbbbbb"), "someone else's clone hidden");

  const bad = await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "omnivoice", voiceId: "af_heart" });
  assert.equal(bad.status, 400);

  const put = await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "omnivoice", voiceId: "design:female, young, british accent", name: "Young British woman" });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.json.choice.provider, "omnivoice");

  const before = speechBodies().length;
  const preview = await call("POST", `/bots/${bot.id}/voice/preview`, owner, { provider: "omnivoice", voiceId: "clone:aaaaaaaaaaaaaaaa" });
  assert.equal(preview.status, 200, preview.text.slice(0, 200));
  assert.match(preview.headers.get("content-type") ?? "", /audio\/wav/);
  const sent = speechBodies().slice(before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].voice, "clone:aaaaaaaaaaaaaaaa");
  assert.equal(sent[0].owner, ownerTag, "the account tag is stamped for the sidecar's ownership check");
});

test("clone create/delete round-trip and studio take with an OmniVoice voice", async () => {
  const form = new FormData();
  form.set("audio", new File([Buffer.from("RIFFfake-audio-bytes")], "voice.wav", { type: "audio/wav" }));
  form.set("name", "Ma voix");
  const refused = await call("POST", "/voice/omnivoice/clones", owner, undefined, form);
  assert.equal(refused.status, 400, "no clone without the consent attestation");
  assert.ok(!seen.some((s) => s.url === "/v1/voices/clone"), "nothing reached the engine without consent");
  form.set("consent", "true");
  const created = await call("POST", "/voice/omnivoice/clones", owner, undefined, form);
  assert.equal(created.status, 200, created.text);
  assert.equal(created.json.voiceId, "clone:0123456789abcdef");
  const post = seen.find((s) => s.url === "/v1/voices/clone" && s.method === "POST")!;
  assert.ok(post.body.includes("RIFFfake-audio-bytes"), "the sample reached the sidecar");
  assert.ok(post.body.toString().includes(ownerTag), "with the owner tag");

  const pick = await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "omnivoice", voiceId: "clone:0123456789abcdef", name: "Ma voix" });
  assert.equal(pick.status, 200, pick.text);
  const removed = await call("DELETE", "/voice/omnivoice/clones/0123456789abcdef", owner);
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.json.clearedBotChoices, 1, "the bot that spoke with the deleted clone is released");
  assert.equal((await call("GET", `/bots/${bot.id}/voice/choice`, owner)).json.choice, null);
  assert.ok(seen.some((s) => s.method === "DELETE" && s.url.includes("0123456789abcdef") && s.url.includes("owner=")));

  const take = await call("POST", `/bots/${bot.id}/voice/studio-take`, owner, { text: "Bonjour le studio", voice: "design:female, young, british accent", provider: "omnivoice" });
  assert.equal(take.status, 200, take.text);
  assert.match(take.json.path, /^audio\/studio-/);
});

test("guards: strangers and anonymous see nothing; bad clone ids refused", async () => {
  assert.equal((await call("GET", "/voice/omnivoice/voices", stranger)).status, 200, "stranger gets designs (and none of owner's clones)");
  const slist = await call("GET", "/voice/omnivoice/voices", stranger);
  assert.ok(!slist.json.voices.some((v: any) => v.id === "clone:aaaaaaaaaaaaaaaa"));
  assert.equal((await call("GET", "/voice/omnivoice/voices", null)).status, 401);
  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, stranger, { provider: "omnivoice", voiceId: "design:x" })).status, 404);
  assert.equal((await call("DELETE", "/voice/omnivoice/clones/not-a-clone", owner)).status, 404, "malformed clone ids get the non-revealing 404");
  assert.equal((await call("POST", `/bots/${bot.id}/voice/studio-take`, owner, { text: "x", voice: "clone:nope", provider: "omnivoice" })).status, 400);
});
