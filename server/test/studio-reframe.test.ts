// F4 of the studio (docs/STUDIO-VIDEO.md): a rush shown in another format follows its subject like a calm camera
// operator — dead zone, speed limit, eased glides, cuts for big jumps, the user's frames kept — and the analysis
// script finds a moving subject in a real (synthetic) video.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mustRun } from "./require-env.js";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-reframe-"));
process.env.SESSION_SECRET = "reframe-tests-local-secret-0000000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://bots.example.test";

const { bots, users } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");
const { storyFor } = await import("../src/videostudio.js");
const { cropOf, trackPath, validTrack, DEAD_ZONE, GLIDE_MIN, SETTLE } = await import("../src/studioreframe.js");
const { filmRatio, studioReframeTool } = await import("../src/studioreframetools.js");

const owner = users.create("reframe@example.test", "Owner", "unused", "fr");
const bot = bots.create(owner.id, { name: "Monteur" });
storeBytes(bot.id, "uploads", "rush.mp4", Buffer.from("mp4"));
storeBytes(bot.id, "uploads", "photo.jpg", Buffer.from("jpeg"));

const crop = cropOf(16, 9, 9, 16); // a 16:9 rush in a 9:16 film
const at = (path: { t: number; x: number; cut?: true }[], t: number) => {
  const after = path.findIndex(k => k.t > t);
  if (after === 0) return path[0].x;
  const a = path[after < 0 ? path.length - 1 : after - 1];
  if (after < 0 || path[after].cut) return a.x;
  const b = path[after], u = (t - a.t) / (b.t - a.t), e = -(Math.cos(Math.PI * u) - 1) / 2;
  return a.x + (b.x - a.x) * e;
};
const frames = (seconds: number, x: (t: number) => number, y = 0.4) =>
  Array.from({ length: Math.round(seconds * 6) }, (_, i) => { const t = Math.round(i / 6 * 1000) / 1000; return [t, x(t), y] as [number, number, number]; });

test("crop: a 16:9 rush in 9:16 shows about a third of its width, the whole height", () => {
  assert.deepEqual(crop, [0.316, 1]);
  assert.deepEqual(cropOf(16, 9, 1, 1), [0.563, 1]);
  assert.deepEqual(cropOf(9, 16, 16, 9), [1, 0.316]);
});

test("path: still inside the dead zone, ignores single wrong frames, glides then cuts", () => {
  // Small sway around 0.5 (inside the middle 20 % of the crop): the camera never moves.
  const sway = trackPath(frames(10, t => 0.5 + 0.02 * Math.sin(t * 3)), undefined, "auto", crop);
  assert.equal(sway.length, 1);
  // One wrong detection among good ones: the median removes it.
  const blip = trackPath(frames(6, t => Math.abs(t - 3) < 0.1 ? 0.95 : 0.5), undefined, "auto", crop);
  assert.equal(blip.length, 1);
  // The subject walks a little (15 % of the width): a glide, at least GLIDE_MIN long, after SETTLE seconds out.
  const walk = trackPath(frames(8, t => t < 3 ? 0.4 : 0.55), undefined, "auto", crop);
  assert.ok(walk.length >= 3 && !walk.some(k => k.cut));
  const end = walk[walk.length - 1], start = walk[walk.length - 2];
  assert.ok(end.t - start.t >= GLIDE_MIN - 1e-9);
  assert.ok(start.t >= 3 + SETTLE - 0.2, "waits until the subject has settled");
  assert.ok(Math.abs(end.x - 0.55) < 0.01);
  // Speed limit: the camera never moves faster than 1.6 × 0.5 of the picture width per second (eased peak).
  for (let t = 0; t < 8; t += 0.05) assert.ok(Math.abs(at(walk, t + 0.05) - at(walk, t)) / 0.05 <= 0.5 * 1.6 + 1e-6);
  // Another person far away (45 % of the width): a hard cut in auto mode, a glide in glide mode.
  const jump = trackPath(frames(8, t => t < 4 ? 0.25 : 0.75), undefined, "auto", crop);
  assert.ok(jump.some(k => k.cut && Math.abs(k.x - 0.75) < 0.01));
  const glide = trackPath(frames(8, t => t < 4 ? 0.25 : 0.75), undefined, "glide", crop);
  assert.ok(!glide.some(k => k.cut) && Math.abs(glide.at(-1)!.x - 0.75) < 0.01);
  assert.ok(trackPath(frames(8, t => t < 3 ? 0.4 : 0.55), undefined, "cut", crop).some(k => k.cut));
  // The frame never leaves the picture: positions stay within half a crop of the edges.
  for (const k of trackPath(frames(4, () => 0.02), undefined, "auto", crop)) assert.ok(k.x >= crop[0] / 2 - 1e-9);
  assert.ok(DEAD_ZONE === 0.1);
});

