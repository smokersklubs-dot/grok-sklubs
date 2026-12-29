import assert from "node:assert/strict";
import { test } from "node:test";
import { mustRun } from "./require-env.js";
import { spawn, spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { Hono } from "hono";

/**
 * End-to-end check of the video studio on this machine, with the real templates and the real ffmpeg:
 *   rush video with a spoken track → « rush » job (rush.py decodes it, word timings, proposed cuts) → « rough » job
 *   (cuts again, stronger) → cuts applied → word captions, music with a speed, ducking → « clean » job (clean.py) →
 *   one export per platform (render.py, frames.py drawing the editor's canvas in headless Chrome) → cover → ffprobe.
 * Only two things are not the production ones: the bot's Linux desktop (the same Python templates run here through
 * setStudioExecForTests, with the library folder of the test's DATA_DIR) and Whisper (no local Whisper service here:
 * its answer is mocked with the exact timings of the words placed in the generated speech).
 *
 * Needs ffmpeg/ffprobe and python3 (rush, cuts, cleaning). The render also needs Chrome or Chromium and the python
 * `websocket` module: STUDIO_E2E_PYTHON can point to a python that has it (a virtualenv). Missing tools skip the
 * test with the reason. espeak-ng is used for the speech when present, otherwise speech-like tone bursts are made.
 * STUDIO_E2E_BROWSER selects an explicit browser command or absolute path; an invalid setting fails immediately.
 */
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-studio-e2e-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "studio-e2e-tests-local-secret-00000";
process.env.NO_SCHEDULER = "1";
process.env.HOSTED_MODE = "0";
// The internal Whisper service of the deployment (docker compose sets the same), answered by the mock below.
process.env.VOICE_STT_URL = "http://whisper:8080";
process.env.VOICE_STT_PROVIDER = "whisper-cpp";
delete process.env.VOICE_LOCAL;

const found = (cmd: string, args = ["-version"]) => { try { return spawnSync(cmd, args, { stdio: "ignore", timeout: 20_000 }).status === 0; } catch { return false; } };
const executableIn = (name: string, searchPath = process.env.PATH ?? ""): string | undefined => {
  for (const directory of searchPath.split(delimiter)) {
    const file = resolve(directory || ".", name);
    try { accessSync(file, constants.X_OK); if (statSync(file).isFile()) return file; } catch { /* try the next PATH entry */ }
  }
  return undefined;
};
const shellQuote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const chromeShim = (executable: string, log?: string) => "#!/bin/sh\nexec " + shellQuote(executable) + " \"$@\"" + (log ? " 2>>" + shellQuote(log) : "") + "\n";
const studioBrowser = (override: string | undefined, searchPath = process.env.PATH ?? ""): string | undefined => {
  if (override !== undefined) {
    const executable = override ? executableIn(override, searchPath) : undefined;
    if (!executable) throw new Error("STUDIO_E2E_BROWSER does not resolve to an executable file.");
    if (!found(executable, ["--version"])) throw new Error("STUDIO_E2E_BROWSER failed its --version check.");
    return executable;
  }
  // Full Chrome first: the real fixture uses H.264/AAC, which some Chromium builds lack.
  return ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]
    .map(c => executableIn(c, searchPath)).find((c): c is string => !!c && found(c, ["--version"]));
};
const python = process.env.STUDIO_E2E_PYTHON || "python3";
// Resolve before adding the shim to PATH: a bare "chromium" would execute the shim itself forever.
const chrome = studioBrowser(process.env.STUDIO_E2E_BROWSER);
const missing = !found("ffmpeg") ? "ffmpeg is not installed" : !found("ffprobe") ? "ffprobe is not installed"
  : !found(python, ["-c", "import json"]) ? python + " is not installed" : "";
// The templates (rush.py, clean.py, render.py…) are written for the bot's Linux desktop, where production runs them:
// they open the upload with os.O_DIRECTORY / O_NOFOLLOW and dir_fd, then hand it to ffmpeg as /proc/self/fd/N with
// pass_fds. Windows Python has none of these (AttributeError: module 'os' has no attribute 'O_DIRECTORY'), and the
// server never runs them on its own host (studioDesktopReady() needs a Linux computer), so these tests are Linux-only.
const linuxOnly = process.platform === "win32" ? "Windows host: the studio's Python templates need Linux (os.O_DIRECTORY, /proc/self/fd, pass_fds)" : false;
const renderMissing = missing || (!chrome ? "Chrome or Chromium is not installed"
  : !found(python, ["-I", "-c", "import websocket"]) ? "the python websocket module is missing (set STUDIO_E2E_PYTHON)" : "");

