// « Compagnons »: the official character collection — the set, the mapping of old looks (nothing rewritten in the
// database), the distinct default of a new bot, and the pictures in web/public/companions.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-companions-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
delete process.env.MAX_BOTS;
delete process.env.HOSTED_MODE;

const { bots, users, cleanCharacter } = await import("../src/store.js");
const { db } = await import("../src/db.js");
const c = await import("../src/companions.js");
const { DEFAULT_CHARACTER } = await import("../src/shared.js");
const owner = users.create("companions@example.com", "Companions", "unused-test-hash");

test("the set: 18 shapes, the four base colours each, 177 pictures", () => {
  assert.equal(c.COMPANION_SHAPES.length, 18);
  assert.equal(c.COMPANION_IDS.length, 177);
  assert.equal(new Set(c.COMPANION_IDS).size, 177);
  for (const s of c.COMPANION_SHAPES) for (const col of ["violet", "menthe", "bleu-ciel", "rose"] as const) assert.ok(c.isCompanionId(`${s}-${col}`));
  assert.deepEqual(c.companionColorsOf("etoile"), ["violet", "menthe", "bleu-ciel", "rose", "jaune", "turquoise", "nuit", "perle", "charbon"]);
  assert.deepEqual(c.splitCompanion("boule-bleu-ciel"), { shape: "boule", color: "bleu-ciel" });
  assert.equal(c.splitCompanion("coeur-orange"), null, "no vivid set for shapes 07–12");
  assert.equal(c.splitCompanion("flamme-charbon"), null, "no contrast set for shapes 13–18");
  assert.equal(c.isCompanionId("../boule-violet"), false);
});

test("the vivid and contrast sets (owner sheets of 8 December 2026): which shapes, and the picker's family order", () => {
  const vives = ["cerise", "orange", "soleil", "emeraude"], contrastes = ["turquoise", "nuit", "perle", "charbon"];
  c.COMPANION_SHAPES.forEach((s, i) => {
    const has = c.companionColorsOf(s);
    for (const col of vives) assert.equal(has.includes(col), i < 6 || i >= 12, `${s}-${col}`);
    for (const col of contrastes) assert.equal(has.includes(col), i < 12, `${s}-${col}`);
  });
  assert.deepEqual(c.companionColorsOf("cube"), ["violet", "menthe", "bleu-ciel", "rose", "peche", "cerise", "orange", "soleil", "emeraude", "turquoise", "nuit", "perle", "charbon"]);
  assert.deepEqual(Object.values(c.COMPANION_COLOR_FAMILIES).flat(), [...c.COMPANION_COLORS], "every colour in one family, in the picker's order");
  assert.equal(c.companionOf("coeur", "orange"), "coeur-corail", "no orange heart: coral");
  assert.equal(c.companionOf("flamme", "nuit"), "flamme-bleu-ciel", "no midnight flame: sky blue");
  assert.equal(c.companionOf("anneau", "charbon"), "anneau-violet");
  for (const s of c.COMPANION_SHAPES) for (const col of c.COMPANION_COLORS) assert.ok(c.isCompanionId(c.companionOf(s, col)), `${s}/${col}`);
});

test("every companion has its two pictures, and the whole set stays small", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/companions");
  let total = 0;
  for (const px of [96, 256]) for (const id of c.COMPANION_IDS) {
    const f = path.join(dir, String(px), `${id}.webp`);
    assert.ok(existsSync(f), `${px}/${id}.webp`);
    total += statSync(f).size;
  }
  // 177 companions × 2 sizes ≈ 2.4 MB; only the faces on screen are ever fetched (one file each).
  assert.ok(total < 3 * 1024 * 1024, `${Math.round(total / 1024)} KB`);
});

test("old looks map to the closest companion; a colour the shape lacks falls to the nearest one", () => {
  assert.equal(c.companionFor({ shape: "pebble", color: "indigo" }), "boule-violet");
  assert.equal(c.companionFor({ shape: "star", color: "amber" }), "etoile-jaune");
  assert.equal(c.companionFor({ shape: "egg", color: "amber" }), "poire-rose", "no yellow pear: peach, coral, then pink");
  assert.equal(c.companionFor({ shape: "ghost", color: "plum" }), "fantome-lilas");
  assert.equal(c.companionFor({ shape: "cloud", color: "plum" }), "nuage-violet", "no lilac cloud: violet");
  assert.equal(c.companionFor({ shape: "nonsense", color: "nonsense" }), "boule-violet");
  assert.equal(c.companionFor({ shape: "pebble", color: "indigo", character: { companion: "lune-rose" } }), "lune-rose");
  for (const s of ["pebble", "egg", "mochi", "bean", "cloud", "cat", "bear", "ghost", "circle", "squircle", "hexagon", "diamond", "shield", "drop", "arch", "star", "clover", "pill", "triangle", "octagon"]) {
    for (const col of ["ink", "clay", "ember", "amber", "moss", "teal", "sky", "indigo", "plum", "rose", "slate"]) assert.ok(c.isCompanionId(c.companionFor({ shape: s, color: col })), `${s}/${col}`);
  }
});

