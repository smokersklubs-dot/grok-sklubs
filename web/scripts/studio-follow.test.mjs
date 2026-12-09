// F4 of the studio (docs/STUDIO-VIDEO.md): a video shot whose subject is followed draws, in a real Chromium and with the
// module the Linux export uses, exactly the frame of a fixed focus at the path's position; the same instant always
// gives the same pixels; a track made for another rush is ignored; and in the editor the frame can be dragged by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validStory } from "../src/lib/studioStory.ts";
import { trackAt } from "../src/lib/studioPresets.ts";
import { studioCanvasSource } from "../../server/src/studiocanvassource.ts";
import { mustRun } from "./require-env.mjs";

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

const path = [{ t: 1, x: 0.2, y: 0.5 }, { t: 2, x: 0.8, y: 0.5 }, { t: 2.5, x: 0.3, y: 0.5, cut: true }];
const track = { of: "uploads/r.mp4", mode: "auto", crop: [0.316, 1], seen: [[1, 0.2, 0.5]], path };
const film = (scene) => ({ title: "Suivi", aspect: "vertical", audio: "", offset: 0, muted: false,
  scenes: [{ text: "", seconds: 3, style: "capture", media: "uploads/r.mp4", mediaIn: 0.5, ...scene }] });

test("the follow path holds, glides with an ease and jumps on a cut", () => {
  assert.deepEqual(trackAt(path, 0), { x: 0.2, y: 0.5 });
  assert.ok(Math.abs(trackAt(path, 1.5).x - 0.5) < 1e-9, "half way in time, half way in place");
  assert.ok(trackAt(path, 1.1).x - 0.2 < (0.8 - 0.2) * 0.1, "starts slowly");
  assert.equal(trackAt(path, 2.4).x, 0.8, "holds until the cut");
  assert.equal(trackAt(path, 2.5).x, 0.3);
  assert.equal(trackAt(path, 9).x, 0.3);
  assert.ok(validStory(film({ track })));
  assert.ok(!validStory(film({ track: { ...track, path: [{ t: 0, x: 2, y: 0.5 }] } })));
});

test("in Chromium, a followed shot draws the frame of a fixed focus at the path's position", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><body></body>");
    const module = "data:text/javascript;base64," + Buffer.from(studioCanvasSource()).toString("base64");
    const focusAt = [0.2, 0.9, 1.6, 2.2].map(local => trackAt(path, 0.5 + local));
    const result = await page.evaluate(async ({ src, track, focusAt }) => {
      const timeline = await import(src);
      const c = document.createElement("canvas"); c.width = 320; c.height = 180;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, 320, 0); g.addColorStop(0, "#1d3557"); g.addColorStop(1, "#e63946");
      x.fillStyle = g; x.fillRect(0, 0, 320, 180);
      for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? "#f1faee" : "#457b9d"; x.fillRect(i * 40, 60, 20, 60); }
      const img = new Image(); img.src = c.toDataURL("image/png"); await img.decode();
      const assets = new Map([["uploads/r.mp4", img]]);
      const film = (scene) => ({ title: "Suivi", aspect: "vertical", audio: "", offset: 0, muted: false, captions: [],
        scenes: [{ text: "", seconds: 3, style: "capture", media: "uploads/r.mp4", mediaIn: 0.5, ...scene }] });
      const canvas = document.createElement("canvas"); canvas.width = 90; canvas.height = 160;
      const grab = (s, t) => { timeline.drawFrame(canvas, s, assets, t); return canvas.getContext("2d").getImageData(0, 0, 90, 160).data.join(","); };
      const times = [0.2, 0.9, 1.6, 2.2];
      const followed = times.map(t => grab(film({ track }), t));
      return {
        sameAsFocus: times.map((t, i) => followed[i] === grab(film({ focus: focusAt[i] }), t)),
        again: [...times].reverse().map(t => grab(film({ track }), t)).reverse().map((f, i) => f === followed[i]),
        moves: new Set(followed).size,
        otherRush: grab(film({ track: { ...track, of: "uploads/other.mp4" } }), 0.9) === grab(film({}), 0.9),
      };
    }, { src: module, track, focusAt });
    assert.deepEqual(result.sameAsFocus, [true, true, true, true], "the path position is the focus point of the frame");
    assert.deepEqual(result.again, [true, true, true, true], "same instant → same pixels");
    assert.ok(result.moves >= 3, "the frame moves with the subject");
    assert.ok(result.otherRush, "a track made for another rush is ignored");
  } finally { await browser.close(); }
});

