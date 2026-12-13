import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// WF02 Workflow Studio — the HTTP routes with the real runtime (workflow-run-routes.ts, workflow-draft-routes.ts):
// templates, a manual run through an agent (stand-in model) and a bound approval to « completed », an edit revoking a
// pending approval, activation (draft ≠ active) and the public webhook with its idempotency key, the AI composer,
// the overview, the agent tools, and two owners who never see each other's workflows, runs or approvals.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfroutes-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "anon:anon-1";
delete process.env.HOSTED_MODE;
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { workflowEngine } = await import("../src/workflow-runtime.js");
const { workflowTools } = await import("../src/workflow-agent-tools.js");
const { bots, users } = await import("../src/store.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

let prompts: string[] = [];
registerProvider({
  id: "anon", label: "Anon", models: ["anon-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const text = req.messages.map((m) => (Array.isArray(m.content) ? m.content.map((b) => ("text" in b ? b.text : "")).join("") : String(m.content))).join("");
    prompts.push(text);
    return { content: [{ type: "text", text: `Proposition : ${text.slice(0, 30)}` }], stopReason: "end", model: "anon-1", usage: { inputTokens: 10, outputTokens: 20, cachedTokens: 0 } };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = { alice: "", bob: "", none: "" };
const ids: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie: jars[who] ?? "", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0]!;
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const botOf = (who: string) => (q.get<{ id: string }>("SELECT id FROM bots WHERE user_id = ? AND kind = 'agent' ORDER BY created_at LIMIT 1", ids[who]!))!.id;

test("setup: two accounts, each with a companion", async () => {
  for (const who of ["alice", "bob"]) {
    const r = await call(who, "POST", "/auth/signup", { email: `${who}@example.com`, name: who, password: "password123", acceptTerms: true });
    assert.equal(r.status, 200, r.text);
    ids[who] = r.json.user.id;
    if (!q.get("SELECT 1 FROM bots WHERE user_id = ? AND kind = 'agent'", ids[who]!)) {
      const b = await call(who, "POST", "/bots", { name: `${who}-bot`, model: "anon:anon-1" });
      assert.ok(b.status < 300, b.text);
    }
  }
});

let wfId = "", runId = "";
test("template → manual run → agent → bound approval → completed", async () => {
  const made = await call("alice", "POST", "/workflow-drafts/from-template", { templateId: "manual-check", botId: botOf("alice") });
  assert.equal(made.status, 201, made.text);
  wfId = made.json.item.draft.id;
  assert.equal(made.json.item.draft.status, "draft");
  assert.equal((await call("alice", "GET", `/workflow-drafts/${wfId}/activation`)).json.activation, null, "a new draft is not active");
  const run = await call("alice", "POST", `/workflow-drafts/${wfId}/run`, { payload: { request: "ranger le dossier clients" } });
  assert.equal(run.status, 201, run.text);
  runId = run.json.run.id;
  await workflowEngine.drain();
  let r = await call("alice", "GET", `/workflow-runs/${runId}`);
  assert.equal(r.json.run.status, "waiting_approval", JSON.stringify(r.json.run.error));
  assert.ok(prompts.some((p) => p.includes("ranger le dossier clients")), "the agent got the templated request");
  const aps = (await call("alice", "GET", "/workflow-approvals")).json.approvals;
  assert.equal(aps.length, 1);
  assert.equal((await call("bob", "POST", `/workflow-approvals/${aps[0].id}`, { approve: true, payloadHash: aps[0].payloadHash })).status, 404, "bob cannot approve alice's step");
  assert.equal((await call("alice", "POST", `/workflow-approvals/${aps[0].id}`, { approve: true, payloadHash: "x" })).status, 409);
  assert.equal((await call("alice", "POST", `/workflow-approvals/${aps[0].id}`, { approve: true, payloadHash: aps[0].payloadHash })).status, 200);
  await workflowEngine.drain();
  r = await call("alice", "GET", `/workflow-runs/${runId}`);
  assert.equal(r.json.run.status, "completed");
  assert.equal(r.json.run.steps.length, 4);
  assert.ok(r.json.run.steps.every((s: any) => s.status === "completed"));
  assert.match(JSON.stringify(r.json.run.report), /Proposition validée/);
});

test("two owners: bob sees none of alice's drafts, runs, approvals or stats", async () => {
  assert.equal((await call("bob", "GET", `/workflow-runs/${runId}`)).status, 404);
  assert.equal((await call("bob", "GET", "/workflow-runs")).json.runs.length, 0);
  assert.equal((await call("bob", "GET", "/workflow-drafts")).json.drafts.length, 0);
  assert.equal((await call("bob", "POST", `/workflow-drafts/${wfId}/run`, {})).status, 404);
  assert.equal((await call("bob", "POST", `/workflow-runs/${runId}/cancel`)).status, 404);
  assert.equal((await call("bob", "POST", `/workflow-drafts/${wfId}/activate`)).status, 404);
  const o = (await call("bob", "GET", "/workflow-studio/overview")).json;
  assert.deepEqual([o.stats.active, o.stats.runsToday, o.stats.pendingApprovals], [0, 0, 0]);
  assert.equal((await call("none", "GET", "/workflow-studio/overview")).status, 401);
});

test("an edit revokes the pending approval and cancels the waiting run", async () => {
  const run = (await call("alice", "POST", `/workflow-drafts/${wfId}/run`, { payload: { request: "x" } })).json.run;
  await workflowEngine.drain();
  assert.equal((await call("alice", "GET", `/workflow-runs/${run.id}`)).json.run.status, "waiting_approval");
  const cur = (await call("alice", "GET", `/workflow-drafts/${wfId}`)).json.item;
  cur.draft.nodes[0].label = "Lancer à la main";
  const saved = await call("alice", "PUT", `/workflow-drafts/${wfId}`, { draft: cur.draft, expectedRevision: cur.revision });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.revoked, 1);
  const after = (await call("alice", "GET", `/workflow-runs/${run.id}`)).json.run;
  assert.equal(after.status, "cancelled");
  assert.equal(after.approvals[0].status, "revoked");
});

test("activation is explicit; the webhook starts one run per delivery id; deactivation closes it", async () => {
  const made = (await call("alice", "POST", "/workflow-drafts/from-template", { templateId: "webhook-reply", botId: botOf("alice") })).json.item;
  const act = await call("alice", "POST", `/workflow-drafts/${made.draft.id}/activate`);
  assert.equal(act.status, 200, act.text);
  const hook = act.json.activation.webhookPath as string;
  assert.match(hook, /^\/api\/workflow-hooks\/wh_/);
  const path = hook.replace(/^\/api/, "");
  const first = await call("none", "POST", path, { message: "Bonjour" }, { "idempotency-key": "delivery-1" });
  assert.equal(first.status, 202, first.text);
  const again = await call("none", "POST", path, { message: "Bonjour" }, { "idempotency-key": "delivery-1" });
  assert.equal(again.json.runId, first.json.runId);
  assert.equal(again.json.duplicate, true);
  assert.equal((await call("none", "POST", "/workflow-hooks/wh_unknownunknownunknown1", {})).status, 404);
  const o = (await call("alice", "GET", "/workflow-studio/overview")).json;
  assert.equal(o.stats.active, 1);
  assert.equal((await call("alice", "DELETE", `/workflow-drafts/${made.draft.id}/activate`)).json.deactivated, true);
  assert.equal((await call("none", "POST", path, { message: "x" })).status, 404, "an inactive workflow's hook answers nothing");
});

test("activation refuses an incomplete draft", async () => {
  const made = (await call("alice", "POST", "/workflow-drafts/from-template", { templateId: "daily-post" })).json.item;
  const r = await call("alice", "POST", `/workflow-drafts/${made.draft.id}/activate`);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /botId required/);
});

test("the composer makes a DRAFT (never active) from a request; the agent tools list, draft and run", async () => {
  const r = await call("alice", "POST", "/workflow-compose", { request: "Publier un post Instagram chaque matin", botId: botOf("alice") });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.item.draft.status, "draft");
  assert.equal(r.json.source, "template", "the stand-in model does not answer JSON: the closest template is used and said");
  assert.equal(r.json.templateId, "daily-post");
  assert.equal((await call("alice", "GET", `/workflow-drafts/${r.json.item.draft.id}/activation`)).json.activation, null);
  const bot = bots.byId(botOf("alice"))!;
  const user = users.byId(ids.alice!)!;
  const ctx = { bot, user, depth: 0, signal: new AbortController().signal } as any;
  const tool = (name: string) => workflowTools.find((t) => t.spec.name === name)!;
  const listed = await tool("workflow_list").run({}, ctx);
  assert.match(String(listed.content), new RegExp(wfId));
  const drafted = await tool("workflow_create_draft").run({ request: "Trier mes e-mails reçus" }, ctx);
  assert.match(String(drafted.content), /NOT active/);
  assert.ok(tool("workflow_run").gate!({ workflowId: wfId }, { botId: bot.id, tainted: false })?.strict, "running asks the owner every time");
  const ran = await tool("workflow_run").run({ workflowId: wfId }, ctx);
  assert.match(String(ran.content), /started/);
  const bobCtx = { ...ctx, user: users.byId(ids.bob!)! };
  assert.equal((await tool("workflow_list").run({}, bobCtx)).isError, true, "another account's turn cannot use alice's companion");
});
