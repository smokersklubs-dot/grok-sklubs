// A form inside another form: the browser reloads the page instead of doing what the inner button says, and what was
// typed is lost. Looks through components too, since the two forms are seldom written in the same file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "vite";

const src = join(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every form that holds another one, as "file:line -> the components in between". `sources`: path -> code. */
function nestedForms(sources) {
  const files = new Map(), outer = [];
  for (const [file, code] of sources) {
    const known = { own: new Map(), imports: new Map() }; files.set(file, known);
    const visit = (node, part, form) => {
      if (Array.isArray(node)) { for (const n of node) visit(n, part, form); return; }
      if (!node || typeof node !== "object") return;
      if (node.type === "ImportDeclaration" && node.source.value.startsWith(".")) {
        const base = join(dirname(file), node.source.value), from = [base, `${base}.tsx`, `${base}/index.tsx`].find((p) => sources.has(p));
        if (from) for (const s of node.specifiers) if (s.imported) known.imports.set(s.local.name, [from, s.imported.name]);
        return;
      }
      if ((node.type === "FunctionDeclaration" || node.type === "VariableDeclarator") && /^[A-Z]/.test(node.id?.name ?? "")) {
        part = { form: false, uses: new Set() }; known.own.set(node.id.name, part); form = null;
      }
      if (node.type === "JSXElement") {
        const name = code.slice(node.openingElement.name.start, node.openingElement.name.end);
        if (name === "form") {
          if (form) outer.push({ ...form, holds: null });
          if (part) part.form = true;
          form = { file, line: code.slice(0, node.start).split("\n").length };
        } else if (/^[A-Z]/.test(name)) { part?.uses.add(name); if (form) outer.push({ ...form, holds: name }); }
      }
      for (const key in node) if (typeof node[key] === "object") visit(node[key], part, form);
    };
    visit(parseAst(code, { lang: "tsx" }, file).body, null, null);
  }
  const way = (file, name, seen) => {
    const known = files.get(file), from = known.own.has(name) ? null : known.imports.get(name);
    if (from) return way(from[0], from[1], seen);
    const part = known.own.get(name);
    if (!part || seen.has(part)) return null;
    seen.add(part);
    if (part.form) return [name];
    for (const used of part.uses) { const rest = way(file, used, seen); if (rest) return [name, ...rest]; }
    return null;
  };
  const found = new Set();
  for (const o of outer) { const path = o.holds ? way(o.file, o.holds, new Set()) : ["form"]; if (path) found.add(`${relative(src, o.file)}:${o.line} -> ${path.join(" > ")}`); }
  return [...found];
}

test("no form stands inside another form, even through a component", () => {
  const sources = new Map();
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".tsx")) sources.set(p, readFileSync(p, "utf8")); } };
  assert.ok(existsSync(src)); walk(src);
  assert.ok(sources.size > 300, "the interface was read");
  assert.deepEqual(nestedForms(sources), []);
});

test("the check itself sees a form in a form: written there, in another component, in another file", () => {
  const at = (name) => join(src, name);
  const inner = "export function Add() { return <form><input /></form>; }";
  const cases = [
    { "A.tsx": "function A() { return <form><p><form /></p></form>; }" },
    { "A.tsx": `${inner} function Mid() { return <div><Add /></div>; } function A() { return <form><Mid /></form>; }` },
    { "A.tsx": 'import { Add as More } from "./B"; const A = () => <form>{true && <More />}</form>;', "B.tsx": inner },
  ];
  for (const files of cases) assert.equal(nestedForms(new Map(Object.entries(files).map(([n, c]) => [at(n), c]))).length, 1, JSON.stringify(files));
  // Side by side, or two components that only share a name: nothing to say.
  assert.deepEqual(nestedForms(new Map([[at("A.tsx"), "function A() { return <><form /><form /></>; }"], [at("B.tsx"), inner], [at("C.tsx"), "function Add() { return <input />; } function C() { return <form><Add /></form>; }"]])), []);
});
