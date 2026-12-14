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

/** Select only expressions that really exist in the recovered official catalogue. */
function expressionPlan(ids, animationDir, outputDir, targetDir, exists = fs.existsSync) {
  return ids.flatMap(id => ["think", "surprised"].flatMap(mood => {
    const source = path.join(animationDir, id + "-" + mood + ".webp");
    if (!exists(source)) return [];
    return SIZES.map(px => {
      const name = "companion-" + id + "-" + mood + "-" + px;
      const output = path.join(outputDir, name + ".png");
      return { name, px, source, output, relative: path.relative(targetDir, output) };
    });
  }));
}
function extractExpressions(rows, repo, targetDir) {
  if (!rows.length) return;
  // Same pinned sharp dependency as the existing server; the iOS build installs it locally.
  const sharp = require.resolve("sharp", { paths: [path.join(repo,"mobile"),path.join(repo,"server"),repo] });
  const script = 'const fs=require("node:fs");const sharp=require(process.argv[1]);const rows=JSON.parse(fs.readFileSync(0,"utf8"));(async()=>{for(const r of rows){const m=await sharp(r.source,{animated:true}).metadata();if(m.format!=="webp"||m.width!==96||m.pageHeight!==96||!m.hasAlpha||!m.pages||m.pages<2)throw Error("Invalid original animation: "+r.source);const page=Math.floor(m.pages/2);await sharp(r.source,{page,pages:1}).resize(r.px,r.px,{fit:"fill"}).png().toFile(r.output)}})().catch(e=>{console.error(e.message);process.exitCode=1})';
  execFileSync(process.execPath, ["-e", script, sharp], { input: JSON.stringify(rows), cwd: targetDir, stdio: ["pipe","pipe","pipe"] });
  for (const row of rows) validatePng(fs.readFileSync(row.output),row.px);
}

function prepareCompanionImages(targetDir) {
  const repo = path.resolve(targetDir, "../../..");
  const source = path.join(repo, "web/public/companions/96");
  const output = path.join(repo, "mobile/.live-companions-generated");
  const ids = readIds(repo);
  const rows = makeAssetPlan(ids, source, output, targetDir);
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
  const expressions = expressionPlan(ids, path.join(repo,"web/public/companions/anim/96"), output, targetDir);
  if (process.env.SKLUBOT_REQUIRE_FULL_COMPANIONS === "1" && (ids.length !== 177 || expressions.length !== 708)) {
    throw new Error("LIVE01: release qualification requires all 708 original expression derivatives; restore the 40 verified archives first");
  }
  extractExpressions(expressions, repo, targetDir);
  return Object.fromEntries([...rows,...expressions].map(row => [row.name, row.relative]));
}
module.exports = { makeAssetPlan, expressionPlan, extractExpressions, validatePng, prepareCompanionImages };