// The split view (two people, two stacked crops): each half is drawn by the same code with its own person's path, so
// swapping the two paths swaps the two halves exactly; the preview and the Linux export share this module.
test("in Chromium, the split view draws one person per half, and swapping them swaps the halves", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><body></body>");
    const module = "data:text/javascript;base64," + Buffer.from(studioCanvasSource()).toString("base64");
    const result = await page.evaluate(async ({ src }) => {
      const timeline = await import(src);
      const c = document.createElement("canvas"); c.width = 320; c.height = 180;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, 320, 0); g.addColorStop(0, "#1d3557"); g.addColorStop(1, "#e63946");
      x.fillStyle = g; x.fillRect(0, 0, 320, 180);
      for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? "#f1faee" : "#457b9d"; x.fillRect(i * 40, 60 + i * 5, 20, 60); }
      const img = new Image(); img.src = c.toDataURL("image/png"); await img.decode();
      const assets = new Map([["uploads/r.mp4", img]]);
      const left = [{ t: 0, x: 0.2, y: 0.5 }], right = [{ t: 0, x: 0.8, y: 0.5 }];
      const film = (path, split) => ({ title: "Suivi", aspect: "vertical", audio: "", offset: 0, muted: false, captions: [],
        scenes: [{ text: "", seconds: 3, style: "capture", media: "uploads/r.mp4", track: { of: "uploads/r.mp4", mode: "auto", crop: [0.6, 1], seen: [], path, ...(split ? { split: { seen: [], path: split } } : {}) } }] });
      const canvas = document.createElement("canvas"); canvas.width = 90; canvas.height = 160;
      const rows = (s, from, to) => { timeline.drawFrame(canvas, s, assets, 1); return canvas.getContext("2d").getImageData(0, from, 90, to - from).data.join(","); };
      const ab = film(left, right), ba = film(right, left);
      return {
        swapped: rows(ab, 2, 78) === rows(ba, 82, 158) && rows(ab, 82, 158) === rows(ba, 2, 78),
        differ: rows(ab, 0, 76) !== rows(ab, 80, 156),
        again: rows(ab, 0, 160) === rows(ab, 0, 160),
        notSingle: rows(ab, 0, 160) !== rows(film(left), 0, 160),
      };
    }, { src: module });
    assert.ok(result.swapped, "each half is its own person's crop");
    assert.ok(result.differ, "two different people");
    assert.ok(result.again, "same instant, same pixels");
    assert.ok(result.notSingle, "the split view is not the single crop");
  } finally { await browser.close(); }
});

const ffmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();
// The « Suivre le visage » block of the Plan tab in the real editor (dev gallery `follow=1`, the interview rush made here).
test("in the editor, the follow frame sits on the speaker and can be dragged by hand, then undone", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") || mustRun("SKLUBOT_REQUIRE_TOOLS", !ffmpeg && "needs ffmpeg to make the rush"), timeout: 120_000,
}, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-follow-")), file = join(dir, "interview.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x2a3d55:s=640x360:d=3:r=25", "-f", "lavfi", "-i", "color=c=0xd99a78:s=70x90:d=3:r=25",
    "-filter_complex", "[1]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(pow((X-35)/35,2)+pow((Y-45)/45,2),1),255,0)'[f];[0][f]overlay=x='if(lt(t,1.5),119,470)':y=90",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file]);
  const video = readFileSync(file);
  const { createServer } = await import("vite");
  const { dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const server = await createServer({ root: join(dirname(fileURLToPath(import.meta.url)), ".."), logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/gallery-media/interview.mp4", route => route.fulfill({ status: 200, body: video, headers: { "content-type": "video/mp4" } }));
  await page.goto(`${base}?dev=gallery&embed=1&section=studio&lang=fr&follow=1&tab=shot`);
  const box = page.getByRole("slider", { name: /Cadre du film/ });
  await box.waitFor({ timeout: 30_000 });
  assert.equal(await box.getAttribute("aria-valuenow"), "24", "on the speaker on the left at the start");
  await box.focus();
  await box.press("ArrowRight");
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.scenes[0].track?.manual?.length === 1, null, { timeout: 15_000 });
  const saved = (await page.evaluate(() => window.__studioSaves.at(-1).story)).scenes[0].track;
  assert.equal(saved.manual[0].t, 0);
  assert.ok(Math.abs(saved.manual[0].x - 0.26) < 1e-9 && saved.path[0].x === 0.26, "the path starts on the user's frame");
  await page.getByRole("radio", { name: "Toujours glisser" }).click();
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.scenes[0].track?.mode === "glide", null, { timeout: 15_000 });
  assert.ok(!(await page.evaluate(() => window.__studioSaves.at(-1).story)).scenes[0].track.path.some(k => k.cut), "glide mode never cuts");
  await page.getByRole("button", { name: "Arrêter le suivi" }).click();
  await page.waitForFunction(() => { const s = window.__studioSaves.at(-1)?.story.scenes[0]; return s && !s.track; }, null, { timeout: 15_000 });
  await page.getByRole("button", { name: "Suivre automatiquement" }).click();
  await page.waitForFunction(() => window.__studioSaves.at(-1)?.story.scenes[0].track?.seen.length === 18, null, { timeout: 15_000 });
  assert.deepEqual(errors, []);
});
