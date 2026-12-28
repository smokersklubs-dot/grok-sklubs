import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { UserRecord } from "../src/store.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-crm-test-"));
process.env.SESSION_SECRET = "sklubot-crm-test-secret-sklubot-crm";
process.env.PUBLIC_URL = "https://sklubot.example.test";
process.env.COMPUTER = "browser";
process.env.NO_SCHEDULER = "1";

const { createSession, dropSession, SESSION_COOKIE, userForToken } = await import("../src/auth.js");
const { bots, rows, users } = await import("../src/store.js");
const { createSklubsCrm, registerSklubsCrmRoutes } = await import("../src/sklubs-crm.js");
const { executePrivateCrmCommand, isCrmCommand } = await import("../src/sklubs-crm-command.js");
const { crmIntent } = await import("../src/sklubs-crm-intent.js");
const { sendOnce } = await import("../src/sendkeys.js");
const { HttpError } = await import("../src/routeinput.js");
const { invites, shares, workspaces } = await import("../src/workspaces.js");

// The first account owns the server. Its role must not grant access to this separate connector.
const outsider = users.create("autre@example.test", "Troisième compte", "unused-test-hash");
const owner = users.create("proprietaire@example.test", "Compte CRM de recette", "unused-test-hash");
const charley = users.create("charley@example.test", "Charley de recette", "unused-test-hash");
const ownerToken = "sks_" + "a".repeat(64);
const charleyToken = "sks_" + "b".repeat(64);
const env = {
  SKLUBOT_CRM_ORIGIN: "https://crm.example.test",
  SKLUBOT_CRM_OWNER_ID: owner.id,
  SKLUBOT_CRM_OWNER_TOKEN: ownerToken,
  SKLUBOT_CRM_CHARLEY_ID: charley.id,
  SKLUBOT_CRM_CHARLEY_EMAIL: charley.email,
  SKLUBOT_CRM_CHARLEY_TOKEN: charleyToken,
};
const id = "b51b76be-8f66-44fb-b464-de31c5c090b5";
const route = `/crm/clients/${id}`;
const fixture = { id, name: "Client fictif", status: "active", email: "private@example.test" };
const summary = "Le client fictif demande un nouvel échantillon.";

function setup(config: NodeJS.ProcessEnv = env, record = fixture, loseReply = false, pages = [[record]]) {
  const api = new Hono<{ Variables: { user: UserRecord } }>();
  const calls: Request[] = [];
  const proposals: { id: string; bearer: string; summary: string; action: "client_request"; status: "pending" }[] = [];
  const crm = new Hono();
  crm.get("/api/ai/read/records/brands", (c) => {
    const bearer = c.req.header("authorization");
    if (bearer !== `Bearer ${ownerToken}` && bearer !== `Bearer ${charleyToken}`) return c.json({}, 401);
    let offset = 0;
    for (const [index, items] of pages.entries()) {
      if (String(offset) === c.req.query("offset")) {
        return c.json({ items, nextOffset: index + 1 < pages.length ? offset + items.length : null });
      }
      offset += items.length;
    }
    return c.json({}, 400);
  });
  crm.get(`/api/ai/read/records/brands/${id}`, (c) => {
    const bearer = c.req.header("authorization");
    if (bearer !== `Bearer ${ownerToken}` && bearer !== `Bearer ${charleyToken}`) return c.json({}, 401);
    return c.json(record);
  });
  crm.post("/api/ai/proposals", async (c) => {
    const bearer = c.req.header("authorization");
    if (bearer !== `Bearer ${ownerToken}` && bearer !== `Bearer ${charleyToken}`) return c.json({}, 401);
    const body = await c.req.json();
    assert.deepEqual(Object.keys(body).sort(), ["action", "payload", "title"]);
    assert.equal(body.action, "client_request");
    assert.equal(body.payload.brandId, id);
    assert.equal(body.payload.summary, summary);
    const proposal = { id: randomUUID(), bearer, summary: body.payload.summary as string, action: "client_request", status: "pending" } as const;
    proposals.push(proposal);
    return c.json({ id: proposal.id, action: proposal.action, status: proposal.status }, 201);
  });
  api.use("*", async (c, next) => {
    const user = userForToken(getCookie(c, SESSION_COOKIE));
    if (!user) return c.json({ error: "Please sign in." }, 401);
    c.set("user", user);
    await next();
  });
  const connector = createSklubsCrm(config, async (input, init) => {
    const request = new Request(input, init);
    calls.push(request);
    const response = await crm.request(request);
    if (loseReply && request.method === "POST") throw new Error("Connection closed after the mock CRM stored the proposal");
    return response;
  });
  registerSklubsCrmRoutes(api, connector);
  api.post("/bots/:id/messages", (c) => sendOnce(c, c.req.param("id"), async () => {
    const body = await c.req.json<{text:string}>();
    return c.json({row:await executePrivateCrmCommand(c, c.req.param("id"), body.text, () => 0, connector)});
  }));
  api.onError((error,c) => error instanceof HttpError ? c.json({error:error.message},error.status) : c.json({error:error.message},500));
  return { api, calls, connector, proposals };
}

