import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

// F12 (docs/STUDIO-VIDEO.md): the pacing of a reference video, numbers only. The desktop is replaced by a fake runner
// for the job; pacing.py itself is checked on a video made here (cuts, text changes) when FFmpeg and NumPy exist.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-studio-pacing-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "studio-pacing-tests-local-secret-000";
process.env.NO_SCHEDULER = "1";
process.env.HOSTED_MODE = "0";
const { users, bots } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");
const { setStudioExecForTests } = await import("../src/studioexec.js");
const { registerStudioPacing } = await import("../src/studiopacingroutes.js");
const { registerStudioTaskRoutes } = await import("../src/studiotaskroutes.js");
const { storyFor } = await import("../src/videostudio.js");
const { paceFrom, paceScenes, validPace } = await import("../src/studiopacing.js");

const alice = users.create("alice@studio-pacing.test", "Alice", "unused", "fr");
const bob = users.create("bob@studio-pacing.test", "Bob", "unused", "en");
const aBot = bots.create(alice.id, { name: "Monteur" });
const report = { duration: 12, cuts: [0.8, 1.6, 2.4, 4, 6, 8, 10.5], textChanges: [0.5, 3, 6, 9], bpm: 120.4, onBeat: 0.57, voiceShare: 0.62 };
const inputs: string[] = [];
setStudioExecForTests((async (_b: string, _u: string, _w: string, _argv: string[], _t: number, opts: { input?: string } = {}) => {
  inputs.push(opts.input ?? "");
  return { code: 0, stdout: JSON.stringify(report), raw: Buffer.alloc(0), stderr: "", timedOut: false };
}) as never);

