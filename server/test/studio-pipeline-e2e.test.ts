import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const python = process.env.STUDIO_E2E_PYTHON || "python3";
const chrome = ["chromium", "google-chrome", "google-chrome-stable", "chromium-browser"].find(c => found(c, ["--version"]));
const missing = !found("ffmpeg") ? "ffmpeg is not installed" : !found("ffprobe") ? "ffprobe is not installed"
  : !found(python, ["-c", "import json"]) ? python + " is not installed" : "";
const renderMissing = missing || (!chrome ? "Chrome or Chromium is not installed"
  : !found(python, ["-I", "-c", "import websocket"]) ? "the python websocket module is missing (set STUDIO_E2E_PYTHON)" : "");

const { config } = await import("../src/config.js");
const { users, bots } = await import("../src/store.js");
const { storeBytes, attachmentAt, readLibraryFile } = await import("../src/computer.js");
const { pageFiles, pageVersions } = await import("../src/pagefiles.js");
const { studioReviewSilencesTool, studioAssembleSourcesTool, studioVerifyExportTool, studioAssembleRushTool, studioSaveSilenceReviewTool, studioDecodeExportTool, studioLoudnessTool } = await import("../src/studio-local-edit.js");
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
if (chrome) { writeFileSync(join(shim, "chromium"), `#!/bin/sh\nexec ${chrome} "$@"\n`); chmodSync(join(shim, "chromium"), 0o755); }
type Opts = { input?: string; signal?: AbortSignal; maxBytes?: number; output?: (chunk: Buffer) => Promise<void> };
const runs: { template: string; seconds: number }[] = [];
setStudioExecForTests((async (_bot: string, _user: string, _ws: string, argv: string[], timeoutSec: number, opts: Opts = {}) => {
  const code = argv.at(-1)!.replaceAll('Path("/root/libraries")', `Path(${JSON.stringify(config.workspaceDir)})`).replaceAll("Path('/root/libraries')", `Path(${JSON.stringify(config.workspaceDir)})`);
  const started = Date.now();
  const child = spawn(python, ["-I", "-B", "-c", code], { env: { ...process.env, PATH: shim + ":" + process.env.PATH }, stdio: ["pipe", "pipe", "pipe"] });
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
  if (status !== 0) console.log(`[e2e] ${kind} exit ${status}: ${stderr.trim().split("\n").slice(-4).join(" | ")}`);
  const raw = Buffer.concat(chunks);
  return { code: failed ? 1 : status, stdout: code.includes("CS02: inspect a bounded") ? raw.toString("utf8") : "", raw, stderr, timedOut: false };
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
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "loudnorm=I=-14:TP=-1:print_format=json", "-f", "null", "-"], { encoding: "utf8", timeout: 120_000 });
  return JSON.parse(r.stderr.slice(r.stderr.lastIndexOf("{"))) as { input_i: string; input_tp: string };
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

test("rush → word timings → proposed cuts → cuts applied, captions, music, ducking → voice cleaning (real ffmpeg, mocked Whisper)", { skip: missing || undefined, timeout: 600_000 }, async () => {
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

test("export to TikTok and YouTube with render.py: MP4 at the platform's size, 30 fps, −14 LUFS, cover kept next to it", { skip: renderMissing || undefined, timeout: 1_200_000 }, async () => {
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

test("CS02: actual FFmpeg inspection, private multi-rush timeline and metadata-checked native MP4", {skip: renderMissing || undefined, timeout:300_000}, async()=>{
  const blue=join(work,"cs02-blue.mp4"),red=join(work,"cs02-red.mp4");
  run("ffmpeg",["-v","error","-y","-f","lavfi","-i","color=c=blue:s=320x180:r=25:d=4",
    "-f","lavfi","-i","sine=frequency=440:sample_rate=16000:duration=1",
    "-f","lavfi","-i","anullsrc=r=16000:cl=mono:d=2",
    "-f","lavfi","-i","sine=frequency=660:sample_rate=16000:duration=1",
    "-filter_complex","[1:a][2:a][3:a]concat=n=3:v=0:a=1[a]","-map","0:v","-map","[a]","-c:v","libx264","-c:a","aac","-shortest",blue]);
  run("ffmpeg",["-v","error","-y","-f","lavfi","-i","color=c=red:s=320x180:r=25:d=2","-c:v","libx264",red]);
  const blueBytes=readFileSync(blue),redBytes=readFileSync(red);
  const a=storeBytes(bot.id,"uploads","cs02-blue.mp4",blueBytes),b=storeBytes(bot.id,"uploads","cs02-red.mp4",redBytes);
  const context={bot,user:alice,depth:0,origin:"user",signal:new AbortController().signal};
  const proposed=await studioReviewSilencesTool.run({file:a.path,length:4,protected:[{start:1.75,end:2.25}]},context);
  assert.equal(proposed.isError,undefined,String(proposed.content));
  assert.equal(typeof proposed.content,"string");
  const proposal=JSON.parse(proposed.content as string);
  assert.equal(proposal.requiresReview,true);
  assert.ok(proposal.proposals.length>0);
  assert.ok(proposal.proposals.every((p:any)=>p.end<=1.75||p.start>=2.25));
  const other=users.create("cs02-other@studio-e2e.test","Other","unused","en");
  assert.equal((await studioReviewSilencesTool.run({file:a.path,length:4},{...context,user:other})).isError,true);
  const foreignBot=bots.create(other.id,{name:"Other editor"});
  assert.equal((await studioAssembleSourcesTool.run({ranges:[{file:a.path,start:0,end:1}]},{...context,user:other,bot:foreignBot})).isError,true);
  const single=await studioAssembleRushTool.run({file:a.path,ranges:[{start:.2,end:3.8}]},context);
  assert.equal(single.isError,undefined,String(single.content));
  assert.equal(typeof single.content,"string");
  const singleName=(single.content as string).match(/artifact-video-[a-f0-9-]{36}/)?.[0];assert.ok(singleName);
  const singlePath="artifacts/"+singleName+".html",singleVersion=pageVersions.list(bot.id,singlePath)[0].id;
  const before=JSON.parse(pageFiles.get(bot.id,singlePath,"studio.json")!);
  const prepared=await studioSaveSilenceReviewTool.run({name:singleName,version:singleVersion},context);
  assert.equal(prepared.isError,undefined,String(prepared.content));
  const reviewed=JSON.parse(pageFiles.get(bot.id,singlePath,"studio.json")!);
  assert.ok(reviewed.roughCut.cuts.length>0);
  assert.ok(reviewed.roughCut.cuts[0].start>.5 && reviewed.roughCut.cuts[0].end<3.6);
  assert.deepEqual(reviewed.clips,before.clips);assert.deepEqual(reviewed.scenes,before.scenes);
  assert.equal((await studioSaveSilenceReviewTool.run({name:singleName,version:singleVersion},context)).isError,true);
  const applied=applyRoughCuts(reviewed,reviewed.roughCut,new Set([0]));
  assert.ok(applied && applied.scenes[0].seconds<reviewed.scenes[0].seconds);
  const result=await studioAssembleSourcesTool.run({title:"CS02 multi source",aspect:"wide",ranges:[{file:a.path,start:0,end:2},{file:b.path,start:0,end:1}]},context);
  assert.equal(result.isError,undefined,String(result.content));
  assert.ok(typeof result.content==="string");
  const project=result.content.match(/artifact-video-[a-f0-9-]{36}/)?.[0];assert.ok(project);
  const pp="artifacts/"+project+".html";
  const saved=JSON.parse(pageFiles.get(bot.id,pp,"studio.json")!);
  assert.equal(pageFiles.get(foreignBot.id,pp,"studio.json"),null);
  assert.equal(saved.clips.length,3);
  assert.equal(saved.clips[0].start,0);assert.equal(saved.clips[1].start,0);assert.equal(saved.clips[2].start,2);
  assert.deepEqual(readLibraryFile(bot.id,a.path),blueBytes);assert.deepEqual(readLibraryFile(bot.id,b.path),redBytes);
  const version=pageVersions.list(bot.id,pp)[0].id;
  const queued=await call("POST",`/bots/${bot.id}/studio-mp4`,{name:project,version,narration:false});
  assert.equal(queued.status,202,JSON.stringify(queued.json));
  let job=queued.json;
  for(const end=Date.now()+240_000;Date.now()<end && ["queued","working"].includes(job.state);){
    await new Promise(r=>setTimeout(r,500));
    job=(await call("GET",`/bots/${bot.id}/studio-mp4/${job.id}`)).json;
  }
  assert.equal(job.state,"ready",job.error);
  const checked=await studioVerifyExportTool.run({file:job.file.path,duration:3,width:1280,height:720,fps:25,audio:true},context);
  assert.equal(checked.isError,undefined,String(checked.content));
  assert.equal(JSON.parse(checked.content as string).metadataPassed,true,String(checked.content));
  const decoded=await studioDecodeExportTool.run({file:job.file.path},context);assert.equal(decoded.isError,undefined,String(decoded.content));assert.equal(JSON.parse(decoded.content as string).decodePassed,true);
  const measured=await studioLoudnessTool.run({file:job.file.path,length:3},context);assert.equal(measured.isError,undefined,String(measured.content));assert.equal(typeof JSON.parse(measured.content as string).report.integratedLufs,"number");
  const rendered=join(work,"cs02-multi.mp4");writeFileSync(rendered,readLibraryFile(bot.id,job.file.path));
  const pixel=(time:string)=>run("ffmpeg",["-v","error","-ss",time,"-i",rendered,"-frames:v","1","-vf","scale=1:1","-pix_fmt","rgb24","-f","rawvideo","pipe:1"]).stdout;
  const first=pixel("0.5"),last=pixel("2.5");assert.equal(first.length,3);assert.equal(last.length,3);
  assert.ok(first[2]>first[0]+50,"first source blue");assert.ok(last[0]>last[2]+50,"last source red");
});
