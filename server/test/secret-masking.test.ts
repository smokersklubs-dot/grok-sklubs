import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Magpie audit items 4 and 5 (docs/audits/AUDIT-MAGPIE.md): one masking step before every model call, values put back
// in tool arguments and in the text shown, fail closed, and the « Masquage des secrets » page's routes.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mask-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.SHELL_ENABLED = "1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";

const { registerProvider, resolveModel } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { users, vault, bots } = await import("../src/store.js");
const { seal } = await import("../src/auth.js");
const { setMaskContext, restoringStream, MaskSession, maskRequest } = await import("../src/secretmask.js");
import type { Block, LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

// Fake secrets in the formats the pasted-secret check knows (never real keys).
const KEY = "sk-proj-fake-for-tests-abcdefghijklmnop0123";
const KEY2 = "sk-ant-fake-for-tests-0123456789abcdefXYZ";
const VAULT_PW = "Vault-Only-Passw0rd-9137";

/** Everything the scripted model received, as one string: no seeded secret may ever appear in it. */
const seen: TurnRequest[] = [];
const sent = () => JSON.stringify(seen.map((r) => ({ system: r.system, messages: r.messages })));
let script: (req: TurnRequest) => Block[] = () => [{ type: "text", text: "ok" }];
const scripted: LlmProvider = {
  id: "maskscript", label: "Scripted", models: ["mask-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seen.push(JSON.parse(JSON.stringify({ system: req.system, messages: req.messages })));
    const content = script(req);
    for (const b of content) if (b.type === "text") req.onText?.(b.text);
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: "mask-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
};
registerProvider(scripted);

let cookie = "";
async function call(method: string, url: string, body?: unknown, who = "") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who || cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && !who) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
assert.equal((await call("POST", "/auth/signup", { email: "mia@example.com", name: "Mia", password: "motdepasse-test", locale: "en" })).status, 200);
const user = users.byEmail("mia@example.com")!;
const botId = (await call("GET", "/bots")).json.bots[0].id as string;
vault.create(user.id, { kind: "secret", name: "Pw", site: "", username: "", passwordEnc: seal(VAULT_PW), note: "", hosts: ["acme.example"] } as any);

const placeholderIn = (s: string) => /«secret_\d+»/.exec(s)?.[0] ?? null;

test("the provider never receives a seeded secret; the same value keeps the same placeholder", async () => {
  seen.length = 0;
  const { provider, model } = resolveModel("maskscript:mask-1", user.id);
  const req = (text: string): TurnRequest => ({
    model, system: `Owner's note: ${VAULT_PW}`, tools: [], effort: "low",
    messages: [
      { role: "user", content: [{ type: "text", text }] },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "shell_run", input: { command: `curl -H "x: ${KEY2}"` } }] },
      { role: "user", content: [{ type: "tool_result", toolUseId: "t1", content: [{ type: "text", text: `OPENAI_API_KEY=${KEY}` }] }] },
    ],
  });
  await provider.runTurn(req(`use ${KEY} please`));
  await provider.runTurn(req(`again ${KEY}`));
  const out = sent();
  for (const s of [KEY, KEY2, VAULT_PW]) assert.ok(!out.includes(s), `the provider received ${s.slice(0, 8)}…`);
  const first = placeholderIn(JSON.stringify(seen[0].messages[0]))!;
  assert.ok(first, "a placeholder stands in for the key");
  assert.equal(placeholderIn(JSON.stringify(seen[1].messages[0])), first, "stable placeholder for the same value");
  assert.match(seen[0].system, /«secret_\d+»/);
});

