import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { UserRecord } from "../src/store.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-crm-events-"));
process.env.SESSION_SECRET = "sklubot-crm-test-secret-sklubot-crm";
process.env.PUBLIC_URL = "https://sklubot.example.test";
process.env.COMPUTER = "browser";
process.env.NO_SCHEDULER = "1";

const { users } = await import("../src/store.js");
const { CrmError } = await import("../src/sklubs-crm.js");
const { collectCrmNews, crmNewsCounts, crmNewsCursor, crmNewsFields, CRM_NEWS_MAX_PAGES } = await import("../src/sklubs-crm-events.js");

const user = users.create("nouvelles@example.test", "Compte de recette", "unused-test-hash") as UserRecord;
const signal = new AbortController().signal;
const ev = (id: number, kind: string, title = `Titre ${id}`) => ({ id, kind, occurredAt: "2026-12-08T09:14:03.120Z", brandId: null, projectId: null, clientRequestId: null, ref: { table: "t", id: "x" }, title, detail: "Détail" });

test("the feed is read after the last number, page by page, and an unknown kind is ignored without error", async () => {
  const asked: string[] = [];
  const pages = [
    { events: [ev(121, "request.created"), ev(122, "futur.type_inconnu"), ev(124, "money.received")], next: 124, more: true },
    { events: [ev(125, "proposal.accepted")], next: 125, more: false },
  ];
  const read = await collectCrmNews(user, 120, signal, async (_u, path) => { asked.push(path); return pages[asked.length - 1]; });
  assert.deepEqual(asked, ["events?after=120&limit=200", "events?after=124&limit=200"]);
  assert.deepEqual(read.events.map((e) => e.id), [121, 124, 125], "a missing number (123) and an unknown kind (122) are not errors");
  assert.equal(read.next, 125); assert.equal(read.more, false);
  assert.deepEqual(crmNewsCounts(read.events), { "Nouvelle demande client": 1, "Argent reçu": 1, "Proposition acceptée": 1 });
  const fields = crmNewsFields(read.events);
  assert.match(fields[0][0], /Nouvelle demande client · n° 121$/);
  assert.equal(fields[0][1], "Titre 121\nDétail");
});

test("nothing new keeps the number; a long backlog stops after a few pages and says there is more", async () => {
  const empty = await collectCrmNews(user, 125, signal, async () => ({ events: [], next: 125, more: false }));
  assert.deepEqual(empty, { events: [], next: 125, more: false });
  let n = 0;
  const long = await collectCrmNews(user, 0, signal, async () => { n++; return { events: [ev(n, "task.assigned")], next: n, more: true }; });
  assert.equal(n, CRM_NEWS_MAX_PAGES);
  assert.equal(long.more, true); assert.equal(long.next, CRM_NEWS_MAX_PAGES);
});

test("a refused token, a malformed answer and a feed that does not move forward are errors, never silent", async () => {
  await assert.rejects(collectCrmNews(user, 0, signal, async () => { throw new CrmError(403, "crm_mcp_request_refused"); }), CrmError);
  await assert.rejects(collectCrmNews(user, 0, signal, async () => ({ events: "non", next: 1, more: false })));
  await assert.rejects(collectCrmNews(user, 5, signal, async () => ({ events: [], next: 5, more: true })), /crm_events_not_advancing/);
  await assert.rejects(collectCrmNews(user, 5, signal, async () => ({ events: [], next: 2, more: false })), /crm_events_not_advancing/);
});

test("the last number read is kept per account and never goes back", () => {
  assert.equal(crmNewsCursor.get(user.id), 0);
  crmNewsCursor.set(user.id, 125);
  crmNewsCursor.set(user.id, 90);
  assert.equal(crmNewsCursor.get(user.id), 125);
  assert.equal(crmNewsCursor.get("usr_someone_else"), 0);
});
