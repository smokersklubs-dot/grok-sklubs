// LIVE01 — build-only native derivatives of the canonical official catalogue.
// Run during an enabled iOS prebuild on macOS; never fetch, generate art or change the source portraits.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const SIZES = [54, 96];
function makeAssetPlan(ids, sourceDir, outputDir, targetDir) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== "string" || !/^[a-z]+-[a-z-]+$/.test(id) || id.length > 64)) {
    throw new Error("LIVE01: invalid official companion catalogue");
  }
  return ids.flatMap(id => SIZES.map(px => {
    const name = "companion-" + id + "-" + px;
    const output = path.join(outputDir, name + ".png");
    return { name, px, source: path.join(sourceDir, id + ".webp"), output,
      relative: path.relative(targetDir, output) };
  }));
}

function validatePng(data, px) {
  if (data.length < 33 || !data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
      data.toString("ascii",12,16) !== "IHDR" || data.readUInt32BE(16) !== px || data.readUInt32BE(20) !== px) {
    throw new Error("LIVE01: portrait conversion did not produce the expected PNG dimensions");
  }
}

function readIds(repo) {
  const script = 'import { pathToFileURL } from "node:url"; const m = await import(pathToFileURL(process.argv[1]).href); console.log(JSON.stringify(m.COMPANION_IDS));';
  return JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script, path.join(repo, "server/src/companions.ts")], { encoding: "utf8" }));
}

function prepareCompanionImages(targetDir) {
  const repo = path.resolve(targetDir, "../../..");
  const source = path.join(repo, "web/public/companions/96");
  const output = path.join(repo, "mobile/.live-companions-generated");
  const rows = makeAssetPlan(readIds(repo), source, output, targetDir);
  // Fail closed rather than silently produce a build with substitute mascots.
  for (const row of rows) {
    if (!fs.statSync(row.source, { throwIfNoEntry: false })?.isFile()) {
      throw new Error("LIVE01: missing official portrait " + row.source + "; restore the FIN03 assets first");
    }
  }
  fs.mkdirSync(output, { recursive: true });
  for (const row of rows) {
    execFileSync("/usr/bin/sips", ["-s", "format", "png", "-z", String(row.px), String(row.px), row.source, "--out", row.output], { stdio: "pipe" });
    validatePng(fs.readFileSync(row.output), row.px);
  }
  return Object.fromEntries(rows.map(row => [row.name, row.relative]));
}
module.exports = { makeAssetPlan, validatePng, prepareCompanionImages };