test("path: nobody seen keeps the fixed focus; gaps hold; the user's frames are reached and kept", () => {
  const none = trackPath(frames(5, () => -1, -1), undefined, "auto", crop, { x: 0.3, y: 0.4 });
  assert.deepEqual(none.map(k => [k.x, k.y]), [[0.3, 0.5]], "the whole height is visible: y stays centred");
  const gap = trackPath(frames(8, t => t > 2 && t < 5 ? -1 : 0.6, 0.4).map(f => f[1] < 0 ? [f[0], -1, -1] as [number, number, number] : f), undefined, "auto", crop);
  assert.equal(gap.length, 1);
  assert.equal(gap[0].x, 0.6);
  // The tracker says 0.5 all along, the user drags the frame to 0.7 at 4 s: the path goes through it, then comes back.
  const manual = trackPath(frames(10, () => 0.5), [{ t: 4, x: 0.7, y: 0.5 }], "auto", crop);
  const mark = manual.find(k => k.t === 4);
  assert.ok(mark && mark.x === 0.7);
  assert.ok(Math.abs(at(manual, 4) - 0.7) < 1e-9 && Math.abs(at(manual, 3.4) - 0.5) < 0.02);
  assert.ok(Math.abs(manual.at(-1)!.x - 0.5) < 0.01, "tracking takes over again after the hold");
  // Times are in the rush: a shot starting at 12 s of its rush has a path from 12 s.
  assert.equal(trackPath(frames(4, () => 0.5).map(f => [f[0] + 12, f[1], f[2]] as [number, number, number]), undefined, "auto", crop)[0].t, 12);
});

test("storage: checked, recomputed, dropped when the rush changes; legacy shots unchanged", () => {
  const scene = { text: "", seconds: 6, style: "editorial", media: "uploads/rush.mp4", mediaIn: 2 };
  const base = { title: "Suivi", aspect: "vertical", audio: "", offset: 0, scenes: [scene] };
  const legacy = storyFor(bot.id, base)!;
  assert.ok(legacy && !("track" in legacy.scenes[0]));
  const seen = frames(6, t => t < 3 ? 0.3 : 0.75).map(f => [f[0] + 2, f[1], f[2]]);
  const forged = { of: "uploads/rush.mp4", mode: "auto", crop, seen, path: [{ t: 0, x: 0.9, y: 0.9 }] };
  const saved = storyFor(bot.id, { ...base, scenes: [{ ...scene, track: forged }] })!;
  const track = saved.scenes[0].track!;
  assert.deepEqual(Object.keys(track), ["of", "mode", "crop", "seen", "path"]);
  assert.notDeepEqual(track.path, forged.path, "the stored path is always recomputed");
  assert.deepEqual(track.path, trackPath(seen as [number, number, number][], undefined, "auto", crop));
  // The rush was replaced by another file: the old track is dropped. On a photo: refused.
  const replaced = storyFor(bot.id, { ...base, scenes: [{ ...scene, media: "uploads/photo.jpg", track: forged }] });
  assert.ok(replaced && !("track" in replaced.scenes[0]));
  assert.equal(storyFor(bot.id, { ...base, scenes: [{ ...scene, media: "uploads/photo.jpg", track: { ...forged, of: "uploads/photo.jpg" } }] }), null);
  for (const bad of [{ ...forged, mode: "fast" }, { ...forged, crop: [0, 1] }, { ...forged, seen: [[1, 2, 0.5]] }, { ...forged, seen: [[2, 0.5, 0.5], [1, 0.5, 0.5]] },
    { ...forged, manual: [{ t: 1, x: 0.5 }] }, { ...forged, seen: Array.from({ length: 1201 }, (_, i) => [i, 0.5, 0.5]) }])
    assert.equal(validTrack(bad, "uploads/rush.mp4"), null);
  assert.equal(filmRatio({ aspect: "vertical" }), 9 / 16);
  assert.equal(filmRatio({ aspect: "wide", platform: "reels" }), 1080 / 1920);
});

test("the bot tool needs the Linux desktop and the owner", async () => {
  const context = { bot, user: owner, origin: "agent" } as never;
  const refused = await studioReframeTool.run({ name: "x", version: 1, shot: 1 }, context);
  assert.ok(refused.isError);
});

