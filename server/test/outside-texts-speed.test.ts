// The texts that are searched for a secret, an address or a file name (what goes to a model or leaves the server, a letter,
// a skill found on GitHub) may hold a word as long as the text: each of them is read once, and finds what it found before.
//
//   cd server && npx tsx --test test/outside-texts-speed.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sklubot-outside-texts-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-outside-texts", NO_SCHEDULER: "1", COMPUTER: "browser" });
after(() => rmSync(dir, { recursive: true, force: true }));

const { addressesIn, replaceAddresses } = await import("../src/htmlscan.js");
const { findSecrets } = await import("../src/shared.js");
const { checkShare } = await import("../src/sharecheck.js");
const { citedFiles, classifyLicence } = await import("../src/skillsgithub.js");
const { spamScore } = await import("../src/botmail.js");
const { amountsIn } = await import("../src/agent/grounding.js");
const { looksSecret } = await import("../src/agent/sensitive.js");
const { anonymise } = await import("../src/agent/anonymise.js");
const { maskForReport } = await import("../src/reports.js");
await import("../src/routes.js"); // the whole server first: the team files' modules import one another
const { parseTeamFile, parseFrontMatter } = await import("../src/teamfile.js");
const { parseSkillMd } = await import("../src/teammd.js");
const { parseEnv } = await import("../src/projectimport.js");
const { memoryFacts } = await import("../src/localimport.js");
const { normalize } = await import("../src/agent/grounding.js");
const { normBody } = await import("../src/native/mailproof.js");
const { supportedBy } = await import("../src/claimcheck.js");
const { looseJsonParse, scrub } = await import("../src/grokimport.js");
const { repairJson } = await import("../src/llm/jsonrepair.js");
const { sectionsOf } = await import("../src/skillhealth.js");
const { toSlackMrkdwn, toTelegramHtml } = await import("../src/chatformat.js");
const { publicLinksIn } = await import("../src/agent/links.js");
const { deliverableUrls } = await import("../src/agent/livecheck.js");
const { directCpuCommand } = await import("../src/agent/cpucommand.js");

const letter = (from: Partial<Parameters<typeof spamScore>[0]>) => spamScore({ subject: "", text: "", html: false, fromAddr: "a@b.fr", fromName: "", replyTo: "", auth: { spf: "pass", dkim: "pass", dmarc: "pass" }, links: 0, ...from });
const READERS: Record<string, (text: string) => unknown> = {
  "the secrets of a text": findSecrets,
  "the check before something leaves": (s) => checkShare(s, { userId: "u", botId: "b", locale: "fr", audience: "group", known: [], privateTexts: ["le code du local est rangé dans le tiroir du bureau"] }),
  "the files a skill names": citedFiles,
  "the licence of a skill": classifyLicence,
  "the sender's name": (s) => letter({ fromName: s }),
  "the words of a letter": (s) => letter({ text: s }),
  "the amounts of a sentence": amountsIn,
  "what memory refuses to keep": looksSecret,
  "a procedure without its names": (s) => anonymise(s, ["Camille"]),
  "the copy sent with a report": (s) => maskForReport(s),
  "the words of a file to import": (s) => scrub(s, "x", { stripped: [], placeholder: "·" }),
};
for (const [who, read] of Object.entries(READERS)) test(`${who}: 200 000 characters are read in well under a second`, () => {
  for (const unit of ["a", "1", "1 ", "1,1", " ", "\n", "a.", "-", "a@", "eyJ-", "password= ", "password=", "apikey", "apikey-", "](", "](a ", "urgent ", "crypto ", "MIT "]) for (const [start, end] of [["", ""], ["password=", ""], ["MIT", "x"], ["", "\n"]]) {
    const text = start + unit.repeat(Math.ceil(200_000 / unit.length)) + end, from = performance.now();
    read(text);
    const ms = performance.now() - from;
    assert.ok(ms < 1_000, `${JSON.stringify([start, unit, end])} : ${Math.round(ms)} ms`);
  }
});

