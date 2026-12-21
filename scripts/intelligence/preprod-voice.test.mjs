import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { devNull } from "node:os";
import { probe, requireProfile } from "./preprod-voice.mjs";
import * as codec from "../../server/src/voice/vad.ts";
import { whisperFields } from "../../server/src/voice/whisper-context.ts";

const expected = "b".repeat(40);
const env = {
  MAX_DESKTOPS: "0", OPEN_SIGNUP: "0", SKLUBOT_PREPROD_VOICE: "1",
  SKLUBOT_FAST_VOICE_STT: "1", SKLUBOT_FAST_COMPUTER_OBSERVATION: "1", SKLUBOT_LIVE_TEXT: "1",
  VOICE_LOCAL: "1", VOICE_STT_PROVIDER: "whisper-cpp", VOICE_TTS_PROVIDER: "piper",
  VOICE_STT_URL: "http://whisper:8080", VOICE_TTS_URL: "http://piper:5000",
  VOICE_POCKET: "0", VOICE_KOKORO: "0", VOICE_OMNIVOICE: "0", SKLUBOT_REALTIME_INTERNAL: "0",
};
const input = { env, expected, languages: ["fra","eng"], codec, whisperFields };
const healthy = () => Response.json({ ok: true, status: "ok", commit: expected });

test("private voice probe refuses wrong profile, wrong build and missing French OCR before speech", async () => {
  let calls = 0;
  const request = async () => { calls++; return healthy(); };
  for (const [k,v] of Object.entries(env)) {
    await assert.rejects(probe({ ...input, env: { ...env, [k]: v + "-changed" }, request }), /profile:/);
  }
  await assert.rejects(probe({ ...input, expected: "unknown", request }), /expected-commit/);
  await assert.rejects(probe({ ...input, languages: ["eng"], request }), /ocr-languages/);
  assert.equal(calls, 0);
  await assert.rejects(probe({ ...input, expected: "c".repeat(40), request }), /health-or-commit/);
  assert.equal(calls, 1);
});

test("voice preprod checks French command and Stop on separate PCM samples without sending a device request", async () => {
  let index = 0;
  const request = async (url, init) => {
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    if (url === "http://127.0.0.1:3000/api/health") return healthy();
    if (url === "http://piper:5000/synthesize") {
      const phrase = JSON.parse(init.body);
      assert.equal(phrase.voice, "fr_FR-siwis-medium");
      assert.equal(phrase.text, index === 0 ? "Bonjour, ouvre le projet." : "Arrête !");
      return new Response(codec.wavOf(new Int16Array(11025).fill(4500), 22050));
    }
    assert.equal(url, "http://whisper:8080/inference");
    assert.equal(init.body.get("language"), "fr");
    assert.ok(Number(init.body.get("audio_ctx")) > 0);
    const audio = Buffer.from(await init.body.get("file").arrayBuffer());
    assert.equal(audio.readUInt32LE(24), 16000);
    return Response.json({ text: index++ === 0 ? "Bonjour, ouvre le projet." : "Arrête !" });
  };
  const report = await probe({ ...input, request });
  assert.deepEqual(report.samples.map(s => s.kind), ["command","stop"]);
  assert.equal(index, 2);
  assert.doesNotMatch(JSON.stringify(report), /Bonjour|Arrête|http:/);
  index = 0;
  await assert.rejects(probe({ ...input, request: async (url,init) => {
    const reply = await request(url, init);
    return index === 2 ? Response.json({ text: "N'arrête pas." }) : reply;
  } }), /recognition:stop/);
});

test("preprod rejects unhealthy application, corrupt speech and silent speech", async () => {
  await assert.rejects(probe({ ...input, request: async () => Response.json({ ok: true, status: "degraded", commit: expected }) }), /health-or-commit/);
  for (const bytes of [Buffer.alloc(10), codec.wavOf(new Int16Array(16000))]) {
    const request = async url => url.endsWith("/api/health") ? healthy() : new Response(bytes);
    await assert.rejects(probe({ ...input, request }), /piper-wav|voice-activity/);
  }
});

