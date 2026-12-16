// « Nouvelle création » makes a création with no version. In a real Chromium, the Atelier of that empty création offers
// « Créer la première version »: the person writes the first file, it is written to the agent's library with no base
// (PUT /bots/:id/files/text) and pinned as version 1 on no base (POST /creations/:id/versions, the digest the write
// returned), then the Atelier shows it (Aperçu, Code, Versions). A name already taken in the library is refused with a
// readable message. « Améliorer » is only offered for a page; « Paramètres » leads to the création's own settings.
// Every API answer below is synthetic (fictitious création, bot and text): no server, account or model is contacted.
//
//   SKLUBOT_REQUIRE_BROWSER=1 node --experimental-strip-types --no-warnings --test scripts/creation-first-version.test.mjs
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/creation-first-version-test.mjs";
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }

const NOW = 1_765_000_000_000;
const empty = {
  id: "cr_demo", title: "Fiche d'essai fictive", kind: "document", status: "draft", botId: "bot_demo", missionId: null,
  currentVersionId: null, versionCount: 0, stage: "", cover: null, rev: 1, createdAt: NOW, updatedAt: NOW,
  versions: [], sources: [], links: [], activity: [], access: { canEdit: true, owner: true },
};

test("an empty création gets its first version from the Atelier, then shows it", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000,
}, async (context) => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "sklubot-first-version-vite-"));
  let vite, browser;
  context.after(async () => {
    await browser?.close();
    await vite?.close();
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 });
  });
  vite = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "creation-first-version-test", enforce: "pre",
    resolveId(id) { if (id === entry) return `\0${entry}`; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { Atelier } from "/src/components/Atelier.tsx";
        import { useStore } from "/src/store.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/panels.css";
        import "/src/components/Work.css";
        useStore.setState({ locale: "fr", user: { id: "user_demo", name: "Compte fictif", email: "demo@example.invalid" } });
        const start = ${JSON.stringify(empty)};
        function Page() {
          const [cr, setCr] = React.useState(start);
          window.__creation = cr;
          return React.createElement("section", { className: "creation-page" },
            React.createElement(Atelier, { cr, onChange: setCr, versionId: null, onShowVersion() {} }),
            React.createElement("section", { className: "home-section work-section is-about" },
              React.createElement("h2", null, "À propos"), React.createElement("select", { "aria-label": "Statut" }, React.createElement("option", null, "Brouillon"))));
        }
        createRoot(document.getElementById("root")).render(React.createElement(Page));
      `;
    },
    configureServer(server) {
      server.middlewares.use("/__test_first_version", async (_req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(await server.transformIndexHtml("/__test_first_version", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  const origin = vite.resolvedUrls.local[0];

  // The synthetic server: the library (path → text) and the création's versions.
  const library = new Map([["deja-la.md", "# Déjà là\n"]]);
  const versions = [];
  const writes = [];
  const posts = [];
  const unexpected = [];
  const detail = () => {
    const current = versions[versions.length - 1] ?? null;
    return { ...empty, currentVersionId: current?.id ?? null, versionCount: versions.length, rev: 1 + versions.length, versions: [...versions].reverse() };
  };
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace(/^\/api/, "");
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "PUT" && p === "/bots/bot_demo/files/text") {
      const b = req.postDataJSON();
      writes.push(b);
      if (library.has(b.path) && b.base !== `sha:${library.get(b.path)}`) return json(409, { error: "This file changed since you opened it (the bot may have written to it). Reopen it to see the new version." });
      library.set(b.path, b.text);
      return json(200, { path: b.path, version: `sha:${b.text}`, size: Buffer.byteLength(b.text) });
    }
    if (req.method() === "POST" && p === "/creations/cr_demo/versions") {
      const b = req.postDataJSON();
      posts.push(b);
      const current = versions[versions.length - 1]?.id ?? null;
      if (b.baseVersionId !== current) return json(409, { error: "This creation changed since you opened it.", code: "version_conflict", latest: versions[versions.length - 1] ?? null });
      const v = { id: `crv_${versions.length + 1}`, creationId: "cr_demo", n: versions.length + 1, baseVersionId: b.baseVersionId,
        author: { kind: "user", id: "user_demo", name: "Compte fictif" }, summary: b.summary ?? "",
        files: b.files.map((f) => ({ kind: "library", name: f.path, bytes: 0, digest: null, ...f, available: true })), sources: [], missionId: null, origin: null, createdAt: NOW + versions.length };
      versions.push(v);
      return json(201, { version: v, creation: detail() });
    }
    const one = /^\/creations\/cr_demo\/versions\/([^/]+)(\/text)?$/.exec(p);
    if (req.method() === "GET" && one) {
      const v = versions.find((x) => x.id === one[1]);
      if (!v) return json(404, { error: "That version does not exist." });
      if (!one[2]) return json(200, { version: v });
      const f = v.files.find((x) => x.path === url.searchParams.get("path"));
      if (!f) return json(404, { error: "That file does not exist." });
      const text = library.get(f.path) ?? null;
      return json(200, { path: f.path, text, exact: f.digest === `sha:${text}`, libraryVersion: text === null ? null : `sha:${text}` });
    }
    if (req.method() === "GET" && p === "/creations/cr_demo") return json(200, { creation: detail() });
    unexpected.push(`${req.method()} ${p}`);
    return json(404, { error: "not in this test" });
  });

  await page.goto(`${origin}__test_first_version`);
  // The empty state: no version, the two ways to make the first one; no « Améliorer » (no page to improve).
  await page.getByText("Pas encore de version").first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Améliorer" }).count(), 0, "« Améliorer » is not offered without a page");
  await page.getByRole("button", { name: "Demander à l'agent" }).waitFor();

  // « Paramètres » leads to the création's own settings, not the app's settings of pages.
  await page.getByRole("button", { name: "Paramètres" }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Statut");

  await page.getByRole("button", { name: "Créer la première version" }).click();
  const name = page.getByLabel("Nom du fichier");
  assert.equal(await name.inputValue(), "fiche-d-essai-fictive.md", "the name proposed from the title and kind");
  const editor = page.getByLabel("Contenu");
  assert.equal(await editor.inputValue(), "# Fiche d'essai fictive\n\n");

  // A name with a folder is refused before anything is sent; a name already in the library is refused by the server.
  await name.fill("dossier/note.md");
  assert.ok(await page.getByRole("button", { name: "Enregistrer la première version" }).isDisabled());
  await name.fill("deja-la.md");
  await page.getByRole("button", { name: "Enregistrer la première version" }).click();
  await page.getByText("Un fichier porte déjà ce nom dans la bibliothèque de l'agent : choisis un autre nom.").waitFor();
  assert.equal(posts.length, 0, "no version without the file");
  assert.equal(library.get("deja-la.md"), "# Déjà là\n", "the existing file is untouched");

  const body = "# Fiche d'essai fictive\n\nPremier paragraphe écrit dans l'atelier.\n";
  await name.fill("fiche-essai.md");
  await editor.fill(body);
  await page.getByRole("button", { name: "Enregistrer la première version" }).click();

  // Version 1 is recorded on no base, pinned to the digest of the text just written.
  await page.waitForFunction(() => window.__creation?.currentVersionId === "crv_1");
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].baseVersionId, null);
  assert.equal(posts[0].summary, "Première version");
  assert.deepEqual(posts[0].files, [{ kind: "library", path: "fiche-essai.md", name: "fiche-essai.md", bytes: Buffer.byteLength(body), digest: `sha:${body}` }]);
  assert.deepEqual(writes.at(-1), { path: "fiche-essai.md", text: body, base: null });

  // The Atelier now shows it: the file in Aperçu, its text in Code, one version in Versions.
  await page.locator(".owner-browser-path", { hasText: "fiche-essai.md" }).waitFor();
  await page.getByText("Premier paragraphe écrit dans l'atelier.").first().waitFor();
  assert.equal(await page.getByText("Pas encore de version").count(), 0);
  await page.getByRole("tab", { name: /Code/ }).click();
  assert.equal(await page.getByLabel(/fiche-essai\.md/).inputValue(), body);
  assert.equal((await page.getByRole("tab", { name: /Versions/ }).textContent())?.replace(/\D/g, ""), "1");

  assert.deepEqual(unexpected, [], "no other API call");
  assert.deepEqual(errors, []);
});
