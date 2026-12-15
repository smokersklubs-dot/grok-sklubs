import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
let browser, why;
try {
  const { chromium } = await import("playwright");
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
} catch (e) { why = String(e.message).split("\n")[0]; }
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

const html = `<!doctype html><meta charset="utf-8"><button id="go">Call</button><script type="module">
import { useStore } from "/src/store";
import { startCall, endCall, setMuted, bargeIn, relayCanInterrupt } from "/src/lib/call";
import { serverCallActive } from "/src/lib/voice";
const bot = { id: "mic", voice: { lang: "fr-FR" } };
useStore.setState({ selectedId: bot.id, user: { id: "owner" }, bots: { mic: bot }, threads: {}, loadRows() {} });
const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
const tracks = [], grants = [];
navigator.mediaDevices.getUserMedia = async constraints => {
  const stream = await get(constraints);
  tracks.push(stream.getAudioTracks()[0]);
  const grant = Promise.withResolvers();
  grants.push(grant);
  await grant.promise;
  return stream;
};
window.mic = {
  grants, tracks, endCall, setMuted, bargeIn, relayCanInterrupt, serverCallActive, state: useStore.getState, change: useStore.setState
};
document.querySelector("#go").onclick = () => startCall(bot.id);
</script>`;

test("voice: late microphone grants cannot reopen a closed, replaced or reassigned call", { skip, timeout: 90_000 }, async t => {
  t.after(() => browser.close());
  const { createServer } = await import("vite");
  const server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false },
    optimizeDeps: { include: ["react", "react-dom", "zustand"] } });
  t.after(() => server.close());
  await server.listen();
  const url = server.resolvedUrls.local[0] + "voice-lifecycle.html";
  const body = await server.transformIndexHtml("/voice-lifecycle.html", html);
  const page = await browser.newPage();
  const errors = [], messages = [];
  const muted = Promise.withResolvers(), resumed = Promise.withResolvers(), bye = Promise.withResolvers();
  let sockets = 0, frames = 0;
  page.on("pageerror", e => errors.push(e.message));
  await page.route(url, route => route.fulfill({ contentType: "text/html", body }));
  await page.route("**/api/bots/mic/voice", route => route.fulfill({ json: { status: { mode: "server" } } }));
  await page.routeWebSocket("**/api/voice/mic", ws => {
    sockets++;
    ws.onMessage(raw => {
      if (typeof raw !== "string") { frames++; resumed.resolve(raw.length); return; }
      const m = JSON.parse(raw);
      messages.push(m.type);
      if (m.type === "mute" && m.on) muted.resolve();
      if (m.type === "bye") bye.resolve();
      if (m.type === "hello") ws.send(JSON.stringify({ type: "ready", stt: "test", tts: "test" }));
    });
  });
  await page.goto(url);
  await page.waitForFunction(() => window.mic);
  const call = async i => {
    await page.locator("#go").click();
    await page.waitForFunction(i => window.mic.grants.length === i + 1, i);
  };
  const cancel = async i => {
    await page.evaluate(i => window.mic.grants[i].resolve(), i);
    await page.waitForFunction(i => window.mic.tracks[i].readyState === "ended" || window.mic.serverCallActive(), i);
    assert.deepEqual(await page.evaluate(i => [window.mic.tracks[i].readyState, window.mic.serverCallActive()], i), ["ended", false]);
    assert.equal(sockets, 0);
  };
  await call(0);
  await page.evaluate(() => window.mic.endCall());
  await cancel(0);
  await call(1);
  await page.evaluate(() => window.mic.change({ selectedId: "other" }));
  await cancel(1);
  await page.evaluate(() => window.mic.change({ selectedId: "mic" }));
  await call(2);
  await page.evaluate(() => window.mic.change({ user: { id: "other" } }));
  await cancel(2);
  await page.evaluate(() => window.mic.change({ user: { id: "owner" } }));
  await call(3);
  await call(4);
  await cancel(3);
  await page.evaluate(() => { window.mic.setMuted(true); window.mic.grants[4].resolve(); });
  await page.waitForFunction(() => window.mic.state().call?.status === "live");
  await muted.promise;
  assert.equal(sockets, 1);
  assert.equal(frames, 0);
  await page.evaluate(() => window.mic.setMuted(false));
  assert.equal(await resumed.promise, 640); // 20 ms, 16 kHz, Int16 mono
  // The bot may hold the computer even when it is silent and no turn is running.
  assert.deepEqual(await page.evaluate(() => {
    const mine = { botId: "mic", kind: "session" }, other = { botId: "other" };
    const enabled = d => window.mic.relayCanInterrupt([{ status: "online", ...d }], "mic");
    const states = [enabled({ session: mine }), enabled({ asking: mine }), enabled({ session: other, asking: mine }),
      enabled({ asking: { ...mine, kind: "command" } }), enabled({ session: mine, status: "offline" }), enabled({})];
    window.mic.bargeIn();
    return states;
  }), [true, true, false, false, false, false]);
  await page.evaluate(() => window.mic.endCall());
  await bye.promise;
  assert.deepEqual(messages, ["hello", "mute", "mute", "interrupt", "bye"]);
  assert.equal(await page.evaluate(() => window.mic.tracks.every(t => t.readyState === "ended")), true);
  assert.equal(await page.evaluate(() => window.mic.serverCallActive()), false);
  assert.deepEqual(errors, []);
});
