import { verifiedPreview } from "./artifacts/invited-view.js";
import { registerArtifactData } from "./artifactdata.js";
import { registerDeveloperStaticPreviewSite } from "./developer-static-preview.js";
import { withArtifactSDK } from "./artifacts/sdk.js";
import { registerRichReportRoutes } from "./rich-report-routes.js";
import type { Context, Hono } from "hono"; import { tr, trPlain } from "./i18n.js"; import { callerLocale } from "./apierrors.js";
import { getCookie } from "hono/cookie";
import { SESSION_COOKIE, userForToken } from "./auth.js";
import { emit } from "./bus.js";
import { computerKind, saveFile } from "./computer.js";
import { config } from "./config.js";
import { RateWindow } from "./hardening.js";
import { operatorHeld } from "./hosted.js";
import { pageBlocked } from "./pagemoderation.js";
import { framed, frameHeaders, framePage, inFrame, registerPageReport, scriptInFrame, type PagePublicDeps } from "./pagepublic.js";
import { cleanFileName, contentTypeOf, pageFiles, pageHeaders, pageLinks, pageVersions, signPage, verifySigned } from "./pagefiles.js";
import { currentHtml, libraryChanged, makeVersionFromLibrary } from "./pagestore.js";
import { legacyPages } from "./pagelegacy.js";
import { onPagesHost, pageFrameAncestors, pageFrameOptions, pagesBase, pagesOrigin, toAppHost, toPagesHost } from "./pagesorigin.js";
import { verifiedRapierDocument } from "./creative-rapier-document.js";
import { registerRuntimeLibs } from "./runtimelibs.js";
import { registerVideoStudio } from "./videostudio.js";
import { registerStudioProjects } from "./studioprojects.js";
import { registerStudioPlan } from "./studioplantools.js";
import { registerStudioReframe } from "./studioreframetools.js";
import { registerStudioClean } from "./studioclean.js";
import { registerStudioPacing } from "./studiopacingroutes.js";
import { registerReactArtifactRoutes } from "./reactartifact-routes.js";
import { exportArtifact } from "./artifact-export.js";
import { forExport } from "./artifacts/standalone-runtime.js";
import { audit, pages, randomToken, type UserRecord } from "./store.js";
import { db, q } from "./db.js";
import { rotateWorkshopLink, workshopToken } from "./pagehistory.js";
import { PAGE_COMMENT_PARAM, withCommentLayer } from "./clientshared/pagecomment.js"; import { withWebglFallback } from "./pagewebgl.js";

/**
 * Pages published by bots (pagefiles.ts says the policy).
 *
 * Public side (no /api, no session needed except for a private page's owner):
 *   GET /p/:token                  the page; with files, a redirect to /p/:token/ (link) or to its signed address (private)
 *   GET /p/:token/<file>           a file of a "link" page
 *   GET /p/:token/s/:sig/[<file>]  a private page and its files under a signed address (2 hours, pagefiles.ts)
 *   GET /p/:token/v/:id/:sig/…     a version's preview under a signed address (2 hours)
 *   GET, POST /p/:token/~report    « Signaler » (hosted mode, pagepublic.ts)
 *   GET /runtime/<lib>@<v>/<file>  Sklubot's own libraries for pages (runtimelibs.ts)
 * With PAGES_ORIGIN (pagesorigin.ts) these are served on the pages host only; on the app's host they redirect there.
 * The HTML served is the latest stored version (pagestore.ts), never the bot's library copy.
 * Owner side (signed in; only their own pages):
 *   GET  /pages/:token/versions               the history (and whether the library copy differs, legacy policy)
 *   GET  /pages/:token/versions/:id/view      a version's HTML, under the same sandbox (preview)
 *   POST /pages/:token/versions/:id/restore   puts that version back (a new version is kept)
 *   POST /pages/:token/rotate                 a new address: the old link stops working at once
 *   POST /pages/:token/library-version        the library copy, changed outside the workshop, becomes a new version (S1)
 *   POST /pages/:token/strict                 a legacy page gets the strict policy (S3, pagelegacy.ts)
 *   GET  /pages/:token/links                  its signed addresses still valid; POST …/links/:id/revoke revokes one (S4)
 */
