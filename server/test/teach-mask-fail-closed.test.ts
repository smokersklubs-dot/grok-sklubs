import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
const dir = mkdtempSync(join(tmpdir(), "ollobu-teach-privacy-"));
process.env.DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const masking = await import("../src/teachmask.js");
const { blackOut } = masking;
const { appSecretBoxes } = await import("../src/teachappmask.js");

test("unavailable, malformed or truncated page inspection never qualifies as a clear screenshot", () => {
  const verifiedPageBoxes = (masking as typeof masking & { verifiedPageBoxes?: (value: unknown) => unknown }).verifiedPageBoxes;
  assert.equal(typeof verifiedPageBoxes, "function", "a validated page result must differ from an unknown one");
  if (!verifiedPageBoxes) return;
  for (const raw of [null, undefined, {}, { boxes: null }, { boxes: [[1,2,-3,4]] }, { boxes: [[1,2,3,4], ["bad"]] }, { boxes: [], truncated: true }, { boxes: Array(201).fill([1,2,3,4]) }]) assert.equal(verifiedPageBoxes(raw), null);
  assert.deepEqual(verifiedPageBoxes({ boxes: [], truncated: false }), []);
  assert.deepEqual(verifiedPageBoxes({ boxes: [[1,2,3,4]], truncated: false }), [[1,2,3,4]]);
});
test("failed raster read with a requested privacy mask never returns the unredacted bytes", async () => {
  const invalid = Buffer.from("not a decodable image");
  await assert.rejects(blackOut(invalid, [[0,0,20,20]]));
  const white = await sharp({ create: { width: 40, height: 40, channels: 3, background: "white" } }).jpeg().toBuffer();
  const out = await blackOut(white, [[4,4,30,30]]);
  const pixel = await sharp(out).extract({ left: 20, top: 20, width: 1, height: 1 }).raw().toBuffer();
  assert.ok([...pixel].every(v => v < 40));
});
test("when the page cannot be inspected, a Linux browser window is hidden whole without OCR", async () => {
  const run = (async () => ({ code: 0, stdout: Buffer.from("0x1 0 10 60 300 200 box Page - Chromium\n"), stderr: "" })) as unknown as Parameters<typeof appSecretBoxes>[1];
  assert.deepEqual(await appSecretBoxes("bot-x", run, false), [[2,12,308,248]]);
  assert.deepEqual(await appSecretBoxes("bot-x", run, true), []);
});
test("multiple browser windows are all hidden because one inspected page does not certify the others", async () => {
  const run = (async () => ({ code: 0, stdout: Buffer.from("0x1 0 10 60 300 200 box One - Chromium\n0x2 0 400 60 300 200 box Two - Chromium\n"), stderr: "" })) as unknown as Parameters<typeof appSecretBoxes>[1];
  assert.deepEqual(await appSecretBoxes("bot-x", run, true), [[2,12,308,248],[392,12,308,248]]);
});
