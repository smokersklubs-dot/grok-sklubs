import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// A file keeps its name, accents and all, wherever it passes: sent, saved by the bot, downloaded, taken out of a zip,
// handed from one bot to the next. And a name stays harmless: no folder, no hidden mark, nothing longer than a disk takes.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-names-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";

const { api } = await import("../src/routes.js");
const { config } = await import("../src/config.js");
const { saveFile, storeBytes, readLibraryFile, listFiles, teamDirOf, workspaceOf } = await import("../src/computer.js");
const { writeZip } = await import("../src/zipwrite.js");
const { builtinTools } = await import("../src/agent/tools.js") as any;

let jar = "", bot = "", root = "";
const lib = (rel: string) => path.join(root, rel);
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  jar = res.headers.get("set-cookie")?.split(";")[0] ?? jar;
  return { status: res.status, json: await res.json().catch(() => null) as any };
}
/** The name a browser gives the file: filename* when there is one (RFC 6266 §4.3), else filename. */
function namesIn(res: Response) {
  const header = res.headers.get("content-disposition") ?? "";
  return { kind: header.split(";")[0], full: decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(header)?.[1] ?? ""), plain: /filename="([^"]*)"/.exec(header)?.[1] ?? "", header };
}
const get = (url: string) => api.request(url, { headers: { cookie: jar } });

test("setup", async () => {
  await call("POST", "/auth/signup", { email: "o@example.com", name: "O", password: "motdepasse-test" });
  bot = (await call("POST", "/bots", { name: "Lea" })).json.bot.id;
  root = path.join(config.workspaceDir, bot);
  mkdirSync(root, { recursive: true });
});

test("a file sent keeps its name in every language, by both ways of sending", async () => {
  const names = ["Devis été n°3.docx", "Capture d’écran.png", "会议记录.md", "客户名单.md", "मासिक रिपोर्ट.pdf", "تقرير الشهر.pdf", "見積もり 2026.pdf"];
  for (const name of names) {
    const form = new FormData();
    form.set("file", new File(["a"], name));
    const sent = await (await api.request(`/bots/${bot}/uploads`, { method: "POST", headers: { cookie: jar }, body: form })).json() as any;
    assert.equal(sent.attachment?.name, name.normalize("NFC"), JSON.stringify(sent));
    assert.ok(existsSync(lib(`uploads/${name.normalize("NFC")}`)));
  }
  const raw = await (await api.request(`/bots/${bot}/uploads`, { method: "POST", headers: { cookie: jar, "x-sklubot-filename": encodeURIComponent("Devis été n°3.docx") }, body: "b" })).json() as any;
  assert.equal(raw.attachment.name, "Devis été n°3-2.docx", "a second file of that name still stands beside the first");
  // A Mac writes « é » as two characters: the name is the same one.
  const mac = await (await api.request(`/bots/${bot}/uploads`, { method: "POST", headers: { cookie: jar, "x-sklubot-filename": encodeURIComponent("Déjà vu.txt".normalize("NFD")) }, body: "b" })).json() as any;
  assert.equal(mac.attachment.name, "Déjà vu.txt".normalize("NFC"));
});

