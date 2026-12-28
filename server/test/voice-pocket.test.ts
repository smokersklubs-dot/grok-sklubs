import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Pocket TTS as a speech provider (server/src/voice/pocket.ts): catalog voices per language + account clones
// from the self-hosted sidecar (docker/pocket/), per-bot voice, preview, clone create/delete, studio take.
// CPU-realtime measured in the lab (docker/pocket/NOTICE.md); here the sidecar is a recording fake.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-pocket-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
for (const k of ["OPEN_SIGNUP", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENAI_API_KEY", "VOICE_STT_URL", "VOICE_TTS_URL", "VOICE_KOKORO_URL", "VOICE_OMNIVOICE_URL"]) delete process.env[k];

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
  if (req.url === "/") { json({ status: "ready", binary: true, cloning: false, languages: {}, clones: 0 }); return; }
  if (req.url === "/v1/audio/voices") {
    json({ voices: [
      { id: "estelle", name: "Estelle", language: "fr", gender: "female", kind: "catalog" },
      { id: "daan", name: "Daan", language: "nl", gender: "male", kind: "catalog" },
      { id: "alba", name: "Alba", language: "en", gender: "female", kind: "catalog" },
      // An image built before these two were taken out still lists them.
      { id: "cosette", name: "Cosette", language: "en", gender: "female", kind: "catalog" },
      { id: "jean", name: "Jean", language: "en", gender: "male", kind: "catalog" },
      { id: "clone:aaaaaaaaaaaaaaaa", name: "Mine", language: "fr", gender: "", kind: "clone", owner: ownerTag },
      { id: "clone:bbbbbbbbbbbbbbbb", name: "Someone else's", language: "fr", gender: "", kind: "clone", owner: "u-stranger" },
    ] });
    return;
  }
  if (req.url === "/v1/audio/speech" && req.method === "POST") {
    res.setHeader("content-type", "audio/wav");
    res.end(wavOk());
    return;
  }
  if (req.url === "/v1/voices/clone" && req.method === "POST") { json({ id: "0123456789abcdef", name: "Mine" }); return; }
  if (req.url?.startsWith("/v1/voices/clone/") && req.method === "DELETE") { json({ deleted: "x" }); return; }
  res.statusCode = 404; res.end();
});
await new Promise<void>((r) => sidecar.listen(0, "127.0.0.1", r));
const port = (sidecar.address() as { port: number }).port;
process.env.VOICE_POCKET_URL = `http://127.0.0.1:${port}`;
after(() => sidecar.close());

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { validPocketVoice, pocketDefaultVoice } = await import("../src/voice/pocket.js");
const { omniOwnerTag } = await import("../src/voice/omnivoice.js");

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

test("voice ids: catalog per language and clones accepted, junk refused", () => {
  assert.equal(validPocketVoice("fr:estelle"), true);
  assert.equal(validPocketVoice("nl:daan"), true, "Dutch catalog voice (upstream default for nl)");
  assert.equal(pocketDefaultVoice("nl"), "nl:daan");
  assert.equal(validPocketVoice("clone:0123456789abcdef"), true);
  assert.equal(validPocketVoice("estelle"), false);
  assert.equal(validPocketVoice("xx:estelle"), false);
  assert.equal(validPocketVoice("clone:XYZ"), false);
});

test("voices list, per-bot choice and preview reach the sidecar with language and owner tag", async () => {
  const list = await call("GET", "/voice/pocket/voices", owner);
  assert.equal(list.status, 200, list.text);
  const ids = list.json.voices.map((v: any) => v.id);
  assert.ok(ids.includes("fr:estelle"));
  assert.ok(ids.includes("nl:daan"), "Dutch catalog voice listed");
  assert.ok(ids.includes("clone:aaaaaaaaaaaaaaaa"), "own clone listed");
  assert.ok(!ids.includes("clone:bbbbbbbbbbbbbbbb"), "someone else's clone hidden");

  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "pocket", voiceId: "estelle" })).status, 400);
  const put = await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "pocket", voiceId: "fr:estelle", name: "Estelle" });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.json.choice.provider, "pocket");

  const before = speechBodies().length;
  const preview = await call("POST", `/bots/${bot.id}/voice/preview`, owner, { provider: "pocket", voiceId: "fr:estelle" });
  assert.equal(preview.status, 200, preview.text.slice(0, 200));
  const sent = speechBodies().slice(before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].voice, "estelle");
  assert.equal(sent[0].language, "fr");
  assert.equal(sent[0].owner, ownerTag);
});

