import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Design Studio, second tranche: pages, templates, brand kit, thumbnails, server-side history, companions on pages.
// Fictional data only; every account is isolated from the others.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-graphicdocs2-"));
process.env.SESSION_SECRET = "graphic-docs-secret-graphic-docs-secret-02";
process.env.NO_SCHEDULER = "1";

const { users, bots } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const g = await import("../src/graphicdocs.js");
const { createDoc, apply, getPage, pageCount, MAX_PAGES } = await import("../src/clientshared/graphicdoc.js");
const { designStudioBotTools } = await import("../src/agent/design-studio-bot-tools.js");

const alice = users.create("alice2@example.test", "Alice", hashPassword("riviere-calme-1"), "fr");
const bob = users.create("bob2@example.test", "Bob", hashPassword("montagne-haute-11"), "fr");
const aBot = bots.create(alice.id, { name: "Atlas" } as never);
const layer = (id: string, o: Record<string, unknown> = {}) => ({ id, type: "rect", name: id, x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, visible: true, locked: false, fill: "#1b2f5c", ...o });
const refused = (fn: () => unknown, status: number) => assert.throws(fn, (e: unknown) => e instanceof g.GraphicDocError && e.status === status);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("pages: a design keeps several pages, each with its own size, layers and name", () => {
  let d = createDoc(1080, 1080, "#ffffff");
  d = apply(d, { op: "add", layer: layer("a") as never });
  d = apply(d, { op: "addPage", name: "Story", width: 1080, height: 1920 });
  d = apply(d, { op: "add", page: 1, layer: layer("b") as never });
  assert.equal(pageCount(d), 2);
  assert.deepEqual([getPage(d, 0).layers.length, getPage(d, 1).layers.length, getPage(d, 1).height], [1, 1, 1920]);
  const dup = apply(d, { op: "addPage", copyOf: 1, name: "Copie" });
  assert.equal(getPage(dup, 2).layers[0].id, "b");
  assert.notEqual(getPage(dup, 2).id, getPage(dup, 1).id, "a copied page gets its own id");
  const moved = apply(dup, { op: "movePage", page: 2, to: 0 });
  assert.equal(getPage(moved, 0).name, "Copie");
  const gone = apply(moved, { op: "removePage", page: 0 });
  assert.equal(pageCount(gone), 2);
  assert.throws(() => apply(createDoc(), { op: "removePage", page: 0 }), /at least one page/);
  assert.throws(() => apply(d, { op: "add", page: 5, layer: layer("x") as never }), /Unknown page/);
  let many = createDoc(); for (let i = 1; i < MAX_PAGES; i++) many = apply(many, { op: "addPage" });
  assert.throws(() => apply(many, { op: "addPage" }), /Too many pages/);
});

test("resize adapts the layout: fit keeps proportions and centres, stretch follows each axis", () => {
  let d = createDoc(1000, 1000, "#ffffff");
  d = apply(d, { op: "add", layer: layer("t", { type: "text", text: "Titre", fontSize: 100, x: 100, y: 100, width: 800, height: 200 }) as never });
  const fit = apply(d, { op: "resize", width: 2000, height: 1000, mode: "fit" });
  const t = fit.layers[0];
  assert.deepEqual([fit.width, fit.height, t.x, t.y, t.width, t.fontSize], [2000, 1000, 600, 100, 800, 100], "same scale, centred");
  const big = apply(d, { op: "resize", width: 2000, height: 2000 });
  assert.deepEqual([big.layers[0].x, big.layers[0].fontSize, big.layers[0].width], [200, 200, 1600]);
  const st = apply(d, { op: "resize", width: 2000, height: 1000, mode: "stretch" });
  assert.deepEqual([st.layers[0].x, st.layers[0].width, st.layers[0].fontSize], [200, 1600, 100]);
  assert.throws(() => apply(d, { op: "resize", width: 0, height: 10 }), /page size/);
});

test("effects and animation are validated", () => {
  const d = createDoc();
  const ok = apply(d, { op: "add", layer: layer("s", { shadow: { x: 4, y: 4, blur: 10, color: "#00000080" }, blur: 3, anim: { kind: "pop", ms: 600, delay: 100 }, fontFamily: "Georgia" }) as never });
  assert.equal(ok.layers[0].anim?.kind, "pop");
  for (const bad of [{ fontFamily: "Comic Sans" }, { shadow: { x: 1, y: 1, blur: 5, color: "red" } }, { blur: 500 }, { anim: { kind: "explode", ms: 500, delay: 0 } }, { anim: { kind: "fade", ms: 10, delay: 0 } }])
    assert.throws(() => apply(d, { op: "add", layer: layer("z", bad) as never }), /Invalid (font|effect|animation)/);
});

