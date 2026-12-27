import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "ollobu-routine-report-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
const { saysNothingNew } = await import("../src/agent/routineframe.js");

// A quiet source never implies the owner has nothing to do. Test the production classifier directly.
const cases: [string, boolean][] = [
  ["Impossible de vérifier. Cependant, en consultant la dernière note, le statut enregistré reste identique.", true],
  ["I cannot check. However, the last recorded state is unchanged.", true],
  ["Impossible de vérifier. Cependant, selon la dernière note, erreur de paiement.", false],
  ["I cannot check. However, the last recorded state is unchanged. Please approve the draft.", false],
  ["Impossible de vérifier. Cependant, selon la dernière note, il vient de passer hors ligne.", false],
  ["Aucun changement. Cependant, une facture reste ouverte.", false],
  ["Je ne peux pas vérifier la connexion. Cependant, en consultant le dernier état enregistré, aucune modification depuis la dernière vérification.", true],
  ["I cannot verify the connection. However, after consulting the last recorded state, no change was recorded.", true],
  ["Je ne peux pas vérifier la connexion. Cependant, en consultant le dernier état enregistré, aucune modification. Attention : disque plein.", false],
  ["Je ne peux pas vérifier la connexion. Cependant, en consultant le dernier état enregistré, aucun changement. Merci de confirmer le BAT.", false],
  ["Je ne peux pas vérifier la connexion. Cependant, en consultant le dernier état enregistré, aucun changement. L'ordinateur vient de passer hors ligne.", false],
  ["Je ne peux pas vérifier la connexion. Cependant, en consultant le dernier état enregistré, aucun changement. Peux-tu vérifier ?", false],
  ["Je ne peux pas vérifier la connexion. Aucun changement dans le dernier état enregistré. Cependant, le fournisseur ne livre plus.", false],
  ["Je ne peux pas vérifier la connexion. Cependant, en consultant le dernier état enregistré, le fournisseur ne livre plus.", false],
  ["Aucun changement. Cependant, en consultant le dernier état enregistré, le fournisseur ne livre plus.", false],
  ["I cannot check. However, the last recorded state is unchanged. However, according to the supplier, deliveries have stopped.", false],
  ["Impossible de vérifier. Aucun changement. Cependant, selon la dernière note, les livraisons sont suspendues.", false],
  [
    "Aucun changement côté messagerie. Merci de valider le BAT avant 16 h.",
    false
  ],
  [
    "Nothing new in the mailbox. Please approve the draft.",
    false
  ],
  [
    "没有变化。请确认付款。",
    false
  ],
  [
    "Aucun changement d’état. Approval required before 16:00; 请确认文件。",
    false
  ],
  [
    "Rien de nouveau, le devis reste inchangé. Confirmer le BAT avant fabrication.",
    false
  ],
  [
    "Aucun changement. Non confirmé : pouvez-vous confirmer ?",
    false
  ],
  [
    "Rien de nouveau aujourd'hui.",
    true
  ],
  [
    "Aucun changement d'état depuis la dernière vérification. Rien d'autre à faire.",
    true
  ],
  [
    "No change since the last check. Nothing else to do.",
    true
  ],
  [
    "没有变化。",
    true
  ],
  [
    "Aucun changement. Attention : fournisseur indisponible.",
    false
  ],
  [
    "<think>urgent</think> Rien de nouveau.",
    true
  ],
  [
    "Je ne peux pas confirmer l'état réel. Le dernier état enregistré reste le même.",
    true
  ],
  [
    "I cannot confirm the last recorded state.",
    true
  ],
  [
    "Rien de nouveau. Rien à valider.",
    true
  ],
  [
    "No changes. Nothing to approve.",
    true
  ],
  [
    "Aucun changement. Valider le BAT.",
    false
  ],
  [
    "No change. Approve the draft.",
    false
  ],
  [
    "没有变化。需要确认文件。",
    false
  ],
  [
    "Keine Änderungen. Bitte bestätigen.",
    false
  ],
  [
    "Sin cambios. Por favor, confirma el pedido.",
    false
  ],
  [
    "Nessun cambiamento. Per favore conferma.",
    false
  ],
  [
    "Sem mudanças. Por favor, confirme.",
    false
  ]
];
for (const [report, quiet] of cases) {
  test(`routine report remains ${quiet ? "quiet" : "visible"}: ${report}`, () => {
    assert.equal(saysNothingNew(report), quiet);
  });
}
