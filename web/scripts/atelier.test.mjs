// Lot C, the Atelier of a création (src/lib/atelier.ts, docs/experience/MISE-EN-OEUVRE.md « Lot C »): what can be
// edited, the file tree, the local draft kept across reloads and cleared after a save, the save state, what a save
// sends, the conflict's « garder mes modifications », a bot's new version shown as a banner (never replacing the draft),
// the line diff and its folding, the editor's Tab keys; and that the screens wire these rules (source checks).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  changedPaths, clearDrafts, diffStats, draftKey, editFile, fileTree, foldDiff, incoming, indent, isDirty, isEditable, lineDiff, readDraft, rebase,
  SAVE_STATE, saveState, versionPaths, writeDraft, firstVersionFile, firstVersionName, firstVersionPath, firstVersionText,
} from "../src/lib/atelier.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const lib = (path, extra = {}) => ({ kind: "library", path, name: path.split("/").pop(), bytes: 10, digest: "d", available: true, ...extra });
const version = (id, n, author = { kind: "bot", id: "b1", name: "Atlas" }) => ({ id, creationId: "c1", n, baseVersionId: null, author, summary: "", files: [lib("site/index.html")], sources: [], missionId: null, origin: null, createdAt: n });

/** A Storage-like map (localStorage's API), which can be told to refuse writes. */
function memoryStorage({ refuse = false } = {}) {
  const m = new Map();
  return {
    get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (refuse) throw new Error("QuotaExceeded"); m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, map: m,
  };
}
const draft = (base, files = {}) => ({ creationId: "c1", baseVersionId: base, files, summary: "", at: 1 });

test("ART-01: switching tabs keeps the React editor mounted, its save keeps separate text drafts", () => {
  const atelier = read("../src/components/Atelier.tsx");
  assert.ok(atelier.includes('tab === "code" || a.pageDirty'));
  assert.ok(atelier.includes('hidden={tab !== "code"}'));
  assert.ok(read("../src/components/AtelierCode.tsx").includes("leaveArtifactFile(selected?.pageToken"));
  assert.ok(read("../src/lib/useAtelier.ts").includes("pageOnly && changedPaths(d).length ? rebase(d, r.version)"));
  const pending = editFile(draft("v1"), "site/index.html", "draft", { text: "saved", libraryVersion: "sha-old" });
  const moved = rebase(pending, version("v2", 2));
  assert.equal(moved.baseVersionId, "v2");
  assert.deepEqual(moved.files, pending.files);
});

test("only the library's text files that are still there can be edited", () => {
  assert.equal(isEditable(lib("a/index.html")), true);
  assert.equal(isEditable(lib("notes.md")), true);
  assert.equal(isEditable(lib("photo.png")), false, "a picture shows in Aperçu");
  assert.equal(isEditable(lib("gone.md", { available: false })), false);
  assert.equal(isEditable({ kind: "page", path: "p.html", name: "p.html", bytes: 1, digest: null }), false, "a page has its own editor");
  assert.equal(isEditable({ kind: "render", path: "r.md", name: "r.md", bytes: 1, digest: null }), false);
});

test("the file tree: folders first, then files, alphabetical, nested", () => {
  const tree = fileTree(["site/index.html", "README.md", "site/css/a.css", "site/app.js"]);
  assert.deepEqual(tree.map((n) => [n.name, n.file]), [["site", false], ["README.md", true]]);
  assert.deepEqual(tree[0].children.map((n) => n.name), ["css", "app.js", "index.html"]);
  assert.equal(tree[0].children[0].children[0].path, "site/css/a.css");
});

test("the draft is kept across reloads (per création and base version), and removed after a save", () => {
  const s = memoryStorage();
  let d = draft("v2");
  d = editFile(d, "site/index.html", "<h1>new</h1>", { text: "<h1>old</h1>", libraryVersion: "sha-old" });
  assert.deepEqual(changedPaths(d), ["site/index.html"]);
  assert.equal(writeDraft(s, d), true);
  assert.ok(s.map.has(draftKey("c1", "v2")));
  const back = readDraft(s, "c1");
  assert.equal(back.baseVersionId, "v2");
  assert.equal(back.files["site/index.html"].text, "<h1>new</h1>");
  assert.equal(back.files["site/index.html"].libraryVersion, "sha-old", "the library version it was opened on comes back too");
  assert.equal(readDraft(s, "other"), null, "another création has no draft");
  clearDrafts(s, "c1");
  assert.equal(readDraft(s, "c1"), null, "a save clears it");
});