// Kyutai's page of voices marks its expresso/ (cosette) and ears/ (jean) folders « Non-commercial use only ».
test("the voices licensed for non-commercial use only are neither offered nor spoken; a bot set on one speaks with Alba", async () => {
  const { POCKET_CATALOG } = await import("../src/voice/pocket.js");
  const { voiceSettings, ttsFor } = await import("../src/voice/providers.js");
  const { q } = await import("../src/db.js");
  for (const name of ["cosette", "jean"]) {
    assert.equal(validPocketVoice(`en:${name}`), false, name);
    assert.equal(validPocketVoice(`fr:${name}`), false, name);
    assert.ok(!POCKET_CATALOG.some((v) => v.id === name), name);
    assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "pocket", voiceId: `en:${name}` })).status, 400);
  }
  const ids = (await call("GET", "/voice/pocket/voices", owner)).json.voices.map((v: any) => v.id);
  assert.ok(ids.includes("en:alba") && !ids.includes("en:cosette") && !ids.includes("en:jean"), ids.join());

  const set = bots.create(owner.id, { name: "Déjà réglé" });
  q.run("INSERT INTO bot_voices (bot_id, provider, voice_id, name, author, language, updated_at) VALUES (?, 'pocket', 'en:cosette', 'Cosette', '', 'en', 1)", set.id);
  const choice = (await call("GET", `/bots/${set.id}/voice/choice`, owner)).json.choice;
  assert.deepEqual([choice.voiceId, choice.name], ["en:alba", "Alba"]);
  const before = speechBodies().length;
  await ttsFor(owner.id, { botId: set.id })!("Hello.");
  assert.deepEqual(speechBodies().slice(before).map((b) => b.voice), ["alba"]);

  const saved = q.get<{ voice: string }>("SELECT voice FROM settings WHERE user_id = ?", stranger.id)?.voice;
  q.run("UPDATE settings SET voice = ? WHERE user_id = ?", JSON.stringify({ tts: { provider: "pocket", voice: "en:jean" } }), stranger.id);
  assert.equal(voiceSettings(stranger.id).tts.voice, "en:alba");
  q.run("UPDATE settings SET voice = ? WHERE user_id = ?", saved ?? "{}", stranger.id);
});

test("the sidecar lists the same voices as the server and refuses any other name", { skip: spawnSync("python3", ["--version"]).status !== 0 && "python3 is not installed" }, async () => {
  const { POCKET_CATALOG } = await import("../src/voice/pocket.js");
  // server.py with its web framework and its engine replaced: only its own catalog and its /v1/audio/speech check run.
  const script = `
import importlib.util, json, sys, types
class HTTPException(Exception):
    def __init__(self, status, detail=""): self.status_code = status
class App:
    def __init__(self, **k): pass
    def __getattr__(self, _): return lambda *a, **k: (lambda f: f)
stub = types.ModuleType("fastapi"); stub.FastAPI = App; stub.HTTPException = HTTPException; stub.UploadFile = object
stub.File = stub.Form = lambda *a, **k: None
answers = types.ModuleType("fastapi.responses"); answers.Response = object
sys.modules["fastapi"] = stub; sys.modules["fastapi.responses"] = answers
spec = importlib.util.spec_from_file_location("sidecar", sys.argv[1]); s = importlib.util.module_from_spec(spec); spec.loader.exec_module(s)
def engine(language): raise RuntimeError("engine")
s._serve_for = engine
def ask(voice):
    try: s.speech({"input": "hello", "voice": voice, "language": "en"})
    except HTTPException as e: return e.status_code
    except RuntimeError as e: return str(e)
names = [v["id"] for v in s.CATALOG]
print(json.dumps({"names": names, "ask": {v: ask(v) for v in ["alba", "cosette", "jean", "hf://kyutai/tts-voices/expresso/x.wav", ""]}}))
`;
  const file = path.join(import.meta.dirname, "..", "..", "docker", "pocket", "server.py");
  const r = spawnSync("python3", ["-I", "-B", "-c", script, file], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout) as { names: string[]; ask: Record<string, unknown> };
  assert.deepEqual(out.names, POCKET_CATALOG.map((v) => v.id));
  assert.deepEqual(out.ask, { alba: "engine", cosette: 400, jean: 400, "hf://kyutai/tts-voices/expresso/x.wav": 400, "": 400 });
});