test("a new bot's default: a shape the account does not have yet, until all 18 are taken", () => {
  const taken: string[] = [];
  for (let i = 0; i < 18; i++) taken.push(c.pickCompanion(taken, i));
  assert.equal(new Set(taken.map((id) => c.splitCompanion(id)!.shape)).size, 18);
  const colours = new Set(taken.map((id) => c.splitCompanion(id)!.color));
  assert.ok(colours.size >= 4, "the colours rotate too");
  const next = c.pickCompanion(taken, 18);
  assert.ok(c.isCompanionId(next) && !taken.includes(next), "then a combination nobody wears");
});

test("stored characters: an old mascot shows its companion, a choice made since is kept, nothing is rewritten", () => {
  const before = { type: "mascot", customColor: null, eyes: "round", accessory: "bow" };
  assert.equal(cleanCharacter(before).type, "companion");
  assert.equal(cleanCharacter(before).companion, null);
  assert.equal(cleanCharacter({ ...before, companion: null }).type, "mascot", "picked in the new editor: stays a mascot");
  assert.equal(cleanCharacter({ type: "dots" }).type, "dots");
  assert.equal(cleanCharacter({ type: "companion", companion: "flamme-corail" }).companion, "flamme-corail");
  assert.equal(cleanCharacter({ type: "companion", companion: "flamme-orange" }).companion, "flamme-orange");
  assert.equal(cleanCharacter({ type: "companion", companion: "flamme-turquoise" }).companion, null);

  // A bot saved before the collection: its row keeps the old JSON; the wire shows the mapped companion.
  const old = bots.create(owner.id, { name: "Ancien", shape: "ghost", color: "plum", character: { ...DEFAULT_CHARACTER, type: "dots" }, autonomy: "careful" });
  const raw = JSON.stringify({ type: "mascot", customColor: null, eyes: "round", mouth: true, cheeks: false, accessory: "bow", idle: "float", intensity: 0.6, followCursor: true, blink: true, euphoria: true, shout: true, gemThreshold: 85 });
  db.prepare("UPDATE bots SET character = ? WHERE id = ?").run(raw, old.id);
  const shown = bots.byId(old.id)!;
  assert.equal(shown.character.type, "companion");
  assert.equal(shown.character.companion, "fantome-lilas");
  assert.equal(shown.character.accessory, "bow", "the rest of the look is kept");
  assert.equal((db.prepare("SELECT character FROM bots WHERE id = ?").get(old.id) as { character: string }).character, raw, "the row is untouched");
});

test("bots created without a choice wear distinct companions; a chosen one is kept", () => {
  const u = users.create("companions-team@example.com", "Team", "unused-test-hash");
  const made = ["A", "B", "C", "D", "E"].map((name) => bots.create(u.id, { name, autonomy: "careful" }));
  const ids = made.map((b) => b.character.companion!);
  assert.ok(ids.every((id) => c.isCompanionId(id)));
  assert.equal(new Set(ids.map((id) => c.splitCompanion(id)!.shape)).size, 5);
  const chosen = bots.create(u.id, { name: "F", autonomy: "careful", character: { ...DEFAULT_CHARACTER, companion: "anneau-rose" } });
  assert.equal(chosen.character.companion, "anneau-rose");
  assert.equal(chosen.character.type, "companion");
});

test("every companion choice persists without changing preferences or another bot", () => {
  const look = { ...DEFAULT_CHARACTER, companion: "poire-charbon", shout: false, gemThreshold: 92 };
  const bot = bots.create(owner.id, { name: "Sélection", character: look, autonomy: "careful" });
  const other = bots.create(owner.id, { name: "Témoin", character: { ...DEFAULT_CHARACTER, companion: "coeur-menthe" } });
  const stored = db.prepare("SELECT character FROM bots WHERE id = ?");
  for (const companion of c.COMPANION_IDS) {
    bots.patch(bot.id, { character: { companion } });
    const row = stored.get(bot.id) as { character: string };
    assert.equal(JSON.parse(row.character).companion, companion);
    assert.deepEqual(bots.byId(bot.id)?.character, { ...look, companion }, companion);
    assert.deepEqual(bots.byId(other.id)?.character, other.character, companion);
  }
});
