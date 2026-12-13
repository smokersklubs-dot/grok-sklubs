// Recover ONLY original missing portraits, without retouching or publishing them.
// node --experimental-strip-types scripts/companions/recover-original-portraits.mjs /absolute/staging/new-folder
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPANION_IDS, COMPANION_SHAPES, COMPANION_COLORS } from "../../server/src/companions.ts";
import { VARIANTS, getPlushSprite } from "./original-atlases/catalog.mjs";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const sharp = createRequire(join(root, "server/package.json"))("sharp");
const source = join(here, "original-atlases");
if (!process.argv[2]) throw Error("Provide a new staging folder outside the repository");
const dest = resolve(process.argv[2]);
const rel = relative(root, dest);
if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)) throw Error("Staging must be outside repository");
const provenance = JSON.parse(await readFile(join(source, "sources.json"), "utf8"));
const sheets = new Map();
for (const sheet of provenance.sheets) {
  const b = await readFile(join(source, sheet.file));
  if (b.length !== sheet.bytes || createHash("sha256").update(b).digest("hex") !== sheet.sha256) throw Error("Original sheet hash mismatch: " + sheet.id);
  sheets.set(sheet.id, b);
}
const translate = {violet:"violet",mint:"menthe",sky:"bleu-ciel",rose:"rose",cherry:"cerise",orange:"orange",sun:"soleil",emerald:"emeraude",turquoise:"turquoise",midnight:"nuit",pearl:"perle",charcoal:"charbon"};
const existing = new Set(COMPANION_IDS);
const original = new Map();
for (const v of VARIANTS) {
  const id = COMPANION_SHAPES[Number(v.shapeId)-1] + "-" + translate[v.colorId];
  if (original.has(id)) throw Error("Duplicate source " + id);
  original.set(id, getPlushSprite(v));
}
const missing = COMPANION_SHAPES.flatMap(s=>COMPANION_COLORS.map(c=>s+"-"+c)).filter(id=>!existing.has(id));
const recovered = missing.filter(id=>original.has(id));
const unavailable = missing.filter(id=>!original.has(id));
if (original.size !== 216 || existing.size !== 177 || recovered.length !== 48 || unavailable.length !== 63) throw Error("Catalogue changed; review mapping before extracting");
await mkdir(dest, {recursive:false});
const items = [];
for (const id of recovered) {
  const sprite = original.get(id);
  const [left,top,width,height] = sprite.viewBox.split(" ").map(Number);
  const file = id + ".png";
  const bytes = await sharp(sheets.get(sprite.sheetId)).extract({left,top,width,height}).png().toBuffer();
  await writeFile(join(dest,file), bytes, {flag:"wx"});
  items.push({id,file,sheet:sprite.sheetId,rectangle:[left,top,width,height],sha256:createHash("sha256").update(bytes).digest("hex"),status:"original-crop-needs-transparent-cutout-and-visual-approval"});
}
await writeFile(join(dest,"recovery.json"), JSON.stringify({sourceCommit:"ee6e23e0b0a12d6cbe6a110f5c07a2b2b22a5823",existing:existing.size,originals:items,missingSource:unavailable},null,2)+"\n", {flag:"wx"});
console.log("Recovered original crops: "+items.length+"; additional pastels without atlas source: "+unavailable.length+"; no production files written.");
