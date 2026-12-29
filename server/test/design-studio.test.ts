import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// Design Studio (DS01–DS05): checked designs, one drawing shared with the web, verified exports (PNG, SVG, PDF, HTML,
// PPTX), versions, agents' proposals reviewed before anything changes, the Open Design attribution, isolation between
// accounts, and the optional paid picture that never runs without an explicit per-call opt-in.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-design-"));
process.env.SESSION_SECRET = "design-studio-secret-design-studio-01";
process.env.NO_SCHEDULER = "1";
process.env.IMAGE_API_KEY = "test-not-a-real-key";
process.env.IMAGE_BASE_URL = "http://127.0.0.1:9/never-called";

const { Hono } = await import("hono");
const { users, bots } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { checkDoc, DesignDocError } = await import("../src/design-doc.js");
const { pageSvg, wrapText } = await import("../src/design-svg.js");
const { exportDesign, checkPdf, readZip } = await import("../src/design-export.js");
const { applyOps, assist, checkOps, diffOps, contrastRatio } = await import("../src/design-ops.js");
const { designs, proposals } = await import("../src/design-store.js");
const { designSystems, openDesignLicense, openDesignNotice } = await import("../src/design-systems.js");
const { registerDesignRoutes } = await import("../src/design-routes.js");
const { designTools } = await import("../src/design-agent.js");
const sharp = (await import("sharp")).default;

const alice = users.create("alice-design@example.test", "Alice", hashPassword("riviere-calme-1"), "fr");
const bob = users.create("bob-design@example.test", "Bob", hashPassword("montagne-haute-11"), "en");
const aliceBot = bots.create(alice.id, { name: "Atlas" } as never);

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const sample = () => ({
  v: 1, width: 800, height: 600,
  pages: [
    { id: "p1", name: "Cover", background: "#f7f6fc", nodes: [
      { id: "bg", type: "rect", name: "Card", x: 40, y: 40, w: 720, h: 520, fill: "#ffffff", radius: 24 },
      { id: "title", type: "text", name: "Title", x: 80, y: 80, w: 600, h: 120, text: "Boîtes <recyclées> & \"fortes\"", fontSize: 48, fill: "#eeeeee", fontWeight: 700 },
      { id: "logo", type: "image", name: "Logo", x: 600, y: 420, w: 120, h: 120, src: PIXEL, radius: 12 },
      { id: "hex", type: "polygon", name: "Badge", x: 90, y: 400, w: 100, h: 100, sides: 6, fill: "#8f7ae6", fill2: "#ffb3c7", anim: "zoom" },
    ] },
    { id: "p2", name: "Back", background: "#1b2f5c", nodes: [{ id: "t2", type: "text", name: "Thanks", x: 100, y: 200, w: 600, h: 80, text: "Merci", fontSize: 64, fill: "#ffffff" }] },
  ],
});

