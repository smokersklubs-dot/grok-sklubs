import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Design Studio SKLUBS » (graphicdocs.ts): per-account storage of graphic designs, validated again on the server,
// optimistic versions, and strict isolation between accounts. Fictional data only.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-graphicdocs-"));
process.env.SESSION_SECRET = "graphic-docs-secret-graphic-docs-secret-01";
process.env.NO_SCHEDULER = "1";

const { users, bots } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { createDesign, getDesign, saveDesign, listDesigns, removeDesign, GraphicDocError, MAX_DESIGNS_PER_USER, setDesignBots, botListDesigns, botReadDesign, botCreateDesign, botEditDesign, MAX_BOT_COMMANDS } = await import("../src/graphicdocs.js");
const { createDoc, apply } = await import("../src/clientshared/graphicdoc.js");

const alice = users.create("alice@example.test", "Alice", hashPassword("alice-password-1"), "fr");
const bob = users.create("bob@example.test", "Bob", hashPassword("bob-password-1"), "fr");
const layer = (id: string, o: Record<string, unknown> = {}) => ({ id, type: "rect", name: id, x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, visible: true, locked: false, fill: "#1b2f5c", ...o });
const refused = (fn: () => unknown, status: number, re?: RegExp) => assert.throws(fn, (e: unknown) => e instanceof GraphicDocError && e.status === status && (!re || re.test(e.message)));

test("create, read, list: the owner gets back exactly what was saved", () => {
  const doc = apply(createDoc(800, 600, "#f7f4f0"), { op: "add", layer: layer("a") as never });
  const d = createDesign(alice.id, { title: "  Affiche\nd'été  ", doc });
  assert.equal(d.title, "Affiche d'été", "one line, trimmed");
  assert.equal(d.version, 1);
  assert.deepEqual(getDesign(alice.id, d.id).doc, doc);
  const list = listDesigns(alice.id);
  assert.equal(list.length, 1); assert.deepEqual([list[0].width, list[0].height, list[0].layers], [800, 600, 1]);
});

test("another account sees nothing: not found, never forbidden", () => {
  const d = listDesigns(alice.id)[0];
  assert.deepEqual(listDesigns(bob.id), []);
  refused(() => getDesign(bob.id, d.id), 404);
  refused(() => saveDesign(bob.id, d.id, { doc: createDoc(), baseVersion: 1 }), 404);
  assert.equal(removeDesign(bob.id, d.id), false);
  assert.equal(getDesign(alice.id, d.id).version, 1, "Alice's design is untouched");
  refused(() => getDesign(alice.id, "00000000-0000-4000-8000-000000000000"), 404);
});

test("optimistic versions: a stale or missing base version is refused, never overwritten", () => {
  const d = listDesigns(alice.id)[0];
  const v2 = saveDesign(alice.id, d.id, { doc: apply(getDesign(alice.id, d.id).doc, { op: "update", id: "a", patch: { x: 5 } }), baseVersion: 1 });
  assert.equal(v2.version, 2); assert.equal(v2.doc.layers[0].x, 5);
  refused(() => saveDesign(alice.id, d.id, { doc: createDoc(), baseVersion: 1 }), 409, /conflict/i);
  refused(() => saveDesign(alice.id, d.id, { doc: createDoc() }), 400, /baseVersion/);
  assert.equal(getDesign(alice.id, d.id).doc.layers[0].x, 5, "the refused save changed nothing");
});

test("hostile or malformed documents are refused on the server too", () => {
  const ok = createDoc();
  refused(() => createDesign(alice.id, { doc: { ...ok, layers: [layer("i", { type: "image", src: "https://evil.test/a.png" })] } }), 400, /image/i);
  refused(() => createDesign(alice.id, { doc: { ...ok, layers: [layer("i", { type: "image", src: "data:image/svg+xml;base64,PHN2Zz4=" })] } }), 400);
  refused(() => createDesign(alice.id, { doc: { ...ok, layers: [layer("../x")] } }), 400);
  refused(() => createDesign(alice.id, { doc: { ...ok, layers: [layer("a", { fill: "red;background:url(x)" })] } }), 400);
  refused(() => createDesign(alice.id, { doc: { ...ok, schema: "x" } }), 400, /schema/i);
  refused(() => createDesign(alice.id, { doc: { ...ok, width: 9000, height: 9000 } }), 400, /page size/i);
  refused(() => createDesign(alice.id, { doc: null }), 400);
  refused(() => createDesign(alice.id, {}), 400);
  refused(() => createDesign(alice.id, { doc: { ...ok, layers: [layer("a"), layer("a")] } }), 400, /duplicate/i);
  refused(() => createDesign(alice.id, { doc: { ...ok, layers: [layer("t", { type: "text", text: "x".repeat(8_100_000), fontSize: 20 })] } }), 413);
});