type PageRow = NonNullable<ReturnType<typeof pages.byToken>>;
const NOT_SHARED = "This page is no longer shared.";
/** A link that opens nothing, in the reader's language (their browser's: they may have no account). */
const gone = (c: Context, text: string, headers = pageHeaders()) => c.text(trPlain(callerLocale(c), text), 404, headers);
const owns = (c: Context, page: PageRow) => userForToken(getCookie(c, SESSION_COOKIE))?.id === page.userId;
const artifactName = (page: PageRow) => page.path.split("/").pop()!.replace(/\.html$/, "");
const isArtifact = (page: PageRow) => page.path.startsWith("artifacts/");
/** Context for a revision requested from the open panel. Only the user's words appear in chat. */
export function revisionTarget(userId: string, botId: string, token: string) {
  const page = pages.byToken(token, config.publicUrl);
  if (!page || page.userId !== userId || page.botId !== botId || !isArtifact(page)) return null;
  const version = pageVersions.list(botId, page.path)[0];
  if (!version) return null;
  const name = artifactName(page);
  const instruction = /^artifact-video-[a-f0-9-]{36}$/.test(name)
    ? `Edit video project ${name} from version ${version.id}. Read studio.json and use video_studio_update. For an advanced render consult production.md.`
    : pageFiles.get(page.botId, page.path, "artifact-project.json") !== null
      ? `Revise React artifact ${name} from version ${version.id}. Read its files with artifact_react_source, then compile the complete updated project with artifact_react_update and expectedVersionId. Preserve its existing address and unchanged source files.`
      : page.visibility === "link"
        ? `Revise the shared artifact ${name} from version ${version.id}. Read page_source with version ${version.id}. Use page_edit with that version for one file at a time, following the usual approval rules. After each edit read page_source again for the next version. Preserve the address and visibility.`
        : `Revise the open artifact ${name} from version ${version.id}. Read its saved source with page_source and version ${version.id}, then change only the files concerned in one artifact_update call with version ${version.id}; files you do not list stay as they are, at the same address.`;
  return { version: version.id, instruction };
}
function documentHeaders(page: PageRow, directory: string, raw?: string) {
  if (!isArtifact(page)) return pageHeaders({}, { legacy: !!legacyPages.get(page.botId, page.path) });
  const assets = new URL(directory, pagesBase()).href;
  const wasm = page.visibility === "private" && verifiedRapierDocument(raw) ? " 'wasm-unsafe-eval'" : "";
  const runtime = `${pagesBase()}/runtime/`; // Sklubot's own libraries (runtimelibs.ts), never a CDN
  return pageHeaders({ "content-security-policy": [
    "sandbox allow-scripts allow-forms", "default-src 'none'", `script-src 'unsafe-inline'${wasm} ${assets} ${runtime}`,
    `style-src 'unsafe-inline' ${assets}`, `img-src data: blob: ${assets}`,
    `font-src data: ${assets}`, `connect-src ${assets}`, `media-src data: blob: ${assets}`,
    "form-action 'none'", "base-uri 'none'", `frame-ancestors ${pageFrameAncestors()}`,
  ].join("; ") });
}
// L140: the chat's preview asks for the comment layer (clientshared/pagecomment.ts); the page keeps its sandbox and CSP.
const commenting = (c: Context) => c.req.query(PAGE_COMMENT_PARAM) === "1";
const html = (c: Context, page: PageRow, raw: string, body = withWebglFallback(raw, pageFiles.list(page.botId, page.path))) => // L157: visitors without WebGL get a clear message (pagewebgl.ts)
  c.body(commenting(c) ? withCommentLayer(body) : inFrame(c, body), 200, { ...frameHeaders(c, documentHeaders(page, c.req.path.endsWith("/") ? c.req.path : `${c.req.path}/`, raw)), "content-type": "text/html; charset=utf-8", ...pageFrameOptions(), "cache-control": page.visibility === "private" ? "private, no-store" : "no-cache" });

// S1: the stored version, never the library copy a program of the bot's computer could rewrite (pagestore.ts).
const readHtml = (page: PageRow): string | null => currentHtml(page);
function serveFile(c: Context, page: PageRow, rest: string) {
  const file = cleanFileName(rest);
  const content = file ? pageFiles.get(page.botId, page.path, file) : null;
  if (content === null) return c.text("Not found.", 404, pageHeaders());
  // CORS *: the page's own fetch() comes from its opaque (sandboxed) origin; these files are as visible as the page.
  return c.body(scriptInFrame(c, file!, content), 200, { ...documentHeaders(page, c.req.path.slice(0, -rest.length)), "content-type": contentTypeOf(file!), "access-control-allow-origin": "*", ...pageFrameOptions(), "cache-control": page.visibility === "private" ? "private, no-store" : "no-cache" });
}