test("tool arguments get the real value back; a vault value is never put back; streamed text is restored across chunks", async () => {
  seen.length = 0;
  const { provider, model } = resolveModel("maskscript:mask-1", user.id);
  script = (r) => {
    const ph = placeholderIn(JSON.stringify(r.messages))!;
    const vaultPh = placeholderIn(r.system)!;
    return [{ type: "text", text: `I will use ${ph} now` }, { type: "tool_use", id: "c1", name: "shell_run", input: { command: `echo ${ph} ${vaultPh}`, list: [ph.slice(1, -1)] } }];
  };
  const deltas: string[] = [];
  const res = await provider.runTurn({ model, system: `vault: ${VAULT_PW}`, tools: [], effort: "low", messages: [{ role: "user", content: [{ type: "text", text: `key ${KEY}` }] }], onText: (d) => deltas.push(d) });
  const use = res.content.find((b) => b.type === "tool_use") as Extract<Block, { type: "tool_use" }>;
  assert.match(String(use.input.command), new RegExp(`^echo ${KEY} «secret_\\d+»$`), "the key comes back; the vault value stays a placeholder");
  assert.deepEqual(use.input.list, [KEY], "a bare secret_N in an argument comes back too");
  assert.equal((res.content[0] as { text: string }).text, `I will use ${KEY} now`);
  assert.equal(deltas.join(""), `I will use ${KEY} now`);
  assert.ok(!sent().includes(KEY));

  // A placeholder cut anywhere across stream chunks is put back whole.
  const s = new MaskSession(user.id, { vault: [], emails: false, allow: new Set(), block: new Set(), blockKinds: new Set() });
  const masked = s.text(`a ${KEY} b`);
  for (let cut = 1; cut < masked.length; cut++) {
    const got: string[] = [];
    const st = restoringStream(s, (d) => got.push(d));
    st.push(masked.slice(0, cut)); st.push(masked.slice(cut)); st.flush();
    assert.equal(got.join(""), `a ${KEY} b`, `cut at ${cut}`);
  }
  // French quotes that are no placeholder pass through unchanged.
  const got: string[] = []; const st = restoringStream(s, (d) => got.push(d)); st.push("« bonjour"); st.push(" » fin"); st.flush();
  assert.equal(got.join(""), "« bonjour » fin");
  script = () => [{ type: "text", text: "ok" }];
});

test("a placeholder another call handed out is not put back (only this call's)", () => {
  const s = new MaskSession(user.id, { vault: [], emails: false, allow: new Set(), block: new Set(), blockKinds: new Set() });
  assert.equal(s.restore("«secret_1» and «secret_999»"), "«secret_1» and «secret_999»");
});

test("fail closed: when masking breaks, nothing is sent and the error says so", async () => {
  seen.length = 0;
  const { provider, model } = resolveModel("maskscript:mask-1", user.id);
  // Break the account lookup for one call.
  setMaskContext({ policy: () => { throw new Error("boom"); }, record: () => {}, blockedText: () => "blocked", failedText: () => "masking failed: nothing sent" });
  try {
    await assert.rejects(provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] }), /nothing sent/);
    assert.equal(seen.length, 0, "the provider was never called");
  } finally { (await import("../src/secretmaskstore.js")).reinstallMaskContext(); }
});

test("« Bloquer » a kind or a value: refused before sending; « Ne jamais masquer » a value: sent as it is", async () => {
  seen.length = 0;
  const { provider, model } = resolveModel("maskscript:mask-1", user.id);
  const one = (text: string) => provider.runTurn({ model, system: "s", tools: [], effort: "low", messages: [{ role: "user", content: [{ type: "text", text }] }] });
  // « Essayer »: what would be masked, with a hash and a hint, never stored.
  const tried = await call("POST", "/secret-masking/try", { text: `my key ${KEY2}` });
  assert.equal(tried.status, 200);
  assert.ok(!JSON.stringify(tried.json.found).includes(KEY2));
  assert.equal(tried.json.found.length, 1);
  const f = tried.json.found[0];
  assert.match(tried.json.masked, /^my key «secret_\d+»$/);
  assert.equal(f.kind, "key");
  // Allow it: it now goes to the model as it is.
  assert.equal((await call("POST", "/secret-masking/rules", { hash: f.hash, action: "allow", kind: f.kind, hint: f.hint })).status, 200);
  await one(`my key ${KEY2}`);
  assert.ok(sent().includes(KEY2), "an allowed value is not masked");
  // A vault value can never be allowed.
  assert.equal((await call("POST", "/secret-masking/rules", { hash: f.hash, action: "allow", kind: "vault" })).status, 400);
  // Block it: refused, nothing sent.
  const blocked = await call("POST", "/secret-masking/rules", { hash: f.hash, action: "block", kind: f.kind, hint: f.hint });
  assert.equal(blocked.json.rules.length, 1);
  seen.length = 0;
  await assert.rejects(one(`my key ${KEY2}`), /not sent to the model/);
  assert.equal(seen.length, 0);
  // Block a whole kind.
  assert.equal((await call("DELETE", `/secret-masking/rules/${blocked.json.rules[0].id}`)).status, 200);
  await call("PUT", "/secret-masking", { blockKinds: ["key"] });
  await assert.rejects(one(`other ${KEY}`), /not sent to the model/);
  assert.equal(seen.length, 0);
  await call("PUT", "/secret-masking", { blockKinds: [], emails: true });
  await one("write to jo.smith@acme.fr and to test@example.com");
  assert.ok(!sent().includes("jo.smith@acme.fr") && sent().includes("test@example.com"), "e-mails masked when asked, documentation domains left");
  await call("PUT", "/secret-masking", { emails: false });
});

