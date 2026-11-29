import { test } from "node:test";
import assert from "node:assert/strict";
import { isReactArtifactProject, sourceChanged, sourceDiagnostics, registerArtifactChangeGuard, mayLeaveArtifact, mayLeaveAllArtifacts } from "../src/lib/reactArtifact.ts";

const project = { format: "sklubot-react-project", version: 1, entry: "App.tsx", files: [{ path: "App.tsx", content: "export default () => <h1>Hello</h1>;" }, { path: "style.css", content: "h1 { color: red; }" }] };

test("the editor rejects incomplete or ambiguous source projects before displaying them", () => {
  assert.equal(isReactArtifactProject(project), true);
  for (const value of [null, {}, { ...project, version: 2 }, { ...project, entry: "absent.tsx" }, { ...project, files: [project.files[0], project.files[0]] }, { ...project, files: [{ path: "App.tsx", content: {} }] }]) {
    assert.equal(isReactArtifactProject(value), false);
  }
});

test("dirty detection covers every file and entry without changing the saved source", () => {
  const copied = structuredClone(project);
  assert.equal(sourceChanged(copied, project), false);
  copied.files[1].content = "h1 { color: blue; }";
  assert.equal(sourceChanged(copied, project), true);
  assert.equal(project.files[1].content, "h1 { color: red; }");
  assert.equal(sourceChanged({ ...project, entry: "style.css" }, project), true);
  assert.equal(sourceChanged({ ...project, files: project.files.slice(0, 1) }, project), true);
});

test("compilation diagnostics retain useful locations and ignore malformed server fields", () => {
  assert.deepEqual(sourceDiagnostics({ diagnostics: [{ message: "Missing closing tag", file: "App.tsx", line: 4, column: 0 }, null, { message: {} }, { message: "Invalid", line: -3, column: "2" }] }), [
    { message: "Missing closing tag", file: "App.tsx", line: 4, column: 0 }, { message: "Invalid" },
  ]);
  assert.deepEqual(sourceDiagnostics(null), []);
});

test("an older editor cleanup cannot remove the active draft's close guard", () => {
  const releaseOld = registerArtifactChangeGuard("artifact-a", () => true);
  const releaseNew = registerArtifactChangeGuard("artifact-a", () => false);
  releaseOld();
  assert.equal(mayLeaveArtifact("artifact-a"), false);
  assert.equal(mayLeaveAllArtifacts(), false);
  assert.equal(mayLeaveArtifact("artifact-b"), true);
  releaseNew();
  assert.equal(mayLeaveArtifact("artifact-a"), true);
  assert.equal(mayLeaveAllArtifacts(), true);
});