test("a draft typed back to its original is not kept; a broken or refused storage never breaks the Atelier", () => {
  const s = memoryStorage();
  let d = editFile(draft("v1"), "a.md", "x", { text: "a", libraryVersion: null });
  writeDraft(s, d);
  d = editFile(d, "a.md", "a", { text: "a", libraryVersion: null });
  assert.equal(isDirty(d), false);
  writeDraft(s, d);
  assert.equal(s.map.size, 0, "nothing differs: nothing kept");
  s.map.set(draftKey("c1", "v9"), "{not json");
  assert.equal(readDraft(s, "c1"), null);
  assert.equal(writeDraft(memoryStorage({ refuse: true }), editFile(draft("v1"), "a.md", "x", { text: "a", libraryVersion: null })), false);
  assert.equal(readDraft(null, "c1"), null);
  // A newer draft on another base wins, and only one is kept per création.
  const s2 = memoryStorage();
  writeDraft(s2, { ...editFile(draft("v1"), "a.md", "x", { text: "a", libraryVersion: null }), at: 5 });
  writeDraft(s2, { ...editFile(draft("v2"), "a.md", "y", { text: "a", libraryVersion: null }), at: 9 });
  assert.equal(s2.map.size, 1);
  assert.equal(readDraft(s2, "c1").baseVersionId, "v2");
});

test("the save state in words: enregistré, non enregistré, enregistrement, conflit, hors ligne, lecture seule — each with an icon", () => {
  const base = { dirty: false, saving: false, conflict: false, error: false, online: true, canEdit: true };
  assert.equal(saveState(base), "saved");
  assert.equal(saveState({ ...base, dirty: true }), "unsaved");
  assert.equal(saveState({ ...base, dirty: true, saving: true }), "saving");
  assert.equal(saveState({ ...base, dirty: true, conflict: true }), "conflict");
  assert.equal(saveState({ ...base, dirty: true, online: false }), "offline");
  assert.equal(saveState({ ...base, dirty: true, error: true }), "error");
  assert.equal(saveState({ ...base, canEdit: false, dirty: true }), "readonly");
  for (const s of Object.keys(SAVE_STATE)) {
    assert.ok(SAVE_STATE[s].icon && SAVE_STATE[s].tone, s);
    for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) assert.match(read(`../src/i18n/${lang}.ts`), new RegExp(`"atelier\\.save\\.${s}": "`), `${lang} atelier.save.${s}`);
  }
});

test("a save names every file of the base (library and pages), then any new edited file; a render stays in older versions", () => {
  const base = [lib("site/index.html"), lib("site/style.css"), { kind: "page", path: "pages/p.html", name: "p.html", bytes: 1, digest: null }, { kind: "render", path: "r.png", name: "r.png", bytes: 1, digest: null }];
  assert.deepEqual(versionPaths(base, ["site/index.html", "site/new.js"]), ["site/index.html", "site/style.css", "pages/p.html", "site/new.js"]);
});

test("conflict: « garder mes modifications » puts only my edited files on the latest version (theirs stay)", () => {
  let d = editFile(draft("v2"), "site/index.html", "mine", { text: "base", libraryVersion: "s1" });
  d = editFile(d, "site/style.css", "same", { text: "same", libraryVersion: "s2" });
  const moved = rebase(d, version("v3", 3));
  assert.equal(moved.baseVersionId, "v3");
  assert.deepEqual(Object.keys(moved.files), ["site/index.html"], "an untouched file is the latest version's");
  assert.equal(moved.files["site/index.html"].text, "mine");
});

test("a bot's new version while editing: a banner (the draft untouched); followed by itself when nothing is edited", () => {
  const cr = { currentVersionId: "v3", versions: [version("v3", 3), version("v2", 2, { kind: "user", id: "u", name: "Léa" })] };
  assert.deepEqual(incoming(cr, "v3", true), { kind: "none" });
  const b = incoming(cr, "v2", true);
  assert.equal(b.kind, "banner");
  assert.equal(b.version.author.name, "Atlas");
  assert.equal(incoming(cr, "v2", false).kind, "follow");
  assert.equal(incoming({ currentVersionId: null, versions: [] }, null, true).kind, "none");
});

test("the line diff: unchanged, removed and added lines with their numbers; long unchanged runs folded", () => {
  const a = ["<html>", "<h1>Old title</h1>", ...Array.from({ length: 20 }, (_, i) => `line ${i}`), "</html>"].join("\n");
  const b = ["<html>", "<h1>New title</h1>", ...Array.from({ length: 20 }, (_, i) => `line ${i}`), "<p>sale</p>", "</html>"].join("\n");
  const d = lineDiff(a, b);
  assert.deepEqual(diffStats(d), { added: 2, removed: 1 });
  assert.deepEqual(d.find((l) => l.op === "del"), { op: "del", text: "<h1>Old title</h1>", a: 2, b: null });
  assert.deepEqual(d.find((l) => l.op === "add"), { op: "add", text: "<h1>New title</h1>", a: null, b: 2 });
  assert.ok(d.findIndex((l) => l.op === "del") < d.findIndex((l) => l.op === "add"), "the removed line comes before its replacement");
  const chunks = foldDiff(d, 3);
  assert.ok(chunks.some((c) => c.kind === "fold" && c.count === 14), "the 20 identical lines minus 3 of context on each side");
  assert.deepEqual(diffStats(lineDiff("same\ntext", "same\ntext")), { added: 0, removed: 0 });
  // A huge rewrite stays fast: one block removed, one added.
  const big = (c) => Array.from({ length: 3000 }, (_, i) => `${c}${i}`).join("\n");
  const t0 = Date.now();
  const huge = lineDiff(big("a"), big("b"));
  assert.ok(Date.now() - t0 < 2000);
  assert.deepEqual(diffStats(huge), { added: 3000, removed: 3000 });
});

