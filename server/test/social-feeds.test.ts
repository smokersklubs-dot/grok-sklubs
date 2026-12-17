// SO15: signatures and RSS / Atom feeds that only ever make drafts. Fake fetch, in-memory database, no network.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-social-feeds-"));

const { createSocialFeeds, parseFeed, fillTemplate, plain, MAX_DRAFTS_PER_READ, FEED_EVERY_MS } = await import("../src/social-feeds.js");

const rss = (items: { guid: string; title: string; link?: string; desc?: string }[]) => `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Blog</title>${items.map((i) => `<item><title><![CDATA[${i.title}]]></title>${i.link ? `<link>${i.link}</link>` : ""}<guid>${i.guid}</guid><description>${i.desc ?? ""}</description><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item>`).join("")}</channel></rss>`;

test("RSS 2.0: title in CDATA, escaped HTML summary, link and guid", () => {
  const items = parseFeed(rss([{ guid: "a1", title: "Boîtes & sachets", link: "https://blog.example.com/a1", desc: "&lt;p&gt;Nouvelle &amp; belle &lt;b&gt;gamme&lt;/b&gt;&lt;/p&gt;" }]));
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Boîtes & sachets");
  assert.equal(items[0].summary, "Nouvelle & belle gamme");
  assert.equal(items[0].link, "https://blog.example.com/a1");
  assert.equal(items[0].key, "a1");
  assert.equal(items[0].published, Date.parse("Tue, 15 Dec 2026 10:00:00 GMT"));
});