const app = new Hono<any>();
app.use(async (c, next) => { c.set("user", users.byId(c.req.header("x-user") ?? "")); await next(); });
registerStudioPacing(app);
registerStudioTaskRoutes(app);
const call = async (who: { id: string }, method: string, url: string, body?: unknown) => {
  const res = await app.request(url, { method, headers: { "x-user": who.id, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) as any };
};

test("the pace keeps numbers only: shots, hook, body, call to action, cuts and text per minute", () => {
  const pace = paceFrom(report)!;
  assert.equal(pace.shots, 8);
  assert.equal(pace.cutsPerMin, 35);
  assert.equal(pace.textPerMin, 20);
  assert.equal(pace.hookShot, 1, "the shots that start in the first 3 s");
  assert.equal(pace.ctaShot, 1.5);
  assert.equal(pace.bpm, 120);
  assert.deepEqual(pace.rhythm, [0.8, 0.8, 0.8, 1.6, 2, 2, 2.5, 1.5]);
  assert.ok(validPace(pace));
  assert.ok(!validPace({ ...pace, source: "uploads/ref.mp4" }), "nothing but the numbers");
  assert.ok(!validPace({ ...pace, rhythm: [] }));
  assert.equal(paceFrom({ ...report, duration: 1 }), null);
});

test("applying a rhythm retimes the still shots only, keeps the words' end, and is saved checked", () => {
  const pace = paceFrom(report)!;
  const story = { title: "Rythme", aspect: "vertical", audio: "", offset: 0, muted: false, scenes: [
    { text: "A", seconds: 3, style: "type", media: "" }, { text: "B", seconds: 3, style: "capture", media: "uploads/rush.mp4" },
    { text: "C", seconds: 3, style: "type", media: "" }, { text: "D", seconds: 3, style: "type", media: "" }] };
  const same = paceScenes(story, pace, "same")!;
  assert.deepEqual(same.scenes.map(s => s.seconds), [1, 3, 2, 1.5], "hook, the video untouched, body, call to action");
  const lively = paceScenes(story, pace, "lively")!, calm = paceScenes(story, pace, "calm")!;
  assert.ok(lively.scenes[0].seconds < same.scenes[0].seconds && calm.scenes[0].seconds > same.scenes[0].seconds);
  const kept = paceScenes(story, pace, "same", 9)!;
  assert.ok(kept.scenes.reduce((n, s) => n + s.seconds, 0) >= 9, "never shorter than the words");
  assert.equal(paceScenes({ ...story, scenes: story.scenes.slice(0, 2) }, pace, "same"), null, "one still shot: nothing to pace");
  storeBytes(aBot.id, "uploads", "rush.mp4", Buffer.alloc(100));
  const saved = storyFor(aBot.id, same);
  assert.ok(saved?.pace && saved.pace.shots === 8);
  assert.equal(storyFor(aBot.id, { ...same, pace: { ...same.pace, cutsPerMin: -1 } }), null);
});

test("a library video is read in the background; a link, another bot or a missing file are refused", async () => {
  storeBytes(aBot.id, "uploads", "reference.mp4", Buffer.alloc(100));
  assert.equal((await call(alice, "POST", `/bots/${aBot.id}/studio-pacing`, { media: "https://example.com/v.mp4" })).status, 400);
  assert.equal((await call(alice, "POST", `/bots/${aBot.id}/studio-pacing`, { media: "uploads/none.mp4" })).status, 404);
  assert.equal((await call(bob, "POST", `/bots/${aBot.id}/studio-pacing`, { media: "uploads/reference.mp4" })).status, 404);
  const started = await call(alice, "POST", `/bots/${aBot.id}/studio-pacing`, { media: "uploads/reference.mp4" });
  assert.equal(started.status, 202);
  let job: any;
  for (let i = 0; i < 300; i++) {
    job = (await call(alice, "GET", `/bots/${aBot.id}/studio-tasks/${started.json.job.id}`)).json;
    if (job.state === "ready" || job.state === "failed") break;
    await new Promise(r => setTimeout(r, 10));
  }
  assert.equal(job.state, "ready", JSON.stringify(job));
  assert.equal(job.result.pace.shots, 8);
  assert.deepEqual(Object.keys(job.result), ["pace"]);
  assert.equal(JSON.parse(inputs[0]).filename, "reference.mp4");
  assert.equal(JSON.stringify(job.result).includes("reference"), false, "the file's name is not part of the pace");
});

const python = process.env.STUDIO_E2E_PYTHON || "python3";
const tools = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); execFileSync(python, ["-I", "-c", "import numpy"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("pacing.py finds the cuts (even between shots of the same brightness) and the text changes", { skip: mustRun("tools", !tools && "needs ffmpeg and numpy") }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-pacing-video-")), file = join(dir, "ref.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x2a3d55:s=320x568:d=2:r=25", "-f", "lavfi", "-i", "color=c=0xc45c6a:s=320x568:d=1.5:r=25",
    "-f", "lavfi", "-i", "color=c=0x5f8f4a:s=320x568:d=2.5:r=25", "-f", "lavfi", "-i", "color=c=black:s=220x24:d=6:r=25", "-filter_complex",
    "[3]format=gray,geq=lum='if(lt(mod(X\\,12)\\,6)*lt(mod(Y\\,12)\\,9)\\,255\\,0)',format=yuv420p,split[t1][t2];[0][1][2]concat=n=3:v=1:a=0[v];" +
    "[v][t1]overlay=x=50:y=400:enable='between(t,1,3.9)'[a];[a][t2]overlay=x=50:y=150:enable='gte(t,4.6)'", "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  const script = fileURLToPath(new URL("../templates/moneyprinter/pacing.py", import.meta.url));
  const out = execFileSync(python, ["-I", "-B", "-c", `import sys,json,importlib.util as u;s=u.spec_from_file_location("p",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m);print(json.dumps(m.report(m.frames_of(sys.argv[2],(),60),None)))`, script, file], { encoding: "utf8" });
  const measured = JSON.parse(out);
  assert.equal(measured.duration, 6);
  assert.deepEqual(measured.cuts, [2, 3.5]);
  assert.deepEqual(measured.textChanges, [1, 3.9, 4.6], "a text appears, goes, another appears");
  assert.equal(measured.bpm, null);
  assert.equal(paceFrom(measured)!.shots, 3);
});
