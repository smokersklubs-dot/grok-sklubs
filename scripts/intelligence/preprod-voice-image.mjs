// Feed over stdin only to the just-built, networkless test image. No host mounts or production secrets.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { request } from "node:http";
import assert from "node:assert/strict";

const expected = process.argv[2];
assert.match(expected, /^[0-9a-f]{40}$/);
assert.equal(process.env.SKLUBOT_RELAY_IMAGE_CHECK, "1");
assert.equal(process.env.DATA_DIR, "/data");
const origin = "http://127.0.0.1:3000";
const languages = execFileSync("/usr/bin/tesseract", ["--list-langs"], { encoding: "utf8" }).split(/\s+/);
assert.ok(languages.includes("fra") && languages.includes("eng"));
const { Vad, wavOf } = await import("./server/dist/voice/vad.js");
const { whisperFields } = await import("./server/dist/voice/whisper-context.js");
const vad = new Vad();
const events = vad.push(new Int16Array(32_000).fill(6000, 0, 16_000));
assert.equal(events[0]?.type, "start");
assert.equal(events[1]?.type, "end");
const fields = whisperFields(wavOf(events[1].audio), "fr", true, true);
assert.equal(fields.audio_ctx, "512");
assert.equal(fields.no_context, "true");

function rejectedWithoutSession(path) {
  return new Promise((resolve, reject) => {
    const req = request(origin + path, {
      method: "GET", headers: { Origin: origin, Connection: "Upgrade", Upgrade: "websocket",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"), "Sec-WebSocket-Version": "13" },
      signal: AbortSignal.timeout(3500),
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on("error", reject);
    req.on("upgrade", (_res, socket) => { socket.destroy(); reject(Error("Anonymous connection accepted")); });
    req.end();
  });
}

const child = spawn(process.execPath, ["server/dist/index.js"], {
  env: { ...process.env, PUBLIC_URL: origin, SESSION_SECRET: randomBytes(32).toString("hex"),
    SETUP_CODE: randomBytes(16).toString("hex"), OPEN_SIGNUP: "0", NO_SCHEDULER: "1",
    MAX_DESKTOPS: "0", COMPUTER: "browser", FREELLMAPI_ENABLED: "0", VOICE_LOCAL: "0" },
  stdio: "ignore",
});
try {
  let health;
  for (let i = 0; i < 120; i++) {
    assert.equal(child.exitCode, null, "Production image failed to start with a fresh test volume");
    try {
      const r = await fetch(origin + "/api/health", { signal: AbortSignal.timeout(2000), redirect: "error" });
      health = await r.json();
      if (r.ok) break;
    } catch { /* server still starting */ }
    await pause(250);
  }
  assert.equal(health?.ok, true);
  assert.equal(health?.status, "ok");
  assert.equal(health?.commit, expected);
  for (const path of ["/api/voice/check", "/api/relay/devices/check/view"]) {
    assert.equal(await rejectedWithoutSession(path), 401, "Anonymous upgrade must fail on " + path);
  }
  console.log("Image OK: build, isolated database, health, OCR languages, VAD, private STT fields and authenticated routes.");
} finally {
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), 3000);
  force.unref();
}
