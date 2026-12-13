import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Integration of the Workflow Studio « Brouillon social » node (social.draft, workflow-live.ts) with the Social Studio's
// real API (social-service.ts `createSocialDraft`): the « Post quotidien » template, run by hand, approved, writes a
// Social Studio post created by « workflow:<id> », on the owner's connected accounts of the chosen networks, never
// scheduled nor published; the other owner sees nothing of it.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfsocial-"));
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
const { social } = await import("../src/social-service.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

registerProvider({
  id: "anon", label: "Anon", models: ["anon-1"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> {
    return { content: [{ type: "text", text: "Nouveau drop ce soir, rendez-vous à 19 h !" }], stopReason: "end", model: "anon-1", usage: { inputTokens: 10, outputTokens: 20, cachedTokens: 0 } };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = { alice: "", bob: "" };
const ids: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0]!;
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const botOf = (who: string) => (q.get<{ id: string }>("SELECT id FROM bots WHERE user_id = ? AND kind = 'agent' ORDER BY created_at LIMIT 1", ids[who]!))!.id;

test("setup: two accounts, each with a companion; alice has a connected Instagram account", async () => {
  for (const who of ["alice", "bob"]) {
    const r = await call(who, "POST", "/auth/signup", { email: `${who}@example.com`, name: who, password: "password123", acceptTerms: true });
    assert.equal(r.status, 200, r.text);
    ids[who] = r.json.user.id;
    if (!q.get("SELECT 1 FROM bots WHERE user_id = ? AND kind = 'agent'", ids[who]!)) assert.ok((await call(who, "POST", "/bots", { name: `${who}-bot`, model: "anon:anon-1" })).status < 300);
  }
  ids.igAccount = social.accounts.upsert(ids.alice!, "instagram", { externalId: "ig_1", handle: "@alice", displayName: "Alice", creds: { token: "T" } }).id;
});

test("the social.draft node creates a real Social Studio draft by « workflow:<id> », never published", async () => {
  const made = await call("alice", "POST", "/workflow-drafts/from-template", { templateId: "daily-post", botId: botOf("alice") });
  assert.equal(made.status, 201, made.text);
  const wfId = made.json.item.draft.id as string;
  const run = await call("alice", "POST", `/workflow-drafts/${wfId}/run`, { payload: {} });
  assert.equal(run.status, 201, run.text);
  await workflowEngine.drain();
  const aps = (await call("alice", "GET", "/workflow-approvals")).json.approvals;
  assert.equal(aps.length, 1, "the post waits for the owner's approval before the draft");
  assert.equal((await call("alice", "GET", "/social/posts")).json.posts.length, 0, "no draft before the approval");
  assert.equal((await call("alice", "POST", `/workflow-approvals/${aps[0].id}`, { approve: true, payloadHash: aps[0].payloadHash })).status, 200);
  await workflowEngine.drain();
  const r = (await call("alice", "GET", `/workflow-runs/${run.json.run.id}`)).json.run;
  assert.equal(r.status, "completed", JSON.stringify(r.error));

  const posts = (await call("alice", "GET", "/social/posts")).json.posts;
  assert.equal(posts.length, 1);
  const post = posts[0];
  assert.equal(post.createdBy, `workflow:${wfId}`);
  assert.equal(post.title, "Post du jour");
  assert.match(post.text, /Nouveau drop ce soir/);
  assert.equal(post.scheduledAt, null, "never scheduled from a workflow");
  assert.deepEqual(post.deliveries.map((d: any) => [d.accountId, d.status]), [[ids.igAccount, "draft"]], "on the connected Instagram account, as a draft");
  const step = r.steps.find((s: any) => s.nodeId === "social");
  assert.equal(step.output.draftId, post.id);
  assert.equal(step.output.published, false);
  assert.deepEqual(step.output.missingNetworks, ["linkedin"], "LinkedIn is not connected: said, not faked");
  assert.match(JSON.stringify(r.report), new RegExp(post.id), "the report names the draft");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM social_drafts")!.n, 0, "not the old SM01 draft store");
});

test("bob sees nothing of alice's workflow draft", async () => {
  assert.equal((await call("bob", "GET", "/social/posts")).json.posts.length, 0);
});