export function registerPageSite(site: Hono<any>, deps: PagePublicDeps) {
  registerDeveloperStaticPreviewSite(site); // before the generic page-token routes; no fallthrough or redirect
  registerRuntimeLibs(site);
  // S2: with PAGES_ORIGIN, pages live on the pages host; the app's host only sends visitors there.
  const away = (c: Context) => !!pagesOrigin() && !onPagesHost(c);
  const top = (c: Context, slash: boolean) => {
    const page = pages.byToken(c.req.param("token")!, config.publicUrl);
    if (!page) return gone(c, NOT_SHARED);
    // The pages host never sees the session cookie: a private page's owner is recognised on the app's host.
    if (page.visibility === "private" && onPagesHost(c)) return c.redirect(toAppHost(c), 302);
    if (away(c) && page.visibility !== "private") return c.redirect(toPagesHost(c), 302);
    // A private page is only for its owner, signed in to this Sklubot (the session cookie); anyone else gets a 404.
    if (page.visibility === "private" && !owns(c, page)) return gone(c, "This page is private. Sign in to Sklubot as its owner to open it.", { "cache-control": "no-store", "x-robots-tag": "noindex" });
    const hasFiles = pageFiles.names(page.botId, page.path).length > 0;
    const keep = commenting(c) ? `?${PAGE_COMMENT_PARAM}=1` : "";
    if ((hasFiles || away(c)) && page.visibility === "private") return c.redirect(`${away(c) ? pagesOrigin() : ""}/p/${page.token}/s/${signPage(page.token, undefined, page.userId)}/${keep}`, 302);
    if (hasFiles && !slash) return c.redirect(`/p/${page.token}/${keep}`, 302);
    const body = readHtml(page);
    return body === null ? gone(c, NOT_SHARED) : html(c, page, body);
  };
  // Everything under a page's address: the page, its files, its signed addresses and its versions' previews.
  site.use("/p/*", async (c, next) => {
    const page = pages.byToken(c.req.path.split("/")[2] ?? "", config.publicUrl);
    // The operator suspended the account: only its owner still sees it, signed in (their data stays theirs to look at).
    // The operator took this page down (pagemoderation.ts): nobody sees it here, and nothing is deleted.
    if (page && (pageBlocked(page.botId, page.path) || (operatorHeld(page.userId) && !owns(c, page)))) return c.text(NOT_SHARED, 410, { ...pageHeaders(), "cache-control": "no-store" });
    await next();
    // Opened in a window by a visitor: shown in a page of ours that says a user made it (pagepublic.ts).
    if (page && framed(c, page) && !owns(c, page)) { const around = framePage(c, page); c.res = undefined; c.res = around; } // undefined first: none of the creation's headers stay
  });
  registerPageReport(site, (c) => pages.byToken(c.req.param("token") ?? "", config.publicUrl), deps);
  site.get("/p/:token", (c) => top(c, false));
  site.get("/p/:token/", (c) => top(c, true));
  site.get("/p/:token/v/:id/:sig/*", (c) => {
    if (away(c)) return c.redirect(toPagesHost(c), 302);
    const { token, id, sig } = c.req.param();
    const page = pages.byToken(token, config.publicUrl);
    if (!page || !verifiedPreview(page, id, sig)) return gone(c, NOT_SHARED);
    const snapshot = pageVersions.get(page.botId, page.path, Number(id));
    if (!snapshot) return gone(c, NOT_SHARED);
    const dir = `/p/${token}/v/${id}/${sig}/`;
    const rest = c.req.path.slice(dir.length);
    const file = rest ? snapshot.files.find((f) => f.file === cleanFileName(rest)) : null;
    if (rest && !file) return c.text("Not found.", 404, pageHeaders());
    const preview = inFrame(c, !file && isArtifact(page) ? withArtifactSDK(snapshot.html, c.req.query("atelier")) : snapshot.html);
    return c.body(file ? scriptInFrame(c, file.file, file.content) : preview, 200, {
      ...frameHeaders(c, documentHeaders(page, dir, file ? undefined : snapshot.html)), "content-type": file ? contentTypeOf(file.file) : "text/html; charset=utf-8",
      ...pageFrameOptions(), "cache-control": "private, no-store", ...(file ? { "access-control-allow-origin": "*" } : {}),
    });
  });
  site.get("/p/:token/s/:sig/*", (c) => {
    if (away(c)) return c.redirect(toPagesHost(c), 302);
    const page = pages.byToken(c.req.param("token")!, config.publicUrl);
    if (!page || !verifySigned(page.token, c.req.param("sig")!)) return gone(c, "This address has expired. Open the page again from Sklubot.");
    const rest = decodeURIComponent(c.req.path.split("/").slice(5).join("/"));
    if (!rest) { const body = readHtml(page); return body === null ? gone(c, NOT_SHARED) : html(c, page, body); }
    return serveFile(c, page, rest);
  });
  site.get("/p/:token/*", (c) => {
    if (away(c)) return c.redirect(toPagesHost(c), 302);
    const page = pages.byToken(c.req.param("token")!, config.publicUrl);
    if (!page || page.visibility === "private") return c.text("Not found.", 404, pageHeaders());
    let rest = "";
    try { rest = decodeURIComponent(c.req.path.split("/").slice(3).join("/")); } catch { /* not a name */ }
    return serveFile(c, page, rest);
  });
}

