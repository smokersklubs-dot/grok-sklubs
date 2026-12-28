// FIN03: real authenticated Hono routes and canonical on-disk database, no network providers.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "sklubot-fin03-social-http-"));
process.env.DATA_DIR = dir;
process.env.DB_PATH = path.join(dir, "qualification.db");
process.env.SESSION_SECRET = "fin03-social-test-secret-not-production";
process.env.NO_SCHEDULER = "1";
process.env.SHELL_ENABLED = "0";
process.env.EMAIL_VERIFICATION = "0";

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { createSocialStore } = await import("../src/social-store.js");

test("FIN03 native Social Studio: authenticated local CRUD, ownership, stale edits, durable storage and fail-closed external actions", async () => {
  const a = users.create("fin03-a@example.invalid", "Fixture A", "unused-test-hash");
  const b = users.create("fin03-b@example.invalid", "Fixture B", "unused-test-hash");
  const ta = createSession(a.id).token, tb = createSession(b.id).token;
  async function req(method: string, route: string, token?: string, payload?: object, extra: Record<string,string> = {}) {
    const headers: Record<string,string> = { ...extra };
    if (token) headers.cookie = SESSION_COOKIE + "=" + token;
    if (payload !== undefined) headers["content-type"] = "application/json";
    return api.request(route, { method, headers, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  }
  async function json(method: string, route: string, token: string, expected: number, payload?: object) {
    const response = await req(method, route, token, payload);
    assert.equal(response.status, expected, method + " " + route);
    return response.json();
  }

  assert.equal((await req("GET", "/social/overview")).status, 401);
  assert.equal((await req("GET", "/social/overview", ta, undefined, { "x-sklubot-account": b.id })).status, 409);
  assert.equal((await req("POST", "/social/posts", ta, { text: "blocked" }, { origin: "https://foreign.invalid" })).status, 403);
  const overview = await json("GET", "/social/overview", ta, 200);
  assert.equal(overview.remoteEnabled, false);
  assert.equal(overview.agentToolsEnabled, true, "local draft tools are available even without a remote network");
  const campaign = await json("POST", "/social/campaigns", ta, 201, { name: "Qualification fixture" });
  await json("PUT", "/social/campaigns/" + campaign.id, tb, 404, { name: "forbidden" });
  await json("POST", "/social/posts", tb, 404, { text: "forbidden", campaignId: campaign.id });
  const created = (await json("POST", "/social/posts", ta, 201, {
    title: "Test draft", text: "Initial", campaignId: campaign.id,
    scheduledAt: "2030-01-01T10:00:00.000Z",
  })).post;
  const route = "/social/posts/" + created.id;
  assert.equal(created.status, "draft");
  assert.deepEqual(created.deliveries, []);
  assert.equal((await json("GET", "/social/posts", tb, 200)).posts.length, 0);
  assert.equal((await json("GET", "/social/campaigns", tb, 200)).campaigns.length, 0);
  await json("GET", route, tb, 404);
  await json("PUT", route, tb, 404, { expectedRevision: created.revision, text: "forbidden" });
  await json("DELETE", route, tb, 404);
  const edited = (await json("PUT", route, ta, 200, { expectedRevision: created.revision, text: "Persisted revision" })).post;
  assert.equal(edited.revision, created.revision + 1);
  const stale = await json("PUT", route, ta, 409, { expectedRevision: created.revision, text: "stale overwrite" });
  assert.equal(stale.code, "stale");
  assert.equal((await json("GET", route, ta, 200)).post.text, "Persisted revision");
  assert.match((await req("GET", route, ta)).headers.get("cache-control") ?? "", /no-store/);
  const filtered = await json("GET", "/social/posts?campaign=" + campaign.id, ta, 200);
  assert.deepEqual(filtered.posts.map((p: { id: string }) => p.id), [created.id]);

  for (const [method, endpoint] of [
    ["POST", "/social/connect/bluesky"], ["GET", "/social/oauth/callback"],
    ["PUT", "/social/apps/bluesky"], ["POST", route + "/request-approval"],
    ["POST", route + "/approve"], ["POST", route + "/metrics"],
    ["DELETE", route + "/remote/fake"], ["POST", "/social/import-sm01"],
  ]) {
    const denied = await json(method, endpoint, ta, 403);
    assert.equal(denied.code, "social_local_only");
  }
  await json("POST", "/social/media", ta, 400, { url: "https://foreign.invalid/image.png" });
  assert.equal((await req("GET", "/social/media/missing/preview", ta)).status, 404);
  // Opt-in remote (SOCIAL_REMOTE_NETWORKS=bluesky): admission opens for the listed network only;
  // field validation still applies (400, no longer the local-only 403), other networks stay closed.
  process.env.SOCIAL_REMOTE_NETWORKS = "bluesky";
  try {
    const on = await json("GET", "/social/overview", ta, 200);
    assert.equal(on.remoteEnabled, true);
    assert.equal(on.agentToolsEnabled, true);
    assert.equal(on.networks.length, 1);
    assert.equal(on.networks[0].id, "bluesky");
    const conn = await json("POST", "/social/connect/bluesky", ta, 400, {});
    assert.notEqual(conn.code, "social_local_only");
    const other = await json("POST", "/social/connect/facebook", ta, 403);
    assert.equal(other.code, "social_local_only");
  } finally { delete process.env.SOCIAL_REMOTE_NETWORKS; }
  assert.equal((await json("GET", "/social/audit", tb, 200)).audit.length, 0);
  const audit = (await json("GET", "/social/audit", ta, 200)).audit;
  assert.ok(audit.some((e: { action: string; target: string }) => e.action === "post.update" && e.target === created.id));

  // A separately opened SQLite connection must see the committed revision (not React state or an in-memory store).
  const reopened = new DatabaseSync(path.join(dir, "qualification.db"), { readOnly: true });
  try {
    const restored = createSocialStore(reopened);
    const persisted = restored.posts.view(a.id, created.id);
    assert.equal(persisted?.text, "Persisted revision");
    assert.equal(persisted?.revision, edited.revision);
    assert.equal(persisted?.campaignId, campaign.id);
    assert.equal(restored.posts.view(b.id, created.id), null);
    assert.equal(reopened.prepare("SELECT COUNT(*) AS n FROM social_deliveries").get()?.n, 0);
    assert.equal(reopened.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    assert.deepEqual(reopened.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { reopened.close(); }

  await json("DELETE", route, ta, 200);
  await json("GET", route, ta, 404);
  await json("DELETE", "/social/campaigns/" + campaign.id, ta, 200);
  assert.deepEqual((await json("GET", "/social/campaigns", ta, 200)).campaigns, []);
});