test("a long key and a phone number are still seen, wherever they begin", () => {
  for (const s of ["aB3-aB3-aB3-aB3-aB3-aB3-aB3", "--aB3-aB3-aB3-aB3-aB3-aB3-aB3", "x-! aB3_aB3_aB3_aB3_aB3_aB3_aB3.", "(abcdefghijklmnopqrstuvwX1)"]) assert.equal(looksSecret(s), true, s);
  // Read run by run: a page of long words without a space is still read once.
  const words = "abcdefghijklmnopqrstuvwx!".repeat(40_000), from = performance.now();
  assert.deepEqual([looksSecret(words), looksSecret(`${words}B3`), looksSecret(`${words} B3`)], [false, true, false]);
  assert.ok(performance.now() - from < 1_000, `${Math.round(performance.now() - from)} ms`);
  for (const s of ["aB3-aB3-aB3", "abcdefghijklmnopqrstuvwxyzabcd", "un-mot-compose-tres-long-sans-chiffre-ni-majuscule"]) assert.equal(looksSecret(s), false, s);
  for (const s of ["06 12 34 56 78", "+33 6 12 34 56 78", "0612345678"]) assert.match(anonymise(`appelle le ${s} demain`), /^appelle le \{(?:phone|number)\} demain$/, s);
});

