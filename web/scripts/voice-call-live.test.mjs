// The server voice call's browser side (web/src/lib/voice.ts) in Chromium, with a REAL Web Audio graph (AudioContext,
// the capture worklet of public/voice-worklet.js, decodeAudioData, the output analyser) and Chromium's fake microphone.
// Only the WebSocket is a stand-in, driven by the test exactly as server/src/voice/session.ts speaks (docs/API.md).
// What the bot's character shows comes from the call state (`speaking`) and the measured level (voiceLevel.ts).
//
// Checked: a reply already on its way when the user presses « Interrompre » is not played (neither sound nor mouth)
// until the server confirms the cut; several interruptions in one call; a reply still being decoded when the cut comes is
// dropped; an old call that is hung up cannot touch the next one; hanging up closes the audio context and the microphone.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try {
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why); // CI: a skip is a failure (require-env.mjs)

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

/** Loads the real modules, swaps the WebSocket for a scriptable one and counts the audio actually started. */
async function openCall(html) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1, locale: "fr-FR", permissions: ["microphone"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (html) {
    const body = await server.transformIndexHtml("/voice-companions.html", html);
    await page.route("**/voice-companions.html", route => route.fulfill({ contentType: "text/html", body }));
  }
  await page.goto(base + (html ? "voice-companions.html" : "?dev=characters"), { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    const w = window;
    const [{ useStore }, voice, level, callMod, bar, i18n] = await Promise.all([import("/src/store.ts"), import("/src/lib/voice.ts"), import("/src/lib/voiceLevel.ts"),
      import("/src/lib/call.ts"), import("/src/components/CallBar.tsx"), import("/src/i18n/index.ts")]);
    const sockets = [];
    class FakeSocket {
      static OPEN = 1;
      constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0); }
      send(d) { this.sent.push(typeof d === "string" ? JSON.parse(d) : "pcm"); }
      close(code = 1000) { this.readyState = 3; this.closedWith = code; }
      msg(m) { this.onmessage?.({ data: typeof m === "string" || m instanceof ArrayBuffer ? m : JSON.stringify(m) }); }
      drop(code) { this.readyState = 3; this.onclose?.({ code }); }
    }
    w.WebSocket = FakeSocket;
    const contexts = [];
    const AC = w.AudioContext;
    w.AudioContext = class extends AC { constructor(...a) { super(...a); contexts.push(this); } };
    const streams = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const mic = { fail: false };
    navigator.mediaDevices.getUserMedia = async (c) => { if (mic.fail) throw new DOMException("busy", "NotReadableError"); const s = await gum(c); streams.push(s); return s; };
    const nodes = [];
    const AWN = w.AudioWorkletNode;
    w.AudioWorkletNode = class extends AWN { constructor(...a) { super(...a); nodes.push(this); } };
    const targets = [];
    const setTarget = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (v, ...a) { targets.push(v); return setTarget.call(this, v, ...a); };
    const toasts = [];
    useStore.setState({ showToast: (text) => toasts.push(text) });
    let started = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { started++; return start.apply(this, a); };
    /** A WAV of `ms` of a 220 Hz tone at amplitude `amp` (what the server's speech service returns). */
    const wav = (ms = 600, amp = 0.4) => {
      const rate = 16000, n = Math.round((rate * ms) / 1000), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(amp * 32767 * Math.sin((2 * Math.PI * 220 * i) / rate)), true);
      return buf;
    };
    const call = (botId) => useStore.setState({ call: { botId, status: "connecting", error: null, muted: false, speaking: false, listening: false, startedAt: null, lines: [], pipeline: "server", bargedAt: null } });
    w.__t = { useStore, voice, level, sockets, contexts, streams, wav, call, started: () => started, callMod, bar, i18n, mic, nodes, targets, toasts };
  });
  return { page, ctx, errors };
}