test("clone create/delete round-trip and studio take with a Pocket voice", async () => {
  const form = new FormData();
  form.set("audio", new File([Buffer.from("RIFFfake-audio-bytes")], "voice.wav", { type: "audio/wav" }));
  form.set("name", "Ma voix");
  form.set("language", "fr");
  const refused = await call("POST", "/voice/pocket/clones", owner, undefined, form);
  assert.equal(refused.status, 400, "no clone without the consent attestation");
  assert.ok(!seen.some((s) => s.url === "/v1/voices/clone"), "nothing reached the engine without consent");
  form.set("consent", "true");
  const created = await call("POST", "/voice/pocket/clones", owner, undefined, form);
  assert.equal(created.status, 200, created.text);
  assert.equal(created.json.voiceId, "clone:0123456789abcdef");
  const post = seen.find((s) => s.url === "/v1/voices/clone" && s.method === "POST")!;
  assert.ok(post.body.includes("RIFFfake-audio-bytes"));
  assert.ok(post.body.toString().includes(ownerTag));

  const pick = await call("PUT", `/bots/${bot.id}/voice/choice`, owner, { provider: "pocket", voiceId: "clone:0123456789abcdef", name: "Ma voix" });
  assert.equal(pick.status, 200, pick.text);
  const removed = await call("DELETE", "/voice/pocket/clones/0123456789abcdef", owner);
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.json.clearedBotChoices, 1, "the bot that spoke with the deleted clone is released");
  assert.equal((await call("GET", `/bots/${bot.id}/voice/choice`, owner)).json.choice, null);

  const take = await call("POST", `/bots/${bot.id}/voice/studio-take`, owner, { text: "Bonjour le studio", voice: "fr:estelle", provider: "pocket" });
  assert.equal(take.status, 200, take.text);
  assert.match(take.json.path, /^audio\/studio-/);
});

test("internal engine: with no account TTS configured, the bundled Pocket sidecar speaks by default (bot language)", async () => {
  const { ttsFor, voiceStatus } = await import("../src/voice/providers.js");
  const plain = bots.create(owner.id, { name: "SansVoix" });
  const before = speechBodies().length;
  const tts = ttsFor(owner.id, { botId: plain.id });
  assert.ok(tts, "a TTS exists without any account setting");
  const wav = await tts("Bonjour, ceci est un essai.");
  assert.ok(wav.length > 44);
  const sent = speechBodies().slice(before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].voice, "estelle", "French default voice for a French account");
  assert.equal(sent[0].language, "fr");
  assert.equal(voiceStatus(owner.id, plain.id).tts, "pocket");
});

test("guards: strangers see no owner clone, anonymous 401, bad ids refused", async () => {
  const slist = await call("GET", "/voice/pocket/voices", stranger);
  assert.equal(slist.status, 200);
  assert.ok(!slist.json.voices.some((v: any) => v.id === "clone:aaaaaaaaaaaaaaaa"));
  assert.equal((await call("GET", "/voice/pocket/voices", null)).status, 401);
  assert.equal((await call("PUT", `/bots/${bot.id}/voice/choice`, stranger, { provider: "pocket", voiceId: "fr:estelle" })).status, 404);
  assert.equal((await call("DELETE", "/voice/pocket/clones/not-a-clone", owner)).status, 404);
});

// Last: it deletes the owner's account. App Store / Google Play: the account's voice clones go with it, nobody else's.
test("account deletion removes the account's own clones from the engine, and only those", async () => {
  seen.length = 0;
  const gone = await call("DELETE", "/account", owner, { password: "mot-de-passe-test" });
  assert.equal(gone.status, 200, gone.text);
  const deletes = seen.filter((s) => s.method === "DELETE");
  assert.ok(deletes.some((s) => s.url.startsWith("/v1/voices/clone/aaaaaaaaaaaaaaaa?") && s.url.includes(`owner=${encodeURIComponent(ownerTag)}`)), "the owner's clone is deleted");
  assert.ok(!deletes.some((s) => s.url.includes("bbbbbbbbbbbbbbbb")), "another account's clone is left alone");
  assert.equal(users.byId(owner.id), null, "the account itself is gone");
});
