import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-presets-"));
process.env.SESSION_SECRET = "presets-test-secret-presets-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { presetDisabledGroups, effectiveDisabledGroups, PERMISSION_PRESET_NAMES } = await import("../src/agent/permission-presets.js");
const { users, bots } = await import("../src/store.js");

test("presets : contenus, inconnus sans effet, union avec les familles du bot", () => {
  assert.deepEqual(presetDisabledGroups("standard"), []);
  assert.deepEqual(presetDisabledGroups("lecture"), ["shell", "computer", "apps", "video"]);
  assert.deepEqual(presetDisabledGroups("inconnu"), []);
  assert.deepEqual(presetDisabledGroups(undefined), []);
  assert.deepEqual(effectiveDisabledGroups({ disabledTools: ["vault"], permissionPreset: "bureau" }), ["vault", "shell", "computer"]);
  assert.deepEqual(effectiveDisabledGroups({ disabledTools: ["shell"], permissionPreset: "bureau" }), ["shell", "computer"], "pas de doublon");
  assert.ok(PERMISSION_PRESET_NAMES.includes("discret"));
});

test("le docteur expose la composition effective (presets, fenetres Qwen, familles)", async () => {
  const { doctorFacts } = await import("../src/doctorroutes.js");
  const user = users.create("doctor@example.com", "Doc", "x", "fr");
  const f = doctorFacts(user);
  assert.ok(f.composition?.permissionPresets.includes("lecture"));
  assert.equal(f.composition?.qwenWindows["kimi-k3-9b"], 262_144);
  assert.equal(f.composition?.qwenWindows["qwen4-35b-a3b"], 1_048_576);
  assert.ok(f.composition?.toolGroups.includes("shell"));
});

test("le preset se conserve sur le bot (JSON character, sans migration), invalide ignore", () => {
  const user = users.create("presets@example.com", "Presets", "x", "fr");
  const bot = bots.create(user.id, { name: "Garde", character: { permissionPreset: "lecture" } as never });
  assert.equal(bot.character.permissionPreset, "lecture");
  bots.patch(bot.id, { character: { permissionPreset: "nope" } });
  assert.equal(bots.byId(bot.id)?.character.permissionPreset, "lecture", "valeur inconnue ignoree");
  bots.patch(bot.id, { character: { permissionPreset: "discret" } });
  assert.equal(bots.byId(bot.id)?.character.permissionPreset, "discret");
  const plain = bots.create(user.id, { name: "Standard" });
  assert.equal(plain.character.permissionPreset ?? "", "");
  const bad = bots.create(user.id, { name: "Invalide", character: { permissionPreset: "nimporte" } as never });
  assert.equal(bad.character.permissionPreset ?? "", "", "a la creation, un preset inconnu retombe sur standard");
});