test("Atom: alternate link, summary, id; unsafe links are dropped", () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Un &lt;i&gt;titre&lt;/i&gt;</title>
    <link rel="self" href="https://x.example/self"/><link rel="alternate" href="https://x.example/post?a=1&amp;b=2"/>
    <id>urn:uuid:1</id><updated>2026-12-15T10:00:00Z</updated><summary>Résumé</summary></entry>
    <entry><title>Piège</title><link href="javascript:alert(1)"/><id>urn:uuid:2</id></entry></feed>`;
  const items = parseFeed(xml);
  assert.equal(items[0].title, "Un titre");
  assert.equal(items[0].link, "https://x.example/post?a=1&b=2");
  assert.equal(items[0].key, "urn:uuid:1");
  assert.equal(items[1].link, "", "a javascript: link never reaches a draft");
  assert.equal(plain("&#233;t&#xE9;"), "été");
});

test("template: placeholders, signature on its own paragraph, empty lines collapsed", () => {
  const item = { key: "k", title: "T", link: "https://l", summary: "", published: null };
  assert.equal(fillTemplate("{title}\n\n{summary}\n\n{link}", item, "— L'équipe"), "T\n\nhttps://l\n\n— L'équipe");
  assert.equal(fillTemplate("", item), "T\n\nhttps://l");
});

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE users (id TEXT PRIMARY KEY); INSERT INTO users VALUES ('A'), ('B');");
  let body = rss([{ guid: "old1", title: "Ancien 1" }, { guid: "old2", title: "Ancien 2" }]);
  let status = 200;
  const drafts: { owner: string; input: { title: string; text: string; link?: string; accounts?: string[] } }[] = [];
  let t = 1_000_000;
  const feeds = createSocialFeeds(db, {
    fetch: async () => ({ status, text: body }),
    draft: (owner, input) => { drafts.push({ owner, input }); return { id: "p" + drafts.length }; },
    accountIds: (owner) => (owner === "A" ? ["acc_li", "acc_x"] : ["acc_b"]),
    clock: () => t,
  });
  return { feeds, drafts, set: (b: string) => { body = b; }, fail: (s: number) => { status = s; }, advance: (ms: number) => { t += ms; } };
}

test("adding a feed remembers what is already there: no draft flood", async () => {
  const s = setup();
  const r = await s.feeds.feeds.add("A", { url: "https://blog.example.com/feed", accounts: ["acc_li", "acc_b", "nope"] });
  assert.equal(r.found, 2);
  assert.equal(s.drafts.length, 0);
  assert.deepEqual(r.feed.accounts, ["acc_li"], "only the owner's own accounts are kept");
  assert.equal(r.feed.name, "blog.example.com");
});

test("a new article becomes one DRAFT with the signature; it is never drafted twice", async () => {
  const s = setup();
  const sg = s.feeds.signatures.save("A", { name: "Équipe", text: "— L'équipe SKLUBS", isDefault: true });
  const { feed } = await s.feeds.feeds.add("A", { url: "https://blog.example.com/feed", accounts: ["acc_li"], signatureId: sg.id });
  s.set(rss([{ guid: "new1", title: "Nouveau", link: "https://blog.example.com/new1", desc: "Court" }, { guid: "old1", title: "Ancien 1" }]));
  s.advance(2 * 60_000);
  const r = await s.feeds.feeds.checkNow("A", feed.id);
  assert.equal(r.drafts.length, 1);
  assert.equal(s.drafts[0].owner, "A");
  assert.equal(s.drafts[0].input.text, "Nouveau\n\nCourt\n\nhttps://blog.example.com/new1\n\n— L'équipe SKLUBS");
  assert.equal(s.drafts[0].input.link, "https://blog.example.com/new1");
  assert.deepEqual(s.drafts[0].input.accounts, ["acc_li"]);
  assert.ok(!("requestApproval" in s.drafts[0].input), "a feed never asks for approval, let alone publishes");
  s.advance(2 * 60_000);
  assert.equal((await s.feeds.feeds.checkNow("A", feed.id)).drafts.length, 0);
  assert.equal(s.feeds.feeds.one("A", feed.id).drafts, 1);
});

test("at most 5 drafts per read, oldest first; the rest come at the next read", async () => {
  const s = setup();
  const { feed } = await s.feeds.feeds.add("A", { url: "https://blog.example.com/feed" });
  s.set(rss(Array.from({ length: 7 }, (_, i) => ({ guid: "n" + (7 - i), title: "Article " + (7 - i) }))));
  s.advance(2 * 60_000);
  const r = await s.feeds.feeds.checkNow("A", feed.id);
  assert.equal(r.drafts.length, MAX_DRAFTS_PER_READ);
  assert.equal(r.pending, 2);
  assert.deepEqual(s.drafts.map((d) => d.input.title), ["Article 1", "Article 2", "Article 3", "Article 4", "Article 5"]);
  s.advance(FEED_EVERY_MS + 1);
  await s.feeds.tick();
  assert.deepEqual(s.drafts.slice(5).map((d) => d.input.title), ["Article 6", "Article 7"]);
});

test("limits and errors: too soon, not a feed, unreachable, bad address, someone else's feed", async () => {
  const s = setup();
  const { feed } = await s.feeds.feeds.add("A", { url: "https://blog.example.com/feed" });
  await assert.rejects(s.feeds.feeds.checkNow("A", feed.id), /less than a minute/);
  await assert.rejects(s.feeds.feeds.add("A", { url: "https://blog.example.com/feed" }), /already followed/);
  await assert.rejects(s.feeds.feeds.add("A", { url: "ftp://x.example/feed" }), /https:\/\//);
  await assert.rejects(s.feeds.feeds.add("A", { url: "https://u:p@x.example/feed" }), /password/);
  s.set("<html><body>Bonjour</body></html>");
  await assert.rejects(s.feeds.feeds.add("A", { url: "https://other.example/" }), /not an RSS or Atom feed/);
  s.fail(503);
  s.advance(2 * 60_000);
  await assert.rejects(s.feeds.feeds.checkNow("A", feed.id), /answered 503/);
  assert.match(s.feeds.feeds.one("A", feed.id).lastError ?? "", /503/);
  assert.throws(() => s.feeds.feeds.one("B", feed.id), /not found/i);
  assert.throws(() => s.feeds.feeds.update("B", feed.id, { enabled: false }), /not found/i);
  assert.equal(s.feeds.feeds.list("B").length, 0);
});

test("a paused feed is skipped by the timer; deleting a signature unlinks it", async () => {
  const s = setup();
  const sg = s.feeds.signatures.save("A", { name: "S", text: "sig" });
  const { feed } = await s.feeds.feeds.add("A", { url: "https://blog.example.com/feed", signatureId: sg.id });
  s.feeds.feeds.update("A", feed.id, { enabled: false });
  s.set(rss([{ guid: "z", title: "Z" }]));
  s.advance(FEED_EVERY_MS + 1);
  await s.feeds.tick();
  assert.equal(s.drafts.length, 0);
  s.feeds.signatures.remove("A", sg.id);
  assert.equal(s.feeds.feeds.one("A", feed.id).signatureId, null);
});

test("signatures: one default at a time, owner-scoped, bounded", () => {
  const s = setup();
  const a = s.feeds.signatures.save("A", { name: "A", text: "a", isDefault: true });
  const b = s.feeds.signatures.save("A", { name: "B", text: "b", isDefault: true });
  assert.deepEqual(s.feeds.signatures.list("A").map((x) => [x.name, x.isDefault]), [["B", true], ["A", false]]);
  assert.throws(() => s.feeds.signatures.one("B", a.id), /not found/i);
  assert.throws(() => s.feeds.signatures.save("A", { name: "", text: "x" }), /required/);
  assert.throws(() => s.feeds.signatures.save("A", { name: "x", text: "y".repeat(2001) }), /too long/);
  for (let i = 0; i < 18; i++) s.feeds.signatures.save("A", { name: "n" + i, text: "t" });
  assert.throws(() => s.feeds.signatures.save("A", { name: "trop", text: "t" }), /20 signatures/);
  void b;
});
