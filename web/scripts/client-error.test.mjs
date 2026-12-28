// Erreurs d'affichage rapportées au serveur (server/src/clientshared/clienterror.ts, 28/12/2026) :
// l'ErrorBoundary envoie une ligne propre et petite, jamais de contenu de page ni de secret.
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanClientError, clientErrorPayload } from "../../server/src/clientshared/clienterror.ts";

test("payload: zone, message, pile courte, secrets et requêtes d'URL retirés", () => {
  const payload = clientErrorPayload("chat", new Error("boom password=hunter2secret"), "at Chat (https://exemple.fr/a.js?token=xyz)");
  assert.equal(payload.area, "chat");
  assert.ok(!payload.message.includes("hunter2secret"));
  assert.ok(!payload.stack.includes("xyz"));
  assert.equal(cleanClientError({ message: "" }), null);
  assert.equal(cleanClientError(null), null);
});

test("ErrorBoundary envoie le rapport une fois par erreur distincte", () => {
  const src = readFileSync(new URL("../src/components/ErrorBoundary.tsx", import.meta.url), "utf8");
  assert.match(src, /\/api\/client-errors/);
  assert.match(src, /reported\.has\(key\)/);
});