const restores = new RateWindow(30, 60_000);
export function registerPageApi(api: Hono<any>) {
  registerVideoStudio(api);
  registerStudioProjects(api);
  registerStudioPlan(api);
  registerStudioReframe(api);
  registerStudioClean(api);
  registerStudioPacing(api);
  registerReactArtifactRoutes(api);
  registerRichReportRoutes(api);
  registerArtifactData(api);
  const mine = (c: Context): PageRow | null => {
    const user = c.get("user") as UserRecord;
    const page = pages.byToken(c.req.param("token")!, config.publicUrl);
    return page && page.userId === user.id ? page : null;
  };
  const loc = (c: Context) => (c.get("user") as UserRecord).locale;
  const gone = (c: Context) => c.json({ error: tr(loc(c), "That page does not exist.") }, 404);

  const versionUrl = (page: PageRow, id: number) => `${pagesOrigin()}/p/${page.token}/v/${id}/${signPage(`version:${page.token}:${id}`, undefined, page.userId)}/`;
  api.get("/pages/:token/export", (c) => {
    const page = mine(c);
    if (!page) return gone(c);
    const id = c.req.query("version");
    const snapshot = id === undefined ? { html: readHtml(page), files: pageFiles.list(page.botId, page.path) }
      : pageVersions.get(page.botId, page.path, Number(id));
    if (snapshot?.html == null) return gone(c);
    return exportArtifact(artifactName(page).replace(/[^\w-]/g, "-"), forExport(snapshot.html, page), snapshot.files, c.req.query("format") === "zip" ? "zip" : "tar");
  });
  api.get("/pages/:token/versions", (c) => {
    const owner = (c.get("user") as UserRecord).id;
    let page = mine(c);
    if (!page) {
      const current = workshopToken(db, owner, c.req.param("token"));
      if (current) page = pages.byToken(current, config.publicUrl);
    }
    if (!page || page.userId !== owner) return gone(c);
    const opened = page;
    currentHtml(page); // a page from before versions gets its first one (pagestore.ts)
    const versions = pageVersions.list(page.botId, page.path).map((v) => ({ ...v, preview: versionUrl(opened, v.id) }));
    c.header("Cache-Control", "private, no-store");
    return c.json({ token: page.token, name: artifactName(page), botId: page.botId, title: page.title, studioMp4: computerKind() === "linux", versions, files: pageFiles.names(page.botId, page.path),
      artifact: isArtifact(page), library: libraryChanged(page), legacy: legacyPages.get(page.botId, page.path) });
  });
  api.get("/pages/:token/versions/:id/view", (c) => {
    const page = mine(c);
    const v = page ? pageVersions.get(page.botId, page.path, Number(c.req.param("id"))) : null;
    if (!page || !v) return gone(c);
    if (v.files.length || isArtifact(page) || pagesOrigin()) return c.redirect(versionUrl(page, Number(c.req.param("id"))), 302);
    return c.body(v.html, 200, pageHeaders({ "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-frame-options": "SAMEORIGIN" }, { legacy: !!legacyPages.get(page.botId, page.path) }));
  });
  api.post("/pages/:token/versions/:id/restore", async (c) => {
    const user = c.get("user") as UserRecord;
    if (restores.over(user.id)) return c.json({ error: tr(loc(c), "Too many requests. Wait a minute.") }, 429);
    // Empty bodies remain valid for older clients. Read before acquiring the write lock.
    let expected: unknown;
    try {
      const body = JSON.parse((await c.req.text()) || "{}");
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
      expected = body.expectedVersionId;
      if (expected !== undefined && (!Number.isSafeInteger(expected) || Number(expected) < 1)) throw new Error();
    } catch { return c.json({ error: tr(loc(c), "Invalid restore request.") }, 400); }
    const restored = q.tx(() => {
      const page = mine(c);
      if (!page) return null;
      const list = pageVersions.list(page.botId, page.path);
      if (expected !== undefined && expected !== list[0]?.id) return "conflict" as const;
      const id = Number(c.req.param("id"));
      const v = pageVersions.get(page.botId, page.path, id);
      if (!v) return null;
      const n = list.find((x) => x.id === id)?.n ?? `#${id}`;
      saveFile(page.botId, page.path, v.html);
      pageFiles.replace(page.botId, page.path, v.files);
      pageVersions.record(user.id, page.botId, page.path, v.html, `restored version ${n}`, "owner");
      audit(user.id, "account", `Page ${page.title}: version ${n} restored`, page.botId);
      return page;
    });
    if (!restored) return gone(c);
    if (restored === "conflict") return c.json({ error: tr(loc(c), "This creation changed since you opened it."), code: "version_conflict" }, 409);
    emit(user.id, { type: "pages", token: restored.token });
    return c.json({ ok: true });
  });
  // S1: the library copy, changed by a program of the bot's computer, becomes a version only by the owner's gesture.
  api.post("/pages/:token/library-version", (c) => {
    const user = c.get("user") as UserRecord;
    const page = mine(c);
    if (!page) return gone(c);
    if (!makeVersionFromLibrary(page)) return c.json({ error: tr(loc(c), "The copy in the bot's files is the same as the page, or it is gone.") }, 409);
    audit(user.id, "account", `Page ${page.title}: the copy changed in the bot's files became a new version`, page.botId);
    emit(user.id, { type: "pages", token: page.token });
    return c.json({ ok: true });
  });
  // S3: a legacy page (outside scripts or pictures) gets the strict policy, once its owner says so.
  api.post("/pages/:token/strict", (c) => {
    const user = c.get("user") as UserRecord;
    const page = mine(c);
    if (!page) return gone(c);
    if (legacyPages.clear(page.botId, page.path)) audit(user.id, "account", `Page ${page.title}: strict rules applied (no outside scripts or pictures)`, page.botId);
    emit(user.id, { type: "pages", token: page.token });
    return c.json({ ok: true });
  });
  // S4: the signed addresses handed out for this page, each revocable on its own ("all" revokes every one).
  api.get("/pages/:token/links", (c) => {
    const page = mine(c);
    if (!page) return gone(c);
    c.header("Cache-Control", "private, no-store");
    return c.json({ links: pageLinks.active(page.token) });
  });
  api.post("/pages/:token/links/:id/revoke", (c) => {
    const user = c.get("user") as UserRecord;
    const page = mine(c);
    const id = c.req.param("id") ?? "";
    if (!page || !/^([a-f0-9]{32}|all)$/.test(id)) return gone(c);
    const n = pageLinks.revoke(page.token, id);
    if (!n && id !== "all") return c.json({ error: tr(loc(c), "That address does not exist or no longer works.") }, 404);
    audit(user.id, "account", `Page ${page.title}: ${n} signed address${n > 1 ? "es" : ""} revoked`, page.botId);
    emit(user.id, { type: "pages", token: page.token });
    return c.json({ ok: true, revoked: n });
  });
  api.post("/pages/:token/rotate", (c) => {
    const user = c.get("user") as UserRecord;
    const page = mine(c);
    if (!page) return gone(c);
    const token = randomToken(18);
    const rotated = q.tx(() => {
      if (!rotateWorkshopLink(db, user.id, page.token, token)) return false;
      pageLinks.revoke(page.token, "all");
      return true;
    });
    if (!rotated) return gone(c);
    audit(user.id, "account", `Page ${page.title}: new address, the old link no longer works`, page.botId);
    emit(user.id, { type: "pages", token: page.token });
    return c.json({ url: `${config.publicUrl}/p/${token}`, token });
  });
}