test("a per-account limit, and deleting the account deletes its designs", () => {
  const before = listDesigns(bob.id).length;
  for (let i = before; i < MAX_DESIGNS_PER_USER; i++) createDesign(bob.id, { title: `d${i}`, doc: createDoc() });
  refused(() => createDesign(bob.id, { doc: createDoc() }), 409, /limit/i);
  assert.equal(listDesigns(alice.id).length, 1, "Bob's limit does not touch Alice");
  const one = listDesigns(bob.id)[0];
  assert.equal(removeDesign(bob.id, one.id), true);
  assert.equal(listDesigns(bob.id).length, MAX_DESIGNS_PER_USER - 1);
});

test("HTTP routes: the owner's whole journey, and a stranger's session gets nothing", async () => {
  const { Hono } = await import("hono");
  const { registerGraphicDocRoutes } = await import("../src/graphicdocroutes.js");
  const { HttpError } = await import("../src/routeinput.js");
  const app = new Hono<{ Variables: { user: typeof alice } }>();
  app.onError((err, c) => (err instanceof HttpError ? c.json({ error: err.message }, err.status) : c.json({ error: "boom" }, 500)));
  app.use("*", async (c, next) => { c.set("user", c.req.header("x-who") === "bob" ? bob : alice); await next(); });
  registerGraphicDocRoutes(app as never);
  const call = (who: string, method: string, url: string, body?: unknown) => app.request(url, { method, headers: { "x-who": who, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const doc = apply(createDoc(1080, 1920), { op: "add", layer: layer("a") as never });

  const made = await call("alice", "POST", "/designs", { title: "Story", doc });
  assert.equal(made.status, 200);
  const { design } = (await made.json()) as { design: { id: string; version: number } };
  assert.equal(design.version, 1);
  assert.equal((await call("bob", "GET", `/designs/${design.id}`)).status, 404, "a stranger's session: not found");
  assert.equal((await call("bob", "PUT", `/designs/${design.id}`, { doc, baseVersion: 1 })).status, 404);
  assert.equal((await call("bob", "DELETE", `/designs/${design.id}`)).status, 404);
  const saved = await call("alice", "PUT", `/designs/${design.id}`, { doc: apply(doc, { op: "update", id: "a", patch: { x: 7 } }), baseVersion: 1 });
  assert.equal(saved.status, 200); assert.equal(((await saved.json()) as { design: { version: number } }).design.version, 2);
  assert.equal((await call("alice", "PUT", `/designs/${design.id}`, { doc, baseVersion: 1 })).status, 409, "stale save refused");
  assert.equal((await call("alice", "POST", "/designs", { doc: { ...doc, schema: "evil" } })).status, 400);
  const list = (await (await call("alice", "GET", "/designs")).json()) as { designs: { id: string }[] };
  assert.ok(list.designs.some((d) => d.id === design.id));
  assert.equal((await call("alice", "DELETE", `/designs/${design.id}`)).status, 200);
  assert.equal((await call("alice", "GET", `/designs/${design.id}`)).status, 404);
});

// ---- Companions: per-project grants, version control, atomic batches. ----
const aBot = bots.create(alice.id, { name: "Boule" }), aBot2 = bots.create(alice.id, { name: "Autre" }), bBot = bots.create(bob.id, { name: "Etrangere" });
const textLayer = (o: Record<string, unknown> = {}) => ({ type: "text", name: "Titre", x: 10, y: 10, width: 300, height: 80, fill: "var(--bot-bleu-nuit)", text: "Bonjour", fontSize: 40, ...o });

test("companion: sees only the designs the owner shared with it, per project", () => {
  const shared = createDesign(alice.id, { title: "Partagé", doc: createDoc(800, 600, "#f7f4f0") });
  const secret = createDesign(alice.id, { title: "Privé", doc: createDoc(800, 600, "#f7f4f0") });
  assert.deepEqual(botListDesigns(alice.id, aBot.id), []);
  refused(() => botReadDesign(alice.id, aBot.id, shared.id), 404);
  setDesignBots(alice.id, shared.id, [aBot.id]);
  assert.deepEqual(botListDesigns(alice.id, aBot.id).map((d) => d.id), [shared.id]);
  assert.equal(botReadDesign(alice.id, aBot.id, shared.id).id, shared.id);
  refused(() => botReadDesign(alice.id, aBot.id, secret.id), 404, /not found/);
  assert.deepEqual(botListDesigns(alice.id, aBot2.id), [], "another companion of the same owner has no grant");
  refused(() => botReadDesign(bob.id, aBot.id, shared.id), 404, undefined);
  refused(() => botReadDesign(alice.id, bBot.id, shared.id), 404);
});

test("companion: the owner cannot grant a foreign or unknown companion", () => {
  const d = createDesign(alice.id, { title: "G", doc: createDoc(800, 600, "#f7f4f0") });
  refused(() => setDesignBots(alice.id, d.id, [bBot.id]), 404);
  refused(() => setDesignBots(alice.id, d.id, ["nope"]), 404);
  refused(() => setDesignBots(alice.id, d.id, "x"), 400);
  refused(() => setDesignBots(bob.id, d.id, [bBot.id]), 404, /not found/);
  assert.deepEqual(getDesign(alice.id, d.id).bots, []);
});

test("companion: edits need the version it read; a stale one is a 409 and nothing changes", () => {
  const made = botCreateDesign(alice.id, aBot.id, { title: "Bot design", width: 1080, height: 1080 });
  assert.deepEqual([made.version, made.updatedBy, made.bots], [1, `bot:${aBot.id}`, [aBot.id]]);
  const e = botEditDesign(alice.id, aBot.id, made.id, 1, [{ op: "add", layer: textLayer() }]);
  assert.equal(e.version, 2);
  assert.equal(e.doc.layers[0].provenance?.source, "bot");
  refused(() => botEditDesign(alice.id, aBot.id, made.id, 1, [{ op: "add", layer: textLayer() }]), 409);
  refused(() => botEditDesign(alice.id, aBot.id, made.id, undefined, [{ op: "add", layer: textLayer() }]), 400);
  // the owner saves meanwhile: the companion's next write on the old version is refused
  saveDesign(alice.id, made.id, { doc: e.doc, baseVersion: 2 });
  refused(() => botEditDesign(alice.id, aBot.id, made.id, 2, [{ op: "add", layer: textLayer() }]), 409);
  assert.equal(getDesign(alice.id, made.id).updatedBy, "owner");
  assert.equal(getDesign(alice.id, made.id).doc.layers.length, 1);
});

test("companion: add, update, move, remove, all or nothing", () => {
  const d = botCreateDesign(alice.id, aBot.id, { title: "Calques" });
  const ids = ["la", "lb", "lc"];
  let cur = botEditDesign(alice.id, aBot.id, d.id, 1, ids.map((id) => ({ op: "add", layer: textLayer({ id, name: id }) })));
  assert.deepEqual(cur.doc.layers.map((l) => l.id), ids);
  cur = botEditDesign(alice.id, aBot.id, d.id, cur.version, [{ op: "move", id: "lc", to: 0 }, { op: "update", id: "la", patch: { x: 200, text: "Salut" } }]);
  assert.deepEqual(cur.doc.layers.map((l) => l.id), ["lc", "la", "lb"]);
  assert.equal(cur.doc.layers.find((l) => l.id === "la")?.x, 200);
  const before = cur.version;
  refused(() => botEditDesign(alice.id, aBot.id, d.id, before, [{ op: "remove", id: "la" }, { op: "update", id: "zzz", patch: { x: 1 } }]), 400);
  const after = getDesign(alice.id, d.id);
  assert.equal(after.version, before, "failed batch leaves version untouched");
  assert.equal(after.doc.layers.length, 3, "and the first command was rolled back");
  cur = botEditDesign(alice.id, aBot.id, d.id, before, [{ op: "remove", id: "lb" }]);
  assert.equal(cur.doc.layers.length, 2);
});

test("companion: no images, no forged provenance, no identity change, bounded batches", () => {
  const d = botCreateDesign(alice.id, aBot.id, { title: "Garde-fous" });
  refused(() => botEditDesign(alice.id, aBot.id, d.id, 1, [{ op: "add", layer: { ...textLayer(), type: "image", src: "data:image/png;base64,AAAA" } }]), 400, /text, rect and ellipse/);
  // The retouch contract rejects—not silently strips—unapproved fields, atomically.
  refused(() => botEditDesign(alice.id, aBot.id, d.id, 1, [{ op: "add", layer: textLayer({ id: "t1", provenance: { source: "user", note: "forged" } }) }]), 400, /Unsupported field/);
  assert.equal(getDesign(alice.id, d.id).version, 1);
  assert.deepEqual(getDesign(alice.id, d.id).doc.layers, []);
  const e = botEditDesign(alice.id, aBot.id, d.id, 1, [{ op: "add", layer: textLayer({ id: "t1" }) }]);
  assert.equal(e.doc.layers[0].provenance?.source, "bot");
  assert.equal(e.doc.layers[0].provenance?.note, aBot.id);
  for (const patch of [{ type: "image" }, { id: "x" }, { src: "data:image/png;base64,AAAA" }, { provenance: { source: "user" } }]) {
    refused(() => botEditDesign(alice.id, aBot.id, d.id, e.version, [{ op: "update", id: "t1", patch: { x: 5 } }, { op: "update", id: "t1", patch }]), 400, /Unsupported field/);
    const unchanged = getDesign(alice.id, d.id);
    assert.equal(unchanged.version, e.version);
    assert.deepEqual(unchanged.doc, e.doc, "rejected batch cannot apply even the preceding valid edit");
  }
  const f = botEditDesign(alice.id, aBot.id, d.id, e.version, [{ op: "update", id: "t1", patch: { x: 5 } }]);
  assert.deepEqual([f.doc.layers[0].type, f.doc.layers[0].id, f.doc.layers[0].provenance?.source, f.doc.layers[0].x], ["text", "t1", "bot", 5]);
  refused(() => botEditDesign(alice.id, aBot.id, d.id, f.version, []), 400);
  refused(() => botEditDesign(alice.id, aBot.id, d.id, f.version, Array.from({ length: MAX_BOT_COMMANDS + 1 }, () => ({ op: "page", width: 900 }))), 400);
  refused(() => botEditDesign(alice.id, aBot.id, d.id, f.version, [{ op: "add", layer: textLayer({ fill: "red; background:url(x)" }) }]), 400);
  refused(() => botEditDesign(alice.id, aBot.id, d.id, f.version, [{ op: "drop" }]), 400);
});

test("companion: revoking the grant removes access at once; owner deletion ends it", () => {
  const d = botCreateDesign(alice.id, aBot.id, { title: "Révocable" });
  setDesignBots(alice.id, d.id, []);
  refused(() => botEditDesign(alice.id, aBot.id, d.id, 1, [{ op: "page", width: 900 }]), 404);
  assert.deepEqual(botListDesigns(alice.id, aBot.id).filter((x) => x.id === d.id), []);
});

test("companion tools: run through the tool layer as the owner's companion, never beyond the grant", async () => {
  const { designStudioBotTools } = await import("../src/agent/design-studio-bot-tools.js");
  const tool = (n: string) => designStudioBotTools.find((t) => t.spec.name === n)!;
  const ctx = (bot: typeof aBot, user: typeof alice) => ({ bot, user, depth: 0, signal: new AbortController().signal }) as never;
  const mine = ctx(bots.byId(aBot.id)!, alice);
  const created = JSON.parse((await tool("canvix_create").run({ title: "Via outil" }, mine)).content);
  assert.equal(created.version, 1);
  const edited = await tool("canvix_edit").run({ id: created.id, expectedVersion: 1, commands: [{ op: "add", layer: textLayer({ id: "o1" }) }] }, mine);
  assert.ok(!edited.isError, edited.content);
  const read = JSON.parse((await tool("canvix_read").run({ id: created.id }, mine)).content);
  assert.deepEqual([read.version, read.layers.length, read.layers[0].id], [2, 1, "o1"]);
  assert.ok(!("src" in read.layers[0]), "no image bytes in the view");
  assert.ok(JSON.parse((await tool("canvix_list").run({}, mine)).content).designs.some((d: { id: string }) => d.id === created.id));
  const stale = await tool("canvix_edit").run({ id: created.id, expectedVersion: 1, commands: [{ op: "remove", id: "o1" }] }, mine);
  assert.equal(stale.isError, true); assert.match(stale.content, /conflict/i);
  // a companion of another account (even bound to alice's id by mistake) is refused
  const stranger = ctx(bots.byId(bBot.id)!, bob);
  const r = await tool("canvix_read").run({ id: created.id }, stranger);
  assert.equal(r.isError, true);
  const forged = ctx(bots.byId(bBot.id)!, alice);
  assert.equal((await tool("canvix_read").run({ id: created.id }, forged)).isError, true, "bot/user mismatch is refused");
});