test("storage: pages count, thumbnails, copies and templates stay inside the account", () => {
  let doc = apply(createDoc(), { op: "add", layer: layer("a") as never });
  doc = apply(doc, { op: "addPage" });
  const d = g.createDesign(alice.id, { title: "Deux pages", doc, thumb: PNG });
  assert.deepEqual([d.pages, d.layers, d.thumb, d.kind], [2, 1, true, "design"]);
  assert.equal(g.designThumb(alice.id, d.id)?.type, "image/png");
  assert.equal(g.designThumb(bob.id, d.id), null, "another account has no access to the thumbnail");
  const noThumb = g.createDesign(alice.id, { title: "x", doc: createDoc(), thumb: "data:image/svg+xml;base64,AAAA" });
  assert.equal(noThumb.thumb, false, "only png/jpeg/webp thumbnails are stored");
  const tpl = g.duplicateDesign(alice.id, d.id, { title: "Mon modèle", kind: "template" });
  assert.equal(tpl.kind, "template");
  assert.ok(!g.listDesigns(alice.id).some((x) => x.id === tpl.id), "templates are not in the designs list");
  assert.ok(g.listDesigns(alice.id, "template").some((x) => x.id === tpl.id));
  const fromTpl = g.duplicateDesign(alice.id, tpl.id, { title: "Depuis le modèle" });
  assert.deepEqual([fromTpl.kind, fromTpl.pages, fromTpl.version], ["design", 2, 1]);
  refused(() => g.duplicateDesign(bob.id, d.id), 404);
  assert.ok(!g.botListDesigns(alice.id, aBot.id).some((x) => x.id === tpl.id), "companions never see templates");
});

test("history: every save is kept, readable and restorable; a restore is a new version", () => {
  const d0 = g.createDesign(alice.id, { title: "Histoire", doc: apply(createDoc(), { op: "add", layer: layer("one") as never }) });
  const d1 = g.saveDesign(alice.id, d0.id, { doc: apply(d0.doc, { op: "add", layer: layer("two") as never }), baseVersion: 1 });
  const d2 = g.saveDesign(alice.id, d0.id, { doc: apply(d1.doc, { op: "remove", id: "one" }), baseVersion: 2 });
  const vs = g.listVersions(alice.id, d0.id);
  assert.deepEqual(vs.map((v) => [v.version, v.layers]), [[3, 1], [2, 2], [1, 1]]);
  assert.equal(g.readVersion(alice.id, d0.id, 2).layers.length, 2);
  const back = g.restoreVersion(alice.id, d0.id, { version: 2, baseVersion: d2.version });
  assert.deepEqual([back.version, back.doc.layers.map((l) => l.id)], [4, ["one", "two"]]);
  assert.equal(g.listVersions(alice.id, d0.id)[0].by, "owner:restore");
  refused(() => g.restoreVersion(alice.id, d0.id, { version: 2, baseVersion: 1 }), 409);
  refused(() => g.readVersion(alice.id, d0.id, 99), 404);
  refused(() => g.listVersions(bob.id, d0.id), 404);
  refused(() => g.readVersion(bob.id, d0.id, 1), 404);
  refused(() => g.restoreVersion(bob.id, d0.id, { version: 1, baseVersion: 4 }), 404);
  g.removeDesign(alice.id, d0.id);
  refused(() => g.listVersions(alice.id, d0.id), 404);
});

test("history keeps only the last versions", () => {
  let cur = g.createDesign(alice.id, { title: "Longue", doc: createDoc() });
  for (let i = 0; i < g.MAX_VERSIONS + 5; i++) cur = g.saveDesign(alice.id, cur.id, { doc: apply(cur.doc, { op: "page", width: 500 + i }), baseVersion: cur.version });
  const vs = g.listVersions(alice.id, cur.id);
  assert.equal(vs.length, g.MAX_VERSIONS);
  assert.equal(vs[0].version, cur.version);
});

test("brand kit: private to the account, strictly validated, readable by companions without the logo", async () => {
  assert.deepEqual(g.getBrand(alice.id), { name: "", logo: null, colors: [], fonts: [] });
  const saved = g.saveBrand(alice.id, { name: " Maison Fictive ", logo: PNG, colors: [{ name: "Nuit", value: "#1B2F5C" }, { name: "", value: "#ff8800" }], fonts: ["Georgia", "Inter", "Georgia"] });
  assert.deepEqual([saved.name, saved.colors[0].value, saved.fonts], ["Maison Fictive", "#1b2f5c", ["Georgia", "Inter"]]);
  assert.deepEqual(g.getBrand(bob.id), { name: "", logo: null, colors: [], fonts: [] }, "Bob does not see Alice's brand");
  refused(() => g.saveBrand(alice.id, { colors: [{ name: "x", value: "red" }] }), 400);
  refused(() => g.saveBrand(alice.id, { colors: Array.from({ length: 13 }, () => ({ name: "x", value: "#000000" })) }), 400);
  refused(() => g.saveBrand(alice.id, { fonts: ["Wingdings"] }), 400);
  refused(() => g.saveBrand(alice.id, { fonts: ["Inter", "Georgia", "Palatino", "Verdana", "Impact"] }), 400);
  refused(() => g.saveBrand(alice.id, { logo: "data:image/svg+xml;base64,AAAA" }), 400);
  refused(() => g.saveBrand(alice.id, { logo: "https://example.test/logo.png" }), 400);
  const ctx = { bot: bots.byId(aBot.id)!, user: alice, depth: 0, signal: new AbortController().signal } as never;
  const out = JSON.parse((await designStudioBotTools.find((t) => t.spec.name === "canvix_brand")!.run({}, ctx)).content);
  assert.deepEqual([out.name, out.hasLogo, out.fonts], ["Maison Fictive", true, ["Georgia", "Inter"]]);
  assert.ok(!JSON.stringify(out).includes("base64"), "the logo bytes never reach a companion");
});