const cookie = (token: string) => `${SESSION_COOKIE}=${token}`;

function shareWithCrmAccounts(bot: ReturnType<typeof bots.create>) {
  const workspace = workspaces.create(bot.userId, "Espace CRM de recette");
  for (const user of [owner, charley]) {
    const invitation = invites.create(workspace.id, bot.userId, user.email, "member");
    const token = new URL(invitation.link!).searchParams.get("invite")!;
    invites.accept(token, user.id);
  }
  shares.set(bot, bot.userId, { workspaceId: workspace.id, access: "all" });
  return workspace;
}

test("private CRM routing is opt-in per signed-in account; explicit slash commands never leak to a model", () => {
  const { connector, calls } = setup();
  const ordinary = "Trouve le client Camille.";
  assert.equal(isCrmCommand(ordinary, owner, connector), true);
  assert.equal(isCrmCommand(ordinary, charley, connector), true);
  assert.equal(isCrmCommand(ordinary, outsider, connector), false);
  assert.equal(isCrmCommand(ordinary, owner, setup({}).connector), false);
  assert.equal(isCrmCommand("/crm " + id, outsider, connector), true, "still refuse explicit private commands in the protected handler");
  assert.deepEqual(calls, [], "checking access never contacts the private server");
});

test("the two authenticated accounts read a private CRM card with their own credentials", async () => {
  const { api, calls } = setup();
  const allowed = [createSession(owner.id), createSession(charley.id)];
  for (const { token } of allowed) {
    const response = await api.request(route, { headers: { cookie: cookie(token) } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const { client, verifiedAt } = await response.json() as { client: unknown; verifiedAt: string };
    assert.ok(Date.parse(verifiedAt) > 0);
    assert.deepEqual(client, { id, name: fixture.name, status: fixture.status });
  }
  assert.deepEqual(calls.map((request) => request.headers.get("authorization")), [`Bearer ${ownerToken}`, `Bearer ${charleyToken}`]);
  for (const request of calls) {
    assert.equal(request.url, `https://crm.example.test/api/ai/read/records/brands/${id}`);
    assert.equal(request.method, "GET");
    assert.equal(request.redirect, "error");
    assert.equal(request.headers.get("cookie"), null);
  }
});

test("an outsider, an anonymous request and keys or revoked sessions stop before contacting CRM", async () => {
  const { api, calls } = setup();
  const foreign = createSession(outsider.id);
  const charleySession = createSession(charley.id);
  const requests = [
    { status: 403, headers: { cookie: cookie(foreign.token) } },
    { status: 403, headers: { cookie: cookie(foreign.token), "x-user-id": owner.id, "x-bot-owner-id": owner.id } },
    { status: 401, headers: {} },
    { status: 401, headers: { authorization: `Bearer ${ownerToken}` } },
  ];
  for (const { status, headers } of requests) {
    const response = await api.request(`${route}?ownerId=${owner.id}`, { headers: headers as HeadersInit });
    assert.equal(response.status, status);
  }
  const wrongAccount = setup({ ...env, SKLUBOT_CRM_CHARLEY_ID: outsider.id });
  assert.equal((await wrongAccount.api.request(route, { headers: { cookie: cookie(foreign.token) } })).status, 403);
  assert.deepEqual(wrongAccount.calls, []);
  dropSession(charleySession.token);
  assert.equal((await api.request(route, { headers: { cookie: cookie(charleySession.token) } })).status, 401);
  assert.deepEqual(calls, []);
});

test("partial or shared credentials disable the route, and a bad reference never reaches CRM", async () => {
  const headers = { cookie: cookie(createSession(owner.id).token) };
  for (const config of [{}, { ...env, SKLUBOT_CRM_CHARLEY_TOKEN: "" }, { ...env, SKLUBOT_CRM_CHARLEY_TOKEN: ownerToken }]) {
    const { api, calls } = setup(config);
    assert.equal((await api.request(route, { headers })).status, 404);
    assert.deepEqual(calls, []);
  }
  const { api, calls } = setup();
  assert.equal((await api.request("/crm/clients/invalid-id", { headers })).status, 400);
  assert.equal((await api.request(route, { method: "POST", headers })).status, 404);
  assert.deepEqual(calls, []);
});

test("a response for another client does not produce a verified receipt", async () => {
  const { api, calls } = setup(env, { ...fixture, id: "c14e58d0-a765-4bdb-a7c6-a2b07728cbfc" });
  const headers = { cookie: cookie(createSession(owner.id).token) };
  const response = await api.request(route, { headers });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { code: "crm_upstream_error" });
  assert.equal(calls.length, 1);
});

const requestCommand = (api: ReturnType<typeof setup>["api"], bot: ReturnType<typeof bots.create>, token: string, text: string, clientKey = randomUUID()) =>
  api.request(`/bots/${bot.id}/messages`, { method: "POST", headers: { cookie: cookie(token), "content-type": "application/json" }, body: JSON.stringify({ text, clientKey }) });

const receiptPath = (chat: string) => {
  const path = /\/api(\/crm\/lookups\/[\da-f-]+)/.exec(chat)?.[1];
  assert.ok(path, "private CRM link");
  return path;
};

test("the owner gets access while only the second account's email has been reserved", async () => {
  const { api, calls, proposals } = setup({ ...env, SKLUBOT_CRM_CHARLEY_ID: "", SKLUBOT_CRM_CHARLEY_TOKEN: "" });
  const write = `/crm demande ${id} ${summary}`;
  for (const user of [charley, outsider]) {
    const token = createSession(user.id).token;
    const bot = bots.create(user.id, { name: "Disabled CRM access" });
    for (const command of [`/crm ${id}`, write]) assert.equal((await requestCommand(api, bot, token, command)).status, 403);
    assert.deepEqual(rows.all(bot.id, bot.generation), []);
  }
  assert.deepEqual(calls, []);
  const token = createSession(owner.id).token;
  const bot = bots.create(owner.id, { name: "Owner-only CRM", model: "missing:model" });
  assert.equal((await requestCommand(api, bot, token, `/crm ${id}`)).status, 200);
  assert.equal((await requestCommand(api, bot, token, write)).status, 200);
  assert.equal(proposals.length, 1);
  assert.deepEqual(calls.map((request) => request.method), ["GET", "POST"]);
});

test("each authorized account can use different models and a shared bot, with private receipts", async () => {
  const { api, calls, proposals } = setup(env, { ...fixture, name: "Client <atelier>" });
  const sharedBot = bots.create(outsider.id, { name: "Atelier partagé", model: "missing:shared" });
  shareWithCrmAccounts(sharedBot);
  const participants = [owner, charley, outsider].map((user) => ({ user, token: createSession(user.id).token }));
  for (const [index, actor] of participants.slice(0, 2).entries()) {
    const personal = bots.create(actor.user.id, { name: "Private CRM", model: `missing:model-${index}` });
    for (const [bot, command] of [[personal, `/crm ${id}`], [sharedBot, `/crm demande ${id} ${summary}`]] as const) {
      const before = rows.all(bot.id, bot.generation).length;
      assert.equal((await requestCommand(api, bot, actor.token, command)).status, 200);
      const newRows = JSON.stringify(rows.all(bot.id, bot.generation).slice(before));
      for (const secret of [id, summary, fixture.email, ownerToken, charleyToken]) assert.ok(!newRows.includes(secret));
      const path = receiptPath(newRows);
      for (const other of participants.filter(({user}) => user.id !== actor.user.id)) {
        assert.equal((await api.request(path, { headers: { cookie: cookie(other.token) } })).status, 404);
      }
      const own = await api.request(path, { headers: { cookie: cookie(actor.token) } });
      assert.equal(own.status, 200);
      assert.equal(own.headers.get("cache-control"), "private, no-store");
      assert.match(await own.text(), /Client &lt;atelier&gt;/);
    }
    assert.equal(proposals.at(-1)?.bearer, `Bearer ${index ? charleyToken : ownerToken}`);
  }
  const count = calls.length;
  for (const command of [`/crm ${id}`, `/crm demande ${id} ${summary}`]) {
    assert.equal((await requestCommand(api, sharedBot, participants[2].token, command)).status, 403);
  }
  assert.equal(calls.length, count);
  assert.equal(proposals.length, 2);
});

test("an uncertain proposal keeps its send key and retrying the same message submits once", async () => {
  const { api, calls, proposals } = setup(env, fixture, true);
  const token = createSession(owner.id).token;
  const bot = bots.create(owner.id, { name: "CRM retry" });
  const command = `/crm demande ${id} ${summary}`;
  const key = randomUUID();
  assert.equal((await requestCommand(api, bot, token, command, key)).status, 200);
  assert.equal((await (await requestCommand(api, bot, token, command, key)).json() as {duplicate:boolean}).duplicate, true);
  assert.equal(calls.length, 1);
  assert.equal(proposals.length, 1);
  const transcript = JSON.stringify(rows.all(bot.id, bot.generation));
  assert.match(transcript, /Check the CRM proposals/);
  assert.ok(!transcript.includes(summary));
});

test("a revoked session and a shared viewer cannot read or write with the command", async () => {
  const { api, calls } = setup();
  const sharedBot = bots.create(outsider.id, { name: "Revoked CRM access" });
  const workspace = shareWithCrmAccounts(sharedBot);
  const session = createSession(owner.id);
  const secondSession = createSession(charley.id);
  dropSession(session.token);
  workspaces.setRole(workspace.id, outsider.id, charley.id, "viewer");
  for (const command of [`/crm ${id}`, `/crm demande ${id} ${summary}`]) {
    assert.equal((await requestCommand(api, sharedBot, session.token, command)).status, 401);
    assert.equal((await requestCommand(api, sharedBot, secondSession.token, command)).status, 403);
  }
  assert.deepEqual(calls, []);
});

test("recognizes CRM requests in French without interpreting discussion or negated instructions as writes", () => {
  const expected = { kind: "write", name: "Éclat Studio", summary };
  assert.deepEqual(crmIntent(`Jiren, retrouve le client « Éclat Studio » et crée une demande à valider dans le CRM : ${summary}`), expected);
  assert.deepEqual(crmIntent(`Peux-tu créer une demande CRM pour le client Éclat Studio : ${summary}`), expected);
  assert.deepEqual(crmIntent(`Cherche dans le CRM le client Éclat Studio.`), { kind: "read", name: "Éclat Studio" });
  assert.deepEqual(crmIntent(`Crée une demande dans le CRM pour le client Éclat Studio`), { kind: "usage", mode: "write", slash: false });
  for (const text of [
    "Comment créer une demande dans le CRM ?",
    `Ne crée pas de demande dans le CRM pour le client Éclat Studio : ${summary}`,
    `Résume le texte « crée une demande dans le CRM pour Éclat Studio : ${summary} »`,
  ]) assert.equal(crmIntent(text), null);
});

test("the owner gets a private approvals page, and the message never attempts a decision", async () => {
  const { api, calls } = setup();
  const bot = bots.create(owner.id, { name: "Jiren" });
  const token = createSession(owner.id).token;
  assert.deepEqual(crmIntent("Jiren, montre-moi les demandes CRM en attente"), { kind: "approvals" });
  const reply = await requestCommand(api, bot, token, "Jiren, montre-moi les demandes CRM en attente");
  assert.equal(reply.status, 200);
  assert.match(JSON.stringify(rows.all(bot.id, bot.generation)), /\/api\/crm\/approvals/);
  assert.deepEqual(calls, []);
  const headers = { cookie: cookie(token) };
  const page = await api.request("/crm/approvals", { headers });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy") ?? "", /connect-src https:\/\/crm.example.test/);
  assert.match(await page.text(), /Confirmer la validation/);
  assert.equal((await api.request("/crm/approvals", { method: "POST", headers })).status, 404);
  for (const other of [charley, outsider]) {
    assert.equal((await api.request("/crm/approvals", { headers: { cookie: cookie(createSession(other.id).token) } })).status, 403);
  }
});

test("looks up the exact normalized name across pages and submits one private proposal", async () => {
  const record = { ...fixture, name: "Éclat Studio" };
  const { api, calls, proposals } = setup(env, record, false, [[{ ...record, id: randomUUID(), name: "Éclat Studio Europe" }], [record]]);
  const bot = bots.create(owner.id, { name: "Jiren CRM", model: "missing:model" });
  const token = createSession(owner.id).token;
  const key = randomUUID();
  const text = `Jiren, retrouve le client ECLAT STUDIO et crée une demande à valider dans le CRM : ${summary}`;
  assert.equal((await requestCommand(api, bot, token, text, key)).status, 200);
  assert.equal((await requestCommand(api, bot, token, text, key)).status, 200);
  assert.equal(proposals.length, 1);
  assert.deepEqual(calls.map(request => request.method), ["GET", "GET", "POST"]);
  const chat = JSON.stringify(rows.all(bot.id, bot.generation));
  assert.ok(!chat.includes("Éclat Studio") && !chat.includes("ECLAT STUDIO") && !chat.includes(summary));
  const receipt = await api.request(receiptPath(chat), { headers: { cookie: cookie(token) } });
  assert.match(await receipt.text(), /Éclat Studio/);
});

test("ambiguity, a missing client and a third account do not submit any proposal", async () => {
  const mike = { ...fixture, name: "Éclat Studio Paris" };
  const { api, calls, proposals } = setup(env, mike, false, [[mike, { ...mike, id: randomUUID(), name: "Éclat Studio Lyon" }]]);
  const bot = bots.create(owner.id, { name: "Recherche CRM" });
  const token = createSession(owner.id).token;
  assert.equal((await requestCommand(api, bot, token, `Crée une demande CRM pour Éclat Studio : ${summary}`)).status, 200);
  assert.equal((await requestCommand(api, bot, token, `Crée une demande CRM pour Client absent : ${summary}`)).status, 200);
  const chat = JSON.stringify(rows.all(bot.id, bot.generation));
  assert.match(chat, /Several CRM records match/);
  assert.match(chat, /No CRM client matches/);
  const third = bots.create(outsider.id, { name: "Troisième bot CRM" });
  assert.equal((await requestCommand(api, third, createSession(outsider.id).token, `Crée une demande CRM pour Éclat Studio : ${summary}`)).status, 403);
  assert.deepEqual(calls.map(request => request.method), ["GET", "GET"]);
  assert.deepEqual(proposals, []);
});

