// The landing page's fixed data (web/src/components/landing/data.ts) against the repository: every companion it shows
// exists in the collection; every model logo, scene video and poster is a file under web/public/landing (served as is,
// never bundled); every text key it names exists in the English dictionary; the videos stay small; the network has one
// name per companion and no duplicates.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPANION_IDS } from "../../server/src/companions.ts";
import { CAST, FUR, HERO_CREW, JOBS, MODELS, NET_IDS, NET_NAMES, ROLE, SCENES, SCENE_FACE, logoOf } from "../src/components/landing/data.ts";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const en = readFileSync(join(WEB, "src/i18n/en.ts"), "utf8");
const hasKey = (k) => en.includes(`"${k}":`);

test("every companion shown exists in the collection", () => {
  for (const c of Object.values(CAST)) assert.ok(COMPANION_IDS.includes(c.id), c.id);
  for (const id of NET_IDS) assert.ok(COMPANION_IDS.includes(id), id);
  for (const k of HERO_CREW) assert.ok(CAST[k], k);
  assert.equal(HERO_CREW.length, 7);
  assert.equal(new Set(NET_IDS).size, NET_IDS.length, "no companion twice in the network");
  assert.equal(NET_NAMES.length, NET_IDS.length, "one name per network companion");
  for (const c of Object.keys(FUR)) assert.ok(COMPANION_IDS.some((id) => id.endsWith(`-${c}`)), `colour ${c}`);
});

test("model logos, scene videos and posters are files under web/public/landing, and the videos stay small", () => {
  for (const m of MODELS) assert.ok(existsSync(join(WEB, "public", logoOf(m))), logoOf(m));
  let total = 0;
  for (const s of SCENES) {
    for (const ext of ["mp4", "jpg"]) assert.ok(existsSync(join(WEB, `public/landing/video/${s.name}.${ext}`)), `${s.name}.${ext}`);
    const size = statSync(join(WEB, `public/landing/video/${s.name}.mp4`)).size;
    assert.ok(size < 2_000_000, `${s.name}.mp4 is ${size} bytes`);
    total += size;
    assert.ok(s.who || (s.whoKey && SCENE_FACE[s.name]), `${s.name} has a face`);
  }
  assert.ok(total < 8_000_000, `the scene videos weigh ${total} bytes in all`);
});

test("every text key the data names is in the English dictionary", () => {
  const keys = [...Object.values(ROLE), ...MODELS.map((m) => m.desc), ...SCENES.flatMap((s) => [s.role, ...s.steps, ...(s.whoKey ? [s.whoKey] : [])]), ...JOBS.flatMap((j) => [j.text, j.ask, ...j.does, ...j.waits, ...j.chat])];
  for (const k of keys) assert.ok(hasKey(k), k);
  assert.ok(hasKey("lx.mod.notice"), "the model ownership notice exists");
});