test("the same addresses, secrets, files and spam words as with the former expressions", () => {
  let seed = 20261222;
  const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
  const PIECES = ["eyJ", "eyJabcdefghijkl", ".eyJabcdefghijkl", ".abcdefghijkl", "-", "_", ".", "api_key", "apikey", "api-key", "api", "API_SECRET", "key", "x", "=", ":", " ", "  ", "\n", "\"", "'", "«", "password", "mdp:", "token", "=>",
    "abcd1234EFGH5678ijkl", "abc", "1234", "a@", "@", "b.fr", "a.b@c.d-e.com", "](", "](a.md", ")", " \"t\"", "./b.txt", "urgent ", "payment ", "crypto ", "invest"];
  const API = /\b[A-Za-z0-9_]*(?:api[_-]?key|apikey|api[_-]?secret)[A-Za-z0-9_]*\s*[=:]\s*["']?([A-Za-z0-9+/=_-]{16,})/gi, JWT = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
  const LABELLED = /(?<![\p{L}\p{N}_])(password|mdp|api[_ -]?key|secret|token)\s*(?:[:=]|=>)\s*["'«]?\s*([^\s"'»]{4,300})/giu, ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  let secrets = 0, files = 0;
  for (let n = 0; n < 40_000; n++) {
    let text = "";
    for (let k = 1 + random(16); k > 0; k--) text += PIECES[random(PIECES.length)];
    const said = JSON.stringify(text), found = findSecrets(text), covered = (at: number, end: number) => found.some((s) => s.start <= at && s.end >= end) || found.some((s) => s.start < end && s.end > at);
    assert.deepEqual([...addressesIn(text)].map((m) => [m.index, m[0]]), [...text.matchAll(ADDRESS)].map((m) => [m.index, m[0]]), said);
    assert.equal(replaceAddresses(text, "·"), text.replace(ADDRESS, "·"), said);
    for (const m of [...text.matchAll(API), ...text.matchAll(JWT)]) { const value = m[1] ?? m[0], at = m.index + m[0].lastIndexOf(value); assert.ok(covered(at, at + value.length), `${said} : ${value}`); secrets++; }
    for (const m of text.matchAll(LABELLED)) if (/^(?:password|mdp|api)/i.test(m[1]) && !/^(?:\.+|\[.*|x+)$/i.test(m[2])) { const at = m.index + m[0].lastIndexOf(m[2]); assert.ok(covered(at, at + m[2].length), `${said} : ${m[2]}`); secrets++; }
    const cited = citedFiles(text);
    for (const m of text.matchAll(/\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g)) if (/^[a-z]+\.md$/.test(m[1])) { assert.ok(cited.includes(m[1]), said); files++; }
    assert.equal(letter({ text }).score, Number(/\burgent\b.*\bpayment\b/i.test(text)) + Number(/\bcrypto\b.*\binvest/i.test(text)), said);
  }
  assert.ok(secrets > 1_000 && files > 100, `${secrets} secrets, ${files} files`);
});

test("a shared team file, a skill's header, an .env file or a claim: a long run of the same signs is read once", () => {
  const team = (body: string) => () => { try { parseTeamFile(`---\nformat: sklubot-equipe\nversion: 1\n---\n${body}`); } catch { /* refused: only the time counts here */ } };
  const read: [string, (run: string) => () => unknown][] = [
    ["a heading", (r) => team(`## Bot: A${r}b\n### Skill: c${r}d\nx`)],
    ["a header", (r) => () => [...parseFrontMatter(`a${r}b: c\nd: e${r}f`)]],
    ["a skill", (r) => () => parseSkillMd(`---\nname: a${r}b\n---\nx`)],
    ["an .env line", (r) => () => parseEnv(`A=b${r}c`)],
    ["a memory list", (r) => () => memoryFacts(`- a${r}b`)],
    ["a user's words", (r) => () => normalize(`a${r}b`)],
    ["a mail's text", (r) => () => normBody(`a${r}b`)],
    ["a skill's headings", (r) => () => sectionsOf(`# a${r}b`)],
    ["a header's value", (r) => () => { try { parseSkillMd(`---\nname: ${r}\u2028b\n---\nx`); } catch { /* refused: only the time counts here */ } }],
    ["a heading sent to a messaging service", (r) => () => [toTelegramHtml(`# a${r}b`), toSlackMrkdwn(`# a${r}b`)]],
    ["a web address", (r) => () => [publicLinksIn(`https://a.fr/${r}b`), deliverableUrls(`https://a.fr/${r}b`)]],
    ["a typed command", (r) => () => [directCpuCommand({ kind: "user", text: `cherche en ligne${r}b\nc` } as never), directCpuCommand({ kind: "user", text: `ouvre${r}b` } as never)]],
    ["an export to import", (r) => () => { try { looseJsonParse(`{"a":[1,"x"${r}2`); } catch { /* refused: only the time counts here */ } }],
    ["a model's call cut short", (r) => () => [repairJson(`{"a":1${r}2`), repairJson(`{"a":1,"b"${r}2`)]],
    ["a claim", (r) => () => supportedBy({ text: `Nos ${r}!`, kinds: ["other"] }, [{ id: "f", text: `Nos ${r.slice(0, 40)}`, category: "other" }])],
  ];
  // Shorter first: a reader that goes back over the run is stopped by the first of them.
  for (const n of [2500, 100_000]) for (const [name, make] of read) for (const sign of [" ", "\t", "\n", "-", ".", "#", "1", "A", "Aa "]) {
    const run = make(sign.repeat(n)), t = performance.now();
    run();
    assert.ok(performance.now() - t < 1000, `${name}, ${n} × ${JSON.stringify(sign)}: ${Math.round(performance.now() - t)} ms`);
  }
  // What they read does not change.
  const f = parseTeamFile("---\nformat: sklubot-equipe\nversion: 1\ntitle : Mon équipe   # à moi\n---\n##   Bot: Léa  ##  \n### Compétence: Tri # A #\n\n1. x\n");
  assert.deepEqual([f.meta.title, f.bots[0].name, f.bots[0].skills[0].name], ["Mon équipe", "Léa", "Tri # A"]);
  assert.deepEqual(parseEnv("A = b   # c\nB=d#e"), [{ name: "A", value: "b" }, { name: "B", value: "d#e" }]);
  assert.deepEqual(memoryFacts("Note :\n\n  - un fait\n\n\n- deux faits"), ["Note :", "un fait", "deux faits"]);
  assert.deepEqual(memoryFacts("Note :\n# \n- un fait\n## Titre  \n- deux faits"), ["Note :", "un fait", "deux faits"]);
  assert.equal(normalize("Le « rendez-vous » -- d'Anne... "), "le rendez-vous d'anne");
  assert.deepEqual(sectionsOf("avant\n#  Un # titre ##  \nx\n##### trop bas\n#### b\ny").map((p) => p.title), ["Introduction", "Un # titre", "b"]);
  assert.equal(toTelegramHtml("  ###  Un # titre ##  \n#sans\n# #"), "<b>Un # titre</b>\n#sans\n<b>#</b>");
  assert.deepEqual(publicLinksIn("voir https://a.fr/b?c=1…», puis https://a.fr/d.e."), ["https://a.fr/b?c=1", "https://a.fr/d.e"]);
  assert.deepEqual(deliverableUrls("en ligne : https://a.fr/b!?"), ["https://a.fr/b"]);
  const cx = { stripped: [], placeholder: "·" };
  assert.deepEqual(["mdp Gmail : « abcd1 »", "code pin = «abc", "mdp est abc"].map((s) => scrub(s, "x", cx).text), ["mdp Gmail : « · »", "code pin = ·", "mdp est abc"]);
  assert.deepEqual([looseJsonParse('{"a":[1,"x" : ').value, looseJsonParse('{"a":1,"b"').value, repairJson('{"a":1 , "b" : ')], [{ a: [1] }, { a: 1 }, { a: 1 }]);
  for (const [text, input] of [["cherche en ligne  :   un vélo bleu", { query: "un vélo bleu", allow_paid: false }], ["ouvre: https://a.fr/b", { url: "https://a.fr/b", new_tab: true }], ["cherche en ligne  a", undefined], ["cherche en ligne :un vélo", undefined]] as const)
    assert.deepEqual(directCpuCommand({ kind: "user", text } as never)?.input, input, text);
});
