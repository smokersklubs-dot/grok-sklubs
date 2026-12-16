import { test } from "node:test";
import assert from "node:assert/strict";
import { answerOpen, currentAsk, setAsk } from "../src/lib/ask.ts";
import { isReactArtifactProject, sourceChanged, sourceDiagnostics, registerArtifactChangeGuard, mayLeaveArtifact, mayLeaveAllArtifacts, leaveArtifactFile } from "../src/lib/reactArtifact.ts";

const project = { format: "sklubot-react-project", version: 1, entry: "App.tsx", files: [{ path: "App.tsx", content: "export default () => <h1>Hello</h1>;" }, { path: "style.css", content: "h1 { color: red; }" }] };

test("ART-01: switching files in Créations only discards a React draft after confirmation", async () => {
  let dirty = true;
  const picked = [];
  const unregister = registerArtifactChangeGuard("demo", { ask: () => dirty ? "Abandonner ?" : null, release: () => { dirty = false; } });
  try {
    leaveArtifactFile("demo", () => picked.push("other.md"));
    assert.equal(currentAsk()?.message, "Abandonner ?");
    answerOpen();
    await Promise.resolve();
    assert.equal(dirty, true);
    assert.deepEqual(picked, []);
    leaveArtifactFile("demo", () => picked.push("index.html"));
    currentAsk().resolve(true); setAsk(null);
    await Promise.resolve();
    assert.equal(dirty, false);
    assert.deepEqual(picked, ["index.html"]);
    leaveArtifactFile(undefined, () => picked.push("notes.md"));
    assert.deepEqual(picked, ["index.html", "notes.md"]);
  } finally { unregister(); answerOpen(); }
});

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
  const releaseOld = registerArtifactChangeGuard("artifact-a", { ask: () => null, release: () => {} });
  const releaseNew = registerArtifactChangeGuard("artifact-a", { ask: () => "Abandonner ?", release: () => {} });
  releaseOld();
  assert.equal(mayLeaveArtifact("artifact-a"), false);
  assert.equal(mayLeaveAllArtifacts(), false);
  assert.equal(mayLeaveArtifact("artifact-b"), true);
  releaseNew();
  assert.equal(mayLeaveArtifact("artifact-a"), true);
  assert.equal(mayLeaveAllArtifacts(), true);
  answerOpen();
});

test("audit 8: leaving a changed draft asks with the app's dialog; « yes » releases the guard and runs the action again", async () => {
  let released = false;
  const unregister = registerArtifactChangeGuard("artifact-c", { ask: () => (released ? null : "Abandonner les changements ?"), release: () => { released = true; } });
  let left = 0;
  const leave = () => { if (mayLeaveArtifact("artifact-c", leave)) left++; };
  leave();
  assert.equal(left, 0, "not left while the question is open");
  assert.equal(currentAsk()?.message, "Abandonner les changements ?");
  currentAsk().resolve(true); setAsk(null);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(left, 1, "left once the person agreed");
  released = false;
  leave();
  answerOpen(); // « Annuler »
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(left, 1, "a « no » keeps the draft");
  unregister();
});
