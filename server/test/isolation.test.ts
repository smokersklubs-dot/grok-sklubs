import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// SK-P0-03: isolation between accounts, route by route. Account A (the server's owner) owns everything below; B is a
// stranger; V is a viewer of A's workspace, to which A shared ONE bot (bot1), not the other (bot2).
// Every route of the Hono apps (api.routes and site.routes) is discovered at run time: a route added later is tested
// too, and one with a parameter this file does not know fails the suite until it is added to `resolve` below.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-iso-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
// Public servers verify e-mail addresses (publicsignup.ts); this file signs accounts up without an SMTP server.
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "isoscript:iso-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];
// The Composio fixture is a local evidence row, never a live provider session.
for (const k of Object.keys(process.env)) if (k.startsWith("OLLOBU_COMPOSIO_")) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api, site } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
// These tests meter a free plan that uses the operator's keys with a 2 € budget (migration 4's default); migration 19
// turns the seeded "Gratuit" plan into "own key only" (0 €), so the budget is put back for them.
q.run("UPDATE plans SET ai_budget_eur = 2 WHERE id = 'free'");
const { seal, SESSION_COOKIE } = await import("../src/auth.js");
const { workspaceOf } = await import("../src/computer.js");
const { emit } = await import("../src/bus.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

registerProvider({
  id: "isoscript", label: "Iso", models: ["iso-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    req.onText?.("ALPHASECRET reply");
    return { content: [{ type: "text", text: "ALPHASECRET reply" }], stopReason: "end", model: "iso-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const MARK = /alphasecret/i;
type Who = "a" | "b" | "v";
const jars: Record<Who, string> = { a: "", b: "", v: "" };
async function call(app: typeof api | typeof site, who: Who | null, method: string, url: string, body?: unknown, signal?: AbortSignal) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test" };
  if (who) {
    headers.cookie = jars[who];
    // Test the resource lookup, not just rejection of a missing expected-account header.
    if (url.startsWith("/connectors/composio/")) headers["x-sklubot-account"] = { a: userA, b: userB, v: userV }[who];
  }
  const res = await app.request(url, { method, headers, body: body === undefined || method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body), signal });
  const set = res.headers.get("set-cookie");
  // Only the session cookie is kept (a sign-in with Google, for one, sets a cookie of its own).
  if (set && who && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = method === "HEAD" ? "" : await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}
const A = (m: string, u: string, b?: unknown) => call(api, "a", m, u, b);

// ── A's resources ────────────────────────────────────────────────────────────────────────────────────────────────
const ids: Record<string, string> = {};
let userA = "", userB = "", userV = "";
const t = Date.now();

test("setup: A owns one of everything, V is a viewer of A's workspace with bot1 shared, B is a stranger", async () => {
  userA = (await call(api, "a", "POST", "/auth/signup", { email: "alice.alphasecret@example.com", name: "Alice ALPHASECRET", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  userB = (await call(api, "b", "POST", "/auth/signup", { email: "bob@example.com", name: "Bob", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  userV = (await call(api, "v", "POST", "/auth/signup", { email: "vera@example.com", name: "Vera", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  ids.bot1 = (await A("POST", "/bots", { name: "ALPHASECRET One" })).json.bot.id;
  ids.bot2 = (await A("POST", "/bots", { name: "ALPHASECRET Two" })).json.bot.id;
  ids.room = (await A("POST", "/rooms", { name: "ALPHASECRET Room", members: [ids.bot1, ids.bot2] })).json?.bot?.id ?? "";
  if (!ids.room) { ids.room = "a_room"; q.run("INSERT INTO bots (id, user_id, kind, name, shape, color, members, created_at, updated_at) VALUES (?, ?, 'room', 'ALPHASECRET Room', 'pebble', 'indigo', ?, ?, ?)", ids.room, userA, JSON.stringify([ids.bot1, ids.bot2]), t, t); }
  // A chat with real rows on both bots (a message and the model's reply).
  for (const b of [ids.bot1, ids.bot2]) {
    await A("POST", `/bots/${b}/messages`, { text: "ALPHASECRET hello" });
    for (let i = 0; i < 400 && !(await A("GET", `/bots/${b}/rows`)).json.rows.some((r: any) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming); i++) await new Promise((r) => setTimeout(r, 25));
  }
  // A library file on each bot.
  for (const b of [ids.bot1, ids.bot2]) { const ws = workspaceOf(b); mkdirSync(ws, { recursive: true }); writeFileSync(path.join(ws, "ALPHA.txt"), "ALPHASECRET file"); }
  const ins = (sql: string, ...p: (string | number | null)[]) => q.run(sql, ...p);
  for (const b of ["bot1", "bot2"]) {
    const bot = ids[b];
    const upload = await A("POST", `/bots/${bot}/uploads/start`, { name: "ALPHASECRET.mp4", size: 4096 });
    assert.equal(upload.status, 200, upload.text);
    ids[`upload_${b}`] = upload.json.id;
    // Real private archives and still-live previews: a missing resource must not hide an ownership failure.
    const preview = await A("POST", `/bots/${bot}/portable-import/preview`, { files: [{ name: "ALPHASECRET.json", text: JSON.stringify({
      format: "sklubot-portable-notes", version: 1, notes: [{ id: `a_note_${b}`, title: "ALPHASECRET archive", role: "user", text: "ALPHASECRET portable archive" }],
    }) }] });
    assert.equal(preview.status, 200, preview.text);
    assert.equal(preview.json.records.length, 1);
    ids[`preview_${b}`] = preview.json.previewId;
    ids[`record_${b}`] = preview.json.records[0].id;
    const imported = await A("POST", `/bots/${bot}/portable-import/commit`, { previewId: ids[`preview_${b}`], selected: [ids[`record_${b}`]] });
    assert.equal(imported.status, 200, imported.text);
    assert.equal(imported.json.imported, 1);
    ids[`archive_${b}`] = imported.json.ids[0];
    ins("INSERT INTO memories (id, bot_id, text, created_at) VALUES (?, ?, 'ALPHASECRET memory', ?)", ids[`mem_${b}`] = `a_mem_${b}`, bot, t);
    ins("INSERT INTO skills (id, bot_id, name, body, created_at, updated_at) VALUES (?, ?, 'alphasecret-skill', 'ALPHASECRET body', ?, ?)", ids[`skill_${b}`] = `a_skill_${b}`, bot, t, t);
    ids[`queue_${b}`] = String(ins("INSERT INTO bot_queue (bot_id,trigger,status,created_at) VALUES (?,?,'review',?)",bot,JSON.stringify({kind:"user",text:"ALPHASECRET waiting"}),t).lastInsertRowid);
    ins("INSERT INTO tasks (id, bot_id, title, created_at, updated_at) VALUES (?, ?, 'ALPHASECRET task', ?, ?)", `a_task_${b}`, bot, t, t);
    ins("INSERT INTO routines (id, bot_id, name, prompt, trigger, hook_token, created_at) VALUES (?, ?, 'ALPHASECRET routine', 'ALPHASECRET prompt', 'webhook', ?, ?)", ids[`routine_${b}`] = `a_routine_${b}`, bot, `hooktoken_${b}`, t);
    ins("INSERT INTO routine_runs (id, routine_id, at, note) VALUES (?, ?, ?, 'ALPHASECRET run')", `a_run_${b}`, `a_routine_${b}`, t);
    ins("INSERT INTO approvals (id, bot_id, user_id, seq, generation, tool, created_at) VALUES (?, ?, ?, 1, 1, 'send_email', ?)", ids[`approval_${b}`] = `a_appr_${b}`, bot, userA, t);
    ins("INSERT INTO bot_goals (id, bot_id, user_id, generation, objective, status, max_rounds, created_at, updated_at) VALUES (?, ?, ?, 1, 'ALPHASECRET goal', 'active', 5, ?, ?)", ids[`goal_${b}`] = `a_goal_${b}`, bot, userA, t, t);
    ins("INSERT INTO bot_jobs (id, bot_id, user_id, command, started_at) VALUES (?, ?, ?, 'echo ALPHASECRET', ?)", ids[`job_${b}`] = `a_job_${b}`, bot, userA, t);
    ins("INSERT INTO pages (token, bot_id, user_id, title, path, created_at) VALUES (?, ?, ?, 'ALPHASECRET page', 'ALPHA.txt', ?)", ids[`page_${b}`] = `a_page_${b}`, bot, userA, t);
    ins("INSERT INTO public_links (id, user_id, bot_id, path, mime, size, token_hash, expires_at, created_at) VALUES (?, ?, ?, 'ALPHA.txt', 'text/plain', 16, ?, ?, ?)", ids[`link_${b}`] = `a_link_${b}`, userA, bot, `hash_${b}`, t + 3_600_000, t);
    ins("INSERT INTO executions (id, bot_id, user_id, tool, label, action_hash, status, started_at) VALUES (?, ?, ?, 'send_email', 'ALPHASECRET action', 'h', 'uncertain', ?)", ids[`exec_${b}`] = `a_exec_${b}`, bot, userA, t);
    ins("INSERT INTO bot_failures (id, user_id, bot_id, class, detail, status, first_at, last_at) VALUES (?, ?, ?, 'tool_error', 'ALPHASECRET failure', 'waiting', ?, ?)", ids[`failure_${b}`] = `a_fail_${b}`, userA, bot, t, t);
    ins("INSERT INTO spend_checkpoints (id, worker_id, card_bot_id, scope_key, generation, spent_usd, threshold_usd, created_at) VALUES (?, ?, ?, 'chat:0', 1, 6, 5, ?)", ids[`spend_${b}`] = `a_spend_${b}`, bot, bot, t);
    ins("INSERT INTO bg_tasks (id, bot_id, title, goal, generation, created_at, updated_at) VALUES (?, ?, 'ALPHASECRET bg', 'ALPHASECRET', 1, ?, ?)", ids[`bg_${b}`] = `a_bg_${b}`, bot, t, t);
    ins("INSERT INTO nudges (id, bot_id, matter, title, body, created_at, updated_at) VALUES (?, ?, 'm', 'ALPHASECRET nudge', 'ALPHASECRET', ?, ?)", ids[`nudge_${b}`] = `a_nudge_${b}`, bot, t, t);
    ins("INSERT INTO inbound_mail (id, bot_id, from_addr, to_addr, subject, text, status, received_at) VALUES (?, ?, 'x@example.com', 'y@example.com', 'ALPHASECRET mail', 'ALPHASECRET', 'held', ?)", ids[`mail_${b}`] = `a_mail_${b}`, bot, t);
    ins("INSERT INTO local_tool_servers (id, user_id, bot_id, name, command, created_at) VALUES (?, ?, ?, 'alphasecret-tool', 'true', ?)", ids[`ltool_${b}`] = `a_ltool_${b}`, userA, bot, t);
  }
  q.run("UPDATE pages SET visibility = 'private' WHERE token = ?", ids.page_bot2);
  // Usage caps (usagecaps.ts): a cap of A's on bot1, and the card of a reached cap with work set aside on it.
  ins("INSERT INTO usage_caps (user_id, bot_id, period, unit, limit_value, updated_at) VALUES (?, ?, 'day', 'usd', 7, ?)", userA, ids.bot1, t);
  ins("INSERT INTO secret_mask_rules (id, user_id, hash, action, kind, hint, created_at) VALUES ('a_maskrule', ?, ?, 'block', 'key', 'ALPHASECRET', ?)", userA, "a".repeat(32), t);
  ins("INSERT INTO secret_mask_events (user_id, bot_id, kind, action, count, at) VALUES (?, ?, 'key', 'masked', 1, ?)", userA, ids.bot1, t);
  ins("INSERT INTO usage_cap_stops (id, user_id, card_bot_id, cap_key, period_key, generation, held, created_at) VALUES ('a_capstop', ?, ?, 'self:account:day:usd', '2026-01-01@7', 1, ?, ?)", userA, ids.bot1, JSON.stringify([{ botId: ids.bot1, trigger: { kind: "user", text: "ALPHASECRET held" } }]), t);
  // "Accès API": a key of A's on each bot (read, write, tasks), made through the owner's route.
  for (const b of ["bot1", "bot2"]) {
    const made = await A("POST", `/bots/${ids[b]}/api-keys`, { name: "ALPHASECRET key", scopes: ["read", "write", "tasks"] });
    assert.equal(made.status, 200, made.text);
    ids[`apikey_${b}`] = made.json.key.id;
    ids[`apisecret_${b}`] = made.json.secret;
  }
  // Missions et Créations (missionroutes.ts): A's mission on the shared bot1 (with a file link) and a creation with one version.
  ids.workMission = (await A("POST", "/missions", { title: "ALPHASECRET mission", goal: "ALPHASECRET goal", botId: ids.bot1 })).json.mission.id;
  const mlink = await A("POST", `/missions/${ids.workMission}/links`, { kind: "file", ref: "ALPHA.txt", label: "ALPHASECRET link" });
  assert.equal(mlink.status, 201, mlink.text);
  ids.missionLink = String(mlink.json.mission.links.find((l: any) => l.kind === "file").id);
  // Promesses prouvées (missionpromises.ts): one promise of A's mission.
  const mprom = await A("POST", `/missions/${ids.workMission}/promises`, { text: "ALPHASECRET promise" });
  assert.equal(mprom.status, 200, mprom.text);
  ids.missionPromise = String(mprom.json.mission.promises[0].id);
  // Chantier 7 (identityfiles.ts): a kept version of bot1's settings (restoring one is the owner's alone).
  assert.equal((await A("PATCH", `/bots/${ids.bot1}`, { instructions: "ALPHASECRET instructions" })).status, 200);
  ids.botRevision = (await A("GET", `/bots/${ids.bot1}/revisions`)).json.revisions[0].id;
  // Chantiers 2-3 (worklessons.ts): a lesson of A's work (only A may validate or reject it).
  const { recordLesson } = await import("../src/agent/worklessons.js");
  ids.workLesson = String(recordLesson({ id: "alpha-goal", botId: ids.bot1, userId: userA, status: "complete", objective: "ALPHASECRET goal", summary: "ALPHASECRET", evidence: "", reason: "" })!.id);
  ids.workCreation = (await A("POST", "/creations", { botId: ids.bot1, title: "ALPHASECRET creation", kind: "document" })).json.creation.id;
  const cver = await A("POST", `/creations/${ids.workCreation}/versions`, { baseVersionId: null, summary: "ALPHASECRET version", files: [{ path: "ALPHA.txt" }] });
  assert.equal(cver.status, 201, cver.text);
  ids.workVersion = cver.json.version.id;
  // "Surveillance" (sentinel/): an incident about A's bot1 — only the server's owner (A) may see or acknowledge it.
  ins("INSERT INTO sentinel_incidents (id, fingerprint, kind, severity, status, params, user_id, bot_id, count, peak, seen, first_at, last_at) VALUES ('a_incident', ?, 'tool_errors', 'critical', 'open', ?, ?, ?, 25, 25, 1, ?, ?)",
    `tool_errors:${ids.bot1}:alphasecret_tool`, JSON.stringify({ tool: "alphasecret_tool", failed: 25, total: 25 }), userA, ids.bot1, t, t);
  // « Chantier » (chantierroutes.ts): A's chantier under way, with a task, an open card and a lesson — the owner's alone.
  ins("INSERT INTO chantiers (id, user_id, title, brief, planner_bot_id, status, plan, created_at, updated_at, approved_at) VALUES ('a_chantier', ?, 'ALPHASECRET chantier', 'ALPHASECRET brief', ?, 'waiting_owner', ?, ?, ?, ?)",
    userA, ids.bot1, JSON.stringify({ observations: [], assumptions: [], unknowns: [], requirements: [], tasks: [{ key: "a-task", title: "ALPHASECRET task", role: "build", botId: ids.bot1, reviewerBotId: "", deliverable: "", contract: { input: "x", output: "y", checks: [], criteria: [], scope: ["z"] }, resources: [] }], edges: [], maxAttempts: 3 }), t, t, t);
  ins("INSERT INTO chantier_tasks (chantier_id, task_key, state, bot_id, thread) VALUES ('a_chantier', 'a-task', 'running', ?, 0)", ids.bot1);
  ins("INSERT INTO chantier_decisions (id, chantier_id, task_key, kind, question, options, created_at) VALUES ('a_decision', 'a_chantier', 'a-task', 'escalation', 'ALPHASECRET question', '[\"retry\",\"stop_branch\"]', ?)", t);
  ins("INSERT INTO chantier_lessons (id, user_id, rule, evidence, applies_to, created_at, updated_at) VALUES ('a_lesson', ?, 'ALPHASECRET rule', 'ALPHASECRET evidence', 'build', ?, ?)", userA, t, t);
  // « Annonces » (announcements.ts): one written by A (the owner) for A's account only — nobody else may read or close it.
  const ann = await A("POST", "/announcements-admin", { kind: "important", title: "ALPHASECRET notice", body: "ALPHASECRET body", audience: { type: "accounts", emails: ["alice.alphasecret@example.com"] } });
  assert.equal(ann.status, 200, ann.text);
  ids.ann = ann.json.id;
  ins("INSERT INTO vault (id, user_id, name, username, password_enc, created_at) VALUES ('a_vault', ?, 'ALPHASECRET vault', 'alice', ?, ?)", userA, seal("ALPHASECRET password"), t);
  ins("INSERT INTO connectors (id, user_id, name, url, token_enc, created_at) VALUES ('a_conn', ?, 'ALPHASECRET connector', 'https://mcp.example.com', ?, ?)", userA, seal("ALPHASECRET token"), t);
  ins("INSERT INTO bot_sections (id, user_id, name, created_at) VALUES ('a_section', ?, 'ALPHASECRET section', ?)", userA, t);
  ins("INSERT INTO chief_objectives (id,user_id,title,brief,priority,section_id,created_at,updated_at) VALUES ('a_chief_objective',?,'ALPHASECRET objective','ALPHASECRET brief',3,'a_section',?,?)",userA,t,t);
  ins("INSERT INTO rules (id, user_id, text, created_at) VALUES ('a_rule', ?, 'ALPHASECRET rule', ?)", userA, t);
  ins("INSERT INTO rule_changes (id, user_id, action, rule_id, text, created_at) VALUES ('a_rulechange', ?, 'add', 'a_rule', 'ALPHASECRET rule', ?)", userA, t);
  ins("INSERT INTO relay_devices (id, user_id, name, token_hash, rotated_at, created_at) VALUES ('a_relay', ?, 'ALPHASECRET laptop', 'h', ?, ?)", userA, t, t);
  ins("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth_enc, label, created_at) VALUES ('a_push', ?, 'https://push.example.com/alpha', 'k', 'a', 'ALPHASECRET phone', ?)", userA, t);
  ins("INSERT INTO native_clients (user_id, vendor, client_id, updated_at) VALUES (?, 'google', 'alphasecret-client', ?)", userA, t);
  ins("INSERT INTO native_accounts (id, user_id, app, label, created_at) VALUES ('a_native', ?, 'gmail', 'ALPHASECRET gmail', ?)", userA, t);
  ins("INSERT INTO api_connectors (id, user_id, name, base_url, host, secret, created_at) VALUES ('a_apiconn', ?, 'ALPHASECRET api', 'https://api.example.com', 'api.example.com', 'a_vault', ?)", userA, t);
  ins("INSERT INTO user_providers (id, user_id, name, base_url, key_enc, created_at, updated_at) VALUES ('up-alpha', ?, 'ALPHASECRET provider', 'https://llm.example.com', ?, ?, ?)", userA, seal("ALPHASECRET key"), t, t);
  // OpenRouter (openrouterroutes.ts): A's own, with its key; B's /openrouter, /openrouter/test and /connect-subscription see nothing of it.
  ins("INSERT INTO user_providers (id, user_id, name, base_url, key_enc, models, preset, created_at, updated_at) VALUES ('up-alphaor', ?, 'ALPHASECRET OpenRouter', 'https://openrouter.ai/api/v1', ?, '[]', 'openrouter', ?, ?)", userA, seal("ALPHASECRET orkey"), t, t);
  ins("INSERT INTO freellmapi_keys (user_id, provider, key_enc) VALUES (?, 'openrouter', ?)", userA, seal("ALPHASECRET FreeLLMAPI key"));
  ins("INSERT INTO shared_computers (id, user_id, name, created_at) VALUES ('a_shared', ?, 'ALPHASECRET shared', ?)", userA, t);
  ins("INSERT INTO policies (user_id, tool, mode) VALUES (?, 'web_fetch', 'ask')", userA);
  // « Autoriser pour cette conversation » (agent/conversationgrants.ts): A's active grant, in bot1's current conversation.
  ins("INSERT INTO conversation_grants (id, user_id, bot_id, generation, thread, tool, place, label, state, created_at, granted_at) VALUES ('a_convgrant', ?, ?, (SELECT generation FROM bots WHERE id = ?), 0, 'shell_run', 'shell_run', 'ALPHASECRET grant', 'active', ?, ?)", userA, ids.bot1, ids.bot1, t, t);
  // The instance's automatic backup (autobackup.ts), set by A, the owner: bucket keys sealed, owner-only routes.
  ins("INSERT INTO instance_backup (id, endpoint, region, bucket, access_key_enc, secret_key_enc, prefix, recipient, updated_at, updated_by) VALUES (1, 'https://s3.gra.io.cloud.ovh.net', 'gra', 'alphasecret-bucket', ?, ?, 'alphasecret/', 'age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj', ?, ?)", seal("ALPHASECRET-AK"), seal("ALPHASECRET-SK"), t, userA);
  // Universal Workflow routes must be tested with actual A-owned records, not arbitrary absent IDs.
  const wf={id:"a_workflow",ownerId:userA,version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"ALPHASECRET trigger"},{id:"agent",kind:"agent",label:"ALPHASECRET task",agentId:ids.bot1}],edges:[{id:"e1",source:"start",target:"agent"}]};
  const made=await A("POST","/workflow-drafts",wf);
  assert.equal(made.status,201,made.text);ids.workflow=made.json.item.draft.id;
  const proposal=await A("POST","/workflow-drafts/"+ids.workflow+"/chantier-proposal",{expectedRevision:1});
  assert.equal(proposal.status,201,proposal.text);
  const scope="/workflow-drafts/"+ids.workflow+"/tool-results";
  const policy=await A("PUT",scope+"/policy?revision=1",{enabled:true});
  assert.equal(policy.status,200,policy.text);
  const {workflowResults}=await import("../src/workflow-result-runtime.js");
  const receipt=workflowResults.begin("a_wfr",{ownerId:userA,chantierId:proposal.json.chantierId,goalId:ids.goal_bot1,botId:ids.bot1,taskKey:"wf-1",attempt:1,generation:1,thread:0},"a_call","fixture_read",null,Date.now());
  assert.ok(receipt);ids.receipt=receipt.id;
  assert.equal(workflowResults.finish(receipt,"done",{source:"mcp",trust:"external-untrusted",value:{message:"ALPHASECRET result"}},Date.now(),true),true);
  const ownResult=await A("GET",scope+"/"+ids.receipt+"?revision=1");
  assert.equal(ownResult.status,200,ownResult.text);assert.equal(ownResult.json.result.value.message,"ALPHASECRET result");
  // An approved HTTP metadata fixture, no network call.
  q.run("UPDATE api_connectors SET status='active',endpoints=? WHERE id='a_apiconn' AND user_id=?",JSON.stringify([{method:"GET",path:"/items",description:"Fixture"}]),userA);
  const caps=await A("GET","/workflow-capabilities?botId="+ids.bot1);
  assert.equal(caps.status,200,caps.text);
  const cap=caps.json.operations.find((x:any)=>x.adapter==="http"&&x.connectionId==="a_apiconn");
  assert.ok(cap?.id&&cap.schemaHash);ids.capability=cap.id;ids.capabilityHash=cap.schemaHash;
  const contract=await A("GET","/universal-capabilities/"+ids.capability+"/contract?botId="+ids.bot1);
  assert.equal(contract.status,200,contract.text);
  BODY["POST /universal-capabilities/:id/preflight"]={botId:ids.bot1,schemaHash:ids.capabilityHash,args:{}};
  BODY["PUT /workflow-drafts/:id"]={draft:wf,expectedRevision:1};
  BODY["POST /workflow-drafts/:id/chantier-proposal"]={expectedRevision:1};
  BODY["PUT /workflow-drafts/:id/tool-results/policy"]={enabled:false};
  // Workflow runner (workflow-run-routes.ts): a run of A's runnable workflow (local data only) and a saved key of A.
  const runnable=await A("POST","/workflow-drafts",{id:"a_runnable",ownerId:userA,version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"ALPHASECRET start",config:{input:{v:"ALPHASECRET"}}},{id:"report",kind:"report",label:"ALPHASECRET report"}],edges:[{id:"e1",source:"start",target:"report"}]});
  assert.equal(runnable.status,201,runnable.text);
  const ran=await A("POST","/workflow-drafts/a_runnable/run",{expectedRevision:1});
  assert.equal(ran.status,200,ran.text);assert.equal(ran.json.run.status,"ok");ids.workflowRun=ran.json.run.id;
  const key=await A("POST","/workflow-credentials",{name:"ALPHASECRET key",host:"api.alpha.example",secret:"ALPHASECRET-token"});
  assert.equal(key.status,201,key.text);ids.workflowKey=key.json.credential.id;
  // A held external write of A (nothing is sent): B must never see or answer it.
  const {writeApprovals}=await import("../src/workflow-write-approvals.js");
  ids.writeApproval=writeApprovals.hold(userA,{draftId:"a_runnable",revision:1,nodeId:"start",nodeLabel:"ALPHASECRET send",runId:ids.workflowRun,source:"schedule"},{op:{kind:"http",method:"POST",url:"https://api.alpha.example/ALPHASECRET",headers:{},body:{mode:"none"},credentialId:null,timeoutMs:15000,retries:0,retryDelayMs:1000,continueOnFail:false},url:"https://api.alpha.example/ALPHASECRET",bodyText:undefined}).id;
  BODY["POST /workflow-approvals/:id/decision"]={decision:"refuse"};
  // FIN03: real owner A fixtures for Social and Design; no external calls.
  const {social}=await import("../src/social-service.js");
  const {designs,proposals:designProposals}=await import("../src/design-store.js");
  const {storeBytes}=await import("../src/computer.js");
  const pic=storeBytes(ids.bot1,"isolation","fixture.png",Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==","base64"));
  const media=social.media.add(userA,{source:"library",ref:ids.bot1+":"+pic.path,name:"ALPHASECRET fixture.png",mime:"image/png",kind:"image"});
  ids.socialMedia=media.id;
  ids.socialMediaToken=(media as unknown as {token?:string}).token ?? "";
  assert.equal((await A("GET","/social/media/"+media.id+"/preview")).status,200);
  ids.socialCampaign=social.campaigns.save(userA,{name:"ALPHASECRET campaign"});
  const acct=social.accounts.upsert(userA,"sandbox",{externalId:"sb_iso",handle:"@alpha",displayName:"ALPHASECRET",creds:{token:"fixture"}});
  ids.socialAccount=acct.id;
  ids.socialPost=social.posts.create(userA,{text:"ALPHASECRET social",campaignId:ids.socialCampaign,media:[{id:media.id,alt:"fixture"}],accounts:[acct.id]},"user").id;
  const design=designs.create(userA,{title:"ALPHASECRET design",studio:"graphic",systemId:"sklubot",doc:{v:1,width:800,height:600,pages:[{id:"p1",name:"Cover",background:"#ffffff",nodes:[]}]}});
  ids.designDoc=design.id;
  ids.designProposal=designProposals.add(userA,design.id,{pageId:"p1",ops:[{op:"background",color:"#eeeeee"}],summary:"ALPHASECRET proposal",author:"assistant"})!.id;
  assert.equal((await A("GET","/design/docs/"+design.id)).status,200);
  // MA03: real owned mission, not a nonexistent ID.
  ids.mission = "a_mission";
  const lead = q.get<{id:string}>("SELECT id FROM bots WHERE user_id=? AND is_primary=1",userA)?.id ?? ids.bot2;
  ins("INSERT INTO ma03_boards(id,owner,lead,title,created) VALUES(?,?,?,'ALPHASECRET mission',?)",ids.mission,userA,lead,t);
  for(const id of new Set([lead,ids.bot1,ids.bot2])) ins("INSERT INTO ma03_members(board,bot,generation) SELECT ?,id,generation FROM bots WHERE id=?",ids.mission,id);
  ins("INSERT INTO ma03_entries(board,author,idem,kind,text,tainted,created) VALUES(?,?,'iso','finding','ALPHASECRET mission report',0,?)",ids.mission,ids.bot1,t);
  assert.match((await A("GET","/mission-boards/"+ids.mission)).text,MARK);
  // Composio private authorization evidence: a real A-owned pending attempt (no network or credential).
  ids.composioAttempt = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
  ins("INSERT INTO composio_auth_attempts(id,user_id,toolkit,config_hash,provider_user,auth_config,account_id,status,created_at,expires_at) VALUES (?,?,?,?,?,?,?,'pending',?,?)", ids.composioAttempt, userA, "gmail", "fixture-config", "ob_alphasecret_fixture", "ac_alphasecret_fixture", "ca_alphasecret_fixture", t, t+600_000);
  const composio = await A("GET", "/connectors/composio/connections");
  assert.equal(composio.status,200);assert.equal(composio.json.enabled,false);
  assert.deepEqual(composio.json.items.map((row:any)=>row.attemptId),[ids.composioAttempt]);
  assert.doesNotMatch(composio.text,MARK,"even the owner response does not return provider identifiers");
  // The workspace: V is a viewer, bot1 is shared with everyone of it, bot2 is not shared.
  ids.ws = (await A("POST", "/workspaces", { name: "ALPHASECRET Studio" })).json.workspace.id;
  ids.shareSubject = "shipments";
  assert.equal((await A("PUT", `/workspaces/${ids.ws}/share-rules`, { subject: ids.shareSubject, rule: "ask" })).status, 200);
  const inv = (await A("POST", `/workspaces/${ids.ws}/invites`, { email: "vera@example.com", role: "viewer" })).json.invite;
  assert.equal((await call(api, "v", "POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") })).status, 200);
  ids.invite = (await A("POST", `/workspaces/${ids.ws}/invites`, { email: "later@example.com", role: "member" })).json.invite.id;
  assert.equal((await A("PUT", `/bots/${ids.bot1}/share`, { workspaceId: ids.ws, access: "all" })).status, 200);
  ids.shareSubject="fixture-orders";
  assert.equal((await A("PUT", `/workspaces/${ids.ws}/share-rules`, {subject:ids.shareSubject, rule:"ask"})).status,200);
  BODY["PUT /workspaces/:wid/share-rules"]={subject:ids.shareSubject,rule:"auto"};
  BODY["POST /workspaces/:wid/desk"]={subject:ids.shareSubject,text:"fixture message"};
  assert.equal((await A("PUT", `/workspaces/${ids.ws}/brief`, { text: "## Priorités\n- Le lancement" })).status, 200); // Spec 09 V1-034: version 1 of A's team brief
  ins("INSERT INTO workspace_resources (workspace_id, kind, resource_id, shared_by, created_at) VALUES (?, 'connector', 'a_conn', ?, ?)", ids.ws, userA, t);
  assert.equal((await call(api, "v", "GET", "/bots")).json.bots.some((b: any) => b.id === ids.bot1), true, "V sees the shared bot");
  // Hosted mode (isolation-hosted.test.ts runs this file with HOSTED_MODE=1): A, the owner, is an operator with a plan
  // invitation of its own; B and V are customers. Off, the administration routes do not exist (404) and nothing is made.
  // V1-073: a template A published with a link (templatepublish.ts).
  ids.pub = (await A("POST", "/templates/published", { text: "---\ntitle: Alpha publié\n---\n\n## Bot: Alpha\n", scope: "public" })).json.item.id;
  // « Communauté » (community.ts): an item A shared, hidden by moderation: nobody else may read, install, report or remove it.
  ids.community = "cmi-alpha-hidden";
  ins("INSERT INTO community_items (id, user_id, kind, title, summary, author_label, payload, source_ref, status, hidden_reason, created_at, updated_at) VALUES (?, ?, 'skill', 'Alpha ALPHASECRET', '', '', ?, 'skill:alpha', 'hidden', 'operator', ?, ?)", ids.community, userA, JSON.stringify({ name: "Alpha ALPHASECRET", description: "", body: "ALPHASECRET", extras: {} }), t, t);
  ids.planInvite = (await A("POST", "/admin/invites", { planId: "free", email: "later@example.com" })).json?.invite?.id ?? "pinv_none";
  if (HOSTED) assert.notEqual(ids.planInvite, "pinv_none", "the operator made a plan invitation");
  // Public pages (pagemoderation.ts): a report and a page taken down, both for the operators only (a path no page here uses).
  ins("INSERT INTO page_blocks (id, bot_id, path, title, blocked_at) VALUES ('a_page_block', ?, 'pages/alpha-block.html', 'ALPHASECRET', ?)", ids.bot1, t);
  ins("INSERT INTO page_reports (id, bot_id, path, title, reason, note, created_at) VALUES ('a_page_report', ?, 'pages/alpha-block.html', 'ALPHASECRET', 'scam', 'ALPHASECRET', ?)", ids.bot1, t);
  // Telephony (telephony/whatsappcloud.ts): A's bot1 has a WhatsApp Business channel, so its real webhook id is tried
  // below without the verify token / signature (written straight to the channel row: nothing reaches Meta).
  const { channelStore } = await import("../src/channelstore.js");
  ids.waHook = "a1b2c3d4e5f6a7b8c9d0e1f2";
  channelStore.set(ids.bot1, "whatsapp_cloud", { token: "EAA-ALPHASECRET", appSecret: "0123456789abcdef0123456789abcdef" }, { phoneNumberId: "123456789", wabaId: "", displayNumber: "+33 1 00 00 00 09", hookId: ids.waHook, verifyToken: "ALPHASECRET-verify", verified: false, ownerWa: null, linkCode: null, templateName: "", templateLang: "", error: null });
  // « Paiement Stripe » (stripetrigger.ts): A's bot2 routine is a Stripe webhook with no signing secret yet. Its real
  // hook token is tried below without a Stripe-Signature: refused (401), never run — a Stripe routine never accepts an
  // unsigned call, unlike a plain webhook (bot1's, 200). Written straight to the preset table: nothing reaches Stripe.
  const { stripePresets } = await import("../src/stripetrigger.js");
  stripePresets.set(ids.routine_bot2, { event: "payment", minAmount: 1000, currency: "eur" });
});

/** A's value for a route parameter, from the static segment before it. Unknown → the suite fails (add it here). */
function resolve(routePath: string, param: string, bot: "bot1" | "bot2"): string | undefined {
  const segs = routePath.split("/");
  const i = segs.indexOf(`:${param}`);
  const prev = segs[i - 1] ?? "";
  const prev2 = segs[i - 2] ?? "";
  const b = bot;
  if (routePath === "/connectors/composio/connections/:id" && param === "id") return ids.composioAttempt;
  const table: Record<string, string> = {
    "terminals:terminalId": "pty-" + "a".repeat(32),
    "objectives:id": "a_chief_objective", "departments:id": "a_section",
    "mission-boards:id": ids.mission,
    "tasks:task": `a_task_${b}`, "queue:job": ids[`queue_${b}`], "project:bot": ids[b],
    "research:report": "alpha-report",
    // Format is a public enum, not a resource ID. Invalid body must not expose another account.
    "export:format": "docx",
    "clients:id": "b51b76be-8f66-44fb-b464-de31c5c090b5",
    "lookups:key": "bf3d162c-d44b-47d7-87a3-e0533388b53c",
    "studio-mp4:job": "7f72c1e2-97d1-440a-accc-2f672603972a",
    // Studio background jobs (studiotaskroutes.ts): voice cleaning, rush reading, cuts.
    "studio-tasks:task": "5d0c4a52-4f43-4f55-9d0e-3c1f2f0a9b11",
    "uploads:uploadId": ids[`upload_${b}`],
    "previews:previewId": ids[`preview_${b}`], ":previewId:recordId": ids[`record_${b}`], "portable-archives:archiveId": ids[`archive_${b}`],
    "bots:id": ids[b], "rows:seq": "1", "cards:seq": "1", "goals:goalId": ids[`goal_${b}`], "jobs:jobId": ids[`job_${b}`],
    "takeover:takeoverId": "tk_alpha", "approvals:approvalId": ids[`approval_${b}`], "skills:id": ids[`skill_${b}`],
    "memories:id": ids[`mem_${b}`], "memory:entryId": ids[`mem_${b}`], "routines:id": ids[`routine_${b}`], "result:runId": `a_run_${b}`, "calls:callId": "call_alpha", "history:generation": "1",
    "pages:token": ids[`page_${b}`], "shots:name": "shot-1.png", "shared:sid": "a_shared", "vault:id": "a_vault",
    // Sites publiés (sites.ts) et propositions d'identité (identity-propose.ts) : la proposition n'appartient qu'au bot de A.
    "sites:token": ids[`page_${b}`], "identity-proposals:seq": "1",
    "reach:channel": "telegram", "public-links:id": ids[`link_${b}`], "local-tools:id": ids[`ltool_${b}`],
    "connectors:id": "a_conn", "installed:id": "a_conn", "clients:vendor": "google", "accounts:id": "a_native", "policies:tool": "web_fetch",
    "rooms:id": ids.room, "model-prices:model": "alpha-model", "rules:id": "a_rule", "methods:rule": "a_rule", "changes:id": "a_rulechange",
    "spend:id": ids[`spend_${b}`], "api-connectors:id": "a_apiconn", "executions:id": ids[`exec_${b}`],
    "bgtasks:taskId": ids[`bg_${b}`], "nudges:nudgeId": ids[`nudge_${b}`], "workspaces:wid": ids.ws, "members:uid": userA, "share-rules:subject":ids.shareSubject,
    "invites:iid": ids.invite, "resources:kind": "connector", "mail:mailId": ids[`mail_${b}`], "api-providers:id": "up-alpha",
    "sections:id": "a_section", "invites:token": "not-a-real-invite", "hooks:token": "hooktoken_" + b, "native:vendor": "google",
    "mcp:botId": ids[b], "egress:botId": ids[b], "l:token": "not-a-real-link", "p:token": ids[`page_${b}`],
    // Hosted mode (hosted.ts / hostedroutes.ts): A's account, A's plan invitation, A's provider; the public ones.
    "customers:uid": userA, "plans:planId": "free", "invites:inviteId": ids.planInvite, "providers:pid": "up-alpha",
    "plan-invites:token": "not-a-real-invite", "webhook:provider": "stripe",
    // Usage caps: the card of a reached cap.
    "stops:stopId": "a_capstop",
    // « Masquage des secrets » (secretmaskroutes.ts): a rule of A's.
    "rules:maskRuleId": "a_maskrule",
    // Wave 6 (accountnetroutes.ts): an extra key of a provider, an outgoing webhook (none of A's: 404 for everyone else).
    "keys:keyId": "pk_alpha", "webhooks:hookId": "owh_alpha",
    // "Accès API" (botapi.ts): A's key of the bot, a message of A's conversation, a goal of A's bot.
    "api-keys:keyId": ids[`apikey_${b}`] ?? "bak_none", "messages:seq": "1", "tasks:taskId": ids[`goal_${b}`],
    // "Surveillance" (sentinel/): A's incident.
    "incidents:incidentId": "a_incident",
    // « Annonces »: A's announcement (for A only), on the readers' route and on the authors' ones.
    "announcements:annId": ids.ann, "announcements-admin:annId": ids.ann,
    // Pages (pageroutes.ts): a version of A's page; a signed address that is not valid.
    "versions:id": "1", "v:id": "1", ":id:sig": "1700000000.not-a-real-signature-not-a-real", "s:sig": "1700000000.not-a-real-signature-not-a-real",
    // « Bibliothèque de compétences »: a bundled skill (adding it acts on the caller's own bots only).
    "skills-library:id": "methode-de-travail",
    // « Santé des compétences » / « Catalogue de l'équipe » (skillhealthroutes.ts): a version of A's skill, an entry of A's catalogue.
    "versions:vid": "a_skillversion", "skills-catalog:id": "a_catalog",
    // « Coordinateur d'échecs » (agent/failures.ts): an incident of A's bot.
    "failures:failureId": ids[`failure_${b}`],
    // « Autoriser pour cette conversation »: A's grant (revoking it is the owner's alone).
    "conversation-grants:grantId": "a_convgrant",
    // « Signaler cette réponse » (reports.ts): a report id (only the server's watchers may read or close one).
    "reports:reportId": "a_report", "reports:pageReportId": "a_page_report", "block:blockId": "a_page_block",
    // A command's own Stop (commandstop.ts): a command reference (only the bot's owner may stop it; 404 for anyone else).
    "commands:ref": "a_cmdref",
    // « Chantier » (chantierroutes.ts): A's chantier, its card, its task, A's lesson.
    "chantiers:id": "a_chantier", "decisions:did": "a_decision", "tasks:key": "a-task", "chantier-lessons:id": "a_lesson",
    // L162 (channelroutes.ts): someone on a bot's access list (approve, block, revoke are the owner's alone).
    "contacts:cid": "a_contact",
    // DS-Bot item 4 (channelroutes.ts): a group chat the bot was called in (turning it on, off or forgetting it is the owner's alone).
    "channel-groups:gid": "a_group",
    // Spec 09 V1-013 (channelhandoff.ts): a named group of people of A's channel group (removing it is the owner's alone).
    "mentions:mid": "a_mention",
    // Turn control (turncontrolroutes.ts, messageactionroutes.ts): a kept note, a change to undo (the owner's alone).
    "notes:noteId": "1", "waits:waitId": "1", "undo:undoId": "und_alpha",
    // Wave 7 comfort (chatcomfortroutes.ts): a trashed bot, a conversation of A's bot (restore, rename, reopen are the owner's alone).
    "bot-trash:trashId": "a_trash", "conversations:gen": "1",
    // Wave 7 extensions (extroutes.ts): a shared document and one of its versions, a phone request, another agent, a plugin; the one-time location page.
    "livedocs:id": "a_livedoc", "at:rev": "1", "requests:id": "a_phonereq", "remote-agents:id": "a_ragent", "plugins:pid": "a_plugin", "where:token": "not-a-real-token-for-the-location-page", "team-guest:token": "not-a-real-guest-link-token", "calendar:file": "not-a-real-calendar-token.ics", "research-feed:token": "not-a-real-feed-token.atom", "docbase:id": "a_docbaseid", "site-notes:id": "a_site-notesid", "media-keys:provider": "a_media-keysprovider", "code:codeId": "a_codecodeId", "journal:id": "a_journalid", "renders:rid": "a_rendersrid", "creations:cid": "a_creationscid", "tasks:id": "a_boardtask", "ideas:id": "a_boardidea", "files:fid": "a_boardfile", "flows:id": "a_flow", "team-memory:kind": "workspace", "workspace:id": "a_workspace", "guests:gid": "a_guest", "flow-runs:rid": "a_flowrun", "shots:n": "0", "proposals:key": "a_proposalskey", "team-notes:nid": "a_team-notesnid", "triggers:id": "a_trigger", ":botId:host": "a_:botIdhost", "sites:botId": "a_bot", "model-sets:id": "a_model-setsid", "roles:role": "a_rolesrole", "contacts:id": "a_contactsid", "questions:qid": "a_questionsqid", "pins:id": "a_pinsid", "cards:id": "a_cardsid", "polls:pollId": "a_pollspollId", "steps:seq": "999999", "design-journal:id": "a_designdecision", "facts:id": "a_fact", "meeting-bots:mid": "a_meetingbot", "scheduled:sid": "a_meetingsched",
    // L161 (botcareroutes.ts): A's shared role, a document of A's bot, a shortcut and a missing capability noted by A's bot.
    "shared-roles:rid": "a_role", "identity:docId": "a_idoc", "bot-shortcuts:sid": "a_shortcut", "capability-gaps:gid": "a_gap",
    // L161 (finishroutes.ts): a colour theme proposed by A's bot (apply, remove are the owner's alone).
    "themes:themeId": "thm_alpha",
    // Design Studio SKLUBS (graphicdocroutes.ts): a design of A's (a design of someone else is "not found", never "forbidden").
    "designs:id": "a_design", "versions:v": "1",
    // L153 « pas à pas » (stepguide.ts): a Docteur line (the card goes to the caller's own main bot).
    "guides:checkId": "account.two_factor",
    // L99 « lots en parallèle » (agent/batches.ts): a batch of A's bot (its cost and Stop are the owner's alone).
    "batches:batchId": "bat_alpha",
    // L44 (passkeys.ts, newdevice.ts): a passkey and a new-device sign-in of A's (rename, remove, « Ce n'est pas moi » are A's alone).
    "passkeys:pkId": "a_passkey", "sign-ins:alertId": "sia_alpha",
    // L177 iPhone Live Activity (liveactivity.ts): a Live Activity push token (removing one is its owner's alone).
    "live-activity:token": "a1".repeat(32),
    // DS-Bot row 127 (channelresend.ts): a kept failed send (« Renvoyer » is the owner's alone).
    "resend:rid": "rsd_alpha",
    // Spec 09 V1-062 (audiencecheck.ts): a group message held for A (choosing what is posted is A's alone).
    "audience-holds:hid": "aud_alpha",
    // Chat and interface (convshareroutes.ts): a share link of A's conversation (stopping it is A's alone); the public read-only page.
    "conversation-shares:shareId": "cs_alpha", "conv-share:token": "not-a-real-conversation-share-token",
    // Bot share link (botshareroutes.ts): a bot of A's shared by link; the page is public, the import needs a session.
    "bot-share:token": "not-a-real-bot-share-token", "shares:shareId": "bs_alpha", "worktrees:name": "wt_alpha", "annotations:aid": "ann_alpha", "ssh-computers:tid": "ssh_alpha", "clones:cloneId": "0123456789abcdef",
    // Atelier S4 (pageroutes.ts): a signed address of A's page (revoking it is A's alone); S3 (runtimelibs.ts): a library that does not exist.
    "links:id": "0".repeat(32), "studio-collection:file": "a_private.mp4", "runtime:lib": "not-a-real-lib@0.0.0", ":lib:file": "not-a-real.js",
    // Platform batch (platformroutes.ts): a phone A signed in by QR code (signing it out is A's alone); a question an app asked A (mcpelicit.ts).
    "qr-sign-ins:qrId": "qr_alpha", "elicitations:eid": "eli_alpha",
    // Model groups (modelgrouproutes.ts): a group name (changing or removing one is the operator's alone).
    "model-groups:name": "alpha-group",
    // The provider name is public. The key to that provider belongs to the caller's account.
    "freellmapi:provider": "openrouter",
    "review:id": "00000000-0000-4000-8000-000000000001",
    // The pause before an approved e-mail leaves (native/sendhold.ts): a hold of A's bot.
    "send-hold:holdId": "hold_alpha",
    // A thread of A's bot (threadmeta.ts): the message it hangs on.
    "threads:seq": "1",
    // Telephony (telephony/routes.ts): A's real WhatsApp Business webhook id, a do-not-call entry, an approval to ring A about.
    "whatsapp-cloud:hook": ids.waHook, "dnc:number": "+33600000999", "approvals:id": ids[`approval_${b}`],
    // « Bloquer » (moderation.ts): unblocking acts on the caller's own list only.
    "blocks:userId": "a_user",
    // Intelligence Center (intelcenter.ts): an L2 procedure of the central server (deciding is the owner's alone).
    "procedures:slug": "a-procedure", ":slug:version": "1",
    // Team templates the owner shares with every account (servertemplateroutes.ts): removing one is the owner's alone.
    "server:id": "srv-alpha",
    // V1-073 (templatepublish.ts): a template A published with a link (unpublishing is the author's alone; 404 for anyone else).
    "published:id": ids.pub,
    "community:id": ids.community,
    // Spec 09 V1-032/V1-034 (teambriefroutes.ts) reuse "versions:id" (version 1 of A's team brief) and "tasks:taskId" above.
    // V1-040/045 (memberprefs.ts): a preference line (only its person may change it), a person whose lines the owner deletes.
    "prefs:prefId": "mp_alpha", "member-prefs:uid": userA,
    // V1-030 (teamwatch.ts): a project alert sent to A (only the person alerted may answer it).
    "alerts:aid": "ta_alpha",
    "universal-capabilities:id": ids.capability, "workflow-drafts:id": ids.workflow, "workflow-runs:id": ids.workflowRun, "workflow-credentials:id": ids.workflowKey, "workflow-approvals:id": ids.writeApproval, "tool-results:receipt": ids.receipt,
    // Missions et Créations (missionroutes.ts): A's mission on the shared bot1, its file link, creation and version.
    "revisions:rid": ids.botRevision, "work-lessons:id": ids.workLesson,
    "missions:missionId": ids.workMission, "links:linkId": ids.missionLink, "promises:promiseId": ids.missionPromise, "creations:creationId": ids.workCreation, "versions:versionId": ids.workVersion,
  };
  if(routePath.startsWith("/social-media/")) return param==="token" ? ids.socialMediaToken : "fixture.png";
  if(routePath.startsWith("/social/")){
    const socialValues:Record<string,string>={id:ids.socialMedia,network:"bluesky",accountId:ids.socialAccount,postId:ids.socialPost,campaignId:ids.socialCampaign};
    return socialValues[param];
  }
  if(routePath.startsWith("/design/")){
    const designValues:Record<string,string>={id:ids.designDoc,pid:ids.designProposal,n:"1",sid:"sklubot"};
    return designValues[param];
  }
  // Pixel Close (appsroutes.ts, knowledgeroutes.ts): an app of the catalogue and a knowledge source of A's bot.
  if (routePath.startsWith("/apps/")) return "gmail";
  if (routePath.startsWith("/knowledge/sources/")) return `memory-${ids[bot]}`;
  if (param === "action" && prev2 === "reach") return "login";
  if (param === "rid" && prev2 === "resources") return "a_conn";
  if (prev === "devices" && param === "id") return prev2 === "relay" ? "a_relay" : prev2 === "push" ? "a_push" : undefined;
  if (prev === "credentials" || (prev2 === "credentials" && param === "kind")) return param === "kind" ? "connector" : "a_conn";
  if (param === "id" && prev === ":kind") return "a_conn";
  // ART-10 (artifactdata.ts): a collection and an entry of A's page records.
  if (routePath.includes("/records/") && param === "collection") return "quotes";
  if (routePath.includes("/records/") && param === "id") return "q1";
  return table[`${prev}:${param}`];
}
function fill(routePath: string, bot: "bot1" | "bot2"): string {
  let out = routePath.replace(/\/\*$/, "/anything");
  for (const m of routePath.matchAll(/:([A-Za-z]+)/g)) {
    const v = resolve(routePath, m[1], bot);
    if (v === undefined) throw new Error(`isolation.test.ts does not know the parameter :${m[1]} of ${routePath} — add A's value for it to resolve()`);
    out = out.replace(`:${m[1]}`, encodeURIComponent(v));
  }
  // Query parameters some routes read (?bot=, ?path=, ?q=…), always pointing at A's things.
  return `${out}${out.includes("?") ? "&" : "?"}bot=${ids[bot]}&path=ALPHA.txt&q=ALPHASECRET&thread=0${/^\/(workflow|universal-capabilities)/.test(routePath)?`&botId=${ids[bot]}&revision=1`:""}`;
}

/**
 * Routes that answer without a session on purpose: their own credential is in the URL (a hook token, a page or link
 * token, an invitation) or they say nothing about anyone. They are still called below: with A's tokens unknown to B
 * (not-a-real-…) they must say nothing; with A's real hook token they do what a hook does (that token IS the secret).
 * "GET /openrouter/oauth/callback": OpenRouter sends the browser back there (openrouteroauth.ts); it acts only on a
 * one-time `state` made by the same session in the last 10 minutes, and its answer is a page that names no one.
 */
const PUBLIC = new Set(["GET /openrouter/oauth/callback", "POST /hooks/:token", "GET /invites/:token", "GET /native/:vendor/callback", "GET /p/:token", "GET /p/:token/", "GET /p/:token/*", "GET /p/:token/s/:sig/*", "GET /p/:token/v/:id/:sig/*", "GET /l/:token", "HEAD /l/:token", "GET /plan-invites/:token", "POST /billing/webhook/:provider", "GET /phone/where/:token", "POST /phone/where/:token", "GET /team-guest/:token", "POST /team-guest/:token", "GET /calendar/:file", "GET /research-feed/:token", "GET /metrics", "GET /conv-share/:token", "GET /bot-share/:token", "GET /runtime/:lib/:file", "GET /social-media/:token/:name", "GET /telephony/whatsapp-cloud/:hook", "POST /telephony/whatsapp-cloud/:hook"]);
// Telephony: Meta's webhook (telephony/routes.ts). The hook id only names the channel; GET answers Meta's challenge only with
// that channel's random verify token (403 otherwise), POST only with X-Hub-Signature-256 made with its app secret (401).
/** Whether this run is the hosted-mode one (isolation-hosted.test.ts). */
const HOSTED = process.env.HOSTED_MODE === "1";
/**
 * The Bot API (botapi.ts, botmcp.ts): a bot's API key (Bearer) is its only credential; a session cookie is not one. Every
 * route under /v1 answers 401 to a session alone (and to no credential at all); keys themselves are tested below.
 */
const BOT_KEY = (key: string) => / \/v1\//.test(key);
/** The bots' own channel (engine token or socket): never a browser session. Refused without that token. */
const BOT_CHANNEL = new Set(["POST /mcp/:botId", "GET /mcp/:botId", "DELETE /mcp/:botId", "ALL /egress/:botId/*"]);
/**
 * Answers that are not 403/404 but say nothing about A: the same answer for an id that does not exist, checked before
 * any lookup, or scoped to the caller. Each with why; the body must match, and A's thing must still be there (last test).
 */
const NOT_REVEALING: Record<string, { status: number; body?: RegExp; why: string }> = {
  "GET /design/systems/:sid": {status:200,body:/"id":"sklubot"/,why:"the bundled house system is shared catalogue data, not an account's design or brand kit"},
  "POST /rich-response/export/:format": { status: 400, body: /Invalid or unsupported report data/, why: "authenticated caller submits its own report, no lookup of another account; empty test body is rejected" },
  "PUT /freellmapi/:provider": { status: 400, why: "a missing key is rejected before looking up any account connection" },
  "DELETE /freellmapi/:provider": { status: 200, body: /"id":"openrouter"[^}]+"connected":false/, why: "removes only the caller's key, and returns their connection status" },
  "GET /relay/devices/:id/last": { status: 204, why: "no picture: the same for a device that is not the caller's (listDevices(user) first)" },
  "POST /relay/devices/:id/stop": { status: 409, body: /not connected/, why: "stopSession(user, id) only finds the caller's own devices" },
  "POST /computer/shared/:sid/sleep": { status: 409, body: /need the bots' Linux computers/, why: "linuxOnly() before any lookup (this test runs without Docker); with Linux, ownShared() answers 404" },
  "POST /computer/shared/:sid/reset": { status: 409, body: /need the bots' Linux computers/, why: "as above" },
  "DELETE /computer/shared/:sid": { status: 409, body: /need the bots' Linux computers/, why: "as above" },
  "POST /health/credentials/:kind/:id/check": { status: 200, body: /^\{"items":\[\]\}$/, why: "checks the caller's own credentials of that kind: none here" },
  "POST /connectors/:id/oauth/start": { status: 400, body: /does not exist/, why: "connectors.startSignIn(user, id): the same 'does not exist' as for an unknown id" },
  "POST /native/accounts/:id/signin": { status: 400, body: /does not exist/, why: "looked up among the caller's accounts" },
  "PATCH /native/accounts/:id": { status: 400, body: /does not exist/, why: "looked up among the caller's accounts" },
  "DELETE /memories/:id": { status: 200, body: /^\{"ok":true\}$/, why: "memories.removeOwned(user, id): deletes only the caller's, idempotent" },
  "DELETE /connectors/:id": { status: 200, body: /^\{"ok":true\}$/, why: "connectors.remove(user, id): only the caller's, idempotent" },
  // The parameter is a name in the caller's own settings, not an id of someone else's thing.
  "PUT /native/clients/:vendor": { status: 400, body: /client ID/, why: "the caller's own OAuth client for that vendor (validated first)" },
  "DELETE /native/clients/:vendor": { status: 200, body: /^\{"ok":true\}$/, why: "removes the caller's own client for that vendor" },
  "DELETE /policies/:tool": { status: 200, body: /^\{"ok":true\}$/, why: "removes the caller's own policy for that tool" },
  // The parameter is the id of a skill bundled with Ollobu (the same for everyone): it is added to the caller's own bots.
  "POST /skills-library/:id/add": { status: 200, body: /^\{"report":\{"added":\[.*\],"already":\[.*\]\}\}$/, why: "addFromLibrary(user, id): only the caller's own bots" },
  // L153 « pas à pas » (stepguide.ts): the parameter is a Docteur line of the caller's own account; the card goes to the caller's own main bot.
  "POST /doctor/guides/:checkId": { status: 200, body: /^\{"botId":"bot_[0-9a-f]+","seq":\d+\}$/, why: "doctorGuide(user, line): the caller's own Docteur, shown in the caller's own main bot" },
  // In-process requests have no socket, so the bots' tool endpoint answers 503 before its own token check.
  "POST /mcp/:botId": { status: 503, why: "no socket in an in-process request; the engine token check is covered in security.test.ts" },
};
/** Bodies for routes that validate their input before looking the resource up, so the lookup itself is reached. */
const BODY: Record<string, unknown> = { "POST /continuity/queue/:job": { action: "dismiss" }, "POST /approvals/:approvalId": { decision: "deny" }, "PUT /command/departments/:id/lead": { botId: null }, "POST /command/objectives/:id/draft": { plannerBotId: "a_foreign_planner" } };

/**
 * Routes a workspace VIEWER may use on a bot shared with their workspace (accessBot(c, "view") in routes.ts), with the
 * status they get. Everything else on that bot is 403 (the viewer may not) or 404.
 */
const VIEWER_SHARED: Record<string, number> = {
  "GET /bots/:id/rows": 200,
  "POST /bots/:id/read": 200, // answers ok without changing anything: the unread mark is the owner's
  // « Écouter les réponses » (voice/speak.ts): only a reply of their own conversation (none here): 404, like everything unlisted.
  // « Ce que le bot sait de moi » (memberprefs.ts): their own lines only (none here); deleting all of them deletes only theirs.
  "GET /bots/:id/about-me": 200, "DELETE /bots/:id/about-me/prefs": 200,
  // Capabilities projection (capabilityprojection.ts): a member viewing a shared bot gets its filtered
  // member view (memberAgentCapabilities), never the owner's full projection.
  "GET /bots/:id/capabilities": 200,
};
/**
 * Mission/creation reads (§5 of MISSIONS-CREATIONS.md): a viewer who may view the shared bot reads its mission and
 * creation (detail, activity, one version) but may not change them — writes answer 404 like everything unlisted.
 * The fixture objects belong to bot1 in both bot iterations (these routes carry no bot parameter), hence no leak
 * check on the bot2 pass for these keys.
 */
const VIEWER_WORK: Record<string, number> = {
  "GET /missions/:missionId": 200, "GET /missions/:missionId/activity": 200,
  "GET /creations/:creationId": 200, "GET /creations/:creationId/versions/:versionId": 200, "GET /creations/:creationId/versions/:versionId/text": 200,
};
/** Workspace routes a viewer of A's workspace may read (the workspace itself, not A's private things). */
const VIEWER_WORKSPACE: Record<string, number> = {
  "GET /workspaces/:wid/members": 200,
  // Viewers can read the team's rules and their own desk. Sending and changing rules remain forbidden.
  "GET /workspaces/:wid/share-rules": 200, "GET /workspaces/:wid/desk": 200,
  // Spec 09 (teambriefroutes.ts): the team brief is read by every member, viewers too; the follow-ups and the questions
  // they list are the caller's own (none here). Writing the brief or its follow-ups is the owner's and admins' (403).
  "GET /workspaces/:wid/brief": 200, "GET /workspaces/:wid/brief/versions/:id": 200, "GET /workspaces/:wid/followup/tasks": 200, "GET /workspaces/:wid/questions": 200,
  // V1-030 (teamwatch.ts): the project alerts' settings and the caller's own alerts (none here); changing them is the managers'.
  "GET /workspaces/:wid/watch": 200,
};

interface RouteRef { app: typeof api | typeof site; method: string; path: string; key: string }
function discover(): RouteRef[] {
  const seen = new Set<string>();
  const out: RouteRef[] = [];
  for (const [app, list] of [[api, api.routes], [site, site.routes]] as const) {
    for (const r of list) {
      if (r.method === "ALL" && (r.path === "/*" || r.path === "*")) continue; // middleware
      const key = `${r.method} ${r.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ app, method: r.method, path: r.path, key });
    }
  }
  // Reads first, deletions last, so a leak in one route cannot hide the others.
  const rank = (m: string) => (m === "GET" || m === "HEAD" ? 0 : m === "DELETE" ? 2 : 1);
  return out.sort((x, y) => rank(x.method) - rank(y.method));
}
const methodOf = (m: string) => (m === "ALL" ? "POST" : m);
const leakIn = (text: string) => MARK.test(text) || text.includes(userA) || text.includes("alice.alphasecret") || (!!ids.composioAttempt && text.includes(ids.composioAttempt));

test("the route table is discovered (and is the whole API)", () => {
  const all = discover();
  assert.ok(all.length > 230, `found ${all.length} routes`);
  assert.ok(all.filter((r) => r.path.includes(":")).length > 150);
});

test("B, a stranger, gets 403/404 on every parameterised route with A's ids, and never A's data", async () => {
  const problems: string[] = [];
  let tried = 0;
  for (const bot of ["bot1", "bot2"] as const) {
    for (const r of discover().filter((x) => x.path.includes(":"))) {
      const url = fill(r.path, bot);
      const res = await call(r.app, "b", methodOf(r.method), url, BODY[r.key] ?? {});
      tried++;
      if (PUBLIC.has(r.key)) {
        // A page shared "with the link" is public by design (its token is the secret); a private one is not.
        if (r.key === "GET /p/:token" || r.key === "GET /p/:token/") { if (res.status !== (bot === "bot1" ? 200 : 404) || (bot === "bot2" && leakIn(res.text))) problems.push(`${r.key} (${bot}, ${bot === "bot1" ? "link" : "private"}) → ${res.status}`); continue; }
        if (leakIn(res.text)) problems.push(`${r.key} (${bot}) → ${res.status} LEAKS: ${res.text.slice(0, 160)}`);
        // The payment webhook of a provider that is planned but not written: 501 in hosted mode (nothing changes), else 404.
        const want = r.key === "POST /hooks/:token" ? [bot === "bot2" ? 401 : 200] : r.key === "GET /native/:vendor/callback" ? [400] : r.key === "POST /billing/webhook/:provider" ? [HOSTED ? 501 : 404] : r.key === "GET /telephony/whatsapp-cloud/:hook" ? [403] : r.key === "POST /telephony/whatsapp-cloud/:hook" ? [401] : [404, 410];
        if (!want.includes(res.status)) problems.push(`${r.key} (${bot}) public route → ${res.status}`);
        continue;
      }
      if (leakIn(res.text)) problems.push(`${r.key} (${bot}) → ${res.status} LEAKS: ${res.text.slice(0, 160)}`);
      const nr = NOT_REVEALING[r.key];
      if (nr) { if (res.status !== nr.status || (nr.body && !nr.body.test(res.text))) problems.push(`${r.key} (${bot}) → ${res.status} ${res.text.slice(0, 120)} (expected the non-revealing ${nr.status})`); continue; }
      if (BOT_CHANNEL.has(r.key)) { if (![401, 403, 404, 405].includes(res.status)) problems.push(`${r.key} (${bot}) → ${res.status}`); continue; }
      if (BOT_KEY(r.key)) { if (res.status !== 401) problems.push(`${r.key} (${bot}) → ${res.status} (a session is not an API key)`); continue; }
      if (![403, 404].includes(res.status)) problems.push(`${r.key} (${bot}) → ${res.status} ${res.text.slice(0, 120)}`);
    }
  }
  assert.ok(tried > 300);
  assert.deepEqual(problems, []);
});

test("without a session, every non-public route says 401 (and nothing else)", async () => {
  const problems: string[] = [];
  for (const r of discover().filter((x) => x.app === api && !PUBLIC.has(x.key))) {
    const res = await call(api, null, methodOf(r.method), fill(r.path, "bot1"), {});
    if (leakIn(res.text)) problems.push(`${r.key} LEAKS`);
    // The sign-in screen can fail before a session exists. Its bounded, same-origin diagnostics endpoint
    // returns no content or account lookup, including on an empty report. Dedicated tests check its guards.
    if (r.key === "POST /client-errors") { if (res.status !== 204 || res.text !== "") problems.push(`${r.key} → ${res.status} (expected empty 204)`); continue; }
    // A handful of public routes have no parameter (health, me, downloads, sign-in, forgot-password status…): they must not leak either.
    if (res.status !== 401 && !/^(GET \/(health|me|downloads|plans|public\/landing|v1\/openapi\.json|auth\/link|connectors\/oauth\/callback|auth\/google.*|auth\/password\/status)|POST \/auth\/.*|POST \/billing\/paddle\/webhook|POST \/webhooks\/agentphone|POST \/telephony\/twilio\/(voice|sms|status|approval))$/.test(r.key)) problems.push(`${r.key} → ${res.status}`);
    // Twilio's webhooks (telephony/routes.ts) have no session by nature: unsigned (no X-Twilio-Signature made with the
    // Auth Token of the account owning that number, call or one-time approval token), they must refuse with 403 and do nothing.
    if (/^POST \/telephony\/twilio\//.test(r.key) && res.status !== 403) problems.push(`${r.key} unsigned → ${res.status}`);
    // The agent phone webhook (phoneinbound.ts) has no session by nature: HMAC-SHA256 is its credential.
    // Unconfigured here (no AGENTPHONE_WEBHOOK_SECRET) it answers 501 and ingests nothing; configured, an unsigned call is refused 401.
    if (r.key === "POST /webhooks/agentphone" && res.status !== 501 && res.status !== 401) problems.push(`${r.key} unsigned → ${res.status}`);
  }
  assert.deepEqual(problems, []);
});

test("B's own lists and searches (routes without a parameter) show nothing of A", async t => {
  // The marker also occurs in real public repository names. Keep the public GitHub service deterministic.
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith("https://api.github.com/search/repositories?")) {
      return Promise.resolve(Response.json({ items: [{ full_name: "public/example", description: "Public fixture", license: null }] }));
    }
    return original(input, init);
  });
  const problems: string[] = [];
  for (const r of discover().filter((x) => x.app === api && (x.method === "GET") && !x.path.includes(":") && x.path !== "/events")) {
    const res = await call(api, "b", "GET", fill(r.path, "bot1"));
    if (leakIn(res.text)) problems.push(`${r.key} → ${res.status} LEAKS: ${res.text.slice(0, 160)}`);
  }
  assert.deepEqual(problems, []);
});

test("V, a viewer of A's workspace: the shared bot only through the allowed routes, the other bot not at all", async () => {
  const problems: string[] = [];
  for (const bot of ["bot1", "bot2"] as const) {
    for (const r of discover().filter((x) => x.app === api && x.path.includes(":") && !PUBLIC.has(x.key))) {
      const res = await call(api, "v", methodOf(r.method), fill(r.path, bot), BODY[r.key] ?? {});
      const onBot = r.path.startsWith("/bots/:id");
      const expected = bot === "bot1" && onBot ? VIEWER_SHARED[r.key] : r.path.startsWith("/workspaces/:wid") ? VIEWER_WORKSPACE[r.key] : VIEWER_WORK[r.key];
      if (expected !== undefined) {
        if (res.status !== expected) problems.push(`${r.key} (${bot}) allowed for a viewer: expected ${expected}, got ${res.status}`);
        continue;
      }
      if (BOT_KEY(r.key)) { if (res.status !== 401) problems.push(`${r.key} (${bot}) → ${res.status} (a session is not an API key)`); continue; }
      const nr = NOT_REVEALING[r.key];
      if (nr ? res.status !== nr.status || (nr.body && !nr.body.test(res.text)) : ![403, 404].includes(res.status)) problems.push(`${r.key} (${bot}) → ${res.status} ${res.text.slice(0, 120)}`);
      // On the unshared bot, nothing at all may come back, not even its name.
      if (bot === "bot2" && VIEWER_WORK[r.key] === undefined && leakIn(res.text)) problems.push(`${r.key} (bot2) LEAKS: ${res.text.slice(0, 160)}`);
    }
  }
  assert.deepEqual(problems, []);
  // What V does see of bot1 is that bot's chat, not A's other things.
  const rows = await call(api, "v", "GET", `/bots/${ids.bot1}/rows`);
  assert.equal(rows.status, 200);
  assert.ok(!rows.text.includes(ids.bot2));
});

test("workspace partner rules: only owner can change/delete a real subject, viewer reads but outsider learns nothing",async()=>{
 const base=`/workspaces/${ids.ws}/share-rules`,item=base+"/"+encodeURIComponent(ids.shareSubject);
 for(const who of ["b","v"] as const){
  const read=await call(api,who,"GET",base);assert.equal(read.status,who==="v"?200:404);
  assert.equal((await call(api,who,"PUT",base,{subject:ids.shareSubject,rule:"auto"})).status,who==="v"?403:404);
  assert.equal((await call(api,who,"DELETE",item)).status,who==="v"?403:404);
 }
 assert.equal((await A("GET",base)).json.rules.find((r:any)=>r.subject===ids.shareSubject).rule,"ask");
 assert.equal((await A("DELETE",item)).status,200);
 assert.equal((await A("GET",base)).json.rules.some((r:any)=>r.subject===ids.shareSubject),false);
 assert.equal((await A("PUT",base,{subject:ids.shareSubject,rule:"ask"})).status,200);
});

test("events (SSE): B receives nothing of A, V nothing about the unshared bot", async () => {
  const read = async (who: Who) => {
    const ctrl = new AbortController();
    const res = await api.request("/events", { headers: { cookie: jars[who] }, signal: ctrl.signal });
    const reader = res.body!.getReader();
    let got = "";
    const pump = (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; got += new TextDecoder().decode(value); } } catch { /* aborted */ } })();
    return { stop: async () => { ctrl.abort(); await reader.cancel().catch(() => {}); await pump; return got; } };
  };
  const b = await read("b");
  const v = await read("v");
  // A's activity: a message to each bot, a changed memory, a usage update, and a direct event for A.
  await A("POST", `/bots/${ids.bot2}/messages`, { text: "ALPHASECRET again" });
  await A("PATCH", `/memories/${ids.mem_bot2}`, { text: "ALPHASECRET changed" });
  emit(userA, { type: "usage" });
  await new Promise((r) => setTimeout(r, 800));
  const gotB = await b.stop();
  const gotV = await v.stop();
  assert.match(gotB, /"type":"hello"/, "B's stream was open");
  assert.ok(!leakIn(gotB) && !gotB.includes(ids.bot1) && !gotB.includes(ids.bot2), `B got: ${gotB.slice(0, 300)}`);
  assert.ok(!gotV.includes(ids.bot2) && !leakIn(gotV.replace(/"[^"]*ALPHASECRET One[^"]*"/g, "")), `V got: ${gotV.slice(0, 300)}`);
});

test("the automatic backup's routes (owner only): B and V get 403 on every one, and nothing of A's settings", async () => {
  const problems: string[] = [];
  const routes = discover().filter((r) => r.app === api && r.path.startsWith("/settings/backup"));
  assert.ok(routes.length >= 6, `found ${routes.length} backup routes`);
  for (const who of ["b", "v"] as const) {
    for (const r of routes) {
      const res = await call(api, who, methodOf(r.method), fill(r.path, "bot1"), { endpoint: "https://x.example", bucket: "abc-bucket", region: "x", accessKey: "k", secretKey: "s", recipient: "age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj", hour: 3, timezone: "UTC", keepDaily: 1, keepWeekly: 0 });
      if (res.status !== 403 || leakIn(res.text)) problems.push(`${who} ${r.key} → ${res.status} ${res.text.slice(0, 120)}`);
    }
  }
  assert.deepEqual(problems, []);
  // A sees the settings, never the keys.
  const mine = await A("GET", "/settings/backup");
  assert.equal(mine.status, 200);
  assert.equal(mine.json.bucket, "alphasecret-bucket");
  assert.ok(!mine.text.includes("ALPHASECRET-SK") && !mine.text.includes("ALPHASECRET-AK"));
});

test("Surveillance (sentinel/): owner only — B and V get 404 on every route and see nothing of A's incidents", async () => {
  const routes = discover().filter((r) => r.app === api && r.path.startsWith("/surveillance")).map((r) => r.key).sort();
  assert.deepEqual(routes, ["GET /surveillance", "GET /surveillance/settings", "POST /surveillance/incidents/:incidentId/ack", "POST /surveillance/scan", "PUT /surveillance/settings"]);
  const problems: string[] = [];
  for (const who of ["b", "v"] as const) {
    for (const r of discover().filter((x) => x.app === api && x.path.startsWith("/surveillance"))) {
      const res = await call(api, who, methodOf(r.method), fill(r.path, "bot1"), { minSeverity: "info" });
      if (res.status !== 404 || leakIn(res.text) || res.text.includes("a_incident")) problems.push(`${who} ${r.key} → ${res.status} ${res.text.slice(0, 120)}`);
    }
    assert.equal((await call(api, who, "GET", "/me")).json.sentinel, undefined);
  }
  assert.deepEqual(problems, []);
  assert.equal(q.get<{ acked_at: number | null }>("SELECT acked_at FROM sentinel_incidents WHERE id = 'a_incident'")!.acked_at, null, "nobody but A acknowledged it");
  // A, the server's owner, sees it — with the bot's name, since it is A's own bot.
  const mine = await A("GET", "/surveillance");
  assert.equal(mine.status, 200);
  assert.ok(mine.json.incidents.some((i: any) => i.id === "a_incident" && /ALPHASECRET One/.test(i.explanation)));
});

test("Annonces (announcements.ts): authors' routes are the owner's only (404 for B and V); readers see only what is theirs", async () => {
  const routes = discover().filter((r) => r.app === api && r.path.startsWith("/announcements")).map((r) => r.key).sort();
  assert.deepEqual(routes, ["GET /announcements", "GET /announcements-admin", "POST /announcements-admin", "POST /announcements-admin/:annId/archive", "POST /announcements-admin/preview", "POST /announcements/:annId/dismiss", "POST /announcements/seen", "PUT /announcements-admin/:annId", "PUT /announcements/prefs"]);
  const problems: string[] = [];
  const draft = { kind: "info", title: "Hello", body: "", audience: { type: "everyone" } };
  for (const who of ["b", "v"] as const) {
    for (const r of discover().filter((x) => x.app === api && x.path.startsWith("/announcements-admin"))) {
      const res = await call(api, who, methodOf(r.method), fill(r.path, "bot1"), draft);
      if (res.status !== 404 || leakIn(res.text)) problems.push(`${who} ${r.key} → ${res.status} ${res.text.slice(0, 120)}`);
    }
    const dis = await call(api, who, "POST", `/announcements/${ids.ann}/dismiss`, {});
    if (dis.status !== 404 || leakIn(dis.text)) problems.push(`${who} dismiss → ${dis.status}`);
    await call(api, who, "POST", "/announcements/seen", { ids: [ids.ann] });
    const feed = await call(api, who, "GET", "/announcements");
    if (feed.status !== 200 || leakIn(feed.text) || feed.text.includes(ids.ann) || feed.json.canAuthor !== false) problems.push(`${who} feed → ${feed.status} ${feed.text.slice(0, 160)}`);
  }
  assert.deepEqual(problems, []);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM announcement_reads WHERE announcement_id = ?", ids.ann)!.n, 0, "nobody but A marked it");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM announcements")!.n, 1, "B and V created nothing");
  const mine = await A("GET", "/announcements");
  assert.equal(mine.status, 200);
  assert.ok(mine.json.canAuthor && mine.json.items.some((i: any) => i.id === ids.ann));
});

test("Pause (agent/pause.ts): owner only — B and V get 404 on A's bots and section, and 'everything' pauses only their own", async () => {
  const routes = discover().filter((r) => r.app === api && /pause|resume/.test(r.path)).map((r) => r.key).sort();
  assert.deepEqual(routes, ["GET /pauses", "POST /bots/:id/pause", "POST /bots/:id/resume", "POST /pauses/all", "POST /sections/:id/pause", "POST /sections/:id/resume", "POST /v1/bot/pause", "POST /v1/bot/resume"]);
  for (const who of ["b", "v"] as const) {
    for (const bot of ["bot1", "bot2"] as const) {
      for (const action of ["pause", "resume"]) {
        const res = await call(api, who, "POST", `/bots/${ids[bot]}/${action}`, {});
        assert.equal(res.status, 404, `${who} ${action} ${bot}`);
        assert.ok(!leakIn(res.text));
      }
    }
    assert.equal((await call(api, who, "POST", "/sections/a_section/pause", {})).status, 404);
    assert.equal((await call(api, who, "PATCH", "/sections/a_section", { instructions: "outside" })).status, 404);
    // Their own "pause everything" and their own state: nothing of A's.
    assert.equal((await call(api, who, "POST", "/pauses/all", { paused: true })).status, 200);
    const mine = await call(api, who, "GET", "/pauses");
    assert.ok(!leakIn(mine.text) && !mine.text.includes(ids.bot1) && !mine.text.includes("a_section"));
    assert.equal((await call(api, who, "POST", "/pauses/all", { paused: false })).status, 200);
  }
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_pauses WHERE user_id = ?", userA)!.n, 0, "nothing of A's was paused");
  assert.equal((await A("GET", "/bots")).json.bots.find((b: any) => b.id === ids.bot1).pause, null);
});

test("Bot API keys (botapi.ts): A's key of bot1 reaches bot1 only; B's key reaches nothing of A; every /v1 route is covered", async () => {
  // "ALL /v1/*": the Deprecation / Sunset header middleware (botopenai.ts, L170), not a route.
  const v1 = discover().filter((r) => r.app === api && r.path.startsWith("/v1/") && r.method !== "ALL");
  assert.deepEqual(v1.map((r) => r.key).sort(), ["DELETE /v1/mcp", "DELETE /v1/sklubs-crm/mcp", "DELETE /v1/team/mcp", "GET /v1/bot", "GET /v1/bot/board-tasks", "GET /v1/bot/memories", "GET /v1/bot/messages", "GET /v1/bot/messages/:seq/wait", "GET /v1/bot/missions", "GET /v1/bot/tasks/:taskId", "GET /v1/mcp", "GET /v1/models", "GET /v1/openapi.json", "GET /v1/sklubs-crm/mcp", "GET /v1/team/mcp", "POST /v1/bot/attachments", "POST /v1/bot/board-tasks", "POST /v1/bot/messages", "POST /v1/bot/pause", "POST /v1/bot/resume", "POST /v1/bot/tasks", "POST /v1/chat/completions", "POST /v1/mcp", "POST /v1/sklubs-crm/mcp", "POST /v1/team/mcp"], "a new /v1 route must be added to this test");
  const withKey = (secret: string, method: string, url: string, body?: unknown) =>
    api.request(url, { method, headers: { "content-type": "application/json", authorization: `Bearer ${secret}`, accept: "application/json, text/event-stream" }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) }).then(async (r) => ({ status: r.status, text: await r.text() }));
  // B makes a key of B's own bot.
  const bBot = (await call(api, "b", "GET", "/bots")).json.bots[0].id;
  const bKey = (await call(api, "b", "POST", `/bots/${bBot}/api-keys`, { name: "B key", scopes: ["read", "write", "tasks"] })).json.secret as string;
  const problems: string[] = [];
  for (const r of v1) {
    const url = fill(r.path, "bot1").replace(/\?.*$/, "") + (r.path.endsWith("/wait") ? "?timeout=0" : "");
    const body = r.path === "/v1/mcp" ? { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } : r.path.endsWith("/tasks") ? { objective: "probe" } : { text: "probe" };
    const b = await withKey(bKey, methodOf(r.method), url, body);
    if (leakIn(b.text) || b.text.includes(ids.bot1) || b.text.includes(ids.bot2)) problems.push(`B's key: ${r.key} → ${b.status} LEAKS ${b.text.slice(0, 160)}`);
    const a = await withKey(ids.apisecret_bot1, methodOf(r.method), url, body);
    if (r.path === "/v1/sklubs-crm/mcp") {
      assert.equal(a.status, 401, "a bot key cannot reach the CRM MCP");
      assert.equal(b.status, 401, "another bot key cannot reach the CRM MCP");
    }
    if (a.text.includes(ids.bot2) || /ALPHASECRET Two/.test(a.text)) problems.push(`A's bot1 key: ${r.key} → ${a.status} reaches bot2 ${a.text.slice(0, 160)}`);
    if (a.status >= 500) problems.push(`A's bot1 key: ${r.key} → ${a.status}`);
  }
  assert.deepEqual(problems, []);
  // The keys' management routes: owner only (B and V were refused above); A's keys are intact and A's bots got no message from B.
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_api_keys WHERE user_id = ? AND revoked_at IS NULL", userA)!.n, 2);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id IN (?, ?) AND body LIKE '%\"B key\"%'", ids.bot1, ids.bot2)!.n, 0);
});

test("A's things are all still there (nothing B or V tried changed them)", async () => {
  const freeLlm = await A("GET", "/freellmapi");
  assert.equal(freeLlm.json.providers.find((item: { id: string }) => item.id === "openrouter").connected, true);
  assert.doesNotMatch(freeLlm.text, /ALPHASECRET FreeLLMAPI key/);
  const n = (sql: string, ...p: string[]) => q.get<{ n: number }>(sql, ...p)!.n;
  assert.equal(n("SELECT COUNT(*) AS n FROM portable_archives WHERE user_id = ?", userA), 2);
  for (const b of ["bot1", "bot2"] as const) {
    const root = `/bots/${ids[b]}`;
    for (const url of [`${root}/portable-import/previews/${ids[`preview_${b}`]}/${ids[`record_${b}`]}`, `${root}/portable-archives/${ids[`archive_${b}`]}`, `${root}/portable-archives/${ids[`archive_${b}`]}/download`]) {
      const mine = await A("GET", url);
      assert.equal(mine.status, 200, `${url}: ${mine.text}`);
      assert.equal(mine.json.record.nodes[0].message.text, "ALPHASECRET portable archive", "B and V left A's preview and archive intact");
    }
  }
  assert.equal(n("SELECT COUNT(*) AS n FROM bots WHERE user_id = ? AND kind = 'agent' AND name LIKE 'ALPHASECRET%'", userA), 2);
  assert.equal(n("SELECT COUNT(*) AS n FROM vault WHERE user_id = ?", userA), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM connectors WHERE user_id = ?", userA), 1);
  assert.equal(q.get<{status:string}>("SELECT status FROM composio_auth_attempts WHERE id=? AND user_id=?",ids.composioAttempt,userA)?.status,"pending","B and V could not revoke A's real Composio attempt");
  assert.equal(n("SELECT COUNT(*) AS n FROM memories WHERE id IN ('a_mem_bot1', 'a_mem_bot2')"), 2);
  assert.equal(n("SELECT COUNT(*) AS n FROM workspaces WHERE id = ?", ids.ws), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND role = 'viewer'", ids.ws, userV), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM bot_shares WHERE bot_id = ?", ids.bot1), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM bots WHERE user_id = ?", userB) >= 1, true);
  // The routes allowed to answer 200 to B (NOT_REVEALING) left A's things alone.
  assert.equal(n("SELECT COUNT(*) AS n FROM pages WHERE token IN (?, ?)", ids.page_bot1, ids.page_bot2), 2);
  assert.equal(n("SELECT COUNT(*) AS n FROM native_clients WHERE user_id = ?", userA), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM policies WHERE user_id = ?", userA), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM shared_computers WHERE id = 'a_shared'"), 1);
  assert.equal(n("SELECT COUNT(*) AS n FROM conversation_grants WHERE id = 'a_convgrant' AND state = 'active'"), 1, "B and V could not revoke A's conversation grant");
  assert.equal(q.get<{ name: string }>("SELECT name FROM workspaces WHERE id = ?", ids.ws)!.name, "ALPHASECRET Studio");
  assert.equal(q.get<{ bucket: string }>("SELECT bucket FROM instance_backup WHERE id = 1")?.bucket, "alphasecret-bucket");
  // Usage caps: A's cap and A's card are untouched.
  assert.equal(q.get<{ limit_value: number }>("SELECT limit_value FROM usage_caps WHERE user_id = ? AND bot_id = ?", userA, ids.bot1)?.limit_value, 7);
  assert.equal(q.get<{ status: string }>("SELECT status FROM usage_cap_stops WHERE id = 'a_capstop'")?.status, "pending");
  assert.equal(n("SELECT COUNT(*) AS n FROM secret_mask_rules WHERE id = 'a_maskrule' AND user_id = ?", userA), 1, "B and V could not remove A's masking rule");
  assert.equal(n("SELECT COUNT(*) AS n FROM published_templates WHERE id = ? AND user_id = ?", ids.pub, userA), 1, "B and V could not unpublish A's template");
});

test("usage caps: B can neither read nor set A's caps (nor cap A's bot), nor answer A's cap card", async () => {
  const B = (m: string, u: string, b?: unknown) => call(api, "b", m, u, b);
  const mine = await B("GET", "/usage/caps");
  assert.equal(mine.status, 200);
  assert.ok(!leakIn(mine.text) && !mine.text.includes(ids.bot1), "B's view shows nothing of A");
  assert.equal((await B("PUT", "/usage/caps", { botId: ids.bot1, period: "day", unit: "usd", limit: 1 })).status, 404);
  assert.equal((await B("POST", "/usage/caps/stops/a_capstop", { action: "continue" })).status, 404);
  assert.equal((await call(api, "v", "POST", "/usage/caps/stops/a_capstop", { action: "wait" })).status, 404, "a viewer of A's workspace neither");
  assert.equal((await call(api, "v", "PUT", "/usage/caps", { botId: ids.bot1, period: "day", unit: "usd", limit: 1 })).status, 404);
  assert.equal(q.get<{ limit_value: number }>("SELECT limit_value FROM usage_caps WHERE user_id = ? AND bot_id = ?", userA, ids.bot1)?.limit_value, 7);
  assert.equal(q.get<{ status: string }>("SELECT status FROM usage_cap_stops WHERE id = 'a_capstop'")?.status, "pending");
});

test("Aujourd'hui (today.ts): B sees nothing of A; V sees only the shared bot's chat-visible results, never the other bot nor A's lists or costs", async () => {
  const routes = discover().filter((r) => r.app === api && r.path.startsWith("/today")).map((r) => r.key).sort();
  assert.deepEqual(routes, ["GET /today", "GET /today/settings", "PUT /today/settings"]);
  // Something finished today on each bot, A's own records (task list, journal, usage) and an approval waiting on bot1.
  const now = Date.now();
  for (const b of ["bot1", "bot2"] as const) {
    q.run("INSERT INTO bot_goals (id, bot_id, user_id, generation, objective, status, max_rounds, evidence, created_at, updated_at) VALUES (?, ?, ?, 1, ?, 'complete', 5, 'ALPHASECRET evidence', ?, ?)", `a_done_${b}`, ids[b], userA, `ALPHASECRET goal done ${b}`, now, now);
    q.run("INSERT INTO tasks (id, bot_id, title, state, created_at, updated_at) VALUES (?, ?, 'ALPHASECRET task done', 'done', ?, ?)", `a_tdone_${b}`, ids[b], now, now);
    q.run("INSERT INTO action_journal (user_id, bot_id, at, tool, label, decision, status) VALUES (?, ?, ?, 'bot_email_send', 'ALPHASECRET email', 'words', 'done')", userA, ids[b], now);
  }
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd) VALUES (?, ?, ?, 'x:y', 5, 5, 0, 4.2)", userA, ids.bot1, now);
  const own = await A("GET", "/today");
  assert.equal(own.status, 200);
  assert.ok(own.text.includes("ALPHASECRET goal done bot2") && own.text.includes("ALPHASECRET email"), "A sees A's day");
  const b = await call(api, "b", "GET", "/today?date=");
  assert.equal(b.status, 200);
  assert.ok(!leakIn(b.text) && !b.text.includes(ids.bot1) && !b.text.includes(ids.bot2), `B got: ${b.text.slice(0, 200)}`);
  // Private conversations (the default): what was finished in A's chat stays there; « Communes » shows it to V.
  const apart = await call(api, "v", "GET", "/today");
  assert.deepEqual([apart.status, apart.json.done, leakIn(apart.text)], [200, [], false]);
  assert.equal((await A("PUT", `/bots/${ids.bot1}/member-chats`, { mode: "shared" })).status, 200);
  const v = await call(api, "v", "GET", "/today");
  assert.equal((await A("PUT", `/bots/${ids.bot1}/member-chats`, { mode: "private" })).status, 200);
  assert.equal(v.status, 200);
  assert.deepEqual(v.json.done.map((g: any) => g.botId), [ids.bot1]);
  assert.ok(v.text.includes("ALPHASECRET goal done bot1"));
  for (const s of [ids.bot2, "goal done bot2", "ALPHASECRET task done", "ALPHASECRET email", "a_appr_"]) assert.ok(!v.text.includes(s), `V saw ${s}`);
  assert.equal(v.json.cost.usd, 0, "V's own costs, not A's");
  assert.deepEqual(v.json.needs, [], "a viewer answers nothing for A");
  // Settings are per account: B's change is B's alone.
  assert.equal((await call(api, "b", "PUT", "/today/settings", { minutes: { goal: 1 }, digest: { enabled: true } })).status, 200);
  assert.equal((await A("GET", "/today")).json.minutes.table.goal, 30);
  assert.equal((await A("GET", "/today/settings")).json.digest.enabled, false);
});

test("Centre de commandement (command.ts): B sees nothing of A; V only the shared bot, without A's tasks, costs, incidents, computer or owner actions", async () => {
  const routes = discover().filter((r) => r.app === api && r.path.startsWith("/command")).map((r) => r.key).sort();
  assert.deepEqual(routes, ["GET /command", "GET /command/chief-of-staff", "GET /command/objectives", "PATCH /command/objectives/:id", "POST /command/objectives", "POST /command/objectives/:id/draft", "PUT /command/departments/:id/lead"]);
  const own = await A("GET", "/command");
  assert.equal(own.status, 200);
  const ownIds = own.json.cards.map((c: any) => c.botId);
  assert.ok(ownIds.includes(ids.bot1) && ownIds.includes(ids.bot2) && !ownIds.includes(ids.room), "A sees A's bots (not the group chat as a card)");
  assert.ok(own.json.cards.find((c: any) => c.botId === ids.bot2).incidents >= 1, "A sees A's incidents");
  const b = await call(api, "b", "GET", "/command");
  assert.equal(b.status, 200);
  assert.ok(!leakIn(b.text) && !b.text.includes(ids.bot1) && !b.text.includes(ids.bot2) && !b.text.includes(ids.room), `B got: ${b.text.slice(0, 200)}`);
  const v = await call(api, "v", "GET", "/command");
  assert.equal(v.status, 200);
  // V's own first bot, and of A's only the shared one.
  assert.deepEqual(v.json.cards.filter((c: any) => c.shared).map((c: any) => c.botId), [ids.bot1]);
  const c = v.json.cards.find((x: any) => x.botId === ids.bot1);
  assert.equal(c.usage, null);
  assert.equal(c.incidents, null);
  assert.equal(c.computer, null);
  assert.deepEqual(c.can, { pause: false, stop: false, chat: true, computer: false, incidents: false });
  for (const s of [ids.bot2, ids.room, "ALPHASECRET Two", "ALPHASECRET Room", "ALPHASECRET task", "ALPHASECRET failure", "echo ALPHASECRET"]) assert.ok(!v.text.includes(s), `V saw ${s}`);
  assert.equal(v.json.kpis.incidents, 0);
  assert.equal(v.json.kpis.usage.usd, 0, "V's own consumption, not A's");
});

test("public sign-up (publicsignup.ts): the landing data, the first run and the verification routes only touch the caller", async () => {
  const routes = discover().filter((r) => r.app === api && /^\/(public\/|onboarding\/|account\/verify-email|auth\/verify-email)/.test(r.path)).map((r) => r.key).sort();
  assert.deepEqual(routes, ["GET /public/landing", "POST /account/verify-email/resend", "POST /auth/verify-email", "POST /onboarding/commit", "POST /onboarding/skip"]);
  const aBots = q.all<{ id: string; name: string }>("SELECT id, name FROM bots WHERE user_id = ? ORDER BY id", userA);
  // The landing page's data is public and says nothing of anyone (templates and plans only).
  const landing = await call(api, null, "GET", "/public/landing");
  assert.equal(landing.status, 200);
  assert.ok(!leakIn(landing.text) && !landing.text.includes(ids.bot1));
  // B's first run creates B's bots (or meets B's plan limit), never A's; a second one is refused.
  const first = await call(api, "b", "POST", "/onboarding/commit", { template: "secretariat", name: "Alphasecret clone" });
  assert.ok([200, 403].includes(first.status), first.text);
  assert.ok(!first.text.includes(userA) && !first.text.includes(ids.bot1));
  if (first.status === 200) assert.equal(q.get<{ user_id: string }>("SELECT user_id FROM bots WHERE id = ?", first.json.botId)!.user_id, userB);
  assert.equal((await call(api, "b", "POST", "/onboarding/skip")).status, 200);
  assert.equal((await call(api, "b", "POST", "/onboarding/commit", { template: "secretariat" })).status, 409);
  // A verification link cannot be guessed, and resending is about the caller only (B is not held: nothing to confirm).
  assert.equal((await call(api, "b", "POST", "/auth/verify-email", { token: "not-a-real-token" })).status, 400);
  const resend = await call(api, "b", "POST", "/account/verify-email/resend");
  assert.equal(resend.status, 200); assert.equal(resend.json.verified, true);
  assert.deepEqual(q.all<{ id: string; name: string }>("SELECT id, name FROM bots WHERE user_id = ? ORDER BY id", userA), aBots, "A's bots are untouched");
});

test("mandatory e-mail verification: an unconfirmed account gets 403 email_unverified on EVERY session route but the few that let it confirm, sign out, export or leave", async () => {
  const { users: userStore } = await import("../src/store.js");
  const { createSession } = await import("../src/auth.js");
  const ps = await import("../src/publicsignup.js");
  // U: a new public account that has not opened its link yet (verification on: EMAIL_VERIFICATION not 0).
  const u = userStore.create("ursula.unverified@example.com", "Ursula", "x", "en");
  q.run("UPDATE users SET email_verify_pending = 1, first_bot = 'null' WHERE id = ?", u.id);
  const saved = process.env.EMAIL_VERIFICATION;
  delete process.env.EMAIL_VERIFICATION;
  const cookie = `${SESSION_COOKIE}=${createSession(u.id).token}`;
  try {
    assert.equal(ps.emailGateBlocks(u.id), true);
    assert.equal(ps.emailGateBlocks(userA), false, "the owner is never held");
    const asU = async (method: string, url: string) => {
      const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie, ...(url.startsWith("/connectors/composio/") ? {"x-sklubot-account":u.id} : {}) }, body: method === "GET" || method === "HEAD" ? undefined : "{}" });
      const text = method === "HEAD" ? "" : await res.text();
      let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, json, text };
    };
    const problems: string[] = [];
    let held = 0, allowed = 0;
    for (const r of discover().filter((x) => x.app === api)) {
      // Only routes behind the session check: those that answer 401 to nobody (the public ones are tested above).
      const anon = await call(api, null, methodOf(r.method), fill(r.path, "bot1"), {});
      if (anon.status !== 401 || BOT_KEY(r.key) || PUBLIC.has(r.key)) continue;
      const method = methodOf(r.method);
      if (method === "GET" && r.path === "/events") { if (ps.emailGateAllows("GET", "/events")) problems.push("events allowed"); held++; continue; }
      const res = await asU(method, fill(r.path, "bot1"));
      if (leakIn(res.text)) problems.push(`${r.key} LEAKS`);
      if (ps.emailGateAllows(method, r.path)) {
        allowed++;
        if (res.json?.code === "email_unverified") problems.push(`${r.key} should stay open to a held account`);
      } else {
        held++;
        if (res.status !== 403 || res.json?.code !== "email_unverified") problems.push(`${r.key} → ${res.status} ${res.text.slice(0, 100)} (expected 403 email_unverified)`);
      }
    }
    assert.deepEqual(problems, []);
    assert.ok(held > 200, `held on ${held} routes`);
    assert.deepEqual(allowed, 8, "resend, the address (read, change, cancel), delete, export, language");
    // What it may do: read itself (with the deadline), resend (no SMTP here: says so), its language; nothing was created.
    const me = await asU("GET", "/me");
    assert.equal(me.json.user.emailUnverified, true);
    assert.ok(me.json.user.emailVerifyDeadline > Date.now());
    assert.equal((await asU("POST", "/account/verify-email/resend")).status, 409);
    assert.equal((await asU("PUT", "/prefs")).status, 200);
    assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bots WHERE user_id = ?", u.id)!.n, 0, "no bot before verification");
    // Confirmed: everything opens, and the first bot appears.
    ps.markVerified(u.id);
    const after = await asU("GET", "/bots");
    assert.equal(after.status, 200);
    assert.equal(after.json.bots.filter((b: any) => b.primary).length, 1, "the first bot is made once the address is proven");
  } finally {
    if (saved === undefined) delete process.env.EMAIL_VERIFICATION; else process.env.EMAIL_VERIFICATION = saved;
  }
});

test("« Écouter » (POST /bots/:id/rows/:seq/speak): a reply is heard by whoever may read the chat, through its owner's voice only", async () => {
  const reply = (await A("GET", `/bots/${ids.bot1}/rows`)).json.rows.find((r: any) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming).seq;
  // A (no speech service on this server): the app is told to use the browser's own voice; nothing of A in the answer to V.
  const own = await A("POST", `/bots/${ids.bot1}/rows/${reply}/speak`, {});
  assert.equal(own.status, 409);
  assert.equal(own.json.code, "no_tts");
  const v = await call(api, "v", "POST", `/bots/${ids.bot1}/rows/${reply}/speak`, {});
  assert.equal(v.status, 404, "private conversations (the default): this reply is not in the viewer's");
  assert.ok(!leakIn(v.text));
  // « Communes »: the viewer reads the bot's one conversation, so may listen to it.
  assert.equal((await A("PUT", `/bots/${ids.bot1}/member-chats`, { mode: "shared" })).status, 200);
  const shared = await call(api, "v", "POST", `/bots/${ids.bot1}/rows/${reply}/speak`, {});
  assert.equal((await A("PUT", `/bots/${ids.bot1}/member-chats`, { mode: "private" })).status, 200);
  assert.equal(shared.status, 409);
  assert.ok(!leakIn(shared.text));
  // B, a stranger, and V on the bot that is not shared: as if it did not exist.
  for (const [who, bot] of [["b", ids.bot1], ["b", ids.bot2], ["v", ids.bot2]] as const) {
    const r = await call(api, who, "POST", `/bots/${bot}/rows/${reply}/speak`, {});
    assert.equal(r.status, 404);
    assert.ok(!leakIn(r.text));
  }
});

test("dictation (POST /voice/transcribe?bot=): only someone who may talk to the bot uses its owner's speech services", async () => {
  // B, a stranger: A's bots do not exist for them. V, a viewer: sees bot1 but may not talk to it; bot2 is not shared.
  assert.equal((await call(api, "b", "POST", `/voice/transcribe?bot=${ids.bot1}`, {})).status, 404);
  assert.equal((await call(api, "v", "POST", `/voice/transcribe?bot=${ids.bot1}`, {})).status, 403);
  assert.equal((await call(api, "v", "POST", `/voice/transcribe?bot=${ids.bot2}`, {})).status, 404);
  for (const who of ["b", "v"] as const) assert.ok(!MARK.test((await call(api, who, "POST", `/voice/transcribe?bot=${ids.bot1}`, {})).text));
  // Without a session, nothing.
  assert.equal((await call(api, null, "POST", "/voice/transcribe", {})).status, 401);
});

test("no two routes share the same method and path (a later one would be shadowed)", () => {
  const seen = new Map<string, number>();
  for (const r of discover()) { const k = `${r.app === api ? "api" : "site"} ${r.key}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
  assert.deepEqual([...seen].filter(([, n]) => n > 1).map(([k]) => k), []);
});


test("Composio authorization evidence is personal, and only its owner can revoke it locally", async () => {
  const url = "/connectors/composio/connections/" + ids.composioAttempt;
  for (const who of ["b","v"] as const) {
    const list=await call(api,who,"GET","/connectors/composio/connections");
    assert.equal(list.status,200);assert.deepEqual(list.json.items,[]);assert.equal(leakIn(list.text),false);
    const revoked=await call(api,who,"DELETE",url);assert.equal(revoked.status,404);assert.equal(leakIn(revoked.text),false);
  }
  const stale=await api.request(url,{method:"DELETE",headers:{cookie:jars.b,origin:ORIGIN,host:"bots.example.test","x-sklubot-account":userA}});
  assert.equal(stale.status,409,"foreign account header cannot impersonate the owner");
  assert.equal(q.get<{status:string}>("SELECT status FROM composio_auth_attempts WHERE id=?",ids.composioAttempt)?.status,"pending");
  const revoked=await A("DELETE",url);
  assert.equal(revoked.status,200);assert.equal(revoked.json.status,"revoked_locally");assert.equal(revoked.json.providerRevoked,false);assert.equal(revoked.json.executionAvailable,false);
  assert.doesNotMatch(revoked.text,MARK,"provider identifiers stay private");
});
