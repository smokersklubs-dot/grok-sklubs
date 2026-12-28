import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The Excel / Word / PowerPoint previews on documents that are not well made: the reading takes a time that follows the
// size, the server goes on answering meanwhile, the limits count what really comes out of the file. Ordinary documents
// (saved by LibreOffice, openpyxl and python-pptx, with made-up content) give what they gave before.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-office-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";

const { api } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const { writeZip } = await import("../src/zipwrite.js");
const { officePreview, OfficeError, unxml } = await import("../src/officepreview.js");
const { officePreviewJson, OFFICE_WORK } = await import("../src/officeworker.js");

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "office");
const expected = JSON.parse(readFileSync(path.join(fixtures, "attendu.json"), "utf8")) as Record<string, unknown>;
const zip = (files: Record<string, string>) => writeZip(Object.entries(files).map(([name, data]) => ({ name, data })));
/** Text that does not compress, so that the tags beside it pass the limit on the compression ratio. */
let seed = 7;
const noise = (n: number) => { let s = ""; while (s.length < n) { seed = (seed * 48271) % 2147483647; s += seed.toString(36); } return s; };
const xlsx = (sheet: string, shared = "") => zip({
  "xl/workbook.xml": '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>', "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  "xl/worksheets/sheet1.xml": sheet, "xl/sharedStrings.xml": shared,
});

let jar = "", bot = "", root = "";
const headers = () => ({ "content-type": "application/json", cookie: jar });
async function preview(name: string, data: Buffer) {
  writeFileSync(path.join(root, name), data);
  const res = await api.request(`/bots/${bot}/files/office-preview?path=${encodeURIComponent(name)}`, { headers: headers() });
  return { status: res.status, type: res.headers.get("content-type"), cache: res.headers.get("cache-control"), json: await res.json() as any };
}

test("setup", async () => {
  const res = await api.request("/auth/signup", { method: "POST", headers: headers(), body: JSON.stringify({ email: "o@example.com", name: "O", password: "motdepasse-test" }) });
  jar = res.headers.get("set-cookie")!.split(";")[0];
  bot = (await (await api.request("/bots", { method: "POST", headers: headers(), body: JSON.stringify({ name: "Lea" }) })).json() as any).bot.id;
  root = path.join(config.workspaceDir, bot);
  mkdirSync(root, { recursive: true });
});

test("ordinary documents give the same preview as before, one or several at once", async () => {
  for (const [name, want] of Object.entries(expected)) assert.deepEqual(officePreview(readFileSync(path.join(fixtures, name)), name.split(".")[1]), want, name);
  const all = await Promise.all(Object.keys(expected).map((name) => preview(name, readFileSync(path.join(fixtures, name)))));
  for (const [i, name] of Object.keys(expected).entries()) {
    assert.deepEqual(all[i], { status: 200, type: "application/json", cache: "private, no-store", json: expected[name] }, name);
  }
});

