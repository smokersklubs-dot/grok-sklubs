import assert from "node:assert/strict";
import { test } from "node:test";
import { compileReactArtifact, parseReactProject, REACT_PROJECT_FORMAT, ReactArtifactError } from "../src/reactartifact-compiler.js";

const project = (source = 'export default function App(){return <button>Ready</button>}') => ({ format: REACT_PROJECT_FORMAT, version: 1, entry: "App.tsx", files: [{ path: "App.tsx", content: source }] });

test("compiles actual React, TypeScript, local components, CSS and JSON into portable assets", async () => {
  const input = project('import {useState} from "react"; import {Label} from "./ui/Label"; import settings from "./settings.json"; import "./style.css"; export default function App(){const [n,setN]=useState<number>(0);return <button onClick={()=>setN(n+1)}><Label/>{settings.name}: {n}</button>}');
  input.files.push({ path: "ui/Label.tsx", content: 'export const Label=()=> <span>Count </span>;' }, { path: "settings.json", content: '{"name":"Test"}' }, { path: "style.css", content: 'button{color:navy}' });
  const result = await compileReactArtifact(input, '<Counter "test">');
  assert.match(result.html, /&lt;Counter &quot;test&quot;&gt;/);
  assert.match(result.html, /<script>/);
  assert.match(result.html, /href="artifact-app.css"/);
  assert.deepEqual(result.files.map((f) => f.path).sort(), ["artifact-app.css", "artifact-project.json"]);
  assert.deepEqual(JSON.parse(result.files.find((f) => f.path === "artifact-project.json")!.content), input);
  assert.ok(result.html.length > 10_000, "React is bundled in the HTML, not fetched from a CDN");
  assert.match(result.files.find((f) => f.path === "artifact-app.css")!.content, /navy/);
});

test("script-looking strings cannot close the compiled HTML script element", async () => {
  const result = await compileReactArtifact(project('export default ()=> <p>{"</ScRiPt><script>window.injected=true</script>"}</p>'), "Safe");
  assert.equal((result.html.match(/<\/script/gi) ?? []).length, 1, "only the wrapper closes the script");
  assert.match(result.html, /<\\\/ScRiPt>/i);
});

test("rejects unknown packages, server files, Node builtins and remote imports at compile time", async () => {
  for (const specifier of ["node:fs", "fs", "/etc/passwd", "../../package.json", "https://example.com/code.js", "react/../../package.json", "lodash"]) {
    await assert.rejects(compileReactArtifact(project(`import x from ${JSON.stringify(specifier)};export default ()=> <div>{String(x)}</div>`), "Test"), (error: unknown) => error instanceof ReactArtifactError && error.status === 422 && error.diagnostics.length > 0, specifier);
  }
});

test("schema has bounded input and no filesystem escape", () => {
  for (const path of ["../App.tsx", "/App.tsx", "a\\App.tsx", ".env.js", "a/b/c/d/App.tsx", "App.tsx?x", "App.sh"]) {
    const p = project(); p.entry = path; p.files[0].path = path;
    assert.throws(() => parseReactProject(p), ReactArtifactError, path);
  }
  assert.throws(() => parseReactProject({ ...project(), version: 2 }), /version/);
  assert.throws(() => parseReactProject({ ...project(), entry: "Missing.tsx" }), /missing/);
  assert.throws(() => parseReactProject({ ...project(), files: [...project().files, ...project().files] }), /Duplicate/);
  assert.throws(() => parseReactProject(project("a".repeat(100001))), (e: unknown) => e instanceof ReactArtifactError && e.status === 413);
});

test("compilation parses user modules without executing them, returns useful syntax locations and supports abort", async () => {
  await compileReactArtifact(project('globalThis.__sklubot_compile_test = 123; export default ()=> <div>Safe</div>'), "Safe");
  assert.equal((globalThis as Record<string, unknown>).__sklubot_compile_test, undefined);
  await assert.rejects(compileReactArtifact(project('export default function App(){return <div>'), "Broken"), (error: unknown) => error instanceof ReactArtifactError && error.diagnostics.some((d) => d.file === "App.tsx" && typeof d.line === "number"));
  await assert.rejects(compileReactArtifact(project(), "Stopped", AbortSignal.abort()), /cancelled/);
});