function app(u: { id: string }) {
  const a = new Hono<{ Variables: { user: never } }>();
  a.use("*", async (c, next) => { c.set("user", users.byId(u.id) as never); await next(); });
  registerDesignRoutes(a as never);
  return a;
}
const json = (method: string, body?: unknown) => ({ method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

test("a design is checked: bounds, colours, fonts, data-only images, unknown fields dropped", () => {
  const d = checkDoc({ ...sample(), extra: "x" });
  assert.equal(d.pages.length, 2);
  assert.equal((d as Record<string, unknown>).extra, undefined);
  const refuse = (doc: unknown, code: RegExp) => assert.throws(() => checkDoc(doc), (e: unknown) => e instanceof DesignDocError && code.test(e.message));
  refuse({ ...sample(), width: "x" }, /design\.err\.size/);
  refuse({ ...sample(), pages: [] }, /design\.err\.pages/);
  refuse({ ...sample(), pages: [{ nodes: [{ type: "script" }] }] }, /node_type/);
  refuse({ ...sample(), pages: [{ nodes: [{ type: "image", src: "https://evil.example/x.png" }] }] }, /image/);
  refuse({ ...sample(), pages: [{ nodes: [{ type: "image", src: "data:image/svg+xml;base64,PHN2Zz4=" }] }] }, /image/);
  refuse({ ...sample(), pages: [{ nodes: [{ type: "text", fontFamily: "x;}</style><script>" }] }] }, /font/);
  const bad = checkDoc({ ...sample(), pages: [{ nodes: [{ type: "rect", fill: "url(javascript:1)", x: 1e9 }, { type: "rect", id: "same" }, { type: "rect", id: "same" }] }] });
  assert.equal(bad.pages[0].nodes[0].fill, "#d9d4f5", "an unsafe colour falls back");
  assert.equal(bad.pages[0].nodes[0].x, 16000, "positions are bounded");
  assert.notEqual(bad.pages[0].nodes[1].id, bad.pages[0].nodes[2].id, "ids stay unique");
});

test("one drawing: the server and web copies are identical, and text is escaped", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const server = readFileSync(path.join(here, "../src/design-svg.ts"), "utf8");
  const web = readFileSync(path.join(here, "../../web/src/components/design/designSvg.ts"), "utf8");
  assert.equal(web, server, "web/src/components/design/designSvg.ts must be a byte-for-byte copy of server/src/design-svg.ts");
  const svg = pageSvg(checkDoc(sample()), 0, { animate: true });
  for (const part of ["Boîtes &lt;recyclées&gt;", "&amp;", "&quot;fortes&quot;"]) assert.ok(svg.includes(part), part);
  assert.ok(!svg.includes("<recyclées>"));
  assert.match(svg, /@keyframes k-zoom/);
  assert.match(svg, /prefers-reduced-motion/);
  assert.deepEqual(wrapText("un deux trois quatre", 60, 20), ["un", "deux", "trois", "quatre"]);
});

test("exports are real, verified files: PNG, SVG, PDF, HTML, PPTX", async () => {
  const doc = checkDoc(sample());
  const png = await exportDesign(doc, "png", "Affiche");
  const meta = await sharp(png.bytes).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["png", 800, 600]);
  assert.equal(png.check, "png 800x600");
  const big = await exportDesign(doc, "png", "Affiche", 0, 2);
  assert.equal((await sharp(big.bytes).metadata()).width, 1600);
  const svg = await exportDesign(doc, "svg", "Affiche");
  assert.match(svg.bytes.toString(), /^<\?xml[^>]*>\n<svg xmlns/);
  assert.equal((await sharp(svg.bytes).metadata()).width, 800);
  const pdf = await exportDesign(doc, "pdf", "Présentation (test)");
  assert.equal(pdf.bytes.subarray(0, 5).toString(), "%PDF-");
  assert.deepEqual(checkPdf(pdf.bytes), { pages: 2 });
  assert.equal(pdf.check, "pdf 2 page(s)");
  const html = await exportDesign(doc, "html", "Site");
  assert.match(html.bytes.toString(), /^<!doctype html>/);
  assert.equal((html.bytes.toString().match(/<svg /g) ?? []).length, 2);
  const pptx = await exportDesign(doc, "pptx", "Deck");
  const z = readZip(pptx.bytes);
  assert.ok(z.has("[Content_Types].xml") && z.has("ppt/slides/slide2.xml") && z.has("ppt/media/image1.png"));
  assert.equal(pptx.bytes.readUInt32LE(0), 0x04034b50, "a zip file");
  assert.equal((await sharp(z.get("ppt/media/image2.png")!).metadata()).width, 800);
  assert.equal(pptx.check, "pptx 2 slide(s)");
});

test("proposals: checked, diffed, previewed, applied only on accept", () => {
  const doc = checkDoc(sample());
  assert.throws(() => checkOps([{ op: "eval", code: "x" }]), DesignDocError);
  assert.throws(() => checkOps([]), DesignDocError);
  const ops = checkOps([{ op: "update", id: "title", set: { fill: "#1b2f5c", evil: 1 } }, { op: "add", node: { type: "text", name: "Sub", text: "Hello", x: 80, y: 220, w: 400, h: 60 } }, { op: "background", color: "#ffffff" }]);
  assert.deepEqual(Object.keys((ops[0] as { set: object }).set), ["fill"], "unknown fields are dropped");
  const diff = diffOps(doc, "p1", ops);
  assert.deepEqual(diff[0], { kind: "update", target: "Title", field: "fill", before: "#eeeeee", after: "#1b2f5c" });
  assert.equal(diff[1].kind, "add");
  const next = applyOps(doc, "p1", ops);
  assert.equal(next.pages[0].nodes.length, 5);
  assert.equal(doc.pages[0].nodes.length, 4, "the original is not changed");
  assert.throws(() => applyOps(doc, "p1", checkOps([{ op: "remove", id: "nope" }])), /node_missing/);
});