/** Starts a server call for `botId` and makes it ready; returns the index of its socket. */
const startCall = (page, botId) => page.evaluate(async (id) => {
  const t = window.__t;
  t.call(id);
  const ok = await t.voice.startServerCall(id, "fr-FR");
  if (!ok) throw new Error("the server call did not start");
  const ws = t.sockets[t.sockets.length - 1];
  await new Promise((r) => setTimeout(r, 20));
  ws.msg({ type: "ready", callId: "c", stt: "whisper-cpp", tts: "piper" });
  return t.sockets.length - 1;
}, botId);
/** The server sends one reply sentence: its header, then its WAV. */
const reply = (page, socket, id, ms = 600) => page.evaluate(([s, id, ms]) => {
  const t = window.__t;
  t.sockets[s].msg({ type: "audio", id, text: `Phrase ${id}.`, mime: "audio/wav", ms });
  t.sockets[s].msg(t.wav(ms));
}, [socket, id, ms]);
const serverSays = (page, socket, m) => page.evaluate(([s, m]) => window.__t.sockets[s].msg(m), [socket, m]);
const state = (page) => page.evaluate(() => { const t = window.__t; const c = t.useStore.getState().call; return { speaking: !!c?.speaking, status: c?.status ?? null, level: t.level.getVoiceLevel(), started: t.started() }; });
const waitSpeaking = (page, on = true) => page.waitForFunction((on) => !!window.__t.useStore.getState().call?.speaking === on, on, { timeout: 4000 });

