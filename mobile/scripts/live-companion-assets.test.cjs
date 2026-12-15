const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { makeAssetPlan, validatePng } = require("./live-companion-assets.cjs");

test("exact identity and both presentation sizes, no duplicate catalogue", () => {
  const rows = makeAssetPlan(["anneau-menthe", "cube-rose"], "/repo/source", "/repo/out", "/repo/mobile/targets/live");
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(x => x.name), ["companion-anneau-menthe-54", "companion-anneau-menthe-96", "companion-cube-rose-54", "companion-cube-rose-96"]);
  assert.equal(rows[0].source, path.join("/repo/source", "anneau-menthe.webp"));
  assert.equal(path.resolve("/repo/mobile/targets/live", rows[0].relative), rows[0].output);
});
test("rejects path traversal, duplicate and empty ids", () => {
  for (const ids of [[], ["../secret"], ["cube-rose", "cube-rose"], ["CUBE-ROSE"]]) assert.throws(() => makeAssetPlan(ids, "/source", "/output", "/target"));
});
test("rejects non-PNG and wrong dimensions", () => {
  const header = Buffer.alloc(33);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(header);
  header.write("IHDR",12);
  header.writeUInt32BE(54,16); header.writeUInt32BE(54,20);
  assert.doesNotThrow(() => validatePng(header,54));
  assert.throws(() => validatePng(header,96));
  assert.throws(() => validatePng(Buffer.from("not png"),54));
});