test("the free local assistant: contrast, tidy, bounds, design system", () => {
  const doc = checkDoc(sample());
  const fix = assist("contrast", doc, "p1");
  assert.deepEqual(fix, [{ op: "update", id: "title", set: { fill: "#141c33" } }], "light grey on white text is fixed");
  assert.ok(contrastRatio("#141c33", "#ffffff") >= 4.5);
  const moved = checkDoc({ ...sample(), pages: [{ id: "p1", name: "x", background: "#fff", nodes: [{ id: "a", type: "rect", x: 701, y: -30, w: 203, h: 50 }] }] });
  assert.ok(assist("tidy", moved, "p1").length === 1);
  const b = applyOps(moved, "p1", assist("bounds", moved, "p1")).pages[0].nodes[0];
  assert.ok(b.x + b.w <= 800 && b.y >= 0);
  const od = designSystems(alice.id).find((s) => s.id === "od-brutalism")!;
  const sys = assist("system", doc, "p1", od.tokens);
  assert.ok(sys.some((o) => o.op === "background"));
  assert.ok(sys.some((o) => o.op === "update" && o.set.fontFamily === od.tokens.fontDisplay));
});

test("Open Design systems carry their licence and attribution; no brand-named system is imported", () => {
  const list = designSystems(alice.id);
  const od = list.filter((s) => s.source === "open-design");
  assert.ok(od.length >= 40);
  const extension = new Set(["od-agentic","od-application","od-urdu"]);
  for (const s of od) assert.match(s.attribution!, extension.has(s.id)
    ? /^Open Design \(https:\/\/github\.com\/nexu-io\/open-design\), Apache-2\.0, commit 84b2d940fc30b01360c2adf65c799c6c674f4d32/
    : /^Open Design \(https:\/\/github\.com\/nexu-io\/open-design\), Apache-2\.0, commit 7a50edc8/);
  assert.equal(od.filter(s=>extension.has(s.id)).length,3);
  assert.equal(od.filter(s=>s.id==="od-cafe").length,0,"cafe duplicates existing warm-editorial tokens");
  for (const s of od.filter(s=>extension.has(s.id))) {
    assert.ok(contrastRatio(s.tokens.fg,s.tokens.bg)>=4.5);
    assert.ok(contrastRatio(s.tokens.fg,s.tokens.surface)>=4.5);
    assert.ok(assist("system",checkDoc(sample()),"p1",s.tokens).some(o=>o.op==="background"));
  }
  for (const brand of ["apple", "airbnb", "stripe", "nike", "spotify", "tesla", "figma", "clay", "material", "shadcn"]) assert.ok(!od.some((s) => s.id === `od-${brand}`), brand);
  assert.match(openDesignLicense(), /Apache License\s+Version 2\.0/);
  assert.match(openDesignNotice(), /7a50edc86d8bfc64dd702b3ebf33b438c4c22ac5/);
  assert.match(openDesignNotice(), /Modified by Ollobu/);
  assert.ok(list.some((s) => s.id === "sklubot"));
});