test("the editor's Tab keys: two spaces at the caret, indent and outdent of the selected lines", () => {
  assert.deepEqual(indent("ab", 1, 1, false), { text: "a  b", start: 3, end: 3 });
  const two = "one\ntwo\nthree";
  const r = indent(two, 0, 7, false);
  assert.equal(r.text, "  one\n  two\nthree");
  const back = indent(r.text, r.start, r.end, true);
  assert.equal(back.text, two);
  assert.equal(indent("x", 0, 0, true).text, "x", "nothing to outdent");
});

test("the screens wire the rules: one editing context, address of a version, 409 and banner, phone tabs, sandboxed preview", () => {
  const page = read("../src/components/CreationPage.tsx");
  assert.match(page, /<Atelier cr=\{cr\}/);
  const atelier = read("../src/components/Atelier.tsx");
  assert.match(atelier, /role="tablist"/);
  assert.match(atelier, /\["preview", "code", "versions"\]/);
  assert.match(atelier, /atelier\.keepMine/);
  assert.match(atelier, /atelier\.adopt/);
  const hook = read("../src/lib/useAtelier.ts");
  assert.match(hook, /baseVersionId: d\.baseVersionId/, "a save sends the base version");
  assert.match(hook, /version_conflict/);
  assert.match(hook, /writeLibraryText\(cr\.botId, p, f\.text, f\.libraryVersion\)/, "the library write checks the version it was opened on");
  const preview = read("../src/components/AtelierPreview.tsx");
  assert.match(preview, /sandbox="allow-scripts"/);
  assert.doesNotMatch(preview, /allow-same-origin/);
  const code = read("../src/components/AtelierCode.tsx");
  assert.match(code, /ReactArtifactEditor/, "a React artifact reuses the app's source editor");
  assert.match(code, /showArtifact/, "any other page opens its workshop");
  assert.match(read("../src/components/AtelierVersions.tsx"), /aria-pressed=\{mode === m\}/, "A/B toggle, not side-by-side thumbnails");
});

test("the first version of an empty création: a text file of the library's root, pinned to the text written", () => {
  assert.equal(firstVersionPath("Fiche d'essai fictive", "document"), "fiche-d-essai-fictive.md");
  assert.equal(firstVersionPath("Page d’accueil — Été", "page"), "page-d-accueil-ete.html", "the kinds made of a page start as HTML");
  assert.equal(firstVersionPath("!!!", "report"), "creation.md");
  assert.ok(firstVersionPath("x".repeat(300), "code").length <= 65);
  assert.equal(firstVersionText("A <b>", "a.html"), '<!doctype html>\n<meta charset="utf-8">\n<title>A &lt;b&gt;</title>\n<h1>A &lt;b&gt;</h1>\n');
  assert.equal(firstVersionText("Notes", "notes.md"), "# Notes\n\n");
  assert.equal(firstVersionName("  notes.md "), "notes.md");
  for (const bad of ["", "dossier/note.md", "..\\x.md", ".cache.md", "photo.png", "archive.zip"]) assert.equal(firstVersionName(bad), null, bad);
  const f = firstVersionFile("notes.md", { version: "sha-1", size: 12 });
  assert.deepEqual(f, { kind: "library", path: "notes.md", name: "notes.md", bytes: 12, digest: "sha-1" });
  assert.equal(isEditable(f), true, "the Atelier can open it once saved");
});

test("the empty Atelier is wired: first version on no base, « Améliorer » only for a page, « Paramètres » to the création", () => {
  const atelier = read("../src/components/Atelier.tsx");
  assert.match(atelier, /<AtelierFirstVersion cr=\{cr\} onChange=\{onChange\} \/>/);
  assert.match(atelier, /\{page&&<button[^>]*onClick=\{openWorkshop\}/, "« Améliorer » only shows when the version has a page");
  assert.doesNotMatch(atelier, /openAppSettings\("pages"\)/, "« Paramètres » no longer opens the app's settings of pages");
  assert.match(atelier, /\.work-section\.is-about/);
  const first = read("../src/components/AtelierFirstVersion.tsx");
  assert.match(first, /writeLibraryText\(cr\.botId, valid, text, null\)/, "the file is written with no base: an existing file is refused");
  assert.match(first, /saveCreationVersion\(cr\.id, \{ baseVersionId: null/, "version 1 is recorded on no base");
  assert.match(first, /setDraft\(cr\.botId/, "« Demander à l'agent » only prepares the message, never sends it");
  assert.doesNotMatch(first, /sendMessage|\.send\(/);
});
