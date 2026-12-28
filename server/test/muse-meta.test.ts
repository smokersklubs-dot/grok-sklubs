// « Muse (Meta) » : fournisseur Meta Model API (dev.meta.ai, lu 2026-12-28), testé avec une fausse API.
// Aucun appel réel, aucune clé réelle. Ce n'est pas l'abonnement personnel Muse : API payée au token.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const data = mkdtempSync(join(tmpdir(), "sklubot-muse-meta-"));
process.env.DATA_DIR = data;
process.env.DB_PATH = join(data, "test.db");
process.env.NO_SCHEDULER = "1";
process.env.SESSION_SECRET = "test-only";
delete process.env.MODEL_API_KEY;
const { listProviders, modelAvailable, resolveModel } = await import("../src/llm/index.js");
const { builtinPrice, costOf, priceFor } = await import("../src/usage.js");
const { MODEL_PRESETS } = await import("../src/modelpresets.js");
const { db } = await import("../src/db.js");
after(() => { db.close(); rmSync(data, { recursive: true, force: true }); });

test("sans MODEL_API_KEY, Muse (Meta) est invisible et non résoluble", () => {
  const meta = listProviders().find((p) => p.id === "meta");
  assert.ok(meta, "le fournisseur meta existe dans le registre");
  assert.equal(meta.label, "Muse (Meta)");
  assert.deepEqual(meta.models, ["muse-wonder-1.0", "muse-spark-1.3"]);
  assert.equal(meta.available(), false);
  assert.equal(modelAvailable("meta:muse-wonder-1.0"), false);
});

test("avec une clé (fausse), la référence meta:… se résout vers le fournisseur Muse (Meta)", () => {
  process.env.MODEL_API_KEY = "cle-de-test-fausse";
  try {
    assert.equal(modelAvailable("meta:muse-spark-1.3"), true);
    const r = resolveModel("meta:muse-wonder-1.0");
    assert.equal(r.provider.id, "meta");
    assert.equal(r.model, "muse-wonder-1.0");
  } finally { delete process.env.MODEL_API_KEY; }
});

test("prix tarifés aux prix officiels lus le 2026-12-28, coût calculé juste", () => {
  assert.deepEqual(builtinPrice("muse-wonder-1.0"), { provider: "meta", prices: [4, 20, 0.2] });
  assert.deepEqual(builtinPrice("muse-spark-1.3"), { provider: "meta", prices: [1.25, 4.25, 0.15] });
  assert.deepEqual(priceFor("muse-wonder-1.0"), [4, 20, 0.2]);
  assert.equal(costOf("muse-wonder-1.0", { inputTokens: 1_000_000, outputTokens: 1_000_000, cachedTokens: 0 }), 24);
  assert.equal(costOf("muse-spark-1.3", { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 1_000_000 }), 0.15);
});

test("preset du sélecteur : adresse officielle, modèles et prix, clé MODEL_API_KEY", () => {
  const preset = MODEL_PRESETS.find((p) => p.preset === "meta");
  assert.ok(preset);
  assert.equal(preset.name, "Muse (Meta)");
  assert.equal(preset.baseUrl, "https://api.meta.ai/v1");
  assert.equal(preset.keyName, "MODEL_API_KEY");
  assert.deepEqual(preset.models.map((m) => [m.id, m.input, m.output, m.cached]), [
    ["muse-wonder-1.0", 4, 20, 0.2],
    ["muse-spark-1.3", 1.25, 4.25, 0.15],
  ]);
});