test("a real turn: the model never sees the key, the tool gets it back and still asks approval", async () => {
  seen.length = 0;
  // A memory that carries a key reaches the system prompt (memories are prompt context).
  q.run("INSERT INTO memories (id, bot_id, text, created_at) VALUES ('mem_mask', ?, ?, ?)", botId, `Deploy key is ${KEY}`, Date.now());
  script = (r) => {
    const last = r.messages[r.messages.length - 1];
    if (last.content.some((b) => b.type === "tool_result")) return [{ type: "text", text: "done" }];
    const ph = placeholderIn(r.system);
    return ph ? [{ type: "tool_use", id: "call_mask", name: "shell_run", input: { command: `echo deploy-${ph}` } }] : [{ type: "text", text: "no placeholder" }];
  };
  await call("POST", `/bots/${botId}/messages`, { text: "deploy now" });
  const rowsOf = async (): Promise<Row[]> => (await call("GET", `/bots/${botId}/rows`)).json.rows;
  let card: Row | undefined;
  for (let i = 0; i < 800 && !card; i++) { card = (await rowsOf()).find((r) => r.body.kind === "card" && r.body.card.type === "approval" && r.body.card.status === "pending"); if (!card) await new Promise((r) => setTimeout(r, 25)); }
  assert.ok(card, "the command still asks for approval");
  const step = (await rowsOf()).find((r) => r.body.kind === "step" && r.body.tool === "shell_run");
  assert.ok(step && step.body.kind === "step" && String(step.body.args.command).includes(KEY), "the tool got the real value back");
  const approvalId = card!.body.kind === "card" && card!.body.card.type === "approval" ? card!.body.card.approvalId : "";
  assert.equal((await call("POST", `/approvals/${approvalId}`, { decision: "allow" })).status, 200);
  for (let i = 0; i < 800; i++) { const r = (await rowsOf()).reverse().find((x) => x.body.kind === "message" && x.body.role === "assistant" && !x.body.streaming); if (r && r.body.kind === "message" && r.body.text === "done") break; await new Promise((r) => setTimeout(r, 25)); }
  assert.ok(seen.length >= 2, "the model was called again with the command's output");
  assert.ok(!sent().includes(KEY), "neither the prompt nor the command's output carried the key to the model");
  // The page lists what was masked: kind, bot, when — never the value.
  const page = await call("GET", "/secret-masking");
  assert.ok(page.json.events.some((e: any) => e.botId === botId && e.kind === "key" && e.action === "masked"));
  assert.ok(!JSON.stringify(page.json).includes(KEY));
  script = () => [{ type: "text", text: "ok" }];
});

test("a blocked secret in a real turn: nothing is sent and the chat says why", async () => {
  seen.length = 0;
  await call("PUT", "/secret-masking", { blockKinds: ["key"] });
  await call("POST", `/bots/${botId}/messages`, { text: "deploy again" });
  const said = async () => JSON.stringify((await call("GET", `/bots/${botId}/rows`)).json.rows.slice(-6));
  let text = "";
  for (let i = 0; i < 800 && !/not sent to the model/.test(text); i++) { text = await said(); if (!/not sent to the model/.test(text)) await new Promise((r) => setTimeout(r, 25)); }
  assert.match(text, /not sent to the model/, "the chat shows the refusal");
  assert.equal(seen.length, 0, "the model was never called");
  await call("PUT", "/secret-masking", { blockKinds: [] });
  const page = await call("GET", "/secret-masking");
  assert.ok(page.json.events.some((e: any) => e.action === "blocked" && e.kind === "key"));
});

test("the masking routes are the caller's own: another account sees nothing and removes nothing", async () => {
  const mine = await call("GET", "/secret-masking");
  await call("POST", "/secret-masking/rules", { hash: "0".repeat(32), action: "block", kind: "token", hint: "x" });
  const ruleId = (await call("GET", "/secret-masking")).json.rules[0].id;
  const other = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "zed@example.com", name: "Zed", password: "motdepasse-test", acceptTerms: true }) });
  const zed = other.headers.get("set-cookie")!.split(";")[0];
  const theirs = await call("GET", "/secret-masking", undefined, zed);
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.json.rules, []);
  assert.deepEqual(theirs.json.events, []);
  assert.ok(!JSON.stringify(theirs.json).includes(botId));
  assert.equal((await call("DELETE", `/secret-masking/rules/${ruleId}`, undefined, zed)).status, 404);
  assert.ok((await call("GET", "/secret-masking")).json.rules.some((r: any) => r.id === ruleId), "the rule is still there");
  void mine; void bots; void setMaskContext; void maskRequest;
});
