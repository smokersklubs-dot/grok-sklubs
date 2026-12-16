import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art-collab-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = origin;
process.env.EMAIL_VERIFICATION = "0";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { api, site } = await import("../src/routes.js");
const { bots, users, pages } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { workspaces } = await import("../src/workspaces.js");
const { initComputer } = await import("../src/computer.js");
await initComputer();

function account(name: string) {
  const user = users.create(name + "@example.test", name, "unused-test-hash", "en");
  const bot = bots.create(user.id, { name: "Tool" });
  const cookie = `${SESSION_COOKIE}=${createSession(user.id).token}`;
  return { user, bot, cookie };
}

async function call(cookie: string, url: string, method = "GET", data?: unknown, expected = 200) {
  const response = await api.request(url, {
    method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const body = await response.text();
  assert.equal(response.status, expected, `${method} ${url} → ${response.status} ${body.slice(0, 100)}`);
  if (expected === 200) return JSON.parse(body);
}
const preview = (url: string) => site.request(url, { headers: { host: "bots.example.test" } });

test("sessions, role boundaries, scoped storage, reviewed edits, clean copy and guest preview revocation", async () => {
  const owner = account("Alice"), guest = account("Bob");
  const ws = workspaces.create(owner.user.id, "Study");
  q.run("INSERT INTO workspace_members(workspace_id,user_id,role,created_at) VALUES (?,?,'member',?)", ws.id, guest.user.id, Date.now());
  const html = "<h1>v1</h1>";
  const result = publishPage({ name: "artifact-hello", title: "Test", html, visibility: "private",
    files: [{ path: "style.css", content: "body{}" }] }, owner, true);
  assert.ok(!result.isError, result.content);
  const page = pages.forPath(owner.bot.id, "artifacts/artifact-hello.html", origin)!;
  const root = "/pages/" + page.token;
  const collaboration = root + "/collaboration";
  const personal = root + "/data/personal", shared = root + "/data/shared";
  const grant = (role: string | null) => call(owner.cookie, collaboration, "POST", { userId: guest.user.id, role });
  const saved = { value: "private-x", revision: 0 };
  await call("", personal, "GET", undefined, 401);
  await call(guest.cookie, collaboration, "GET", undefined, 404);
  await call(owner.cookie, personal, "PUT", saved);
  await call(owner.cookie, shared, "PUT", { value: { apiKey: "sensitive" }, revision: 0 }, 400);
  await call(owner.cookie, shared, "PUT", { value: ["sk-" + "0".repeat(24)], revision: 0 }, 400);
  await grant("viewer");
  assert.equal((await call(guest.cookie, "/artifact-invitations")).artifacts[0].token, page.token);
  const view = await call(guest.cookie, collaboration);
  assert.equal(view.source, null);
  await call(guest.cookie, collaboration, "POST", { userId: guest.user.id, role: "editor" }, 404);
  assert.equal(await (await preview(view.preview)).text(), html);
  assert.equal((await preview(view.preview + "style.css")).status, 200);
  assert.equal((await call(guest.cookie, personal)).value, null);
  await call(guest.cookie, personal, "PUT", { value: "private-y", revision: 0 });
  assert.equal((await call(owner.cookie, personal)).value, saved.value);
  await call(guest.cookie, shared, "PUT", saved, 403);
  await call(guest.cookie, root + "/comments", "POST", { text: "Hello" }, 403);
  await grant("editor");
  assert.equal((await preview(view.preview)).status, 404);
  await call(guest.cookie, shared, "PUT", { value: 42, revision: 0 });
  await call(owner.cookie, shared, "PUT", saved, 409);
  assert.equal((await call(owner.cookie, shared)).value, 42);
  await call(guest.cookie, root + "/comments", "POST", { text: "Hello" });
  const current = await call(guest.cookie, collaboration);
  assert.equal(current.source, html);
  const text = "<h1>v2</h1>";
  await call(guest.cookie, root + "/proposals", "POST", { version: current.version, text });
  const review = await call(owner.cookie, collaboration);
  assert.equal(review.source, html);
  assert.equal(review.comments[0].text, "Hello");
  const proposal = root + "/proposals/" + review.proposals[0].id;
  await call(guest.cookie, proposal, "POST", { accept: true }, 404);
  await call(owner.cookie, proposal, "POST", { accept: true });
  assert.equal((await call(owner.cookie, collaboration)).source, text);
  await call(guest.cookie, shared + "?version=" + current.version, "PUT", { value: 50, revision: 1 }, 409);
  const copy = await call(guest.cookie, root + "/duplicate", "POST", { botId: guest.bot.id });
  assert.notEqual(copy.token, page.token);
  assert.equal(pages.byToken(copy.token, origin)?.visibility, "private");
  const copied = "/pages/" + copy.token;
  assert.equal((await call(guest.cookie, copied + "/data/shared")).value, null);
  assert.equal((await call(guest.cookie, copied + "/data/personal")).value, null);
  const copyState = await call(guest.cookie, copied + "/collaboration");
  assert.equal(copyState.source, text);
  assert.deepEqual(copyState.comments, []);
  await call(owner.cookie, copied + "/collaboration", "GET", undefined, 404);
  await grant(null);
  assert.equal((await preview(current.preview)).status, 404);
  assert.equal((await preview(current.preview + "style.css")).status, 404);
  await call(guest.cookie, shared, "GET", undefined, 404);
  assert.deepEqual((await call(guest.cookie, "/artifact-invitations")).artifacts, []);
  await grant("viewer");
  assert.equal((await preview(current.preview)).status, 404);
  assert.deepEqual(await call(guest.cookie, personal), { value: null, revision: 0 });
});
