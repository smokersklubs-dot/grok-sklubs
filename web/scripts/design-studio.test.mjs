// Design Studio (DS02): the editor's operations (components/design/designModel.ts), the shared drawing
// (designSvg.ts, the same file as server/src/design-svg.ts) and the templates (designTemplates.ts).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addNode, addPage, align, commit, distribute, duplicate, duplicatePage, historyOf, HISTORY_MAX, inMarquee, makeNode, moveBy,
  redo, removeNodes, removePage, reorder, resizeBox, rotateTo, safeColor, setBackground, setNode, snap, undo, updateNodes,
} from "../src/components/design/designModel.ts";
import { pageSvg, nodeTransform } from "../src/components/design/designSvg.ts";
import { HOUSE_TOKENS, STUDIOS, TEMPLATES, blankDoc } from "../src/components/design/designTemplates.ts";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const D = { fill: "#8f7ae6", text: "Hello", fontFamily: "Inter" };
const base = () => {
  let doc = blankDoc(1000, 800, "#ffffff");
  const p = doc.pages[0].id;
  const a = makeNode("rect", doc, D, { id: "a", x: 10, y: 10, w: 100, h: 50 });
  const b = makeNode("ellipse", doc, D, { id: "b", x: 300, y: 200, w: 80, h: 80 });
  const c = makeNode("text", doc, D, { id: "c", x: 700, y: 400, w: 200, h: 60 });
  doc = addNode(addNode(addNode(doc, p, a), p, b), p, c);
  return { doc, p };
};
const node = (doc, id) => doc.pages[0].nodes.find((n) => n.id === id);

test("new nodes are centred, typed and get defaults", () => {
  const doc = blankDoc(1000, 800, "#fff");
  const t = makeNode("text", doc, D);
  assert.equal(t.type, "text");
  assert.equal(t.x, Math.round((1000 - t.w) / 2));
  assert.equal(t.text, "Hello");
  assert.equal(makeNode("polygon", doc, D).sides, 6);
  assert.notEqual(makeNode("rect", doc, D).id, makeNode("rect", doc, D).id);
});

test("move, resize (handles, Shift ratio, minimum), rotate", () => {
  const { doc, p } = base();
  const moved = moveBy(doc, p, ["a", "b"], 5, -5);
  assert.deepEqual([node(moved, "a").x, node(moved, "a").y, node(moved, "b").x], [15, 5, 305]);
  assert.equal(node(doc, "a").x, 10, "the input is not changed");
  assert.deepEqual(resizeBox({ x: 0, y: 0, w: 100, h: 50 }, "se", 20, 10), { x: 0, y: 0, w: 120, h: 60 });
  assert.deepEqual(resizeBox({ x: 0, y: 0, w: 100, h: 50 }, "nw", 20, 10), { x: 20, y: 10, w: 80, h: 40 });
  assert.deepEqual(resizeBox({ x: 0, y: 0, w: 100, h: 50 }, "se", 100, 0, true), { x: 0, y: 0, w: 200, h: 100 }, "Shift keeps the ratio");
  assert.deepEqual(resizeBox({ x: 0, y: 0, w: 100, h: 50 }, "e", -500, 0), { x: 0, y: 0, w: 4, h: 50 }, "never below 4 px");
  const r = rotateTo(doc, p, ["a"], 450);
  assert.equal(node(r, "a").rotation, 90);
  assert.equal(node(rotateTo(doc, p, ["a"], 270), "a").rotation, -90);
  assert.match(nodeTransform(node(r, "a")), /rotate\(90 50 25\)/);
});

test("locked nodes do not move, resize or get deleted; the layers panel can still unlock them", () => {
  const { doc, p } = base();
  const locked = setNode(doc, p, "a", { locked: true });
  assert.equal(node(moveBy(locked, p, ["a"], 50, 50), "a").x, 10);
  assert.equal(node(updateNodes(locked, p, ["a"], { w: 999 }), "a").w, 100);
  assert.ok(node(removeNodes(locked, p, ["a"]), "a"));
  assert.equal(node(setNode(locked, p, "a", { locked: false }), "a").locked, false);
});

test("align and distribute", () => {
  const { doc, p } = base();
  const left = align(doc, p, ["a", "b", "c"], "left");
  assert.deepEqual(["a", "b", "c"].map((id) => node(left, id).x), [10, 10, 10]);
  const bottom = align(doc, p, ["a", "b"], "bottom");
  assert.equal(node(bottom, "a").y + 50, 280);
  const centred = align(doc, p, ["b"], "hcenter");
  assert.equal(node(centred, "b").x, 460, "one node aligns to the canvas");
  const spread = distribute(doc, p, ["a", "b", "c"], "h");
  const [a, b, c] = ["a", "b", "c"].map((id) => node(spread, id));
  assert.equal(b.x - (a.x + a.w), c.x - (b.x + b.w), "equal gaps");
  assert.equal(distribute(doc, p, ["a", "b"], "h"), doc, "two nodes: nothing to spread");
});

