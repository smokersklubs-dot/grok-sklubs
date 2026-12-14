import test from "node:test";
import assert from "node:assert/strict";
import {
  addTextLayer,
  createDoc,
  layerBounds,
  moveLayer,
  parseDoc,
  removeLayer,
  serializeDoc,
  setRetouch,
  updateLayer,
} from "../src/lib/creative-graphics/editor.ts";

test("document starts empty; a text layer is added centered with a stable id", () => {
  const doc = createDoc(100, 100);
  assert.deepEqual(doc.retouch, { brightness: 0, contrast: 0, saturation: 0 });
  const next = addTextLayer(doc, "Hi", { fontSize: 10 });
  assert.equal(next.rev, 1);
  assert.equal(next.layers.length, 1);
  const l = next.layers[0];
  assert.ok(l.id.length > 0);
  const b = layerBounds(l);
  assert.ok(Math.abs(l.x + b.width / 2 - 50) < 1e-9);
  assert.ok(Math.abs(l.y + b.height / 2 - 50) < 1e-9);
});

test("moving a layer snaps to page edges and centers (CG01)", () => {
  let doc = createDoc(100, 100);
  doc = addTextLayer(doc, "Hi", { x: 40, y: 40, fontSize: 10 });
  const id = doc.layers[0].id;
  const { doc: moved, guides } = moveLayer(doc, id, 2, 43);
  const l = moved.layers[0];
  assert.equal(l.x, 0);
  assert.equal(l.y, 44);
  assert.deepEqual(guides, [
    { axis: "x", position: 0 },
    { axis: "y", position: 50 },
  ]);
  const noSnap = moveLayer(doc, id, 2, 43, false);
  assert.equal(noSnap.doc.layers[0].x, 2);
  assert.deepEqual(noSnap.guides, []);
});

test("retouch values are clamped; invalid updates are ignored, not stored", () => {
  let doc = createDoc(10, 10);
  doc = setRetouch(doc, { brightness: 999, contrast: -999, saturation: 25.6 });
  assert.deepEqual(doc.retouch, { brightness: 100, contrast: -100, saturation: 26 });
  doc = addTextLayer(doc, "Texte", { fontSize: 20, color: "#ff0000" });
  const id = doc.layers[0].id;
  const updated = updateLayer(doc, id, { text: "Nouveau", fontSize: 9999, color: "red" });
  assert.equal(updated.layers[0].text, "Nouveau");
  assert.equal(updated.layers[0].fontSize, 400);
  assert.equal(updated.layers[0].color, "#ff0000");
  assert.equal(removeLayer(updated, id).layers.length, 0);
});

test("serialization roundtrips byte-stable with stable ids and revision", () => {
  let doc = createDoc(640, 480);
  doc = addTextLayer(doc, "Bonjour", { x: 12, y: 34, fontSize: 28, color: "#112233" });
  doc = setRetouch(doc, { brightness: 10 });
  const json = serializeDoc(doc);
  const back = parseDoc(json);
  assert.deepEqual(back, doc);
  assert.equal(serializeDoc(back), json);
});

test("malformed documents are refused", () => {
  assert.throws(() => parseDoc("not json"));
  assert.throws(() => parseDoc(JSON.stringify({ v: 2, width: 10, height: 10, layers: [] })));
  assert.throws(() => parseDoc(JSON.stringify({ v: 1, width: 0, height: 10, layers: [] })));
  assert.throws(() =>
    parseDoc(JSON.stringify({ v: 1, width: 10, height: 10, layers: [{ id: "a", kind: "text", text: "x", x: 0, y: 0, fontSize: 9999, color: "#fff" }] })),
  );
  assert.throws(() => createDoc(0, 10));
});
