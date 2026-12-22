// What a signed-in account, a page address or a bot's command may hold: a very long run of spaces, slashes or half-open tags
// is read once, so that one request never holds the server for everyone else.
//
//   cd server && npx tsx --test test/account-texts-speed.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-account-texts-"));
Object.assign(process.env, { SESSION_SECRET: "test-only-account-texts", NO_SCHEDULER: "1", COMPUTER: "browser" });
after(() => rmSync(process.env.DATA_DIR!, { recursive: true, force: true }));

await import("../src/routes.js"); // the whole server first: its modules import one another
const { cleanAnnouncement } = await import("../src/announcements.js");
const { cleanBrief } = await import("../src/teambrief.js");
const { formatItems } = await import("../src/reach.js");
const { commandFloor } = await import("../src/relayguard.js");
const { crmIntent } = await import("../src/sklubs-crm-intent.js");
const { isWorkPath, parseWorkPath } = await import("../src/clientshared/workpaths.js");
const { sectionsOf, skillsPromptBlock } = await import("../src/skillhealth.js");
const { bots, skills, users } = await import("../src/store.js");

const LONG = 300_000, long = (s: string) => s.repeat(Math.ceil(LONG / s.length)).slice(0, LONG);
const RUNS: Record<string, string> = { spaces: long(" "), "spaces and tabs": long(" \t"), slashes: long("/"), "tags never closed": long("<a"), "half-open tags": long("< "), "one half-open tag": "<" + long(" ") };
const READERS: Record<string, (text: string) => unknown> = {
  "the title of an announcement": (s) => cleanAnnouncement({ kind: "info", title: `a${s}x`, body: "b" }, 1),
  "the text of an announcement": (s) => cleanAnnouncement({ kind: "info", title: "t", body: `a${s}x` }, 1),
  "the team brief": (s) => cleanBrief(`a${s}x`),
  "a result shown to the bot": (s) => formatItems([{ title: `a${s}x`, text: `a${s}x` }]),
  "a page address": (s) => isWorkPath(`${s}x`),
  "a command for the user's computer": (s) => commandFloor(`echo a${s}x`, "/home/u"),
  "a message": (s) => crmIntent(`retrouve${s}x`),
};
const time = (f: () => unknown) => { const at = performance.now(); try { f(); } catch { /* refused as too long: quickly, that is what matters */ } return performance.now() - at; };

for (const [name, read] of Object.entries(READERS)) test(`${name}: long runs are read once`, () => {
  for (const [what, s] of Object.entries(RUNS)) { const ms = time(() => read(s)); assert.ok(ms < 1000, `${what}: ${Math.round(ms)} ms`); }
});

test("a message of an ordinary length never takes a noticeable time, whatever it repeats", () => {
  for (const start of ["retrouve", "retrouve la marque", "crée une demande pour", "crée une demande", "jiren, retrouve", "/crm demande", "montre les demandes"])
    for (const s of [" ", "\n", " a", `${" ".repeat(19)}a`, " et crée une demande", " dans le crm"]) {
      const text = (start + s.repeat(2400)).slice(0, 2390) + "x", ms = time(() => crmIntent(text));
      assert.ok(ms < 150, `« ${start} » + ${JSON.stringify(s)}: ${Math.round(ms)} ms`);
    }
  assert.deepEqual(crmIntent(`retrouve la marque${" ".repeat(40)}Lumen dans le crm`), { kind: "read", name: "Lumen" });
  assert.deepEqual(crmIntent("crée une demande pour Lumen : rappeler\n\nlundi"), crmIntent(`crée une demande pour Lumen : rappeler${"\n".repeat(60)}lundi`));
});

test("a command too long to be checked is always asked", () => {
  for (const word of ["git push ", "cp ", "tee ", "curl | ", "npm install ", "; chmod "]) { const c = long(word), ms = time(() => commandFloor(c, "/home/u")); assert.ok(ms < 1000, `${word}: ${Math.round(ms)} ms`); }
  assert.deepEqual(commandFloor("echo " + "a".repeat(20_001), "/home/u"), { kind: "long" });
  assert.equal(commandFloor("echo " + "a".repeat(15_000), "/home/u"), null);
});

test("a skill of the longest size kept is read once, and so is the prompt of a bot that has several", () => {
  const owner = users.create("speed@example.com", "Lou", "password-1234"), bot = bots.create(owner.id, { name: "Lent" });
  for (const [i, run] of ["# ", " #", "# \t", "#", " ", "```\n", "\n# "].entries()) {
    const body = `# a${run.repeat(20_000)}`.slice(0, 19_990) + "\nfin", ms = time(() => sectionsOf(body));
    assert.ok(ms < 200, `${JSON.stringify(run)}: ${Math.round(ms)} ms`);
    skills.create(bot.id, `Longue ${i}`, "d", body);
  }
  const ms = time(() => skillsPromptBlock(bot.id));
  assert.ok(ms < 1000, `the prompt: ${Math.round(ms)} ms`);
  assert.deepEqual(sectionsOf("# Un #\na\n## Deux\nb").map((x) => x.title), ["Un", "Deux"]);
});

test("the ends of texts and addresses are cut as before", () => {
  assert.equal(cleanBrief("  a \t \n\n\n\nb  \r\nc\t").text, "a\n\nb\nc");
  assert.equal(formatItems([{ title: "a \n \n b", text: "x" }]).includes("a\n b"), true);
  assert.deepEqual(parseWorkPath("/missions/abcdef12///"), parseWorkPath("/missions/abcdef12"));
  assert.equal(isWorkPath("///"), isWorkPath("/"));
});

test("no address loses its last slashes the slow way", () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const src = path.join(import.meta.dirname, "../src");
  assert.deepEqual(walk(src).filter((f) => f.endsWith(".ts") && /replace\(\/(?:\\\/|\\s)\+\$\//.test(readFileSync(f, "utf8"))).map((f) => path.relative(src, f)), []);
});
