import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addTextLayer, createDoc, parseDoc, serializeDoc } from "../src/lib/creative-graphics/editor.ts";
import { parseProject, projectFileFor, projectSource, serializeProject } from "../src/lib/creative-graphics/project.ts";
import { browserWhy, mustRun } from "./require-env.mjs";

// Register all tests only after the optional browser import settles. Under Node 22's
// --test-force-exit, registering a late test after already-started tests can cancel it.
let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
const root = fileURLToPath(new URL("../../", import.meta.url));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

const source = { kind: "library", path: "uploads/one-source.png", name: "one-source.png", bytes: 42, digest: "1".repeat(64) };
const preview = { ...source, path: "uploads/one-canvix.png", name: "one-canvix.png", digest: "2".repeat(64) };
const sidecar = { ...source, path: "uploads/one.canvix.json", name: "one.canvix.json", digest: "3".repeat(64) };

test("Canvix project binds editable layers and retouch to source and preview in the same version", () => {
  const doc = addTextLayer(createDoc(320, 180), "Keep this editable", { color: "#123456" });
  const json = serializeProject(doc, source, preview);
  const project = parseProject(json);
  assert.deepEqual(project.document, doc);
  assert.equal(serializeProject(project.document, source, preview), json);
  assert.equal(projectSource(project, preview, [preview, sidecar, source]), source);
  assert.equal(projectFileFor(preview, [preview, sidecar, source]), sidecar);
  assert.equal(projectFileFor(preview, [preview]), null, "older flattened versions still open as images");
});

test("Canvix refuses foreign, missing, changed, ambiguous or executable source references", () => {
  const doc = createDoc(100, 100), project = parseProject(serializeProject(doc, source, preview));
  for (const path of ["../other/file.png", "/etc/private.png", "https://elsewhere.test/source.png", "uploads/../private.png", "uploads/evil.svg", "uploads\\private.png"]) {
    assert.throws(() => parseProject(JSON.stringify({ ...project, source: { ...project.source, path } })), path);
  }
  assert.throws(() => projectSource(project, preview, [preview]));
  assert.throws(() => projectSource({ ...project, source: { ...project.source, path: "uploads/foreign-source.png" } }, preview, [preview, source]));
  assert.throws(() => projectSource(project, { ...preview, digest: "4".repeat(64) }, [source]));
  assert.throws(() => projectSource(project, preview, [{ ...source, available: false }]));
  assert.throws(() => projectSource(project, preview, [source, source]));
  assert.throws(() => projectFileFor(preview, [sidecar, sidecar]));
});

test("imported Canvix documents reject ambiguous ids, malformed values and oversized canvases", () => {
  const doc = addTextLayer(createDoc(320, 180), "Safe");
  for (const patch of [
    { width: 20_000 }, { width: 1.5 }, { width: "320" }, { rev: -1 }, { rev: "2" },
    { retouch: { ...doc.retouch, contrast: 101 } }, { layers: [doc.layers[0], doc.layers[0]] },
    { layers: [{ ...doc.layers[0], color: "#12345" }] }, { layers: [{ ...doc.layers[0], x: "0" }] },
  ]) assert.throws(() => parseDoc(JSON.stringify({ ...doc, ...patch })));
  assert.deepEqual(parseDoc(serializeDoc(doc)), doc);
});