const { config } = await import("../src/config.js");
const { users, bots } = await import("../src/store.js");
const { storeBytes, attachmentAt, readLibraryFile } = await import("../src/computer.js");
const { pageFiles } = await import("../src/pagefiles.js");
const { setStudioExecForTests } = await import("../src/studioexec.js");
const { registerStudioClean } = await import("../src/studioclean.js");
const { registerVideoStudio } = await import("../src/videostudio.js");
const { registerStudioMp4 } = await import("../src/studiomp4.js");
const { applyRoughCuts } = await import("../src/studioroughcut.js");

const work = mkdtempSync(join(tmpdir(), "sklubot-studio-e2e-work-"));
const alice = users.create("alice@studio-e2e.test", "Alice", "unused", "fr");
const bot = bots.create(alice.id, { name: "Monteur" });

// The desktop: the same template, run here; its library is this test's library folder instead of /root/libraries.
const shim = join(work, "bin");
mkdirSync(shim, { recursive: true });
const chromeLog = join(work, "chromium.stderr");
if (chrome) {
  writeFileSync(join(shim, "chromium"), chromeShim(chrome, chromeLog)); chmodSync(join(shim, "chromium"), 0o755);
  console.log("[e2e] browser executable:", chrome, spawnSync(chrome, ["--version"], { encoding: "utf8", timeout: 20_000 }).stdout?.trim());
}
test("the browser shim reaches the original executable with quoted paths and intact arguments", { skip: process.platform === "win32" ? "Windows host: the browser shims are shell scripts run by their path" : false }, () => {
  const directory = mkdtempSync(join(tmpdir(), "sklubot-browser-shim-"));
  try {
    const binaries = join(directory, "browser's bin"), shimDir = join(directory, "shim");
    mkdirSync(binaries); mkdirSync(shimDir);
    const original = join(binaries, "chromium");
    writeFileSync(original, "#!/bin/sh\nprintf '%s\\n' \"$0\" \"$@\"\n", { mode: 0o755 });
    const command = executableIn("chromium", binaries);
    assert.equal(command, original, "the selected executable is absolute before the shim enters PATH");
    writeFileSync(join(shimDir, "chromium"), chromeShim(command!), { mode: 0o755 });
    const args = ["--headless", "argument with spaces", "quote's value", "literal $HOME"];
    const result = spawnSync("chromium", args, {
      env: { ...process.env, PATH: [shimDir, binaries].join(delimiter) },
      encoding: "utf8", timeout: 2000, killSignal: "SIGKILL",
    });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trimEnd().split("\n"), [original, ...args]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
test("STUDIO_E2E_BROWSER selects only its explicit executable and refuses invalid overrides", { skip: process.platform === "win32" ? "Windows host: the browser shims are shell scripts run by their path" : false }, () => {
  const directory = mkdtempSync(join(tmpdir(), "sklubot-browser-choice-"));
  try {
    const binaries = join(directory, "browser's bin");
    mkdirSync(binaries);
    const fallback = join(binaries, "chromium"), chosen = join(binaries, "chosen-browser");
    writeFileSync(fallback, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(chosen, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(join(binaries, "not-executable"), "#!/bin/sh\nexit 0\n", { mode: 0o644 });
    writeFileSync(join(binaries, "broken-browser"), "#!/bin/sh\nexit 7\n", { mode: 0o755 });
    assert.equal(studioBrowser(undefined, binaries), fallback, "automatic discovery keeps its existing order");
    assert.equal(studioBrowser("chosen-browser", binaries), chosen, "a command resolves to its absolute executable");
    assert.equal(studioBrowser(chosen, ""), chosen, "an absolute executable does not depend on PATH");
    for (const invalid of ["", "missing-browser", join(binaries, "missing"), binaries, "not-executable"]) {
      assert.throws(() => studioBrowser(invalid, binaries), /STUDIO_E2E_BROWSER.*executable/,
        "an invalid override must fail even when an automatic fallback is available");
    }
    assert.throws(() => studioBrowser("broken-browser", binaries), /STUDIO_E2E_BROWSER.*--version/,
      "a failed version check must not fall back or skip");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
type Opts = { input?: string; signal?: AbortSignal; maxBytes?: number; output?: (chunk: Buffer) => Promise<void> };
const runs: { template: string; seconds: number }[] = [];
setStudioExecForTests((async (_bot: string, _user: string, _ws: string, argv: string[], timeoutSec: number, opts: Opts = {}) => {
  const code = argv.at(-1)!.replaceAll('Path("/root/libraries")', `Path(${JSON.stringify(config.workspaceDir)})`);
  const started = Date.now();
  const child = spawn(python, ["-I", "-B", "-c", code], { env: { ...process.env, PATH: shim + delimiter + process.env.PATH }, stdio: ["pipe", "pipe", "pipe"] });
  const kill = () => child.kill("SIGKILL");
  opts.signal?.addEventListener("abort", kill, { once: true });
  const timer = setTimeout(kill, timeoutSec * 1000);
  child.stdin.on("error", () => {});
  child.stdin.end(opts.input ?? "");
  const chunks: Buffer[] = [];
  let stderr = "", size = 0, failed: unknown = null;
  child.stderr.on("data", d => { stderr = (stderr + d).slice(-8000); });
  child.stdout.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > (opts.maxBytes ?? 4_000_000)) { failed = new Error("too large"); kill(); return; }
    if (!opts.output) { chunks.push(chunk); return; }
    child.stdout.pause();
    opts.output(chunk).then(() => child.stdout.resume(), error => { failed = error; kill(); });
  });
  const status: number = await new Promise(resolve => child.on("close", c => resolve(c ?? 1)));
  clearTimeout(timer);
  opts.signal?.removeEventListener("abort", kill);
  const kind = /render the studio|StudioCanvas/.test(code) ? "render.py" : /Clean the voice/.test(code) ? "clean.py" : "rush.py";
  runs.push({ template: kind, seconds: (Date.now() - started) / 1000 });
  if (status !== 0) {
    console.log(`[e2e] ${kind} exit ${status}: ${stderr.trim().split("\n").slice(-4).join(" | ")}`);
    if (kind === "render.py") {
      try { console.log("[e2e] Chromium stderr:", readFileSync(chromeLog, "utf8").slice(-4000)); } catch { /* launcher may not have started */ }
    }
  }
  const raw = Buffer.concat(chunks);
  return { code: failed ? 1 : status, stdout: "", raw, stderr, timedOut: false };
}) as never);

// Whisper is mocked: no local Whisper service here. It answers with the timings of the words placed in the speech.
type Word = { start: number; end: number; text: string };
let spoken: Word[] = [];
let whisperCalls = 0, whisperAudioSeconds = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url) !== "http://whisper:8080/inference") return realFetch(url, init);
  whisperCalls++;
  const file = (init?.body as FormData).get("file") as Blob;
  whisperAudioSeconds = (file.size - 44) / 32000;
  return new Response(JSON.stringify({ segments: spoken.map(w => ({ start: w.start, end: w.end, text: " " + w.text })) }), { headers: { "content-type": "application/json" } });
}) as typeof fetch;

const app = new Hono<any>();
app.use(async (c, next) => { c.set("user", users.byId(c.req.header("x-user") ?? "")); await next(); });
registerStudioClean(app);
registerVideoStudio(app);
registerStudioMp4(app, (_bot, thread) => Number(thread) || 0);
async function call(method: string, url: string, body?: unknown, type = "application/json") {
  const res = await app.request(url, {
    method, headers: { "x-user": alice.id, "content-type": type },
    body: body === undefined ? undefined : body instanceof Buffer ? new Uint8Array(body) : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
async function finished(id: string, minutes = 4) {
  for (const end = Date.now() + minutes * 60_000; Date.now() < end;) {
    const job = (await call("GET", `/bots/${bot.id}/studio-tasks/${id}`)).json;
    if (job.state !== "queued" && job.state !== "working") {
      assert.equal(job.state, "ready", `${job.kind} job: ${job.error ?? job.state}`);
      return job;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  assert.fail("the job did not finish");
}
const run = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: "buffer", maxBuffer: 64_000_000, timeout: 120_000 });
  assert.equal(r.status, 0, `${cmd} ${args.join(" ")}: ${r.stderr?.toString().slice(-600)}`);
  return r;
};
const probe = (file: string) => JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).stdout.toString());
const loudness = (file: string) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-vn", "-af", "loudnorm=I=-14:TP=-1:print_format=json", "-f", "null", "-"], { encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr?.slice(-600));
  // FFmpeg 7 can append the muxer summary after loudnorm's JSON.
  return JSON.parse(r.stderr.slice(r.stderr.lastIndexOf("{"), r.stderr.lastIndexOf("}") + 1)) as { input_i: string; input_tp: string };
};

