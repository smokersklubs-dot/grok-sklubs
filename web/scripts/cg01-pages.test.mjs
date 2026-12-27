import test from "node:test";
import assert from "node:assert/strict";
import { buildPdf, jpegSize, dataUrlBytes } from "../src/lib/creative-graphics/pdf.ts";
import { TEMPLATES, templateDoc } from "../src/lib/creative-graphics/templates.ts";
import { animFrame, animLength, apply, createDoc, getPage, pageCount, parseDoc, serializeDoc, resizeLayers, assertDoc } from "../src/lib/creative-graphics/document.ts";

// A real 1x1 JPEG.
const JPG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
test("jpegSize reads the frame header; anything else is refused", () => {
  assert.deepEqual(jpegSize(dataUrlBytes(JPG)), { width: 1, height: 1 });
  assert.throws(() => jpegSize(new Uint8Array([1, 2, 3, 4])), /Not a JPEG/);
  assert.throws(() => dataUrlBytes("https://x.test/a.jpg"), /data URL/);
});
test("buildPdf writes a structurally valid multi-page PDF (xref offsets point at the objects)", () => {
  const source = ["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"];
  const pages=source.map(src=>{const jpeg=dataUrlBytes("data:image/jpeg;base64,"+src);return {jpeg,...jpegSize(jpeg)}});
  const pdf = buildPdf(pages); const txt = Buffer.from(pdf).toString("latin1");
  assert.ok(txt.startsWith("%PDF-1.4") && txt.trimEnd().endsWith("%%EOF"));
  assert.match(txt, /\/Count 2/); assert.match(txt, /\/MediaBox \[0 0 12 6\]/); assert.match(txt, /\/MediaBox \[0 0 6 12\]/);
  const xr = Number(txt.match(/startxref\n(\d+)/)[1]); assert.ok(txt.slice(xr).startsWith("xref"));
  const lines = txt.slice(xr).split("\n"); const n = Number(lines[1].split(" ")[1]);
  for (let i = 1; i < n; i++) { const off = Number(lines[2 + i].slice(0, 10)); assert.ok(txt.slice(off).startsWith(`${i} 0 obj`), `object ${i} sits at its offset`); }
  assert.throws(() => buildPdf([]), /No page/);
});
test("every built-in template is a valid, fully translatable design", () => {
  assert.ok(TEMPLATES.length >= 8);
  const keys = new Set();
  for (const t of TEMPLATES) {
    const d = templateDoc(t, (k) => { keys.add(k); return "Texte " + k.split(".").pop(); });
    assertDoc(d); assert.equal(d.width, t.width); assert.ok(d.layers.some((l) => l.type === "text"), t.id + " has a headline");
    for (const l of d.layers) assert.ok(l.x + l.width > 0 && l.y + l.height > 0 && l.x < d.width && l.y < d.height, `${t.id}/${l.id} touches the page`);
    assert.deepEqual(parseDoc(serializeDoc(d)), d);
  }
  assert.ok(keys.size >= 14);
});
test("animation is a pure function of time: hidden before its delay, fully shown after its end", () => {
  const a = { kind: "slide-up", ms: 500, delay: 200 };
  assert.deepEqual(animFrame(a, 0), { o: 0, dx: 0, dy: 80, s: 1 });
  assert.deepEqual(animFrame(a, 700), { o: 1, dx: 0, dy: 0, s: 1 });
  assert.deepEqual(animFrame(undefined, 0), { o: 1, dx: 0, dy: 0, s: 1 });
  for (const kind of ["fade", "slide-up", "slide-left", "zoom", "pop"]) { const e = animFrame({ kind, ms: 300, delay: 0 }, 9999); assert.deepEqual([e.o, e.dx, e.dy, +e.s.toFixed(6)], [1, 0, 0, 1], kind + " ends at rest"); }
  const L = (id, anim, visible = true) => ({ id, type: "rect", name: id, x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1, visible, locked: false, anim });
  assert.equal(animLength([L("a", a), L("b", { kind: "fade", ms: 1000, delay: 0 }), L("c", undefined), L("d", { kind: "fade", ms: 4000, delay: 0 }, false)]), 1000);
});
test("pages and resize behave the same in the browser bundle as on the server", () => {
  let d = apply(createDoc(), { op: "addPage", name: "B" });
  assert.deepEqual([pageCount(d), getPage(d, 1).name], [2, "B"]);
  const r = resizeLayers([{ id: "a", type: "text", name: "a", x: 10, y: 10, width: 100, height: 50, rotation: 0, opacity: 1, visible: true, locked: false, fontSize: 20, text: "x" }], { width: 100, height: 100 }, { width: 200, height: 100 }, "fit");
  assert.deepEqual([r[0].x, r[0].width, r[0].fontSize], [60, 100, 20]);
});