// GitHub's Linux server job runs test:intelligence before starting Docker services.
// Resolve the actual Compose merge with synthetic settings and no .env, pulls, builds or daemon calls.
test("Docker Compose keeps speech private and opt-in on the preprod project", t => {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const options = { cwd, encoding: "utf8", timeout: 15_000, env: { PATH: process.env.PATH, HOME: process.env.HOME, SOURCE_COMMIT: expected } };
  const docker = args => spawnSync("docker", ["compose", ...args], options);
  if (docker(["version"]).status !== 0) {
    if (process.env.GITHUB_ACTIONS === "true" && process.platform === "linux") assert.fail("Docker Compose required on GitHub Linux");
    return t.skip("Docker Compose unavailable outside GitHub Actions");
  }
  const compose = ["--env-file", devNull, "-p", "voice-check", "-f", "docker-compose.preprod.yml"];
  const run = () => docker([...compose, "config", "--format", "json"]);
  const config = () => {
    const r = run();
    assert.equal(r.status, 0, "docker compose config must resolve");
    return JSON.parse(r.stdout);
  };
  const base = config();
  const original = base.services["sklubot-preprod"];
  // Voix serveur de la préproduction (21/12/2026) : Whisper et Piper propres, sur un réseau interne à part.
  assert.equal(original.environment.VOICE_LOCAL, "1");
  assert.equal(original.environment.VOICE_STT_URL, "http://whisper:8080");
  assert.equal(original.environment.VOICE_TTS_URL, "http://piper:5000");
  assert.equal(base.networks.preprod_speech.internal, true);
  for (const [name, alias] of [["preprod-whisper", "whisper"], ["preprod-piper", "piper"], ["preprod-kokoro", "kokoro"]]) {
    const s = base.services[name];
    assert.deepEqual(Object.keys(s.networks), ["preprod_speech"]);
    assert.deepEqual(s.networks.preprod_speech.aliases, [alias]);
    assert.equal(s.read_only, true);
    assert.deepEqual(s.cap_drop, ["ALL"]);
    assert.equal(s.ports?.length ?? 0, 0);
  }
  assert.notEqual(base.services["preprod-piper"].image, "sklubot-piper", "never overwrite the production Piper image");
  assert.equal(original.environment.SKLUBOT_FAST_VOICE_STT, "1");
  assert.equal(original.environment.VOICE_KOKORO_URL, "http://kokoro:8880");
  assert.notEqual(original.environment.SKLUBOT_FAST_COMPUTER_OBSERVATION, "1");
  assert.notEqual(original.environment.SKLUBOT_LIVE_TEXT, "1");
  compose.push("-f", "docker-compose.preprod.voice.yml");
  assert.notEqual(run().status, 0, "a local Whisper file is required");
  options.env.SKLUBOT_PREPROD_WHISPER_FILE = "/tmp/preprod-check/ggml-small.bin";
  const { services, networks } = config();
  const app = services["sklubot-preprod"];
  requireProfile(app.environment);
  assert.equal(networks.preprod_voice.internal, true);
  assert.deepEqual(app.volumes, original.volumes);
  assert.deepEqual(app.ports, original.ports);
  assert.equal(app.ports[0].host_ip, "127.0.0.1");
  for (const name of ["whisper", "piper"]) {
    const s = services[name];
    assert.deepEqual(Object.keys(s.networks), ["preprod_voice"]);
    assert.equal(s.pull_policy, "never");
    assert.equal(s.read_only, true);
    assert.deepEqual(s.cap_drop, ["ALL"]);
    assert.equal(s.logging.driver, "none");
    assert.equal(s.ports?.length ?? 0, 0);
    assert.equal(s.build, undefined);
    assert.ok(s.healthcheck.test.length);
    assert.equal(app.depends_on[name].condition, "service_healthy");
  }
  const w = services.whisper;
  assert.equal(w.volumes[0].read_only, true);
  assert.equal(w.volumes[0].source, options.env.SKLUBOT_PREPROD_WHISPER_FILE);
  assert.match(w.entrypoint.join(" "), /--no-context/);
  assert.equal(w.command[w.command.indexOf("--max-context") + 1], "0");
});