/** Documents of tags that never close (or of what a reader could go over again and again). */
const n = 40_000, many = (tag: string) => tag.repeat(n) + noise(n * tag.length / 60);
const heavy: [string, string, Buffer][] = [
  ["rows", "xlsx", xlsx(many("<row>"))],
  ["cells", "xlsx", xlsx(`<row>${many("<c>")}</row>`)],
  ["shared texts", "xlsx", xlsx("", many("<si>"))],
  ["sheets", "xlsx", zip({ "xl/workbook.xml": many("<sheet ") })],
  ["a long target", "xlsx", zip({ "xl/workbook.xml": '<sheet r:id="rId1"/>', "xl/_rels/workbook.xml.rels": `<Relationship Id="rId1" Target="${"a".repeat(200_000)}${noise(4000)}"/>` })],
  ["tables", "docx", zip({ "word/document.xml": many("<w:tbl>") })],
  ["paragraphs", "docx", zip({ "word/document.xml": many("<w:p>") })],
  ["bodies", "docx", zip({ "word/document.xml": many("<w:body>") })],
  ["shapes", "pptx", zip({ "ppt/slides/slide1.xml": many("<p:sp>") })],
  ["slides", "pptx", zip({ "ppt/presentation.xml": many("<p:sldId ") })],
];
test("whatever a document holds, the server goes on answering while it is read, and the reading ends", { timeout: 300_000 }, async () => {
  const wrong: string[] = [];
  for (const [what, ext, buf] of heavy) {
    let last = performance.now(), gap = 0;
    const tick = setInterval(() => { const now = performance.now(); gap = Math.max(gap, now - last); last = now; }, 10);
    const t = performance.now();
    const r = await preview(`lourd.${ext}`, buf);
    const took = performance.now() - t;
    await new Promise((go) => setTimeout(go, 20));
    clearInterval(tick);
    if (r.status !== 200) wrong.push(`${what} (${ext}): ${r.status} ${JSON.stringify(r.json)}`);
    if (gap > 1000 || took > 5_000) wrong.push(`${what} (${ext}, ${buf.length} bytes): the server did not answer for ${Math.round(gap)} ms, the preview took ${Math.round(took)} ms`);
  }
  assert.deepEqual(wrong, []);
});

test("a character that does not exist does not fail the preview", async () => {
  const r = await preview("car.docx", zip({ "word/document.xml": "<w:body><w:p><w:t>a&#x7fffffff;b&#99999999999999999999;c&#233;</w:t></w:p></w:body>" }));
  assert.deepEqual(r.json.blocks, [{ type: "paragraph", text: "a\ufffdb\ufffdcé" }]);
  assert.equal(unxml("&lt;&#65;&#x1F600;&amp;"), "<A😀&");
});

test("an element with nothing in it is empty: no tag in the text shown, and the next ones keep their place", () => {
  const doc = officePreview(zip({ "word/document.xml": '<w:body><w:p><w:r><w:t xml:space="preserve"/></w:r><w:r><w:t>Bonjour</w:t></w:r></w:p></w:body>' }), "docx");
  assert.deepEqual(doc.blocks, [{ type: "paragraph", text: "Bonjour" }]);
  const book = officePreview(xlsx('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>', "<sst><si><t>un</t></si><si/><si><t>trois</t></si></sst>"), "xlsx");
  assert.deepEqual(book.sheets![0].rows, [["un", "", "trois"]]);
});

/** A zip whose announced sizes are the ones given, whatever its parts really hold. */
function lying(name: string, data: Buffer, size: number, packed?: number): Buffer {
  const buf = writeZip([{ name, data }]), dir = buf.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  buf.writeUInt32LE(size, 22); buf.writeUInt32LE(size, dir + 24);
  if (packed !== undefined) buf.writeUInt32LE(packed, dir + 20);
  return buf;
}
test("the limits count what comes out of the file, not what it says of itself", () => {
  const doc = Buffer.from(`<w:body><w:p><w:t>${"a".repeat(3_000_000)}</w:t></w:p></w:body>`);
  assert.throws(() => officePreview(lying("word/document.xml", doc, 1000), "docx"), OfficeError, "smaller than it is");
  assert.throws(() => officePreview(lying("word/document.xml", Buffer.from("<w:body/>".repeat(50)), 5000), "docx"), OfficeError, "bigger than it is");
  assert.throws(() => officePreview(lying("word/document.xml", doc, doc.length), "docx"), /too large/, "the right size: the ratio refuses it");
  // The compressed size announced covers bytes the decompression never uses.
  const stuffed = writeZip([{ name: "word/document.xml", data: doc }]), real = stuffed.readUInt32LE(18);
  const at = 30 + "word/document.xml".length + real, padding = 40_000, dir = stuffed.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  const wide = Buffer.concat([stuffed.subarray(0, at), Buffer.alloc(padding, 1), stuffed.subarray(at)]);
  wide.writeUInt32LE(real + padding, dir + padding + 20); wide.writeUInt32LE(dir + padding, wide.length - 6);
  assert.throws(() => officePreview(wide, "docx"), /too large/, "the ratio is measured on the bytes really used");
  assert.throws(() => officePreview(lying("word/document.xml", doc, doc.length, 0xfffffff), "docx"), OfficeError, "compressed bytes past the end of the file");
});