/** One word as 16 kHz mono samples: espeak-ng when present, else a voiced tone with a syllable envelope. */
function wordSamples(text: string): Int16Array {
  if (found("espeak-ng", ["--version"])) {
    const wav = join(work, "word.wav");
    run("espeak-ng", ["-v", "fr", "-s", "165", "-w", wav, text]);
    const raw = run("ffmpeg", ["-v", "error", "-i", wav, "-af",
      "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse",
      "-ar", "16000", "-ac", "1", "-f", "s16le", "pipe:1"]).stdout;
    return new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  }
  const n = Math.round(16000 * (0.12 + 0.07 * text.length)), out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / 16000, env = Math.sin(Math.PI * i / n) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 5 * t));
    out[i] = Math.round(9000 * env * (Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * 700 * t) + 0.3 * Math.sin(2 * Math.PI * 1200 * t)) / 1.8);
  }
  return out;
}

/** The rush: a vertical test picture and a spoken track with a filler, a long pause and a retake, on a low hiss. */
function makeRush() {
  // Words as Whisper writes them (sentence ends carry their full stop); the number is the silence before the word.
  const script: [string, number][] = [
    ["Bonjour", 0.5], ["à", 0.06], ["tous", 0.06], ["euh", 0.35], ["aujourd'hui", 0.35], ["je", 0.06], ["vous", 0.06],
    ["montre", 0.06], ["mon", 0.06], ["projet.", 0.06], ["c'est", 1.9], ["très", 0.06], ["c'est", 0.9], ["très", 0.06],
    ["simple", 0.06], ["à", 0.06], ["utiliser.", 0.06],
  ];
  const pieces: { at: number; samples: Int16Array }[] = [];
  let at = 0;
  spoken = [];
  for (const [text, gap] of script) {
    at += gap;
    const samples = wordSamples(text);
    pieces.push({ at, samples });
    spoken.push({ start: Math.round(at * 1000) / 1000, end: Math.round((at + samples.length / 16000) * 1000) / 1000, text });
    at += samples.length / 16000;
  }
  const seconds = Math.ceil((at + 0.8) * 10) / 10;
  const pcm = new Int16Array(Math.round(seconds * 16000));
  let seed = 7;
  for (let i = 0; i < pcm.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; pcm[i] = (seed % 900) - 450; }
  for (const p of pieces) {
    const from = Math.round(p.at * 16000);
    for (let i = 0; i < p.samples.length && from + i < pcm.length; i++) pcm[from + i] = Math.max(-32768, Math.min(32767, pcm[from + i] + p.samples[i]));
  }
  writeFileSync(join(work, "speech.raw"), Buffer.from(pcm.buffer));
  const file = join(work, "rush.mp4");
  run("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", join(work, "speech.raw"),
    "-f", "lavfi", "-i", `testsrc2=size=720x1280:rate=30:duration=${seconds}`, "-map", "1:v", "-map", "0:a",
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-t", String(seconds), file]);
  const music = join(work, "musique.wav");
  run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=0.25*sin(2*PI*220*t)+0.18*sin(2*PI*277*t)+0.15*sin(2*PI*330*t):s=48000:d=30", "-ac", "2", music]);
  return { seconds, rush: readFileSync(file), music: readFileSync(music) };
}

const key = "0e2e0e2e-0000-4000-8000-000000000001";
const name = "artifact-video-" + key;
const projectPath = "artifacts/" + name + ".html";
const story = () => JSON.parse(pageFiles.get(bot.id, projectPath, "studio.json")!);
let ready: { version: number; seconds: number } | null = null;

test("rush → word timings → proposed cuts → cuts applied, captions, music, ducking → voice cleaning (real ffmpeg, mocked Whisper)", { skip: linuxOnly || mustRun("tools", missing), timeout: 600_000 }, async () => {
  const { seconds, rush, music } = makeRush();
  storeBytes(bot.id, "uploads", "rush.mp4", rush);
  storeBytes(bot.id, "audio", "musique.wav", music);

  // 1. The rush job: rush.py decodes the real file, the words come back from (mocked) Whisper, cuts are proposed.
  const asked = await call("POST", `/bots/${bot.id}/video-studio`, { key, rush: { file: "uploads/rush.mp4", duration_seconds: seconds, language: "fr", rough_cut: true, title: "Mon projet" } });
  assert.equal(asked.status, 202, JSON.stringify(asked.json));
  const made = await finished(asked.json.job.id);
  assert.equal(whisperCalls, 1);
  assert.ok(Math.abs(whisperAudioSeconds - seconds) < 0.1, `Whisper got ${whisperAudioSeconds} s of sound for a ${seconds} s rush`);
  const first = story();
  assert.equal(first.aspect, "vertical");
  assert.ok(Math.abs(first.scenes[0].seconds - seconds) < 0.1, "the decoded length is the rush's");
  assert.equal(first.words.length, spoken.length);
  const reasons = first.roughCut.cuts.map((c: any) => c.reason);
  assert.ok(reasons.includes("filler"), "« euh » is proposed: " + reasons);
  const pause = spoken[10].start;
  assert.ok(first.roughCut.cuts.some((c: any) => c.start < pause - 1 && c.end >= pause - 0.3), "the long pause is proposed");
  assert.ok(reasons.includes("retake") || reasons.includes("restart"), "the abandoned « c'est très » is proposed: " + reasons);

  // 2. The rough job: the same rush read again by rush.py, cut tighter.
  const again = await call("POST", `/bots/${bot.id}/video-studio/rough-cut`, { key, version: made.result.version, strength: "tight" });
  assert.equal(again.status, 202, JSON.stringify(again.json));
  const review = (await finished(again.json.job.id)).result;
  assert.ok(review.cuts.length >= first.roughCut.cuts.length);

  // 3. Every proposed cut accepted, then captions word by word, music at 1.25× ducked under the speech.
  const cut = applyRoughCuts(first, review, new Set(review.cuts.map((_: unknown, i: number) => i)));
  assert.ok(cut, "the cuts apply");
  const length = cut.scenes[0].seconds;
  assert.ok(length < seconds - 2 && length > 3, `film of ${length} s from a ${seconds} s rush`);
  const edited = {
    ...cut, platform: "tiktok",
    wordStyle: { look: "highlight", perLine: 3, place: "bottom", ink: "#ffffff", accent: "#ffd400" },
    clips: [...cut.clips, { id: "music-1", kind: "audio", name: "musique.wav", path: "audio/musique.wav", start: 0, inPoint: 0, outPoint: Math.round(length * 1.25 * 1000) / 1000, speed: 1.25, volume: 0.6 }],
    ducking: { db: 12, tracks: ["music-1"] },
  };

  // 4. The voice of the rush cleaned by clean.py, and the rush's sound clips pointed at the cleaned copy.
  const clean = await call("POST", `/bots/${bot.id}/video-studio/clean`, { path: "uploads/rush.mp4", level: "medium" });
  assert.equal(clean.status, 202, JSON.stringify(clean.json));
  const cleaned = (await finished(clean.json.job.id)).result;
  assert.match(cleaned.path, /^audio\/rush-voix-medium\.m4a$/);
  const copy = join(work, "clean.m4a");
  writeFileSync(copy, readLibraryFile(bot.id, cleaned.path));
  const audio = probe(copy).streams.find((s: any) => s.codec_type === "audio");
  assert.equal(audio.codec_name, "aac");
  assert.ok(Math.abs(Number(probe(copy).format.duration) - seconds) < 0.15, "the cleaned voice keeps the rush's length");
  for (const c of edited.clips) if (c.kind === "audio" && c.path === "uploads/rush.mp4") Object.assign(c, { path: cleaned.path, clean: "medium", cleanOf: "uploads/rush.mp4" });

  const saved = await call("POST", `/bots/${bot.id}/video-studio`, { key, version: made.result.version, story: edited });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const kept = story();
  assert.equal(kept.wordStyle.look, "highlight");
  assert.deepEqual(kept.ducking.tracks, ["music-1"]);
  assert.ok(kept.clips.some((c: any) => c.clean === "medium"));
  ready = { version: saved.json.version, seconds: length };
  console.log(`[e2e] rush ${seconds} s → film ${length} s, ${review.cuts.length} cuts (${[...new Set(review.cuts.map((c: any) => c.reason))].join(", ")}); runs: ${runs.map(r => r.template + " " + r.seconds.toFixed(1) + " s").join(", ")}`);
});

test("export to TikTok and YouTube with render.py: MP4 at the platform's size, 30 fps, −14 LUFS, cover kept next to it", { skip: linuxOnly || mustRun("tools", renderMissing), timeout: 1_200_000 }, async () => {
  assert.ok(ready, "the edit of the previous test is saved");
  const batch = await call("POST", `/bots/${bot.id}/studio-mp4-batch`, { name, version: ready.version, platforms: ["tiktok", "youtube"], narration: false });
  assert.equal(batch.status, 202, JSON.stringify(batch.json));
  assert.deepEqual(batch.json.framing, { tiktok: "same", youtube: "strong" });
  const started = Date.now();
  let jobs: any[] = [];
  for (const end = Date.now() + 18 * 60_000; Date.now() < end;) {
    jobs = (await call("GET", `/bots/${bot.id}/studio-mp4-batch?name=${name}&version=${ready.version}`)).json.jobs;
    if (jobs.every(j => j.state !== "queued" && j.state !== "working")) break;
    await new Promise(r => setTimeout(r, 1000));
  }
  for (const job of jobs) assert.equal(job.state, "ready", `${job.variant}: ${job.error ?? job.state}`);
  const expected: Record<string, [number, number, string]> = { tiktok: [1080, 1920, "Mon projet - TikTok.mp4"], youtube: [1920, 1080, "Mon projet - YouTube.mp4"] };
  for (const job of jobs) {
    const [width, height, file] = expected[job.variant];
    assert.equal(job.file.name, file);
    assert.ok(attachmentAt(bot.id, job.file.path), "the MP4 is in the bot's library");
    const local = join(work, job.variant + ".mp4");
    writeFileSync(local, readLibraryFile(bot.id, job.file.path));
    const info = probe(local);
    const video = info.streams.find((s: any) => s.codec_type === "video");
    assert.deepEqual([video.codec_name, video.width, video.height, video.r_frame_rate], ["h264", width, height, "30/1"]);
    assert.ok(info.streams.some((s: any) => s.codec_type === "audio" && s.codec_name === "aac" && s.sample_rate === "48000"));
    const duration = Number(info.format.duration);
    assert.ok(Math.abs(duration - ready.seconds) < 0.2, `${job.variant}: ${duration} s for a ${ready.seconds} s film`);
    const lufs = loudness(local);
    assert.ok(Math.abs(Number(lufs.input_i) + 14) < 1.5, `${job.variant}: ${lufs.input_i} LUFS`);
    assert.ok(Number(lufs.input_tp) <= -0.5, `${job.variant}: true peak ${lufs.input_tp} dBTP`);
    console.log(`[e2e] ${job.file.name}: ${width}x${height} ${video.r_frame_rate} fps, ${duration.toFixed(2)} s, ${(statSync(local).size / 1e6).toFixed(2)} MB, ${lufs.input_i} LUFS, ${lufs.input_tp} dBTP`);
  }
  // The cover: a frame of the film as a JPEG, stored next to the MP4 and linked to that export.
  const tiktok = jobs.find(j => j.variant === "tiktok");
  const frame = run("ffmpeg", ["-v", "error", "-ss", "1", "-i", join(work, "tiktok.mp4"), "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", "pipe:1"]).stdout;
  const covered = await call("POST", `/bots/${bot.id}/studio-mp4/${tiktok.id}/cover`, frame, "image/jpeg");
  assert.equal(covered.status, 200, JSON.stringify(covered.json));
  assert.equal(covered.json.cover.path, "exports/Mon projet - TikTok - couverture.jpg");
  assert.ok(attachmentAt(bot.id, covered.json.cover.path));
  const renders = runs.filter(r => r.template === "render.py");
  console.log(`[e2e] ${renders.length} renders in ${((Date.now() - started) / 1000).toFixed(0)} s (${renders.map(r => r.seconds.toFixed(0) + " s").join(", ")}) for ${ready.seconds} s of film; estimate shown: ${jobs.map(j => j.estimate).join(", ")} s`);
});

async function gradeAgainstExport(grade: Record<string, unknown>, label: string) {
  const { gradePixels } = await import("../../web/src/lib/studioGrade.ts");
  const current = story();
  const saved = await call("POST", `/bots/${bot.id}/video-studio`, { key, version: ready!.version, story: { ...current, effects: [{ id: "grade", amount: 1, seed: 3, grade }] } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  ready = { ...ready!, version: saved.json.version };
  const batch = await call("POST", `/bots/${bot.id}/studio-mp4-batch`, { name, version: saved.json.version, platforms: ["tiktok"], narration: false });
  assert.equal(batch.status, 202, JSON.stringify(batch.json));
  let jobs: any[] = [];
  for (const end = Date.now() + 18 * 60_000; Date.now() < end;) {
    jobs = (await call("GET", `/bots/${bot.id}/studio-mp4-batch?name=${name}&version=${saved.json.version}`)).json.jobs;
    if (jobs.every(j => j.state !== "queued" && j.state !== "working")) break;
    await new Promise(r => setTimeout(r, 1000));
  }
  assert.equal(jobs[0].state, "ready", jobs[0].error ?? jobs[0].state);
  const graded = join(work, `tiktok-grade-${label}.mp4`);
  writeFileSync(graded, readLibraryFile(bot.id, jobs[0].file.path));
  // Frames at 1 s, 108×192, raw RGB: the plain export predicted through the grade function against the graded export.
  const raw = (file: string) => run("ffmpeg", ["-v", "error", "-ss", "1", "-i", file, "-frames:v", "1", "-vf", "scale=108:192", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]).stdout;
  const plain = raw(join(work, "tiktok.mp4")), real = raw(graded);
  assert.equal(plain.length, real.length);
  const rgba = new Uint8ClampedArray(plain.length / 3 * 4);
  for (let i = 0, j = 0; i < plain.length; i += 3, j += 4) { rgba[j] = plain[i]; rgba[j + 1] = plain[i + 1]; rgba[j + 2] = plain[i + 2]; rgba[j + 3] = 255; }
  gradePixels(rgba, grade, 1);
  let diff = 0, shift = 0, n = 0; const bias = [0, 0, 0];
  // Captions and the progress bar are drawn after the film's effects, so only the picture above them is compared (top 100 rows of 192).
  for (let i = 0, j = 0; i < 100 * 108 * 3; i += 3, j += 4) for (let c = 0; c < 3; c++) { bias[c] += rgba[j + c] - real[i + c]; diff += Math.abs(rgba[j + c] - real[i + c]); shift += Math.abs(plain[i + c] - real[i + c]); n++; }
  const error = diff / n, moved = shift / n;
  console.log(`[e2e] grade ${label}: the grade moves the export by ${moved.toFixed(1)}/255 on average; prediction vs real export: ${error.toFixed(2)}/255 (signed bias R,G,B: ${bias.map(b => (b / (n / 3)).toFixed(1)).join(", ")})`);
  assert.ok(moved > 4, "the grade is visible in the export");
  assert.ok(error < moved / 3 && error < 8, `export differs from the prediction by ${error.toFixed(2)}/255`);
}

test("colour grade, basic sliders: the real export (Chromium + FFmpeg) matches what the grade function predicts on the ungraded export", { skip: linuxOnly || mustRun("tools", renderMissing), timeout: 1_200_000 }, async () => {
  await gradeAgainstExport({ exposure: 0.35, contrast: 0.25, saturation: 0.3, temperature: 0.5, shadows: 0.4 }, "basic");
});

test("colour grade, curves + wheels + hue bands + LUT: same comparison with the real export", { skip: linuxOnly || mustRun("tools", renderMissing), timeout: 1_200_000 }, async () => {
  const { parseCube } = await import("../src/studiolut.js");
  const lines = ["TITLE \"Chaud\"", "LUT_3D_SIZE 2", ...[0, 1].flatMap(b => [0, 1].flatMap(g => [0, 1].map(r => [Math.min(1, r * 1.0 + 0.1), g, Math.max(0, b - 0.15)].join(" "))))];
  await gradeAgainstExport({ curves: { master: [[0, 0], [0.5, 0.62], [1, 1]], b: [[0, 0.05], [1, 0.9]] }, wheels: { lift: { r: 0.3 }, gain: { l: 0.15 } },
    hsl: { red: { s: 0.5 }, blue: { h: -0.3 } }, lut: { ...parseCube(lines.join("\n")), amount: 0.6 } }, "rich");
});

test("one request exports six playable MP4 files and retry reuses every result", { skip: mustRun("tools", renderMissing), timeout: 1_200_000 }, async () => {
  // No input movie decoder required. Exercise the editor's canvas, real audio and all six output presets.
  const { saveProject } = await import("../src/videostudio.js");
  const { platformSpecs, studioPlatforms } = await import("../src/studioplatforms.js");
  const batchKey = "0e2e0e2e-0000-4000-8000-000000000002", name = "artifact-video-" + batchKey;
  const sound = run("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=550:duration=2:sample_rate=48000", "-f", "wav", "pipe:1"]).stdout;
  storeBytes(bot.id, "audio", "tone.wav", sound);
  const draft = { title: "Six formats", aspect: "vertical", audio: "audio/tone.wav", offset: 0, muted: false,
    scenes: [{ text: "Studio", media: "", seconds: 1.5, style: "type" }] };
  assert.equal(saveProject(name, draft, { bot, user: alice }).isError, undefined);
  const { version } = (await call("POST", `/bots/${bot.id}/video-studio`, { key: batchKey })).json;
  const submit = () => call("POST", `/bots/${bot.id}/studio-mp4-batch`, { name, version, platforms: studioPlatforms });
  const first = await submit();
  assert.equal(first.status, 202, JSON.stringify(first.json));
  assert.deepEqual(first.json.jobs.map((j: any) => j.variant), studioPlatforms);
  const files = new Set<string>();
  for (const queued of first.json.jobs) {
    let job;
    for (const end = Date.now() + 180_000; Date.now() < end;) {
      job = (await call("GET", `/bots/${bot.id}/studio-mp4/${queued.id}`)).json;
      if (job.state !== "queued" && job.state !== "working") break;
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    assert.equal(job.state, "ready", `${queued.variant}: ${job.error ?? job.state}`);
    const preset = platformSpecs[queued.variant as keyof typeof platformSpecs];
    const local = join(work, "batch-" + queued.variant + ".mp4");
    files.add(job.file.path);
    writeFileSync(local, readLibraryFile(bot.id, job.file.path));
    const { streams, format } = probe(local);
    const video = streams.find((s: any) => s.codec_type === "video");
    assert.deepEqual([video.codec_name, video.width, video.height, video.r_frame_rate], ["h264", preset.width, preset.height, preset.fps + "/1"]);
    assert.ok(streams.some((s: any) => s.codec_type === "audio" && s.codec_name === "aac" && s.sample_rate === "48000"));
    assert.ok(Math.abs(Number(format.duration) - 1.5) < 0.15);
    assert.ok(Number.isFinite(Number(loudness(local).input_i)), "the tone survived the export");
    run("ffmpeg", ["-v", "error", "-xerror", "-i", local, "-f", "null", "-"]);
    console.log(`[e2e] ${queued.variant} ${video.width}x${video.height}, ${format.duration} s, ${format.size} bytes, decoded`);
  }
  assert.equal(files.size, studioPlatforms.length);
  const retry = await submit();
  assert.equal(retry.status, 202);
  assert.deepEqual(retry.json.jobs.map((j: any) => j.id), first.json.jobs.map((j: any) => j.id));
  assert.ok(retry.json.jobs.every((j: any) => j.state === "ready"));
});

test("portrait 4:5: actual 720p source clip, editable animated word captions, audio and reopened project survive real MP4 export", { skip: linuxOnly || mustRun("tools", renderMissing), timeout: 600_000 }, async () => {
  // Synthetic media only: a dark 720p landscape with an original signal, never customer data or music.
  const source = join(work, "portrait-rush.webm");
  run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x203040:s=1280x720:r=30:d=2",
    "-f", "lavfi", "-i", "sine=frequency=550:duration=2:sample_rate=48000", "-map", "0:v", "-map", "1:a",
    "-c:v", "libvpx-vp9", "-deadline", "realtime", "-threads", "2", "-c:a", "libopus", "-t", "2", source]);
  const inputVideo = probe(source).streams.find((s: any) => s.codec_type === "video");
  assert.deepEqual([inputVideo.width, inputVideo.height], [1280, 720]);
  const file = storeBytes(bot.id, "uploads", "portrait-rush.webm", readFileSync(source));
  const projectKey = "0e2e0e2e-0000-4000-8000-000000000003";
  const projectName = "artifact-video-" + projectKey;
  // Timing is explicitly authored for this synthetic clip: this is not a recognition result.
  const words = [{ start: 0.4, end: 0.9, text: "BONJOUR" }, { start: 1.1, end: 1.6, text: "OLLObu" }];
  const draft = { title: "Test portrait animé", aspect: "portrait", platform: "portrait", audio: "", offset: 0, muted: false,
    scenes: [{ text: "", media: file.path, seconds: 2, style: "draw" }],
    clips: [{ id: "rush-audio", kind: "audio", name: "Original signal", path: file.path, start: 0, inPoint: 0, outPoint: 2, volume: 1 }],
    words, wordStyle: { look: "highlight", perLine: 1, place: "middle", ink: "#ffffff", accent: "#ff00ff" },
    captions: words.map(w => ({ ...w })) };
  const path = "artifacts/" + projectName + ".html";
  const saved = await call("POST", `/bots/${bot.id}/video-studio`, { key: projectKey, story: draft });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const reopened = await call("POST", `/bots/${bot.id}/video-studio`, { key: projectKey });
  assert.equal(reopened.status, 200);
  assert.deepEqual(reopened.json, saved.json, "reopen the same project and saved revision");
  const persisted = JSON.parse(pageFiles.get(bot.id, path, "studio.json")!);
  assert.equal(persisted.aspect, "portrait");
  assert.deepEqual(persisted.words, words);
  assert.equal(persisted.wordStyle.look, "highlight");
  const exported = await call("POST", `/bots/${bot.id}/studio-mp4`, { name: projectName, version: saved.json.version, narration: false });
  assert.equal(exported.status, 202, JSON.stringify(exported.json));
  const jobId = exported.json.id;
  let job: any;
  for (const end = Date.now() + 180_000; Date.now() < end;) {
    job = (await call("GET", `/bots/${bot.id}/studio-mp4/${jobId}`)).json;
    if (job.state !== "queued" && job.state !== "working") break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.equal(job.state, "ready", job.error ?? job.state);
  assert.ok(attachmentAt(bot.id, job.file.path));
  const output = join(work, "portrait-animated.mp4");
  writeFileSync(output, readLibraryFile(bot.id, job.file.path));
  const info = probe(output), video = info.streams.find((s: any) => s.codec_type === "video"), audio = info.streams.find((s: any) => s.codec_type === "audio");
  assert.deepEqual([video.codec_name, video.width, video.height, video.r_frame_rate, Number(video.nb_frames)], ["h264", 1080, 1350, "30/1", 60]);
  assert.deepEqual([audio.codec_name, audio.sample_rate, audio.channels], ["aac", "48000", 2]);
  assert.ok(Math.abs(Number(info.format.duration) - 2) < 0.15);
  assert.ok(Number.isFinite(Number(loudness(output).input_i)), "the original audio signal survives");
  run("ffmpeg", ["-v", "error", "-xerror", "-i", output, "-f", "null", "-"]);
  // The accent is impossible in the solid source. Verify actual decoded frame pixels: absent before the first
  // caption, visible and different for each of the two authored words, rather than a static picture or empty render.
  const frame = (t: string) => run("ffmpeg", ["-v", "error", "-ss", t, "-i", output, "-frames:v", "1",
    "-vf", "crop=1080:360:0:495", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]).stdout;
  const magenta = (rgb: Buffer) => {
    let count = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i] > 140 && rgb[i + 1] < 105 && rgb[i + 2] > 140) count++;
    return count;
  };
  const before = frame("0.1"), first = frame("0.6"), second = frame("1.3");
  assert.equal(magenta(before), 0);
  assert.ok(magenta(first) > 500 && magenta(second) > 500, "animated caption ink is present in the decoded export");
  assert.notDeepEqual(first, second, "two words make different caption frames");
  assert.deepEqual(JSON.parse(pageFiles.get(bot.id, path, "studio.json")!).words, words, "export cannot alter the saved project");
  console.log(`[e2e] portrait animated proof ${output}: ${video.width}x${video.height}, ${video.nb_frames} frames, ${audio.channels} channels, ${info.format.duration} s, ${info.format.size} bytes, accent pixels ${magenta(before)}/${magenta(first)}/${magenta(second)}`);
});