test("Canvix: real authenticated uploads/versioning, clean PNG, reopen, second save, conflict and isolation", {
  skip: mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)), timeout: 120_000,
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-canvix-"));
  const env = { ...process.env, DATA_DIR: dir, DB_PATH: join(dir, "test.db"), SESSION_SECRET: "canvix-isolated-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", PUBLIC_URL: "http://127.0.0.1" };
  for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete env[k];
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import { Hono } from "hono";
    import { serve } from "@hono/node-server";
    import { api } from "./server/src/routes.ts";
    import { config } from "./server/src/config.ts";
    const app = new Hono(); app.route("/api", api);
    serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, info => process.send({ port: info.port, workspaceDir: config.workspaceDir }));
  `], { cwd: root, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let logs = "";
  child.stdout.on("data", chunk => { logs = (logs + chunk).slice(-6000); });
  child.stderr.on("data", chunk => { logs = (logs + chunk).slice(-6000); });
  t.after(() => { child.kill(); rmSync(dir, { recursive: true, force: true }); });
  const native = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Native API startup timed out: " + logs)), 30_000);
    child.once("message", value => { clearTimeout(timer); resolve(value); });
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error(`Native API exited ${code}: ${logs}`)); });
  });
  const { createServer } = await import("vite");
  const server = await createServer({
    root: join(root, "web"), logLevel: "error", server: { host: "127.0.0.1", port: 0, proxy: { "/api": { target: `http://127.0.0.1:${native.port}`, changeOrigin: false } } },
    plugins: [{ name: "canvix-real-api-test", resolveId: id => id === "/__canvix-test.js" ? id : undefined,
      load: id => id === "/__canvix-test.js" ? `
        import { createElement } from "react"; import { createRoot } from "react-dom/client";
        import { VersionFileView } from "/src/components/CreationVersion.tsx";
        import { getCreation } from "/src/lib/workApi.ts"; import { setLocale } from "/src/i18n/index.ts";
        import { api } from "/src/api.ts"; import { useStore } from "/src/store.ts";
        import { canvixEntryAccount } from "/src/lib/creative-graphics/entry.ts";
        import "/src/styles/tokens.css"; import "/src/components/CanvixEditor.css";
        await setLocale("fr");
        const params = new URL(location.href).searchParams;
        const id = params.get("creation");
        if (id) {
          const {user} = await api("GET", "/me");
          useStore.setState({user});
          const cr = await getCreation(id), version = cr.versions.find(v => v.id === (params.get("version") || cr.currentVersionId));
          const f = version.files.find(f => f.name.endsWith("-canvix.png")) ?? version.files.find(f => f.name.endsWith(".png"));
          const canvixAccount = canvixEntryAccount({account:user?.id,access:cr.access,currentVersionId:cr.currentVersionId,baseVersionId:version.id,loadedVersionId:version.id,state:"saved",dirty:params.has("dirty")});
          const canvixOwnerAccount = cr.access.owner && cr.access.canEdit ? user?.id : undefined;
          createRoot(document.getElementById("test-root")).render(createElement(VersionFileView, { botId: cr.botId, creationId: cr.id, versionId: version.id, f, files: version.files, canvixAccount, canvixOwnerAccount }));
        }
      ` : undefined,
      configureServer(vite) { vite.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/__canvix-page")) return next();
        res.setHeader("content-type", "text/html");
        res.end(await vite.transformIndexHtml(req.url, '<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="test-root"></main><script type="module" src="/__canvix-test.js"></script></body></html>'));
      }); },
    }],
  });
  await server.listen(); t.after(() => server.close());
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  const browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage(); page.setDefaultTimeout(15_000);
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  const call = async (method, url, data, who = context.request) => {
    const response = await who.fetch(origin + "/api" + url, { method, data, headers: { origin } });
    return { status: response.status(), json: await response.json() };
  };
  const signUp = await call("POST", "/auth/signup", { email: "canvix@example.test", name: "Canvix", password: "test-password-123", acceptTerms: true });
  assert.ok(signUp.json.user, JSON.stringify(signUp));
  const bot = await call("POST", "/bots", { name: "Canvix test" });
  assert.ok(bot.json.bot, JSON.stringify(bot));
  const botId = bot.json.bot.id;
  await page.goto(origin + "/__canvix-page");
  const png = Buffer.from(await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 320; c.height = 180;
    const g = c.getContext("2d"); g.fillStyle = "#226644"; g.fillRect(0, 0, 60, 180);
    return c.toDataURL("image/png").split(",")[1];
  }), "base64");
  const upload = async (name, buffer, mimeType) => {
    const response = await context.request.post(origin + `/api/bots/${botId}/uploads`, { headers: { origin }, multipart: { file: { name, buffer, mimeType } } });
    assert.equal(response.status(), 200, await response.text());
    const { attachment } = await response.json();
    return { kind: "library", path: attachment.path, name: attachment.name, bytes: buffer.length, digest: digest(buffer) };
  };
  const original = await upload("original.png", png, "image/png");
  const notes = await upload("notes.txt", Buffer.from("Keep this related file"), "text/plain");
  const created = await call("POST", "/creations", { botId, title: "Canvix integration", kind: "image" });
  const id = created.json.creation.id;
  const first = await call("POST", `/creations/${id}/versions`, { baseVersionId: null, files: [original, notes], sources: [{ kind: "url", ref: "https://example.test/brief", title: "Brief" }] });
  assert.equal(first.status, 201);
  const open = async (tab = page) => {
    await tab.goto(origin + `/__canvix-page?creation=${id}`);
    await tab.getByRole("button", { name: "Modifier dans Studio Design" }).click();
    await tab.locator(".canvix-canvas-wrap canvas").waitFor();
  };
  const latest = async () => { const r = await call("GET", `/creations/${id}`); return r.json.creation.versions[0]; };
  await open();
  await page.getByLabel("Texte", { exact: true }).fill("Calque persistant");
  await page.getByRole("button", { name: "Ajouter un texte" }).click();
  await page.getByRole("slider", { name: /Luminosité/ }).press("ArrowRight");
  const pinkPixels = await page.locator(".canvix-canvas-wrap canvas").evaluate(c => {
    const a = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let count = 0; for (let i = 0; i < a.length; i += 4) if (a[i] === 233 && a[i + 1] === 30 && a[i + 2] === 99) count++;
    return count;
  });
  assert.ok(pinkPixels > 0, "the visible editor actually has a selected layer");
  const save = async tab => {
    await tab.getByRole("button", { name: "Enregistrer dans Ollobu" }).click();
    await tab.getByRole("status").filter({ hasText: "Nouvelle version enregistrée" }).waitFor();
  };
  await save(page);
  const second = await latest();
  assert.equal(second.n, 2);
  assert.equal(second.files.length, 4, "preview + project + source + preserved notes");
  assert.ok(second.files.some(f => f.path === notes.path));
  assert.deepEqual(second.sources, first.json.version.sources);
  const savedProject = second.files.find(f => f.name.endsWith(".canvix.json"));
  const readProject = async (version, file) => (await call("GET", `/creations/${id}/versions/${version.id}/text?path=${encodeURIComponent(file.path)}`)).json;
  const savedText = await readProject(second, savedProject);
  assert.equal(savedText.exact, true);
  assert.equal(digest(savedText.text), savedProject.digest);
  const project = parseProject(savedText.text);
  assert.equal(project.document.layers[0].text, "Calque persistant");
  assert.equal(project.document.retouch.brightness, 1);
  const clean = await page.evaluate(async ({ path, botId }) => {
    const image = new Image(); image.src = `/api/bots/${botId}/files/view?path=${encodeURIComponent(path)}`; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
    const a = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0; for (let i = 0; i < a.length; i += 4) if (a[i] === 233 && a[i + 1] === 30 && a[i + 2] === 99) count++;
    return { pink: count, emptyAlpha: ctx.getImageData(319, 179, 1, 1).data[3] };
  }, { path: project.preview.path, botId });
  assert.deepEqual(clean, { pink: 0, emptyAlpha: 0 }, "PNG is clean and keeps transparent pixels");
  await page.getByLabel("Texte", { exact: true }).fill("Deuxième état");
  await save(page);
  const third = await latest();
  assert.equal(third.n, 3, "a second save advances the editor's own native base");
  assert.equal(third.baseVersionId, second.id);
  assert.equal(third.files.length, 4, "old sidecar/source replaced, not accumulated in current version");
  await open(); // A genuinely new component instance reads the native version and source bytes.
  const [exported] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter le projet (JSON)" }).click()]);
  const reopened = JSON.parse(readFileSync(await exported.path(), "utf8"));
  assert.equal(reopened.layers[0].text, "Deuxième état");
  assert.equal(reopened.layers[0].id, project.document.layers[0].id);
  assert.deepEqual(reopened.retouch, project.document.retouch);
  const stale = await context.newPage(); stale.setDefaultTimeout(15_000); await open(stale);
  await page.getByRole("button", { name: "Ajouter un texte" }).click(); await save(page);
  const fourth = await latest(); assert.equal(fourth.n, 4);
  await stale.getByLabel("Texte", { exact: true }).fill("Unsaved conflict");
  await stale.getByRole("button", { name: "Ajouter un texte" }).click();
  await stale.getByRole("button", { name: "Enregistrer dans Ollobu" }).click();
  await stale.getByRole("alert").filter({ hasText: "Une version plus récente" }).waitFor();
  assert.equal(await stale.locator(".canvix-canvas-wrap canvas").count(), 1, "error does not destroy the editable canvas");
  assert.equal((await latest()).id, fourth.id, "conflict never overwrites the newer version");
  const stranger = await browser.newContext();
  const strangerSignup = await call("POST", "/auth/signup", { email: "stranger-canvix@example.test", name: "Stranger", password: "test-password-123", acceptTerms: true }, stranger.request);
  assert.ok(strangerSignup.json.user);
  assert.equal((await call("GET", `/creations/${id}`, undefined, stranger.request)).status, 404);
  assert.equal((await call("GET", `/bots/${botId}/files/view?path=${encodeURIComponent(project.source.path)}`, undefined, stranger.request)).status, 404);
  const newestSidecar = fourth.files.find(f => f.name.endsWith(".canvix.json"));
  const newestText = await readProject(fourth, newestSidecar);
  const newestProject = parseProject(newestText.text);
  const projectPath = join(native.workspaceDir, botId, newestSidecar.path), sourcePath = join(native.workspaceDir, botId, newestProject.source.path);
  const originalProject = readFileSync(projectPath), originalSource = readFileSync(sourcePath);
  const refused = async () => {
    await page.goto(origin + `/__canvix-page?creation=${id}`);
    await page.getByRole("button", { name: "Modifier dans Studio Design" }).click();
    await page.getByRole("alert").filter({ hasText: "Impossible de charger" }).waitFor();
    assert.equal(await page.locator(".canvix-canvas-wrap canvas").count(), 0, "never silently fall back to flattened pixels on invalid project data");
    assert.equal(await page.getByRole("button", { name: "Enregistrer dans Ollobu" }).isDisabled(), true);
  };
  writeFileSync(projectPath, "{}"); await refused(); writeFileSync(projectPath, originalProject);
  writeFileSync(sourcePath, Buffer.from("replaced source")); await refused(); writeFileSync(sourcePath, originalSource);
  assert.equal((await call("GET", `/creations/${id}/versions/${first.json.version.id}`)).json.version.files[0].digest, original.digest);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.addCookies(await context.cookies());
  const mobile = await phone.newPage(); await open(mobile);
  await mobile.getByRole("button", { name: "Ajouter un texte" }).tap();
  await save(mobile);
  assert.equal((await latest()).n, 5, "touch editor also reopens and saves through the same native routes");

  // Old versions and dirty Atelier drafts remain inspectable/downloadable; no impossible save editor.
  const gatePage=await context.newPage();gatePage.setDefaultTimeout(15_000);
  await gatePage.goto(origin + `/__canvix-page?creation=${id}&version=${first.json.version.id}`);
  await gatePage.locator(".version-media").waitFor();
  assert.equal(await gatePage.getByRole("button",{name:"Modifier dans Canvix"}).count(),0);
  assert.equal(await gatePage.locator("a[download]").count(),1);
  await gatePage.goto(origin + `/__canvix-page?creation=${id}&dirty=1`);
  await gatePage.locator(".version-media").waitFor();
  assert.equal(await gatePage.getByRole("button",{name:"Modifier dans Canvix"}).count(),0);

  // The actual server may make the image visible to a workspace viewer, but saving a Canvix
  // document remains an owner's action. This is a local fictitious workspace, no external email.
  const workspace=await call("POST","/workspaces",{name:"Canvix local test"});assert.equal(workspace.status,200);
  const invite=await call("POST",`/workspaces/${workspace.json.workspace.id}/invites`,{email:"stranger-canvix@example.test",role:"viewer"});
  assert.ok(invite.json.invite);
  const token=new URL(invite.json.invite.link).searchParams.get("invite");
  assert.equal((await call("POST","/invites/accept",{token},stranger.request)).status,200);
  assert.equal((await call("PUT",`/bots/${botId}/share`,{workspaceId:workspace.json.workspace.id,access:"all"})).status,200);
  const viewerCreation=await call("GET",`/creations/${id}`,undefined,stranger.request);
  assert.equal(viewerCreation.status,200);assert.deepEqual(viewerCreation.json.creation.access,{canEdit:false,owner:false});
  const viewer=await stranger.newPage(); await viewer.goto(origin + `/__canvix-page?creation=${id}`);
  await viewer.locator(".version-media").waitFor();
  assert.equal(await viewer.getByRole("button",{name:"Modifier dans Canvix"}).count(),0);

  // A newer version arrives after a valid owner button was painted but before the person clicks.
  const before=await latest();await gatePage.goto(origin+`/__canvix-page?creation=${id}`);
  await gatePage.getByRole("button",{name:"Modifier dans Canvix"}).waitFor();
  const raced=await call("POST",`/creations/${id}/versions`,{baseVersionId:before.id,files:before.files,sources:before.sources});
  assert.equal(raced.status,201);
  await gatePage.getByRole("button",{name:"Modifier dans Canvix"}).click();
  await gatePage.getByRole("alert").filter({hasText:"Une version plus récente"}).waitFor();
  assert.equal(await gatePage.locator(".canvix-canvas-wrap canvas").count(),0,"do not load the old private source after a stale click");
  const restored=await call("POST",`/creations/${id}/versions/${first.json.version.id}/restore`,{baseVersionId:raced.json.version.id});
  assert.equal(restored.status,201);
  assert.equal(restored.json.version.files[0].digest,original.digest);
  await open(gatePage); // restored as a new current version; it is editable again.
  assert.deepEqual(errors, [], "no runtime exceptions in the real component");
});
