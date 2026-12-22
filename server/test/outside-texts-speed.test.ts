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
Object.assign(process.env, { DATA_DIR: dir, DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-outside-texts", NO_SCHEDULER: "1", COMPUTER: "browser" });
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