test("routes: versions, creation link, accept/reject, conflicts, isolation between accounts", async () => {
  const A = app(alice), B = app(bob);
  const created = await (await A.request("/design/docs", json("POST", { title: "Affiche du concert", studio: "graphic", systemId: "sklubot", doc: sample() }))).json() as { design: { id: string; version: number } };
  const id = created.design.id;
  assert.equal(created.design.version, 1);
  // Bob sees nothing of Alice's design and cannot change, export or delete it.
  assert.equal((await B.request(`/design/docs/${id}`)).status, 404);
  assert.equal((await B.request(`/design/docs/${id}/export?format=png`)).status, 404);
  assert.equal((await B.request(`/design/docs/${id}`, json("PUT", { doc: sample() }))).status, 404);
  assert.deepEqual(await (await B.request("/design/docs")).json(), { docs: [] });
  assert.equal((await B.request(`/design/docs/${id}`, json("DELETE"))).status, 404);
  assert.equal((await B.request(`/design/docs/${id}/versions`)).status, 404);
  assert.equal((await B.request(`/design/docs/${id}/proposals`)).status, 404);
  assert.ok(designs.get(alice.id, id), "still there");
  assert.equal((await B.request(`/design/docs/${id}/bot`, json("PUT", { botId: aliceBot.id }))).status, 404, "not Bob's bot");
  // Linked to Alice's bot: a saved version is a render of a « Création ».
  assert.equal((await A.request(`/design/docs/${id}/bot`, json("PUT", { botId: aliceBot.id }))).status, 200);
  const saved = await (await A.request(`/design/docs/${id}`, json("PUT", { doc: sample(), expected: 1, note: "v2" }))).json() as { design: { version: number }; creation: { creationId: string } };
  assert.equal(saved.design.version, 2);
  assert.match(saved.creation.creationId, /^cre_/);
  assert.equal((await A.request(`/design/docs/${id}`, json("PUT", { doc: sample(), expected: 1 }))).status, 409, "stale editor");
  // The local assistant proposes; nothing changes before accept.
  const prop = await (await A.request(`/design/docs/${id}/assist`, json("POST", { kind: "contrast", pageId: "p1" }))).json() as { proposal: { id: string; diff: unknown[]; preview: unknown } };
  assert.ok(prop.proposal.diff.length && prop.proposal.preview);
  assert.equal(designs.get(alice.id, id)!.doc.pages[0].nodes[1].fill, "#eeeeee", "not applied yet");
  assert.equal((await B.request(`/design/proposals/${prop.proposal.id}/accept`, json("POST"))).status, 404, "Bob cannot accept");
  const acc = await (await A.request(`/design/proposals/${prop.proposal.id}/accept`, json("POST"))).json() as { design: { version: number; doc: { pages: { nodes: { fill: string }[] }[] } } };
  assert.equal(acc.design.version, 3);
  assert.equal(acc.design.doc.pages[0].nodes[1].fill, "#141c33");
  assert.equal((await A.request(`/design/proposals/${prop.proposal.id}/accept`, json("POST"))).status, 409, "once only");
  // A bot's proposal through its tool, rejected by the owner.
  const propose = designTools.find((t) => t.spec.name === "design_propose")!;
  const out = await propose.run({ id, summary: "Bigger title", ops: [{ op: "update", id: "title", set: { fontSize: 72 } }] }, { bot: aliceBot, user: users.byId(alice.id)!, depth: 0, signal: new AbortController().signal } as never);
  assert.ok(!out.isError, out.content);
  const bobsView = await designTools.find((t) => t.spec.name === "design_read")!.run({ id }, { bot: aliceBot, user: users.byId(bob.id)!, depth: 0, signal: new AbortController().signal } as never);
  assert.ok(bobsView.isError, "a bot of another account cannot read it");
  const pending = proposals.list(alice.id, id).find((p) => p.status === "pending")!;
  assert.equal((await A.request(`/design/proposals/${pending.id}/reject`, json("POST"))).status, 200);
  assert.equal(designs.get(alice.id, id)!.doc.pages[0].nodes[1].fontSize, 48);
  // Versions and restore.
  const versions = await (await A.request(`/design/docs/${id}/versions`)).json() as { versions: { n: number; author: string }[] };
  assert.deepEqual(versions.versions.map((v) => v.n), [3, 2, 1]);
  assert.equal(versions.versions[0].author, "assistant");
  const restored = await (await A.request(`/design/docs/${id}/restore/2`, json("POST"))).json() as { design: { version: number; doc: { pages: { nodes: { fill: string }[] }[] } } };
  assert.equal(restored.design.version, 4);
  assert.equal(restored.design.doc.pages[0].nodes[1].fill, "#eeeeee");
  // Export through the route carries its check.
  const res = await A.request(`/design/docs/${id}/export?format=pdf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-design-check"), "pdf 2 page(s)");
  assert.equal((await A.request(`/design/docs/${id}/export?format=exe`)).status, 400);
});

test("the paid picture never runs without an explicit opt-in at the shown price", async () => {
  const A = app(alice);
  const status = await (await A.request("/design/image/status")).json() as { configured: boolean; cost: { usd: number } };
  assert.equal(status.configured, true);
  assert.ok(status.cost.usd > 0);
  const no = await A.request("/design/image", json("POST", { prompt: "a cardboard box", botId: aliceBot.id }));
  assert.equal(no.status, 402);
  assert.equal(((await no.json()) as { error: string }).error, "design.err.confirm");
  const low = await A.request("/design/image", json("POST", { prompt: "a box", botId: aliceBot.id, confirm: true, acceptUsd: status.cost.usd / 10 }));
  assert.equal(low.status, 402, "accepting less than the estimate is not an opt-in");
  assert.equal((await A.request("/design/image", json("POST", { prompt: "a box", botId: "bot_of_someone", confirm: true, acceptUsd: 99 }))).status, 400);
});
