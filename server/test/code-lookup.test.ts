import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-codelookup-"));
process.env.SESSION_SECRET = "code-lookup-test-secret-code-lookup-test";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { buildLookupCommand, makeCodeLookupTools, safeSubpath } = await import("../src/agent/tools-lsp.js");
const { shellQuote, escapeRegexLiteral } = await import("../src/capabilities.js");

test("commandes de recherche : motifs, exclusions, echappement", () => {
  const def = buildLookupCommand("definition", "myFunc");
  assert.match(def, /grep -rnE/);
  assert.match(def, /--exclude-dir=node_modules/);
  assert.match(def, /function\|class\|interface/);
  assert.match(def, /myFunc/);
  const refs = buildLookupCommand("references", "myFunc", "src/app");
  assert.match(refs, /-- 'src\/app'/);
  const diag = buildLookupCommand("diagnostics", "");
  assert.match(diag, /tsc --noEmit/);
  assert.match(diag, /py_compile/);
  assert.equal(shellQuote("a'b"), `'a'\\''b'`);
  assert.equal(escapeRegexLiteral("a.b*c"), "a\\.b\\*c");
  assert.equal(safeSubpath("src/app"), "src/app");
  assert.equal(safeSubpath("../outside"), null);
  assert.equal(safeSubpath("/etc/passwd"), null);
  assert.equal(safeSubpath(""), "");
});

const fakeWorld = (output: string, code: number | null = 0) => ({
  seen: [] as string[],
  async exec(_bot: unknown, command: string) {
    (this as { seen: string[] }).seen.push(command);
    return { code, output, timedOut: false };
  },
});
const ctx = () => ({ bot: { id: "b1", userId: "u1" }, user: { id: "u1", locale: "en" }, signal: new AbortController().signal }) as never;

test("code_lookup : definition, references, aucun resultat, garde-fous", async () => {
  const world = fakeWorld("src/a.ts:12:function myFunc() {}\nsrc/b.ts:3:const myFunc = () => {}\n");
  const [tool] = makeCodeLookupTools(world as never);
  const def = await tool.run({ query: "myFunc", kind: "definition" }, ctx());
  assert.match(String(def.content), /2 declaration line\(s\) for "myFunc"/);
  assert.match(String(def.content), /src\/a\.ts:12/);
  assert.match(world.seen[0], /grep -rnE/);

  const none = makeCodeLookupTools(fakeWorld("", 1) as never)[0];
  const miss = await none.run({ query: "ghost", kind: "references" }, ctx());
  assert.match(String(miss.content), /No use of "ghost" found/);
  assert.equal(miss.isError, undefined);

  const bad = await tool.run({ query: "not a symbol!", kind: "definition" }, ctx());
  assert.equal(bad.isError, true);
  const badPath = await tool.run({ query: "myFunc", kind: "references", path: "../etc" }, ctx());
  assert.equal(badPath.isError, true);
});
