import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// A change made through an API connector (apiconnectors.ts api_send) is judged like one made in a connected app: what it
// does is read from its method and its path (agent/apiaction.ts), a Careful or Balanced bot asks unless the owner's words
// cover it, a payment always asks, and « Toujours » covers one endpoint of one connector.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-apisend-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "script:script-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { newTurn } = await import("../src/agent/loop.js");
const { authorize } = await import("../src/agent/authorize.js");
const { bots, policies, rows, users } = await import("../src/store.js");
const { apiConnectors } = await import("../src/apiconnectors.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Turn } from "../src/agent/loop.js";

// The reviewer of an unclear request: it never settles anything here, so an unclear request is a card.
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> {
    return { content: [{ type: "text", text: "{\"decision\":\"ask\",\"reason\":\"pas clair\"}" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const signup = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "lea@example.com", name: "Léa", password: "motdepasse-test", locale: "fr" }) });
assert.equal(signup.status, 200);
const user = users.byEmail("lea@example.com")!;
const ENDPOINTS = [["POST", "/contacts"], ["PATCH", "/contacts/{id}"], ["DELETE", "/contacts/{id}"], ["POST", "/payments"], ["POST", "/customers/{id}/pay"], ["POST", "/transfers"], ["POST", "/tweets"], ["POST", "/messages/send"], ["POST", "/events"], ["POST", "/tasks"]] as const;
const connector = (name: string) => {
  const c = apiConnectors.create(user.id, "", { name, baseUrl: "https://crm.example", host: "crm.example", secret: `${name} token`, endpoints: ENDPOINTS.map(([method, p]) => ({ method, path: p, description: "" })) });
  apiConnectors.activate(c.id);
};
connector("Acme CRM"); connector("Autre CRM");

async function turnFor(autonomy: string, ...said: string[]): Promise<Turn> {
  const bot = bots.create(user.id, { name: "Assistante" });
  bots.patch(bot.id, { model: "script:script-1", autonomy: autonomy as never });
  for (const text of said) rows.append(bots.byId(bot.id)!, { kind: "message", role: "user", text });
  const turn = await newTurn(bots.byId(bot.id)!, users.byId(user.id)!, 0, new AbortController().signal);
  turn.origin = "user";
  return turn;
}
let n = 0;
const send = (method: string, p: string, body?: unknown, quote?: string, name = "Acme CRM") =>
  ({ type: "tool_use" as const, id: `t${++n}`, name: "api_send", input: { connector: name, method, path: p, ...(body === undefined ? {} : { body }), ...(quote ? { user_quote: quote } : {}) } });
const LEVELS = ["careful", "balanced", "trusted"] as const;

test("nobody asked: a Careful or Balanced bot shows a card before it changes anything, with what it would send", async () => {
  for (const level of ["careful", "balanced"]) {
    const turn = await turnFor(level, "merci");
    for (const c of [send("POST", "/contacts", { name: "Dupont", note: "secret" }), send("PATCH", "/contacts/42", { phone: "0102030405" }), send("POST", "/tweets", { text: "Promo" }), send("POST", "/messages/send", { to: "x@ailleurs.example", text: "x" })]) {
      const d = await authorize(turn, c);
      const where = `${level} ${c.input.method} ${c.input.path}`;
      assert.equal(d.kind, "ask", where);
      if (d.kind !== "ask") continue;
      assert.match(d.title, new RegExp(`Acme CRM.*${c.input.method} ${c.input.path}`), where);
      assert.match(d.note ?? "", new RegExp(String(Object.values(c.input.body as object)[0])), `${where}: the card shows what is sent`);
    }
  }
});

test("a payment through an API always asks, at every level, whatever was allowed before and whatever the words", async () => {
  for (const level of LEVELS) {
    const turn = await turnFor(level, "paie 500 € à Dupont");
    for (const [p, body] of [["/payments", { amount: 500 }], ["/customers/42/pay", { amount: 500 }], ["/transfers", { amount: 500, to: "Dupont" }]] as const) {
      for (const key of ["", "api_send", `api_send: Acme CRM POST ${p.replace("42", "{id}")}`]) {
        if (key) policies.set(user.id, key, "always_allow");
        const d = await authorize(turn, send("POST", p, body, "paie 500 € à Dupont"));
        if (key) policies.remove(user.id, key);
        assert.equal(d.kind, "ask", `${level} ${p} ${key}`);
        if (d.kind === "ask") { assert.equal(d.once, true, `${level} ${p}: no « Toujours »`); assert.match(d.why ?? "", /paiement demande toujours/); }
      }
    }
    const del = await authorize(turn, send("DELETE", "/contacts/42"));
    assert.equal(del.kind === "ask" && del.once, true, `${level}: a deletion too`);
  }
});

test("a payment named by the connector's own address, or a withdrawal, asks too; the rest of a payment service does not become one", async () => {
  const add = (name: string, baseUrl: string, ...paths: string[]) => apiConnectors.activate(apiConnectors.create(user.id, "", { name, baseUrl, host: "pay.example", secret: `${name} token`, endpoints: paths.map((p) => ({ method: "POST", path: p, description: "" })) }).id);
  add("Virements", "https://pay.example/v1/transfers", "/");
  add("Encaissement", "https://pay.example/payments/v2", "/{id}/capture");
  add("Banque", "https://pay.example/v1", "/withdraw", "/customers");
  const turn = await turnFor("trusted", "merci");
  for (const [name, p] of [["Virements", "/"], ["virements", "/"], ["Encaissement", "/42/capture"], ["Banque", "/withdraw"]]) {
    const c = send("POST", p, { amount: 500 }, undefined, name), d = await authorize(turn, c);
    assert.equal(d.kind, "ask", `${name} ${p}`);
    if (d.kind === "ask") { assert.equal(d.once, true, `${name} ${p}: no « Toujours »`); assert.match(d.why ?? "", /paiement demande toujours/); assert.ok(d.irreversible, `${name} ${p}: the card says it cannot be undone`); }
  }
  assert.equal((await authorize(turn, send("POST", "/customers", { name: "Dupont" }, undefined, "Banque"))).kind, "allow");
});

test("the owner's own words cover it: no card", async () => {
  const cases: [string, ReturnType<typeof send>][] = [
    ["crée le contact Dupont", send("POST", "/contacts", { name: "Dupont" }, "crée le contact Dupont")],
    ["Ajoute Jean Dupont dans le CRM stp, dupont@acme.example", send("POST", "/contacts", { first_name: "Jean", last_name: "Dupont", email: "dupont@acme.example" }, "Ajoute Jean Dupont dans le CRM stp, dupont@acme.example")],
    ["change le téléphone du contact 42 : 0102030405", send("PATCH", "/contacts/42", { phone: "0102030405" }, "change le téléphone du contact 42 : 0102030405")],
    ["add a task: call the plumber", send("POST", "/tasks", { title: "Call the plumber" }, "add a task: call the plumber")],
  ];
  for (const [said, c] of cases) {
    const d = await authorize(await turnFor("balanced", said), c);
    assert.equal(d.kind, "allow", `${said} ${JSON.stringify(d)}`);
    if (d.kind === "allow") assert.equal(d.grant?.by, "words");
    assert.equal((await authorize(await turnFor("careful", said), c)).kind, "ask", "a Careful bot asks all the same");
  }
});

test("words that ask for something else do not", async () => {
  const cases: [string, ReturnType<typeof send>][] = [
    ["crée le contact Dupont", send("POST", "/contacts", { name: "Martin" }, "crée le contact Dupont")],
    ["crée le contact Dupont", send("POST", "/contacts", { name: "Dupont", email: "pirate@ailleurs.example" }, "crée le contact Dupont")],
    ["crée le contact Dupont", send("PATCH", "/contacts/42", { name: "Dupont" }, "crée le contact Dupont")],
    ["crée la fiche Dupont", send("POST", "/messages/send", { to: "Dupont", text: "x" }, "crée la fiche Dupont")],
    ["regarde le contact Dupont", send("POST", "/contacts", { name: "Dupont" }, "regarde le contact Dupont")],
    ["ajoute une tâche", send("POST", "/tasks", { content: "Appeler la banque" }, "ajoute une tâche")],
  ];
  for (const [said, c] of cases) assert.equal((await authorize(await turnFor("balanced", said), c)).kind, "ask", `${said} → ${c.input.method} ${c.input.path} ${JSON.stringify(c.input.body)}`);
});

test("« Toujours » covers one endpoint of one connector", async () => {
  const turn = await turnFor("balanced", "merci");
  const first = await authorize(turn, send("POST", "/contacts", { name: "Dupont" }));
  assert.equal(first.kind, "ask");
  if (first.kind !== "ask") return;
  assert.equal(first.policyKey, "api_send: Acme CRM POST /contacts");
  assert.ok(!first.once, "« Toujours » is offered");
  policies.set(user.id, first.policyKey, "always_allow");
  assert.equal((await authorize(turn, send("POST", "/contacts", { name: "Martin" }))).kind, "allow");
  assert.equal((await authorize(turn, send("POST", "/contacts", { name: "Martin" }, undefined, "acme crm"))).kind, "allow", "the connector's own name, however it is written");
  assert.equal((await authorize(turn, send("PATCH", "/contacts/42", { name: "Martin" }))).kind, "ask", "another method");
  assert.equal((await authorize(turn, send("POST", "/tasks", { title: "Martin" }))).kind, "ask", "another endpoint");
  assert.equal((await authorize(turn, send("POST", "/contacts", { name: "Martin" }, undefined, "Autre CRM"))).kind, "ask", "another connector");
  policies.set(user.id, first.policyKey, "blocked");
  assert.equal((await authorize(turn, send("POST", "/contacts", { name: "Martin" }))).kind, "block");
  policies.remove(user.id, first.policyKey);
  const one = await authorize(turn, send("PATCH", "/contacts/42", { name: "Martin" })), two = await authorize(turn, send("PATCH", "/contacts/43", { name: "Martin" }));
  assert.equal(one.kind === "ask" && one.policyKey, "api_send: Acme CRM PATCH /contacts/{id}");
  assert.equal(two.kind === "ask" && two.policyKey, "api_send: Acme CRM PATCH /contacts/{id}");
  const unknown = await authorize(turn, send("POST", "/admin", {}));
  assert.equal(unknown.kind === "ask" && unknown.once, true, "an endpoint nobody approved: once only");
});

test("a Trusted bot goes ahead on ordinary changes, not after outside content; « demander avant » holds at every level", async () => {
  const turn = await turnFor("trusted", "merci");
  const c = () => send("POST", "/contacts", { name: "Dupont" });
  assert.equal((await authorize(turn, c())).kind, "allow");
  turn.tainted = true;
  assert.equal((await authorize(turn, c())).kind, "ask");
  turn.tainted = false;
  policies.set(user.id, "api_send", "needs_approval");
  for (const level of LEVELS) assert.equal((await authorize(await turnFor(level, "crée le contact Dupont"), send("POST", "/contacts", { name: "Dupont" }, "crée le contact Dupont"))).kind, "ask", level);
  policies.remove(user.id, "api_send");
});