test("aligned closures and gaps stop only the speaking bot's talk loop, even over sustained audio", { skip }, async () => {
  const { page, ctx, errors } = await openCall(`<div id="root"></div><script type="module">
    import { createElement } from "react";
    import { createRoot } from "react-dom/client";
    import { BotAvatar } from "/src/components/Avatar.tsx";
    import { CallBar } from "/src/components/CallBar.tsx";
    import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/chat.css"; import "/src/styles/atelier.css";
    import { useStore } from "/src/store.ts";
    const speaker = { id: "speaker", name: "Test", shape: "pebble", color: "indigo", character: { companion: "boule-violet" } };
    useStore.setState({ bots: { speaker } });
    createRoot(document.querySelector("#root")).render(createElement("div", null,
      createElement(CallBar, { botId: "speaker" }),
      createElement(BotAvatar, { className: "speaker", size: 176, bot: speaker }),
      createElement(BotAvatar, { className: "neighbour", size: 96, bot: { ...speaker, id: "neighbour" } })));
  </script>`);
  try {
    const ws = await startCall(page, "speaker");
    await page.locator(".call-stage [data-autofocus]").click();
    await page.locator(".callbar .chr").waitFor();
    // Both bots have the very same portrait. Its image must be chosen by call identity and playback time.
    const expectLoop = (shape, mood) => page.waitForFunction(([shape, mood]) => {
      const { voice, level } = window.__t;
      const showing = (selector, loop) => {
        const img = document.querySelector(selector + " img");
        return img?.complete && img.naturalWidth && new URL(img.currentSrc).pathname.endsWith("/boule-violet-" + loop + ".webp");
      };
      return level.getVoiceLevel() > 0.1 && voice.currentCallViseme("speaker") === shape &&
        voice.currentCallViseme("neighbour") === null && showing(".speaker.st-speaking", mood) &&
        showing(".callbar .chr.st-speaking", mood) && showing(".neighbour", "idle");
    }, [shape, mood], { timeout: 5_000 });
    await page.evaluate(s => {
      const t = window.__t, ms = 6000;
      const cues = [
        { startMs: 0, endMs: 1200, shape: "wide" },
        { startMs: 1200, endMs: 2400, shape: "closed" },
        { startMs: 2400, endMs: 3600, shape: "round" },
        { startMs: 4800, endMs: ms, shape: "pucker" },
      ];
      t.sockets[s].msg({ type: "audio", id: 401, text: "Essai.", mime: "audio/wav", ms,
        visemes: { version: 1, durationMs: ms, cues } });
      t.sockets[s].msg(t.wav(ms));
    }, ws);
    await expectLoop("wide", "talk");
    await expectLoop("closed", "idle");
    await expectLoop("round", "talk");
    await expectLoop("rest", "idle");
    await expectLoop("pucker", "talk");
    await page.evaluate(() => window.__t.voice.serverBargeIn());
    await waitSpeaking(page, false);
    assert.equal(await page.evaluate(() => window.__t.voice.currentCallViseme("speaker")), null);
    await serverSays(page, ws, { type: "barge_in" });
    await reply(page, ws, 402, 1500);
    await expectLoop(null, "talk");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("streamed WAV chunks retain transport order even when the first decode is delayed", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "stream-order");
    await page.evaluate(() => {
      const t = window.__t, ac = t.contexts.at(-1), decode = ac.decodeAudioData.bind(ac);
      let first = true;
      ac.decodeAudioData = (data) => {
        if (!first) return decode(data);
        first = false;
        return new Promise((resolve, reject) => { t.releaseDecode = () => decode(data).then(resolve, reject); });
      };
    });
    await reply(page, ws, 101, 600);
    await reply(page, ws, 102, 120);
    await page.waitForTimeout(100);
    assert.equal((await state(page)).started, 0, "later audio cannot overtake the held first decode");
    await page.evaluate(() => window.__t.releaseDecode());
    await page.waitForFunction((s) => window.__t.sockets[s].sent.filter((m) => m.type === "played").length === 2, ws);
    const heard = await page.evaluate((s) => window.__t.sockets[s].sent.filter((m) => m.type === "played").map((m) => m.id), ws);
    assert.deepEqual(heard, [101, 102]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("the first streamed chunk plays before later chunks arrive and empty continuation captions add no text", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "stream-caption");
    await reply(page, ws, 201, 600);
    await waitSpeaking(page);
    assert.equal((await state(page)).started, 1, "playback does not wait for the remaining utterance");
    await page.evaluate((s) => {
      const t = window.__t;
      for (const id of [202, 203]) {
        t.sockets[s].msg({ type: "audio", id, text: "", mime: "audio/wav", ms: 200 });
        t.sockets[s].msg(t.wav(200));
      }
    }, ws);
    await page.waitForFunction((s) => window.__t.sockets[s].sent.filter((m) => m.type === "played").length === 3, ws);
    assert.equal(await page.evaluate(() => window.__t.useStore.getState().call.lines.at(-1).text), "Phrase 201.");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a reply already on its way when the user interrupts is neither heard nor mouthed until the server confirms the cut", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  const ws = await startCall(page, "b1");
  await reply(page, ws, 1, 1500);
  await waitSpeaking(page);
  await page.waitForTimeout(250);
  assert.ok((await state(page)).level > 0.1, "the mouth follows the sound being played");
  await page.evaluate(() => window.__t.voice.serverBargeIn());
  assert.equal((await state(page)).speaking, false);
  assert.ok((await page.evaluate((s) => window.__t.sockets[s].sent, ws)).some((m) => m.type === "interrupt"));
  // The server had already sent the next sentence before it read « interrupt ».
  const before = (await state(page)).started;
  await reply(page, ws, 2);
  await page.waitForTimeout(500);
  let now = await state(page);
  assert.equal(now.started, before, "the stale sentence is not played");
  assert.equal(now.speaking, false, "the character does not speak a stale sentence");
  assert.equal(now.level, 0);
  assert.doesNotMatch(await page.evaluate(() => window.__t.useStore.getState().call.lines.map((l) => l.text).join(" ")), /Phrase 2/, "nor captioned");
  // Confirmed: the next reply (a new question answered) plays normally.
  await serverSays(page, ws, { type: "barge_in" });
  await reply(page, ws, 3);
  await waitSpeaking(page);
  assert.equal((await state(page)).started, before + 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("several interruptions in one call: each one waits for its own confirmation", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  const ws = await startCall(page, "b1");
  await reply(page, ws, 1, 1500);
  await waitSpeaking(page);
  await page.evaluate(() => { window.__t.voice.serverBargeIn(); window.__t.voice.serverBargeIn(); });
  await serverSays(page, ws, { type: "barge_in" }); // the first « interrupt » is confirmed…
  const before = (await state(page)).started;
  await reply(page, ws, 2); // …but this sentence left before the second one was read
  await page.waitForTimeout(500);
  assert.equal((await state(page)).started, before, "still stale after one of two confirmations");
  await serverSays(page, ws, { type: "barge_in" });
  await reply(page, ws, 3);
  await waitSpeaking(page);
  // And a third cut, by the user's voice this time (no « interrupt » sent: the server decides).
  await serverSays(page, ws, { type: "barge_in" });
  assert.equal((await state(page)).speaking, false);
  await reply(page, ws, 4);
  await waitSpeaking(page);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a reply still being decoded when the cut arrives is dropped", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  const ws = await startCall(page, "b1");
  const before = (await state(page)).started;
  // Header, WAV, then barge_in in the same task: decodeAudioData has not finished yet.
  await page.evaluate((s) => {
    const t = window.__t;
    t.sockets[s].msg({ type: "audio", id: 1, text: "Phrase.", mime: "audio/wav", ms: 4000 });
    t.sockets[s].msg(t.wav(4000));
    t.sockets[s].msg({ type: "barge_in" });
  }, ws);
  await page.waitForTimeout(800);
  const now = await state(page);
  assert.equal(now.started, before, "never started");
  assert.equal(now.speaking, false);
  assert.equal(now.level, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("an old call that was hung up cannot touch the next one; hanging up releases the audio and the microphone", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  const a = await startCall(page, "b1");
  await reply(page, a, 1, 3000);
  await waitSpeaking(page);
  await page.evaluate(() => window.__t.voice.endServerCall());
  await page.waitForTimeout(200);
  const released = await page.evaluate(() => ({ ctx: window.__t.contexts.map((c) => c.state), level: window.__t.level.getVoiceLevel(), mic: window.__t.streams.flatMap((s) => s.getTracks().map((tr) => tr.readyState)) }));
  assert.deepEqual(released.mic, ["ended"], "the microphone is released");
  assert.deepEqual(released.ctx, ["closed"], "the first call's audio context is closed (every node with it)");
  assert.equal(released.level, 0);
  const b = await startCall(page, "b2");
  await reply(page, b, 1, 3000);
  await waitSpeaking(page);
  // The old connection's late events: a sentence, a cut, a broken close.
  const before = (await state(page)).started;
  await reply(page, a, 2);
  await serverSays(page, a, { type: "barge_in" });
  await page.evaluate((s) => window.__t.sockets[s].drop(1006), a);
  await page.waitForTimeout(300);
  const now = await state(page);
  assert.equal(now.started, before, "nothing from the old call is played");
  assert.equal(now.speaking, true, "the new call keeps speaking");
  assert.equal(now.status, "live");
  assert.ok(now.level > 0.05, "the new call's mouth still follows its sound");
  await page.evaluate(() => window.__t.voice.endServerCall());
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => window.__t.contexts.map((c) => c.state)), ["closed", "closed"]);
  assert.deepEqual(await page.evaluate(() => window.__t.streams.flatMap((s) => s.getTracks().map((tr) => tr.readyState))), ["ended", "ended"]);
  assert.equal((await state(page)).level, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

const played = (page, s) => page.evaluate((s) => window.__t.sockets[s].sent.filter((m) => m.type === "played").length, s);
const lines = (page) => page.evaluate(() => window.__t.useStore.getState().call.lines);

test("muting while heard clears « hearing » and the partial line; the status says muted", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "mute");
    await serverSays(page, ws, { type: "vad", speaking: true });
    await serverSays(page, ws, { type: "partial", text: "attends je" });
    const r = await page.evaluate(() => {
      const t = window.__t;
      t.callMod.setMuted(true);
      const c = t.useStore.getState().call;
      return { hearing: !!c.hearing, partials: c.lines.filter((l) => !l.final).length,
        status: t.bar.callView({ ...c, hearing: true }, { running: false }, [], Date.now(), t.i18n.t, "Bot").status, muted: t.i18n.t("call.muted") };
    });
    assert.equal(r.hearing, false);
    assert.equal(r.partials, 0);
    assert.equal(r.status, r.muted);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("muting while the bot is ducked under the user's voice brings its volume back", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "duck");
    await reply(page, ws, 1, 3000);
    await waitSpeaking(page);
    const after = await page.evaluate(() => {
      const t = window.__t, node = t.nodes.at(-1);
      for (let i = 0; i < 5; i++) node.port.onmessage({ data: { pcm: new ArrayBuffer(4), level: 0.5 } });
      const ducked = t.targets.includes(0.15);
      t.targets.length = 0;
      t.useStore.setState((s) => ({ call: { ...s.call, muted: true } }));
      t.voice.serverMute(true);
      return { ducked, restored: t.targets.includes(1) };
    });
    assert.deepEqual(after, { ducked: true, restored: true });
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a lost microphone with no other one ends the call for real (socket, audio), not just its screen", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "lost");
    const r = await page.evaluate(async (s) => {
      const t = window.__t;
      t.mic.fail = true;
      // The microphone stops by itself (unplugged): its track ends, and no other one can be opened.
      t.streams.at(-1).getAudioTracks()[0].dispatchEvent(new Event("ended"));
      await new Promise((r) => setTimeout(r, 50));
      const c = t.useStore.getState().call;
      return { bye: t.sockets[s].sent.some((m) => m.type === "bye"), code: t.sockets[s].closedWith, active: t.voice.serverCallActive(),
        ctx: t.contexts.at(-1).state, status: c.status, error: c.error, micLost: t.i18n.t("call.micLost") };
    }, ws);
    assert.equal(r.bye, true);
    assert.equal(r.code, 1000);
    assert.equal(r.active, false);
    assert.equal(r.ctx, "closed");
    assert.equal(r.status, "error");
    assert.equal(r.error, r.micLost);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("picking a busy microphone keeps the call on the current one and says so", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "busy");
    const r = await page.evaluate(async (s) => {
      const t = window.__t;
      t.mic.fail = true;
      const switched = await t.voice.changeCallMic("busy-one");
      return { switched, bye: t.sockets[s].sent.some((m) => m.type === "bye"), active: t.voice.serverCallActive(),
        status: t.useStore.getState().call.status, toast: t.toasts.at(-1), msg: t.i18n.t("call.micSwitchFailed") };
    }, ws);
    assert.equal(r.bye, false);
    assert.equal(r.active, true);
    assert.notEqual(r.status, "error");
    assert.equal(r.toast, r.msg);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("the server's end-of-call codes are explained; a server error is shown in the user's language", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const reasons = await page.evaluate(() => { const v = window.__t.voice; return [[4029, true], [4000, true], [4403, true], [1006, true], [1006, false], [4409, true], [4999, true]].map(([c, r]) => v.closeReason(c, r)); });
    assert.deepEqual(reasons, ["call.budgetReached", "call.tooLong", "call.accessRevoked", "call.connectionLost", "call.serverUnavailable", "call.serverUnavailable", "call.ended"]);
    const ws = await startCall(page, "codes");
    await serverSays(page, ws, { type: "error", message: "text-to-speech: piper exited 1" });
    await page.evaluate((s) => window.__t.sockets[s].drop(4029), ws);
    const r = await page.evaluate(() => { const t = window.__t; return { toasts: t.toasts, error: t.useStore.getState().call.error, want: [t.i18n.t("call.serverError"), t.i18n.t("call.budgetReached")] }; });
    assert.deepEqual(r.toasts, [r.want[0]]);
    assert.equal(r.error, r.want[1]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("iPhone: a call's audio context left suspended is resumed by a touch or when the page shows again", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    await startCall(page, "wake");
    const states = await page.evaluate(async () => {
      const ac = window.__t.contexts.at(-1), wait = () => new Promise((r) => setTimeout(r, 100)), out = [];
      ac.onstatechange = null; // as when Safari refuses the resume() made without a gesture
      await ac.suspend();
      out.push(ac.state);
      document.dispatchEvent(new PointerEvent("pointerdown"));
      await wait();
      out.push(ac.state);
      await ac.suspend();
      document.dispatchEvent(new Event("visibilitychange"));
      await wait();
      out.push(ac.state);
      return out;
    });
    assert.deepEqual(states, ["suspended", "running", "running"]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a short gap between two chunks keeps « Parle »; the end of speech shows after it", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "gap");
    await reply(page, ws, 1, 200);
    await waitSpeaking(page);
    await page.waitForFunction((s) => window.__t.sockets[s].sent.some((m) => m.type === "played"), ws);
    assert.equal((await state(page)).speaking, true, "still speaking right after the chunk ended");
    await page.waitForTimeout(150);
    await reply(page, ws, 2, 200);
    assert.equal((await state(page)).speaking, true);
    await page.waitForFunction((s) => window.__t.sockets[s].sent.filter((m) => m.type === "played").length === 2, ws);
    await waitSpeaking(page, false);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a barge-in marks the bot's reply as cut even when the user's partial line already follows it", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "cut");
    await reply(page, ws, 1, 1500);
    await waitSpeaking(page);
    await page.waitForFunction(() => window.__t.useStore.getState().call.lines.some((l) => l.role === "assistant"));
    await serverSays(page, ws, { type: "partial", text: "non attends" });
    await serverSays(page, ws, { type: "barge_in" });
    const all = await lines(page);
    assert.equal(all.find((l) => l.role === "assistant").cut, true);
    await reply(page, ws, 2, 300);
    await page.waitForFunction(() => window.__t.useStore.getState().call.lines.filter((l) => l.role === "assistant").length === 2);
    assert.equal((await lines(page)).filter((l) => l.role === "assistant")[0].text, "Phrase 1.", "the next reply is a new line");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a sentence's caption appears with its sound, not when it is received", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "caption");
    await reply(page, ws, 1, 1200);
    await reply(page, ws, 2, 400);
    await waitSpeaking(page);
    await page.waitForTimeout(300);
    const text = () => page.evaluate(() => window.__t.useStore.getState().call.lines.filter((l) => l.role === "assistant").map((l) => l.text).join(" "));
    assert.equal(await text(), "Phrase 1.", "the second sentence is not shown while the first one plays");
    await page.waitForFunction(() => /Phrase 2/.test(window.__t.useStore.getState().call.lines.map((l) => l.text).join(" ")), null, { timeout: 4000 });
    assert.equal(await played(page, ws), 1, "shown when the second sentence starts, before it ends");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a suspended playback clock holds captions until audio resumes and a cut discards unheard words", { skip }, async () => {
  const { page, ctx, errors } = await openCall();
  try {
    const ws = await startCall(page, "paused");
    await page.evaluate(async () => {
      const ac = window.__t.contexts.at(-1);
      ac.onstatechange = null; // reproduce a browser withholding automatic resume
      await ac.suspend();
    });
    await reply(page, ws, 501, 1200);
    await reply(page, ws, 502, 800);
    await page.waitForFunction(() => window.__t.started() === 2);
    await page.waitForTimeout(300);
    assert.deepEqual(await lines(page), [], "no audio played while suspended");
    await page.evaluate(() => window.__t.contexts.at(-1).resume());
    await page.waitForFunction(() => window.__t.useStore.getState().call.lines.length > 0);
    await page.waitForFunction(() => window.__t.level.getVoiceLevel() > 0.1);
    await page.evaluate(() => window.__t.contexts.at(-1).suspend());
    assert.equal((await state(page)).level, 0, "a suspended analyser must not keep the mouth talking");
    await page.evaluate(() => window.__t.voice.serverBargeIn());
    await page.waitForTimeout(1400);
    assert.deepEqual((await lines(page)).map(l => l.text), ["Phrase 501."]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
