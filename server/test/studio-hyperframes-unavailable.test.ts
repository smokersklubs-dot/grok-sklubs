import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { mustRun } from "./require-env.js";

const python = process.env.STUDIO_E2E_PYTHON || "python3";
const available = spawnSync(python, ["-c", "import ast"], { stdio: "ignore" }).status === 0;
const script = "import ast,types\nsrc=__import__('sys').stdin.read()\nnode=next(n for n in ast.parse(src).body if isinstance(n,ast.FunctionDef) and n.name==\"add_hyperframes_overlay\")\nclass FakePath:\n def __init__(self,name): self.name=name\n def __truediv__(self,item): return FakePath(self.name+\"/\"+item)\n def mkdir(self): pass\n def write_text(self,*a,**kw): pass\n def __str__(self): return self.name\nns={\"os\":types.SimpleNamespace(environ={},access=lambda *_:False,X_OK=1),\"sys\":__import__(\"sys\")}\nexec(compile(ast.Module(body=[node],type_ignores=[]),\"<actual render.py>\",\"exec\"),ns)\ntry:\n ns[\"add_hyperframes_overlay\"](\"original.mp4\",\"<p>test</p>\",{\"start\":0,\"end\":1},30,FakePath(\"tmp\"))\nexcept RuntimeError as err:\n assert str(err)==\"HYPERFRAMES_UNAVAILABLE\"\n print(\"PASS missing requested overlay is a render failure\")\nelse:\n raise AssertionError(\"renderer returned a valid source without requested overlay\")\n";
test("render.py fails closed when the requested HyperFrames CLI is absent", { skip: available ? false : mustRun("tools", "Python is unavailable") }, () => {
  const source = readFileSync(new URL("../templates/moneyprinter/render.py", import.meta.url), "utf8");
  const result = spawnSync(python, ["-c", script], { input: source, encoding: "utf8", timeout: 10_000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS missing requested overlay/);
});