test("companions work on pages: add a page, edit it, resize it — atomically, with the version they read", async () => {
  const d = g.botCreateDesign(alice.id, aBot.id, { title: "Par compagnon" });
  const text = { type: "text", name: "Titre", x: 50, y: 50, width: 400, height: 80, fill: "#1b2f5c", text: "Bonjour", fontSize: 60, fontFamily: "Georgia", shadow: { x: 2, y: 2, blur: 4, color: "#00000066" }, anim: { kind: "fade", ms: 500, delay: 0 } };
  const e = g.botEditDesign(alice.id, aBot.id, d.id, d.version, [
    { op: "add", layer: text }, { op: "addPage", name: "Page 2", width: 1080, height: 1920 }, { op: "add", page: 1, layer: { ...text, name: "Titre 2" } },
    { op: "resize", page: 0, width: 1920, height: 1080, mode: "fit" },
  ]);
  assert.deepEqual([pageCount(e.doc), e.doc.width, e.doc.layers[0].fontSize, getPage(e.doc, 1).layers[0].name], [2, 1920, 60, "Titre 2"]);
  assert.equal(e.doc.layers[0].provenance?.source, "bot");
  // a bad command in the batch leaves the design untouched
  refused(() => g.botEditDesign(alice.id, aBot.id, d.id, e.version, [{ op: "removePage", page: 1 }, { op: "add", page: 7, layer: text }]), 400);
  assert.equal(g.getDesign(alice.id, d.id).version, e.version);
  const tool = designStudioBotTools.find((t) => t.spec.name === "canvix_read")!;
  const read = JSON.parse((await tool.run({ id: d.id }, { bot: bots.byId(aBot.id)!, user: alice, depth: 0, signal: new AbortController().signal } as never)).content);
  assert.deepEqual([read.pages.length, read.pages[1].height, read.pages[1].layers[0].anim.kind], [2, 1920, "fade"]);
  assert.equal(g.listVersions(alice.id, d.id)[0].by, `bot:${aBot.id}`, "the history says who changed it");
});

test("the two design tool sets coexist: names are unique in the registry the companions really get", async () => {
  const { builtinTools } = await import("../src/agent/tools.js");
  const names = builtinTools({ owner: alice.id, bgTasks: false }).map((t) => t.spec.name);
  assert.equal(new Set(names).size, names.length, "no tool name is offered twice");
  for (const n of ["design_list", "design_read", "design_propose", "canvix_list", "canvix_read", "canvix_create", "canvix_edit", "canvix_brand"]) assert.ok(names.includes(n), n);
});

test("Canvix companion crops a shared image atomically without seeing or changing its original bytes", async () => {
  // This is a photo, not the registered brand logo from the earlier fixture.
  const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNg1bjzHwADSAIJCEcqGQAAAABJRU5ErkJggg==";
  assert.notEqual(photo, g.getBrand(alice.id).logo);
  const d = g.createDesign(alice.id, { title:"Recadrage", doc:apply(createDoc(800,600),{op:"add",layer:layer("photo",{type:"image",src:photo,width:400,height:200}) as never}) });
  const shared = g.setDesignBots(alice.id,d.id,[aBot.id]);
  const crop={left:25,top:10,right:25,bottom:10};
  const e=g.botEditDesign(alice.id,aBot.id,d.id,shared.version,[{op:"cropImage",id:"photo",crop}]);
  assert.deepEqual(e.doc.layers[0].crop,crop);
  assert.equal(e.doc.layers[0].src,photo);
  assert.equal(e.doc.layers[0].width,200);
  const tool=designStudioBotTools.find(t=>t.spec.name==="canvix_read")!;
  const read=JSON.parse((await tool.run({id:d.id},{bot:bots.byId(aBot.id)!,user:alice,depth:0,signal:new AbortController().signal} as never)).content);
  assert.deepEqual(read.layers[0].crop,crop);
  assert.ok(!JSON.stringify(read).includes("base64"));
  refused(()=>g.botEditDesign(alice.id,aBot.id,d.id,shared.version,[{op:"cropImage",id:"photo",crop}]),409);
  refused(()=>g.botEditDesign(alice.id,aBot.id,d.id,e.version,[{op:"cropImage",id:"photo",crop:{...crop,left:75}}]),400);
  assert.equal(g.getDesign(alice.id,d.id).version,e.version);
  refused(()=>g.getDesign(bob.id,d.id),404);
});
