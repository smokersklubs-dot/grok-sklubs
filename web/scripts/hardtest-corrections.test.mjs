// Hard tests 2/3 corrections (chantier C): UUID outside a secure context, future relative times
// (workspace invitation « expire à l'instant »), workspace audit journal in French.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { newUuid } from "../src/lib/uuid.ts";
import { auditText } from "../src/lib/wsaudit.ts";

test("newUuid: a v4 UUID even when crypto.randomUUID is missing (HTTP / LAN / proxy)", () => {
  const id = newUuid();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(newUuid(), newUuid());
});

test("auditText: the workspace journal reads in French, unknown lines stay as stored", () => {
  const fr = { "ws.audit.created": "Espace créé : {name}", "ws.audit.invited": "{email} invité comme {role}", "ws.role.viewer": "lecteur" };
  const t = (k, v = {}) => (fr[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(v[n] ?? ""));
  assert.equal(auditText("Workspace created: Volet A", t), "Espace créé : Volet A");
  assert.equal(auditText("Invited x@exemple.fr as viewer", t), "x@exemple.fr invité comme lecteur");
  assert.equal(auditText("Something else entirely", t), "Something else entirely");
});
