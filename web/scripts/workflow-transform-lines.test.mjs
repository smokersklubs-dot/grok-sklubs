import assert from "node:assert/strict";
import { test } from "node:test";
import { fromTransformLines, toTransformLines } from "../src/components/workflowTransformLines.ts";

const text = "maj=upper:/nom\nttc=mul:/prix:1.2\nsolde=sub:/a:/b\nrond=round:/prix:2\njour=date:/d:fr\nplus=addDays:/d:7\nrem=replace:/nom:Ana|Zoé\nsous=substring:/nom:2|5\nfiche=concat:Client |/nom| (|/n|)";

test("transform lines become the fields object the server expects", () => {
  const f = fromTransformLines(text);
  assert.deepEqual(f.maj, { fn: "upper", path: "/nom" });
  assert.deepEqual(f.ttc, { fn: "mul", path: "/prix", by: 1.2 });
  assert.deepEqual(f.solde, { fn: "sub", path: "/a", byPath: "/b" });
  assert.deepEqual(f.rond, { fn: "round", path: "/prix", digits: 2 });
  assert.deepEqual(f.jour, { fn: "date", path: "/d", format: "fr" });
  assert.deepEqual(f.plus, { fn: "addDays", path: "/d", by: 7 });
  assert.deepEqual(f.rem, { fn: "replace", path: "/nom", find: "Ana", with: "Zoé" });
  assert.deepEqual(f.sous, { fn: "substring", path: "/nom", start: 2, end: 5 });
  assert.deepEqual(f.fiche, { fn: "concat", parts: ["Client ", { path: "/nom" }, " (", { path: "/n" }, ")"] });
});

test("lines → object → lines is stable, and blank or broken lines are ignored", () => {
  assert.equal(toTransformLines(fromTransformLines(text)), text);
  assert.deepEqual(fromTransformLines("\n  \nsans-egal\n=x\n"), {});
});
