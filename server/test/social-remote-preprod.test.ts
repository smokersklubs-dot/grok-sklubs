// SS24: the qualification-server mode (SOCIAL_REMOTE_NETWORKS) end to end on the real routes and on-disk database, with
// the sandbox network standing in for a real one: an approved post is published once, then a new process on the same
// database (a server restart) neither publishes it again nor loses it. Two separate processes, like a real restart.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // child processes import ./src/... from here, whatever the caller's cwd

test("qualification mode: approved post published once, nothing replayed or lost after a restart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-social-preprod-"));
  const env = { ...process.env, DATA_DIR: dir, DB_PATH: path.join(dir, "preprod.db"), SESSION_SECRET: "ss24-preprod-test-not-production",
    NO_SCHEDULER: "1", SHELL_ENABLED: "0", EMAIL_VERIFICATION: "0", SOCIAL_SANDBOX: "1", SOCIAL_REMOTE_NETWORKS: "sandbox", OPEN_SIGNUP: "0" };
  const run = (source: string) => {
    const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source], { cwd: SERVER_DIR, env, encoding: "utf8", timeout: 60000 });
    assert.equal(child.status, 0, child.error?.message ?? child.stderr ?? child.stdout);
    return JSON.parse(child.stdout.trim().split("\n").pop()!);
  };
  try {
    const first = run(`
      const { api } = await import("./src/routes.ts");
      const { users, bots } = await import("./src/store.ts");
      const { builtinTools } = await import("./src/agent/tools.ts");
      const { createSession, SESSION_COOKIE } = await import("./src/auth.ts");
      const { social, publisher } = await import("./src/social-service.ts");
      const { sandboxState } = await import("./src/social-net-sandbox.ts");
      const u = users.create("ss24@example.invalid", "Fixture", "unused-test-hash");
      const cookie = SESSION_COOKIE + "=" + createSession(u.id).token;
      const call = async (method, route, payload) => {
        const r = await api.request(route, { method, headers: { cookie, ...(payload ? { "content-type": "application/json" } : {}) }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
        return { status: r.status, json: await r.json().catch(() => null) };
      };
      const overview = await call("GET", "/social/overview");
      const blocked = await call("POST", "/social/connect/linkedin", {});
      const connected = await call("POST", "/social/connect/sandbox", { name: "Qualif" });
      const acc = connected.json.accounts[0];
      const bot = bots.create(u.id, { name: "Fixture agent" });
      const agentTools = builtinTools({ owner: u.id });
      const draft = agentTools.find(t=>t.spec.name==="social_draft_create");
      const made = await draft.run({ text: "Publication de test SS24", scheduledAt: new Date(Date.now() - 60000).toISOString(), accounts: [acc.id] }, { bot, user: u, depth: 0, origin: "user", signal: AbortSignal.timeout(6000) });
      const id = JSON.parse(made.content).id;
      const created = await call("GET", "/social/posts/" + id);
      const asked = await call("POST", "/social/posts/" + id + "/request-approval");
      const missingHash = await call("POST", "/social/posts/" + id + "/approve", {});
      const staleHash = await call("POST", "/social/posts/" + id + "/approve", { expectHash: { [acc.id]: "0".repeat(64) } });
      const approved = await call("POST", "/social/posts/" + id + "/approve", { expectHash: { [acc.id]: asked.json.post.deliveries[0].contentHash } });
      const ticks = await publisher.tick();
      const after = await call("GET", "/social/posts/" + id);
      console.log(JSON.stringify({ uid: u.id, id, remote: overview.json.remoteEnabled, networks: overview.json.networks.map((n) => n.id), blocked: blocked.status,
        created: created.status, connected: connected.status, creator: created.json.post.createdBy, missingHash: missingHash.status, staleHash: staleHash.status, asked: asked.status, approved: approved.status, ticks, sent: sandboxState.posts.length,
        deliveries: after.json.post.deliveries.map((d) => ({ status: d.status, externalId: d.externalId })) }));
    `);
    assert.equal(first.remote, true);
    assert.deepEqual(first.networks, ["sandbox"], "only the listed network is offered");
    assert.equal(first.blocked, 403, "a network outside the list cannot be connected");
    assert.deepEqual([first.connected, first.created, first.missingHash, first.staleHash, first.asked, first.approved], [200, 200, 409, 409, 200, 200]);
    assert.match(first.creator, /^agent:/);
    assert.deepEqual(first.ticks, ["published"]);
    assert.equal(first.sent, 1);
    assert.equal(first.deliveries.length, 1);
    assert.equal(first.deliveries[0].status, "published");
    assert.ok(first.deliveries[0].externalId);

    const second = run(`
      const { social, publisher } = await import("./src/social-service.ts");
      const { sandboxState } = await import("./src/social-net-sandbox.ts");
      const ticks = await publisher.tick();
      const post = social.posts.view(${JSON.stringify(first.uid)}, ${JSON.stringify(first.id)});
      console.log(JSON.stringify({ ticks, calls: sandboxState.calls, deliveries: post.deliveries.map((d) => ({ status: d.status, externalId: d.externalId })) }));
    `);
    assert.deepEqual(second.ticks, [], "nothing to redo after the restart");
    assert.equal(second.calls, 0, "the network was not called again");
    assert.deepEqual(second.deliveries, first.deliveries, "the published delivery is kept as it was");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
