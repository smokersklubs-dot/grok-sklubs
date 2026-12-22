// A file the bot names in its answer (~/files/…) gets a button that opens it, whatever the language of its name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionedPaths } from "../src/lib/fileMentions.ts";

const paths = (text) => mentionedPaths(text).map((f) => f.path);

test("a file named in an answer is found, with its accents, in every language", () => {
  assert.deepEqual(paths("C'est prêt : ~/files/notes/Résumé.md, et `~/files/Synthèse-été.pdf`."), ["notes/Résumé.md", "Synthèse-été.pdf"]);
  assert.deepEqual(paths("Voir « ~/files/Devis-n°3.docx » (~/files/l’offre.PDF)."), ["Devis-n°3.docx", "l’offre.PDF"]);
  assert.deepEqual(paths("已保存 ~/files/会议记录.md。还有 ~/files/客户/名单.csv"), ["会议记录.md", "客户/名单.csv"]);
  assert.deepEqual(paths("~/files/मासिक.pdf ~/files/تقرير.pdf ~/files/De\u0301ja\u0300.txt"), ["मासिक.pdf", "تقرير.pdf", "De\u0301ja\u0300.txt"]);
  assert.deepEqual(mentionedPaths("~/files/Plan.PDF"), [{ path: "Plan.PDF", ext: "pdf" }]);
});

test("what is not a file named there is left alone, and a long text is read at once", () => {
  assert.deepEqual(paths("~/files/ et files/plan.md, ~/files/plan, ~/files/<b>.md, https://x.fr/files/a.pdf"), []);
  const start = performance.now();
  for (const s of ["~/files/", "~/files/a.b", "é.", "~/files/" + "é".repeat(50)]) mentionedPaths(s.repeat(400_000 / s.length));
  mentionedPaths("~/files/" + "a.bc".repeat(100_000));
  assert.ok(performance.now() - start < 1500, `${Math.round(performance.now() - start)} ms`);
});
