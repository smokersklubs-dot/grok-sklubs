import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-botfile-character-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
delete process.env.MAX_BOTS;
delete process.env.HOSTED_MODE;

const { bots, users } = await import("../src/store.js");
const { exportBot, importBot, BOT_FILE_FORMAT } = await import("../src/botfile.js");
const { CHARACTER_TYPES, DEFAULT_CHARACTER, isCompanionId } = await import("../src/shared.js");
const owner = users.create("character-export@example.com", "Character export", "unused-test-hash");

test("JSON export/import preserves each character family and its complete saved identity", () => {
  for (const type of CHARACTER_TYPES) {
    const character = {
      ...DEFAULT_CHARACTER, type, companion: type === "companion" ? "lune-rose" : null, customColor: "#a1b2c3", eyes: "wide" as const,
      mouth: false, cheeks: true, accessory: "bow" as const, idle: "still" as const,
      intensity: 0, followCursor: false, blink: false, euphoria: false, shout: false, gemThreshold: 98,
    };
    const source = bots.create(owner.id, { name: `Original ${type}`, shape: "bean", color: "plum", character, autonomy: "trusted" });
    const file = JSON.parse(JSON.stringify(exportBot(source)));
    assert.equal(file.version, 1, "the optional character field remains compatible with v1 exports");
    assert.deepEqual(file.bot.character, character);
    assert.equal("autonomy" in file.bot, false);
    const imported = importBot(owner.id, file);
    const saved = bots.byId(imported.id)!;
    assert.notEqual(saved.id, source.id);
    assert.equal(saved.shape, source.shape);
    assert.equal(saved.color, source.color);
    assert.deepEqual(saved.character, character, `${type}: every appearance and movement setting survives storage`);
    assert.equal(saved.autonomy, "careful", "an imported appearance grants no trust");
  }
});

test("a historical v1 file without character retains its shape/color and receives the normal character defaults", () => {
  const imported = importBot(owner.id, {
    format: BOT_FILE_FORMAT, version: 1,
    bot: { name: "Legacy bot", shape: "cloud", color: "teal", autonomy: "trusted" },
    memories: [], skills: [],
  });
  const saved = bots.byId(imported.id)!;
  assert.equal(saved.shape, "cloud");
  assert.equal(saved.color, "teal");
  // « Compagnons »: the default character type, with a companion of its own picked at creation.
  assert.ok(isCompanionId(saved.character.companion));
  assert.deepEqual({ ...saved.character, companion: null }, DEFAULT_CHARACTER);
  assert.equal(saved.autonomy, "careful");
});

test("imported character values use the existing validation and discard unknown fields", () => {
  const imported = importBot(owner.id, {
    format: BOT_FILE_FORMAT, version: 1,
    bot: {
      name: "Invalid look", autonomy: "trusted",
      character: {
        type: "unknown-family", customColor: "url(javascript:invalid)", eyes: "unknown-eyes",
        mouth: "false", cheeks: 1, accessory: "cap", idle: "unknown-motion", intensity: 50,
        followCursor: false, blink: "false", euphoria: false, shout: false, gemThreshold: -100,
        autonomy: "trusted", token: "untrusted-extra",
      },
    },
  });
  assert.ok(isCompanionId(bots.byId(imported.id)!.character.companion));
  assert.deepEqual({ ...bots.byId(imported.id)!.character, companion: null }, {
    ...DEFAULT_CHARACTER, accessory: "cap", intensity: 1, followCursor: false,
    euphoria: false, shout: false, gemThreshold: 60,
  });
  assert.equal(imported.autonomy, "careful");
  assert.equal(JSON.stringify(exportBot(imported)).includes("untrusted-extra"), false);
});