test("a name sent stays as safe as before: no folder, no hidden or reversing mark, no dot in front, within what a disk takes", async () => {
  const kept = (name: string) => storeBytes(bot, "sur", name, Buffer.from("x")).name;
  assert.equal(kept("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(kept("a\\b/c.txt"), "a_b_c.txt");
  assert.equal(kept(".bashrc"), "bashrc");
  assert.equal(kept(".."), "file");
  assert.equal(kept("\u200b..caché.txt"), "_..caché.txt");
  assert.equal(kept("a\u0000b\nc\u007fd\u0085.txt"), "a_b_c_d_.txt");
  assert.equal(kept("rm $(x) `y` 'z' \"q\";&|<>*?.sh"), `rm __x_ _y_ _z_ _q${"_".repeat(8)}.sh`);
  for (const mark of [0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff, 0xad, 0x61c, 0x34f, 0x3164, 0xfe0f, 0x2028])
    assert.equal(kept(`facture${String.fromCodePoint(mark)}gpj-${mark}.exe`), `facture_gpj-${mark}.exe`, mark.toString(16));
  const long = kept("会".repeat(300) + ".md");
  assert.ok(Buffer.byteLength(long) <= 255 && long.endsWith("会.md"), "cut on a whole character, the extension kept");
  const twin = kept("会".repeat(300) + ".md");
  assert.ok(Buffer.byteLength(twin) <= 255 && twin.endsWith("-2.md") && twin !== long, "with its number too");
  assert.ok(Buffer.byteLength(saveFile(bot, `sur/${"é".repeat(400)}.txt`, "x").split("/")[1]) <= 255);
  assert.equal(saveFile(bot, "sur/../../.././x/é.md", "x"), "sur/x/é.md");
});

test("a media sent under a very long name can still be used in the video studio, and says so in its extension", async () => {
  const { validClips } = await import("../src/studioclips.js");
  for (const [n, letter] of [[150, "l"], [190, "l"], [240, "é"], [400, "会"]] as const) for (const twin of [false, true]) {
    const name = storeBytes(bot, "uploads", `${letter.repeat(n)}.mp4`, Buffer.from("x")).name;
    assert.ok(name.length <= 160 && name.endsWith(twin ? "-2.mp4" : `${letter}.mp4`), name);
    assert.ok(validClips([{ id: "c1", name: "Plan", kind: "visual", path: `uploads/${name}`, start: 0, inPoint: 0, outPoint: 1 }]), name);
  }
});

test("the memories of a bot are exported whatever the letters of its name", async () => {
  for (const name of ["Léa", "Cœur de métier", "小明", "ليلى"]) {
    const id = (await call("POST", "/bots", { name })).json.bot.id;
    for (const format of ["md", "json"]) {
      const res = await get(`/bots/${id}/memories/export?format=${format}`);
      assert.equal(res.status, 200, `${name}: ${format}`);
      assert.equal(namesIn(res).full, `${name.replace(/ /g, "-")}-memories.${format}`);
    }
  }
});

test("a very long name is read once, whatever it is made of", () => {
  for (const s of [" ", "-", "#", ".", "\u0301\u0316", "\u202e", "é"]) {
    const start = performance.now();
    saveFile(bot, `lent/${s.repeat(200_000 / s.length)}.md`, "x");
    assert.ok(performance.now() - start < 1500, `${JSON.stringify(s)}: ${Math.round(performance.now() - start)} ms`);
  }
});

test("two notes with different names stay two notes; a note the bot writes over keeps its earlier version", async () => {
  assert.equal(saveFile(bot, "notes/会议记录.md", "réunion"), "notes/会议记录.md");
  assert.equal(saveFile(bot, "notes/客户名单.md", "clients"), "notes/客户名单.md");
  assert.equal(saveFile(bot, "notes/Déjà.md", "un"), "notes/Déjà.md");
  assert.equal(saveFile(bot, "notes/Dèjé.md", "deux"), "notes/Dèjé.md");
  assert.equal(readFileSync(lib("notes/会议记录.md"), "utf8"), "réunion");
  assert.equal(readFileSync(lib("notes/Déjà.md"), "utf8"), "un");
  const versions = async (p: string) => (await call("GET", `/bots/${bot}/files/versions?path=${encodeURIComponent(p)}`)).json.versions as { id: string; why: string }[];
  assert.equal((await versions("notes/Déjà.md")).length, 0, "nothing was written over yet");
  const save = builtinTools().find((t: any) => t.spec.name === "file_save");
  const ctx = { bot: { id: bot, generation: 1 }, user: { locale: "fr" }, thread: 0 };
  assert.match((await save.run({ filename: "notes/Déjà.md", content: "trois" }, ctx)).content, /notes\/Déjà\.md/);
  const [v, ...rest] = await versions("notes/Déjà.md");
  assert.ok(v && !rest.length && v.why === "save", "the content it replaced is kept once");
  await save.run({ filename: "notes/Déjà.md", content: "trois" }, ctx);
  assert.equal((await versions("notes/Déjà.md")).length, 1, "the same content again is not a change");
  assert.equal((await call("POST", `/bots/${bot}/files/versions/restore`, { path: "notes/Déjà.md", id: v.id })).status, 200);
  assert.equal(readFileSync(lib("notes/Déjà.md"), "utf8"), "un");
});

test("a file downloaded or shown keeps its name, with a plain one for old programs; nothing in it can reach the header", async () => {
  writeFileSync(lib("Devis (été) n°3 100%.docx"), "x");
  writeFileSync(lib("été'*\u202e;\r.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(lib("clip été.mp4"), Buffer.alloc(100));
  const at = (route: string, p: string) => get(`/bots/${bot}/files/${route}?path=${encodeURIComponent(p)}`);
  const doc = namesIn(await at("download", "Devis (été) n°3 100%.docx"));
  assert.deepEqual([doc.kind, doc.full, doc.plain], ["attachment", "Devis (été) n°3 100%.docx", "Devis _ete_ n_3 100_.docx"]);
  assert.match(doc.header, /^[\x20-\x7e]+$/);
  const view = namesIn(await at("view", "Devis (été) n°3 100%.docx"));
  assert.deepEqual([view.kind, view.full], ["attachment", "Devis (été) n°3 100%.docx"]);
  assert.equal(namesIn(await at("view", "clip été.mp4")).full, "clip été.mp4");
  const part = await api.request(`/bots/${bot}/files/view?path=${encodeURIComponent("clip été.mp4")}`, { headers: { cookie: jar, range: "bytes=0-9" } });
  assert.equal(part.status, 206);
  assert.equal(namesIn(part).full, "clip été.mp4");
  mkdirSync(lib("Projet été"));
  writeFileSync(lib("Projet été/index.html"), "<p>x</p>");
  assert.equal(namesIn(await get(`/bots/${bot}/developer/export?path=${encodeURIComponent("Projet été")}`)).full, "Projet été.zip");
  const { contentDisposition } = await import("../src/filenames.js");
  assert.equal(contentDisposition("été'()*\u202e;\r\n\"/\\.png"), `attachment; filename="ete${"_".repeat(11)}.png"; filename*=UTF-8''%C3%A9t%C3%A9%27%28%29%2A_%3B__%22__.png`);
  assert.equal(contentDisposition("a\ud800.txt", "inline"), "inline; filename=\"a_.txt\"; filename*=UTF-8''a%EF%BF%BD.txt", "half a character does not stop the download");
});

test("a file of the team folder is downloaded under its own name too", async () => {
  const owner = (await call("GET", "/me")).json.user.id;
  mkdirSync(teamDirOf(owner), { recursive: true });
  writeFileSync(path.join(teamDirOf(owner), "Réunion d’été.txt"), "x");
  const res = await get(`/team-folder/files/download?path=${encodeURIComponent("Réunion d’été.txt")}`);
  assert.equal(res.status, 200);
  assert.equal(namesIn(res).full, "Réunion d’été.txt");
});

test("a PDF copied from the owner's computer, and the preview of a creation, keep their name", async () => {
  const { mediaResult } = await import("../src/agent/mycomputer.js");
  const out = mediaResult({ bot: { id: bot }, user: { locale: "fr" } } as any, "Reçu d’août.pdf", { mime: "application/pdf", data: Buffer.from("%PDF-1.4").toString("base64") });
  assert.match(String(out.content), /from-computer\/Reçu d’août\.pdf/);
  assert.ok(existsSync(lib("from-computer/Reçu d’août.pdf")));
  const { creations, recordRender } = await import("../src/agent/creations.js");
  const { bots } = await import("../src/store.js");
  writeFileSync(lib("Présentation d’été.txt"), "x");
  const made = recordRender(bots.byId(bot)!, { title: "Présentation", stage: "study", path: "Présentation d’été.txt" }) as { creation: { id: string } };
  const [render] = creations.renders(made.creation.id);
  assert.equal(namesIn(await get(`/bots/${bot}/creations/${made.creation.id}/renders/${render.id}`)).full, "Présentation d’été.txt");
});

/** A zip whose names are these bytes, without the flag that says they are UTF-8 (what macOS, and Windows' own menu, write). */
function plainZip(names: Buffer[]): Buffer {
  const places = names.map((n, i) => `${String.fromCharCode(97 + i)}`.repeat(n.length));
  const zip = writeZip(places.map((name) => ({ name, data: `contenu ${name[0]}` })));
  names.forEach((n, i) => { for (let at = zip.indexOf(places[i]); at >= 0; at = zip.indexOf(places[i], at + 1)) if ([30, 46].some((h) => zip.readUInt32LE(Math.max(0, at - h)) === (h === 30 ? 0x04034b50 : 0x02014b50))) n.copy(zip, at); });
  for (let at = 0; at + 10 < zip.length; at++) { const sig = zip.readUInt32LE(at); if (sig === 0x04034b50) zip.writeUInt16LE(0, at + 6); if (sig === 0x02014b50) zip.writeUInt16LE(0, at + 8); }
  return zip;
}

test("a zip made on a Mac or by Windows gives its files with their accents", async () => {
  const open = async (name: string, names: Buffer[]) => {
    writeFileSync(lib(name), plainZip(names));
    return call("POST", `/bots/${bot}/files/extract`, { path: name, confirm: true });
  };
  assert.equal((await open("mac.zip", [Buffer.from("données été.csv"), Buffer.from("Capture d’écran.png".normalize("NFD"))])).status, 200);
  assert.deepEqual(readdirSync(lib("mac")).sort(), ["Capture d’écran.png", "données été.csv"].map((n) => n.normalize("NFC")).sort());
  assert.equal(readFileSync(lib("mac/données été.csv"), "utf8"), "contenu a");
  // Code page 850, that of Windows in western Europe: « Été/Reçu à Ñandú n°1.txt ».
  assert.equal((await open("windows.zip", [Buffer.from([0x90, 0x74, 0x82, 0x2f, 0x52, 0x65, 0x87, 0x75, 0x20, 0x85, 0x20, 0xa5, 0x61, 0x6e, 0x64, 0xa3, 0x20, 0x6e, 0xf8, 0x31, 0x2e, 0x74, 0x78, 0x74])])).status, 200);
  assert.deepEqual(readdirSync(lib("windows/Été")), ["Reçu à Ñandú n°1.txt"]);
  // Read as text, these bytes are now marks that turn a name around: they are not let through.
  assert.equal((await open("marques.zip", [Buffer.from("facture\u202egpj.exe")])).status, 200);
  assert.deepEqual(readdirSync(lib("marques")), ["facture_gpj.exe"]);
  assert.equal((await open("controle.zip", [Buffer.from("a\u0001b.txt")])).status, 400);
  assert.equal((await open("dehors.zip", [Buffer.from("../é.txt")])).status, 400);
  assert.ok(!existsSync(lib("dehors")) && !existsSync(lib("controle")));
});

test("a file with accents is handed from one bot of a mission to the next, under its own name", async () => {
  const { verifiedInputCopy, newTransferBudget } = await import("../src/workflow-verified-transfer.js");
  const next = (await call("POST", "/bots", { name: "Max" })).json.bot.id;
  workspaceOf(next);
  saveFile(bot, "sortie/Résumé d’été.md", "le résumé");
  const receipt = verifiedInputCopy({ list: listFiles, read: readLibraryFile, write: storeBytes }, bot, "sortie", next, "entree", newTransferBudget());
  assert.equal(receipt.files, 1);
  assert.equal(readLibraryFile(next, "entree/Résumé d’été.md").toString(), "le résumé");
});
