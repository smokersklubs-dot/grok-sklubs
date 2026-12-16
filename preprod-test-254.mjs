// Disposable Coolify acceptance only. Refuse persistent data before any server modules load.
import { statfsSync, readdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { request } from "node:http";
import assert from "node:assert/strict";

const expected = process.argv[2];
assert.match(expected, /^[0-9a-f]{40}$/);
assert.equal(process.env.SKLUBOT_RELAY_IMAGE_CHECK, "1");
assert.equal(process.env.DATA_DIR, "/data");
assert.equal(process.env.DB_PATH, "/data/sklubot.db");
assert.equal(statfsSync("/data").type, 0x01021994, "Expected tmpfs");
assert.equal(statfsSync("/tmp").type, 0x01021994, "Expected tmpfs");
assert.equal(readdirSync("/data").length, 0, "Test mount must start empty");
const result = readFileSync("/app/relay-validation.txt", "utf8");
assert.match(result, /^# pass 53$/m);
console.log("PR254 EMPTY TMPFS CONFIRMED. Isolated build suites:", result.trim().split("\n").join(" / "));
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
assert.equal(fields.audio_ctx, "256");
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
  assert.ok(statSync("/data/sklubot.db").size > 0);
  const home = await fetch(origin + "/", { signal: AbortSignal.timeout(3000) });
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-type") ?? "", /text\/html/);
  const html = await home.text();
  assert.ok(html.includes("<script") && html.includes("</html>"));
  writeFileSync("/tmp/validated-254","ok",{flag:"wx"});
  console.log("PR254 PASS app=" + health.commit + " fresh-db=ok health=ok web=200 ocr=fra+eng vad=start+end stt=private voice-anonymous=401 relay-anonymous=401");
  // No account or media retained. Keep the health check available for inspection, bounded at 25 minutes.
  const exit = once(child, "exit").then(() => { throw Error("Test server exited"); });
  const done = new Promise(resolve => {
    process.once("SIGTERM", resolve);
    process.once("SIGINT", resolve);
    setTimeout(resolve, 25 * 60 * 1000).unref();
  });
  await Promise.race([exit, done]);
} finally {
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), 3000);
  force.unref();
}