test("one long text shown in every cell does not make an answer without a limit: the sheet is cut, and says so", async () => {
  const row = `<row>${Array.from({ length: 26 }, (_, i) => `<c r="${String.fromCharCode(65 + i)}1" t="s"><v>0</v></c>`).join("")}</row>`;
  const r = await preview("repete.xlsx", xlsx(row.repeat(3000) + noise(60_000), `<sst><si><t>${noise(60_000)}</t></si></sst>`));
  assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200));
  const sheet = r.json.sheets[0];
  assert.equal(sheet.totalRows, 3000);
  assert.equal(sheet.truncated, true);
  assert.equal(sheet.rows[0][0].length, 32_767, "one cell: Excel's own limit");
  assert.ok(JSON.stringify(r.json).length < 45_000_000);
});

test("the limit is on the answer as it is sent: characters written longer than they are count for what they take", async () => {
  const odd = (n: number) => "\u0001".repeat(n); // six bytes each in the answer
  const sheets = xlsx(`<row><c t="s"><v>0</v></c></row>`.repeat(1300) + noise(3000), `<sst><si><t>${odd(32_000)}</t></si></sst>${noise(3000)}`);
  const table = zip({ "word/document.xml": `<w:body>${`<w:p><w:t>${odd(3000)}</w:t></w:p>`.repeat(2700)}${noise(300_000)}</w:body>` });
  const titles = zip({
    "ppt/presentation.xml": '<p:sldId r:id="a"/>'.repeat(300), "ppt/_rels/presentation.xml.rels": '<Relationship Id="a" Target="s.xml"/>',
    "ppt/s.xml": `<p:sp><p:ph type="title"/><a:p><a:t>${odd(90_000)}</a:t></a:p></p:sp>${noise(3000)}`,
  });
  for (const [ext, buf] of [["xlsx", sheets], ["docx", table], ["pptx", titles]] as const) {
    const sent = Buffer.byteLength(await officePreviewJson(buf, ext));
    assert.ok(sent > 10_000_000 && sent < 41_000_000, `${ext}: ${sent} bytes sent for a file of ${buf.length} bytes`);
  }
});

test("the reading stops at its time limit and when the person leaves; the previews that wait then go on", async () => {
  const slow = zip({ "xl/workbook.xml": "<sheet/>", "xl/sharedStrings.xml": Array.from({ length: 1_500_000 }, (_, i) => `<si><t>${(i * 7919 % 99991).toString(36)}</t></si>`).join("") });
  const small = () => officePreviewJson(readFileSync(path.join(fixtures, "ventes.xlsx")), "xlsx").then(JSON.parse);
  const usual = OFFICE_WORK.timeoutMs;
  OFFICE_WORK.timeoutMs = 60;
  try { await assert.rejects(officePreviewJson(slow, "xlsx"), (e: Error) => e instanceof OfficeError && /too large/.test(e.message)); } finally { OFFICE_WORK.timeoutMs = usual; }
  const leaving = new AbortController(), gone = new AbortController();
  const stopped = [officePreviewJson(slow, "xlsx", leaving.signal), officePreviewJson(slow, "xlsx", leaving.signal), officePreviewJson(slow, "xlsx", gone.signal)];
  const waits = small();
  gone.abort();
  setTimeout(() => leaving.abort(), 60);
  for (const p of await Promise.allSettled(stopped)) assert.equal((p as PromiseRejectedResult).reason?.name, "AbortError");
  assert.deepEqual(await waits, expected["ventes.xlsx"]);
  assert.deepEqual(await small(), expected["ventes.xlsx"]);
});
