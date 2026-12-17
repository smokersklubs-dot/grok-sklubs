import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { NOTICES } from "../src/lib/creative-graphics/licences.ts";
const root = new URL("../", import.meta.url), pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const lic = (id) => readFileSync(new URL(`src/lib/creative-graphics/vendor/${id}/LICENSE`, root), "utf8");
test("every notice ships its verbatim licence text with the copyright line", () => {
  for (const n of NOTICES) {
    const text = lic(n.id);
    assert.match(text, /^MIT License/, n.id);
    assert.match(text, /Permission is hereby granted/, n.id);
    assert.match(text, /The above copyright notice and this permission notice shall be included/, n.id);
    const names = { canvix: "Ashiq Hussain Mir", konva: "Anton Lavrenov", "react-konva": "Anton Lavrenov" };
    assert.ok(text.includes(names[n.id]) && n.copyright.includes(names[n.id]), n.id + " copyright holder");
  }
});
test("the notices cover the third-party code of the studio (konva, react-konva, Canvix snap helper)", () => {
  assert.deepEqual(NOTICES.map((n) => n.id).sort(), ["canvix", "konva", "react-konva"]);
  assert.ok(pkg.dependencies.konva && pkg.dependencies["react-konva"], "both engines are declared dependencies");
  assert.ok(existsSync(new URL("src/lib/creative-graphics/vendor/canvix/snap.ts", root)));
});
test("the installed engines are MIT, as declared (no licence drift)", () => {
  for (const d of ["konva", "react-konva"]) {
    const p = ["node_modules", "../node_modules"].map((b) => new URL(`${b}/${d}/package.json`, root)).find((u) => existsSync(u));
    assert.equal(JSON.parse(readFileSync(p, "utf8")).license, "MIT", d);
  }
});
test("no GPL-family licence among the DIRECT web dependencies (transitive ones are not covered here)", () => {
  for (const d of Object.keys(pkg.dependencies)) {
    const p = ["node_modules", "../node_modules"].map((b) => new URL(`${b}/${d}/package.json`, root)).find((u) => existsSync(u)); if (!p) continue;
    const l = JSON.stringify(JSON.parse(readFileSync(p, "utf8")).license ?? "");
    assert.ok(!/GPL/i.test(l), `${d}: ${l}`);
  }
});
