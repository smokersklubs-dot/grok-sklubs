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

const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { createDesign, getDesign, saveDesign, listDesigns, removeDesign, GraphicDocError, MAX_DESIGNS_PER_USER } = await import("../src/graphicdocs.js");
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