const python = process.env.STUDIO_E2E_PYTHON || "python3";
const ffmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); execFileSync(python, ["-I", "-c", "import numpy"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("analysis: a skin-toned face that moves across a 16:9 rush is found on each frame", { skip: mustRun("tools", !ffmpeg && "needs ffmpeg and numpy") }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-reframe-video-")), file = path.join(dir, "face.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x2a3d55:s=640x360:d=6:r=25", "-f", "lavfi", "-i", "color=c=0xd99a78:s=70x90:d=6:r=25",
    "-filter_complex", "[1]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(pow((X-35)/35,2)+pow((Y-45)/45,2),1),255,0)'[f];[0][f]overlay=x='if(lt(t,3),120,470)':y=90",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  const script = fileURLToPath(new URL("../templates/moneyprinter/reframe.py", import.meta.url));
  const out = execFileSync(python, ["-I", "-B", "-c", `import sys,json,importlib.util as u;s=u.spec_from_file_location("r",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m);f,h=m.decode(sys.argv[2],0,6);print(json.dumps(m.report(f,h,0)))`, script, file], { encoding: "utf8" });
  const report = JSON.parse(out) as { aspect: number; seen: [number, number, number][] };
  assert.ok(Math.abs(report.aspect - 16 / 9) < 0.01);
  assert.ok(report.seen.length >= 34);
  for (const [t, x, y] of report.seen) {
    assert.ok(Math.abs(x - (t < 3 ? 155 / 640 : 505 / 640)) < 0.04 || Math.abs(t - 3) < 0.2, `x at ${t}: ${x}`);
    assert.ok(Math.abs(y - 135 / 360) < 0.08);
  }
  const followed = trackPath(report.seen, undefined, "auto", cropOf(report.aspect, 1, 9 / 16, 1));
  assert.ok(followed.some(k => k.cut && Math.abs(k.x - 505 / 640) < 0.04), "a cut to the new position");
});

test("split view: the second person's path is recomputed on save, a broken one is refused", () => {
  const crop = cropOf(16, 9, 18, 16);
  const seen: [number, number, number][] = [[0, 0.24, 0.4], [1, 0.24, 0.4], [2, 0.26, 0.4]];
  const second: [number, number, number][] = [[0, 0.8, 0.45], [1, 0.8, 0.45], [2, 0.78, 0.45]];
  const track = { of: "uploads/rush.mp4", mode: "auto", crop, seen, path: [{ t: 0, x: 0.1, y: 0.1 }], split: { seen: second, path: [{ t: 0, x: 0.1, y: 0.1 }], manual: [{ t: 1, x: 0.7, y: 0.5 }] } };
  const checked = validTrack(track, "uploads/rush.mp4")!;
  assert.deepEqual(checked.path, trackPath(seen, undefined, "auto", crop));
  assert.deepEqual(checked.split!.path, trackPath(second, [{ t: 1, x: 0.7, y: 0.5 }], "auto", crop), "the bottom person's path comes from its own sightings and frames");
  assert.ok(checked.split!.path.every(k => k.x > 0.5), "the bottom half follows the person on the right");
  for (const bad of [{ ...track, split: { seen: [[1, 2, 0.5]], path: [] } }, { ...track, split: { ...track.split, extra: 1 } }, { ...track, split: [] },
    { ...track, split: { ...track.split, manual: [{ t: 1, x: 0.5 }] } }])
    assert.equal(validTrack(bad, "uploads/rush.mp4"), null);
});

test("analysis: with two people, each one is followed in its own half", { skip: mustRun("tools", !ffmpeg && "needs ffmpeg and numpy") }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-reframe-two-")), file = path.join(dir, "two.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x2a3d55:s=640x360:d=4:r=25", "-f", "lavfi", "-i", "color=c=0xd99a78:s=70x90:d=4:r=25",
    "-filter_complex", "[1]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(pow((X-35)/35,2)+pow((Y-45)/45,2),1),255,0)',split[f1][f2];[0][f1]overlay=x='100+t*10':y=90[a];[a][f2]overlay=x=470:y=150",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  const script = fileURLToPath(new URL("../templates/moneyprinter/reframe.py", import.meta.url));
  const out = execFileSync(python, ["-I", "-B", "-c", `import sys,json,importlib.util as u;s=u.spec_from_file_location("r",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m);f,h=m.decode(sys.argv[2],0,4);print(json.dumps(m.report_two(f,h,0)))`, script, file], { encoding: "utf8" });
  const report = JSON.parse(out) as { seen: [number, number, number][]; second: [number, number, number][] };
  assert.ok(report.seen.length >= 22 && report.second.length === report.seen.length);
  for (const [t, x] of report.seen) assert.ok(Math.abs(x - (135 + t * 10) / 640) < 0.04, `left person at ${t}: ${x}`);
  for (const [t, x, y] of report.second) assert.ok(Math.abs(x - 505 / 640) < 0.04 && Math.abs(y - 195 / 360) < 0.08, `right person at ${t}: ${x}, ${y}`);
});