test("layers order, duplicate, delete, pages", () => {
  const { doc, p } = base();
  const order = (d) => d.pages[0].nodes.map((n) => n.id).join("");
  assert.equal(order(reorder(doc, p, "a", "up")), "bac");
  assert.equal(order(reorder(doc, p, "a", "top")), "bca");
  assert.equal(order(reorder(doc, p, "c", "bottom")), "cab");
  const dup = duplicate(doc, p, ["a"]);
  assert.equal(dup.doc.pages[0].nodes.length, 4);
  assert.equal(node(dup.doc, dup.ids[0]).x, 34);
  assert.equal(order(removeNodes(doc, p, ["b"])), "ac");
  const two = addPage(doc, "Page 2", "#000000");
  assert.equal(two.doc.pages.length, 2);
  const copy = duplicatePage(doc, p, "Copy");
  assert.notEqual(copy.doc.pages[1].nodes[0].id, doc.pages[0].nodes[0].id, "copied nodes get new ids");
  assert.equal(removePage(doc, p), doc, "the last page stays");
  assert.equal(setBackground(doc, p, "javascript:x").pages[0].background, "#ffffff", "an unsafe colour is ignored");
  assert.equal(safeColor("#ABCDEF", "#000"), "#abcdef");
});

test("snapping to the canvas centre and other nodes, marquee selection", () => {
  const { doc, p } = base();
  const s = snap(doc, p, ["b"], { x: 457, y: 200, w: 80, h: 80 }, 6);
  assert.equal(s.dx, 3, "the box centre snaps to the canvas centre (500)");
  assert.deepEqual(s.guides.x, [500]);
  const t = snap(doc, p, ["b"], { x: 112, y: 63, w: 80, h: 80 }, 6);
  assert.equal(t.dx, -2, "left edge snaps to a's right edge (110)");
  assert.deepEqual(snap(doc, p, ["b"], { x: 250, y: 300, w: 80, h: 80 }, 6).guides, { x: [], y: [] });
  assert.deepEqual(inMarquee(doc.pages[0], { x: 0, y: 0, w: 400, h: 300 }), ["a", "b"]);
});

test("undo/redo history: steps, redo cleared by a new change, bounded", () => {
  const { doc, p } = base();
  let h = historyOf(doc);
  h = commit(h, moveBy(h.present, p, ["a"], 10, 0));
  h = commit(h, moveBy(h.present, p, ["a"], 10, 0));
  assert.equal(node(h.present, "a").x, 30);
  h = undo(h);
  assert.equal(node(h.present, "a").x, 20);
  h = redo(h);
  assert.equal(node(h.present, "a").x, 30);
  h = undo(undo(h));
  assert.equal(h.present, doc);
  assert.equal(undo(h), h, "nothing more to undo");
  h = commit(h, removeNodes(h.present, p, ["c"]));
  assert.equal(h.future.length, 0, "a new change clears redo");
  assert.equal(commit(h, h.present), h, "same state: no step");
  let big = historyOf(doc);
  for (let i = 0; i < HISTORY_MAX + 20; i++) big = commit(big, moveBy(big.present, p, ["a"], 1, 0));
  assert.equal(big.past.length, HISTORY_MAX);
});

test("the drawing is the server's: identical file, escaped text, animations with reduced motion", () => {
  assert.equal(readFileSync(join(WEB, "src/components/design/designSvg.ts"), "utf8"), readFileSync(join(WEB, "../server/src/design-svg.ts"), "utf8"));
  const { doc, p } = base();
  const evil = updateNodes(doc, p, ["c"], { text: "<script>alert(1)</script>", anim: "rise" });
  const svg = pageSvg(evil, 0, { animate: true });
  assert.ok(!svg.includes("<script>"));
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.match(svg, /@keyframes k-rise/);
  assert.match(svg, /prefers-reduced-motion: reduce/);
  assert.ok(!pageSvg(evil, 0).includes("@keyframes"), "no animation CSS unless asked");
});

test("every studio has templates or blank sizes, and every template builds a valid design with the tokens", () => {
  const tx = { title: "T", subtitle: "S", body: "B", cta: "C", brand: "Br", slide: (n) => `S${n}` };
  assert.equal(STUDIOS.length, 8);
  for (const s of STUDIOS) assert.ok(TEMPLATES.some((x) => x.studio === s.id), `${s.id} has a template`);
  for (const tpl of TEMPLATES) {
    const d = tpl.build(HOUSE_TOKENS, tx);
    assert.equal(d.width, tpl.width);
    assert.ok(d.pages.length >= 1 && d.pages.every((pg) => pg.nodes.length > 0), tpl.id);
    for (const n of d.pages.flatMap((pg) => pg.nodes)) assert.ok(/^#[0-9a-f]{3,8}$/i.test(n.fill), `${tpl.id} ${n.name} fill`);
    assert.ok(pageSvg(d, 0).startsWith("<svg"), tpl.id);
  }
  assert.equal(TEMPLATES.find((x) => x.id === "pitch").build(HOUSE_TOKENS, tx).pages.length, 3, "presentations have several slides");
});
