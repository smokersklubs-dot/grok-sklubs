import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { matrix, matrixPath, registryPath, validate } from "./video-tools-master.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const doc = JSON.parse(readFileSync(join(root, registryPath), "utf8"));

test("le registre est valide : 30 familles, fichiers, commandes bot et tests réels", () => assert.deepEqual(validate(doc), []));
test("la matrice publiée correspond au registre", () => assert.equal(readFileSync(join(root, matrixPath), "utf8"), matrix(doc)));
test("chaque famille a au moins un outil", () => {
  for (const f of Object.keys(doc.families)) assert.ok(doc.tools.some(t => t.family == f), `famille ${f} vide`);
});
test("le validateur refuse un outil « qualifié » sans test et un « manquant » avec du code", () => {
  const bad = structuredClone(doc);
  const q = bad.tools.find(t => t.state === "Q"), m = bad.tools.find(t => t.state === "M");
  q.tests = []; m.engine = ["server/src/studioops.ts"];
  const errors = validate(bad);
  assert.ok(errors.some(e => e.startsWith(q.id) && e.includes("sans test")));
  assert.ok(errors.some(e => e.startsWith(m.id) && e.includes("manquant")));
});
test("le validateur refuse une commande bot inventée", () => {
  const bad = structuredClone(doc);
  bad.tools.find(t => t.state === "Q").bot = ["video_studio_edit:inexistante"];
  assert.ok(validate(bad).some(e => e.includes("commande bot inconnue")));
});
