import { brandSection } from "../brand-scope.js";
import { closeSync, readSync } from "node:fs"; import { cdnWarning } from "../cdnintegrity.js"; // L45
import { emit } from "../bus.js";
import { openLibraryFile, saveFile } from "../computer.js"; import { currentHtml } from "../pagestore.js"; import { blockedSourcesNote } from "../pagelegacy.js"; // S1, S3
import { pageBlocked } from "../pagemoderation.js";
import { invalidInput, validate } from "../artifacts/schema.js"; import { artifactCreateSchema, toolSchema } from "../artifacts/schemas.js"; import { artifactUpdateTool } from "../artifacts/update.js"; // P0-2, P0-3
import { config as appConfig } from "../config.js";
import type { ToolSpec } from "../llm/types.js";
import { checkFiles, cleanFileName, FILE_EXT, STRICT_CDNS, pageFiles, pageLimits, PageFileError, pageVersions } from "../pagefiles.js";
import { atelierTokens } from "../artifact-design.js"; import { brandCss } from "../brandkit.js";
import { bots, pages, randomToken, rows } from "../store.js";
import { withPageCheck } from "../pagecheck.js"; import { afterHead } from "../pagewebgl.js"; // L56
import { checkNothingLost } from "../pagekeep.js"; import { designJournalTools, journalNoteForNewPage } from "../designjournal.js"; import { creditsNote, photoTools, withCommonsCredits } from "../commonsphotos.js"; // L157
import type { BuiltinTool, ToolContext } from "./tools.js";
import { editChanges, pageChangeGate } from "./onlinewrites.js";
import { linkTurnObject } from "./missionlinks.js"; // §7 automatic links: a published page/artifact joins the turn's mission
import { changedPage, pageUnchanged } from "../artifacts/revision.js";

/**
 * page_publish / page_edit: a bot publishes a web page (HTML, plus text files next to it) and changes it with exact
 * replacements. Every publish and edit keeps a version (pagefiles.ts). Publishing for anyone with the link asks the
 * user's approval unless their words ask for it (taintguard.ts publishVerdict); a private page does not. L56: after page_publish and page_edit the saved page is
 * checked automatically (pagecheck.ts) and the short report, with a picture at phone and computer width, goes back.
 */
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });
const version = { type: "integer", minimum: 1, description: "Pass the version returned by page_source to reject a stale read or edit." };
const tool = (name: string, description: string, schema: ToolSpec["inputSchema"], rest: Omit<BuiltinTool, "spec">): BuiltinTool => ({ spec: { name, description, inputSchema: schema }, ...rest });
export function pathOf(botId: string, name: unknown, creatingArtifact = false): string {
  const slug = String(name ?? "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60) || "page";
  const artifactPath = `artifacts/${slug}.html`;
  if (creatingArtifact || (slug.startsWith("artifact-") && pages.forPath(botId, artifactPath, appConfig.publicUrl))) return artifactPath;
  return `pages/${slug}.html`;
}
const EXTS = Object.keys(FILE_EXT).map((e) => `.${e}`).join(", ");

const fileSchema = { type: "array", description: `Optional text files next to the HTML: [{"path": "css/site.css", "content": "…"}] (${EXTS}; 20 files, 1 MB each, 5 MB in all at most; less on a free plan)`, items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } };

const publish = tool("page_publish", `Publish a web page (a report, a dashboard, a tool, slides, a mini-game) at an address: by default anyone with the link can open it; "private" means only the user, signed in to Sklubot. Its scripts run in a sandbox (no cookies, no storage, no forms, no dialogs); scripts and styles may be inline, in its own files, from Sklubot's own libraries (/runtime/mermaid@12.3.0/mermaid.min.js) or from ${STRICT_CDNS.join(", ")} (pin exact versions and add integrity="sha384-…" crossorigin="anonymous" to each CDN script and style sheet; other CDNs are blocked); fonts also from Google Fonts; pictures only from its own files, data: or Wikimedia Commons (photo_search); fetch() reaches only the page's own files. Optional files next to the HTML (${EXTS}) are referred to by relative paths. Publishing again under the same name updates the page at the same address (replacing its files) and keeps the previous version; for small changes use page_edit.`,
  obj({
    name: str("Short file name without extension, e.g. weekly-report"), title: str("Page title"), html: str("The full HTML document"),
    visibility: { type: "string", enum: ["link", "private"], description: "link (default): anyone with the address; private: only the user, signed in" },
    files: fileSchema, version,
  }, ["name", "title", "html"]), {
  activity: "saving", label: "Publishing a page", group: "pages", audited: true, detail: (a) => String(a.title ?? ""),
  // L56: once saved, the page is checked (phone and computer pictures, console, rules) and the report goes back to the bot.
  run: async (a, c) => {
    const path = pathOf(c.bot.id, a.name);
    const page = pages.forPath(c.bot.id, path, appConfig.publicUrl);
    if (page && page.userId !== c.user.id) return changedPage();
    if (pageFiles.get(c.bot.id, path, "artifact-project.json") !== null) return { isError: true, content: "This is a compiled React artifact. Use artifact_react_source and artifact_react_update to preserve its sources, version and preview." };
    const baseVersion = page ? pageVersions.list(c.bot.id, path)[0]?.id : undefined;
    if (a.version !== undefined && a.version !== baseVersion) return changedPage();
    // L157: the credits of its Wikimedia Commons photos are kept at the end of the page (commonsphotos.ts).
    const credits = await withCommonsCredits(c.bot, String(a.html ?? ""), (Array.isArray(a.files) ? a.files : []).filter((f) => /\.css$/i.test(String(f?.path ?? ""))).map((f) => String(f?.content ?? "")).join("\n"));
    if (pathOf(c.bot.id, a.name) !== path || (page ? !pageUnchanged(page, baseVersion) : pages.forPath(c.bot.id, path, appConfig.publicUrl))) return changedPage();
    const r = publishPage({ ...a, html: credits.html }, c);
    return r.isError ? r : withPageCheck({ ...r, content: r.content + creditsNote(credits) }, c, credits.html, filesOf(c.bot.id, pathOf(c.bot.id, a.name)));
  },
});
const filesOf = (botId: string, rel: string) => pageFiles.list(botId, rel).map((f) => ({ path: f.file, content: f.content }));

export function publishPage(a: Record<string, unknown>, c: Pick<ToolContext, "bot" | "user" | "thread">, creatingArtifact = false) {
  const html = String(a.html);
  let files;
  try { files = checkFiles(c.user.id, a.files, Buffer.byteLength(html)); } catch (err) { if (err instanceof PageFileError) return { content: `${err.message} Nothing was published.`, isError: true }; throw err; }
  const target = pathOf(c.bot.id, a.name, creatingArtifact);
  if (pageBlocked(c.bot.id, target)) return { content: "The operator of this service took this page down: its address shows nothing. Nothing was published. Tell the user, who can contact the support of the service.", isError: true };
  const before = pages.forPath(c.bot.id, target, appConfig.publicUrl) ? snapshotOf(c.bot.id, target) : null; // L157 « rien de perdu »
  const rel = saveFile(c.bot.id, target, html);
  const existing = pages.forPath(c.bot.id, rel, appConfig.publicUrl);
  const visibility = a.visibility === "private" ? "private" : a.visibility === "link" ? "link" : undefined;
  if (existing) { pages.retitle(existing.token, String(a.title)); if (visibility) pages.setVisibility(existing.token, visibility); }
  const page = existing ?? pages.create(c.bot, String(a.title), rel, appConfig.publicUrl, visibility ?? "link");
  pageFiles.replace(c.bot.id, rel, files);
  pageVersions.record(c.user.id, c.bot.id, rel, html, existing ? "published again" : "published");
  const kept = existing ? checkNothingLost(c, { token: page.token, title: page.title, path: rel }, before, html) : ""; // L157 (pagekeep.ts)
  const journal = existing ? "" : journalNoteForNewPage(c.user.id, html + "\n" + files.map((f) => f.content).join("\n"), brandSection(c.bot)); // L157 (designjournal.ts)
  if (!existing) {
    const chatUrl = creatingArtifact ? appConfig.publicUrl + "/?artifact=" + page.token : page.url;
    rows.append(c.bot, { kind: "message", role: "assistant", page: { token: page.token, title: page.title, open: creatingArtifact }, text: `[${String(a.title).replace(/[\[\]\r\n]/g, " ").slice(0, 120) || "Artefact"}](${chatUrl})` }, c.thread);
    bots.bumpUnread(c.bot.id);
  }
  emit(c.user.id, { type: "pages", token: page.token });
  linkTurnObject(c.bot.id, c.bot.generation, c.thread ?? 0, "page", page.token, page.title);
  const vis = visibility ?? existing?.visibility ?? "link";
  return { content: `${existing ? "Updated" : "Published"} at ${page.url}${existing ? "" : " — the link is in the chat"}${files.length ? `, with ${files.length} file${files.length > 1 ? "s" : ""}` : ""}. ${vis === "private" ? "Private: only the user, signed in, can open it." : "Anyone with the link can open it."} The previous version is kept in its history.${cdnWarning(html)}${blockedSourcesNote(c.bot.id, rel, html, files)}${kept ? `\n\n${kept}` : ""}${journal}`, summary: String(a.title) };
}

/** The page as saved now (its stored HTML and files, pagestore.ts), or null when it has none. */
function snapshotOf(botId: string, rel: string) {
  const page = pages.forPath(botId, rel, appConfig.publicUrl);
  const html = page ? currentHtml(page) : null;
  return html === null ? null : { html, files: pageFiles.list(botId, rel) };
}

export const pageTools: BuiltinTool[] = [
  publish, ...designJournalTools, ...photoTools, artifactUpdateTool, // L157 (designjournal.ts, commonsphotos.ts); P0-3 (artifacts/update.ts)
  tool("artifact_from_file", "Deliver an existing self-contained HTML tool from this bot's own file library as a private artifact in the current chat. Use after generating a tool with Craft Anything. For subsequent edits use page_source and page_edit on the returned name.", obj({
    title: str("User-facing title"), file: str("Relative library path to a standalone .html file"),
  }, ["title", "file"]), {
    group: "pages", activity: "saving", audited: true, label: "Opening the created tool",
    run: async (a, c) => {
      const path = String(a.file ?? "");
      if (!/\.html?$/i.test(path)) return { isError: true, content: "Choose a self-contained HTML file from the bot library." };
      const { fd, size } = openLibraryFile(c.bot.id, path);
      let html: string;
      try {
        if (!size || size > pageLimits(c.user.id).htmlBytes) return { isError: true, content: "The HTML file is empty or over the page size limit." };
        const buffer = Buffer.alloc(size);
        let offset = 0;
        while (offset < size) {
          const count = readSync(fd, buffer, offset, size - offset, offset);
          if (!count) return { isError: true, content: "The file changed while reading. Try again after the build finishes." };
          offset += count;
        }
        html = buffer.toString("utf8");
      } finally { closeSync(fd); }
      const name = `artifact-${randomToken(12)}`;
      const result = await publishPage({ name, title: a.title, html, visibility: "private" }, c, true);
      return result.isError ? result : { ...result, content: `Artifact name: ${name}. ${result.content}` };
    },
  }),
  tool("artifact_create", "Create a private, interactive web artifact in this chat. Provide self-contained HTML and optional relative CSS/JS files. Scripts may use only its own files and Sklubot's libraries (/runtime/…); no CDN, no outside picture, no network. Returns its stable name for revisions (artifact_update changes several files in one version).", toolSchema(artifactCreateSchema), {
    activity: "saving", label: "Creating an artifact", group: "pages", audited: true,
    run: async (a, c) => {
      const problems = validate(artifactCreateSchema, a); // P0-2: the same schema the model got, checked before anything
      if (problems.length) return invalidInput(problems);
      const name = `artifact-${randomToken(12)}`;
      const files = Array.isArray(a.files) ? [...a.files] : [];
      let html = String(a.html ?? "");
      if (!html.trim()) return { content: "Provide a complete HTML document.", isError: true };
      const brand = a.theme === "brand" ? brandCss(c.user.id, brandSection(c.bot)) : null;
      if (a.theme === "brand" && !brand) return { content: "The owner has no brand kit yet (Settings → Pages → Brand kit). Leave theme out, or ask them for their colours and fonts.", isError: true };
      if (a.theme === "atelier-zero" || brand) {
        const sheet = brand ? "brand.css" : "atelier-zero.css";
        files.push({ path: sheet, content: brand ?? atelierTokens() });
        const link = `<link rel="stylesheet" href="${sheet}">`;
        html = afterHead(html, link) ?? html.replace(/^(\s*<!doctype[^>]*>)?/i, (start) => start + link);
      }
      const result = await publishPage({ ...a, name, html, files, visibility: "private" }, c, true);
      return result.isError ? result : { ...result, content: `Artifact name: ${name}. ${result.content}` };
    },
  }),
  tool("page_source", "Read your saved page's current HTML or one of its relative files before revising it. Returns the version, visibility, file list and a bounded chunk of source. Use that version for further reads and edits.", obj({
    name: str("Saved page name"), file: str("Optional relative asset path"), offset: { type: "integer", minimum: 0 }, version,
  }, ["name"]), {
    activity: "reading", label: "Reading artifact source", group: "pages", outside: true,
    run: async (a, c) => {
      const path = pathOf(c.bot.id, a.name);
      const page = pages.forPath(c.bot.id, path, appConfig.publicUrl);
      if (!page || page.userId !== c.user.id) { // « doit marcher »: the bot is told which pages it has, so it can read them back
        const mine = pages.list(c.user.id, appConfig.publicUrl).filter((p) => p.botId === c.bot.id).slice(0, 30).map((p) => `${p.path.split("/").pop()!.replace(/\.html$/, "")} (“${p.title}”)`);
        return { content: `Page not found.${mine.length ? ` Your saved pages (name to give): ${mine.join(", ")}.` : " You have no saved page."}`, isError: true };
      }
      const file = a.file ? cleanFileName(a.file) : null;
      const html = currentHtml(page); // Also materialises a legacy page's first stored version.
      const version = pageVersions.list(c.bot.id, path)[0]?.id;
      if (version === undefined || (a.version !== undefined && a.version !== version)) return changedPage();
      const source = a.file ? (file && pageFiles.get(c.bot.id, path, file)) : html;
      if (source == null) return { content: "File not found.", isError: true };
      const offset = Math.max(0, Math.trunc(Number(a.offset) || 0));
      return { content: JSON.stringify({ version, visibility: page.visibility, files: pageFiles.names(c.bot.id, path), length: source.length, offset, source: source.slice(offset, offset + 20000) }) };
    },
  }),
  tool("page_edit", "Change a page you already published with targeted edits instead of rewriting it: each edit replaces one exact piece of text (which must appear exactly once) with new text. By default the edits apply to the page's HTML; give `file` to change one of its files instead (or to add a new file: one edit with an empty find and the whole content as replace). All or nothing; a version is kept. The address stays the same.",
    obj({
      name: str("The page's file name, as given to page_publish"), file: str("Optional: a file of the page (e.g. css/site.css) instead of its HTML"), version,
      edits: { type: "array", description: "[{\"find\": \"exact old text\", \"replace\": \"new text\"}], applied in order (at most 20)", items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"] } },
    }, ["name", "edits"]), {
    gate: pageChangeGate((botId, a) => pathOf(botId, a.name), editChanges), // after outside content, a page others can open: the text before and after
    activity: "saving", label: "Editing a page", group: "pages", audited: true, detail: (a) => String(a.file ? `${a.name} · ${a.file}` : a.name ?? ""),
    run: async (a, c) => {
      const rel = pathOf(c.bot.id, a.name);
      const page = pages.forPath(c.bot.id, rel, appConfig.publicUrl);
      if (!page || page.userId !== c.user.id) return { content: `You have no published page called "${a.name}". Publish it first with page_publish.`, isError: true };
      if (pageFiles.get(c.bot.id, rel, "artifact-project.json") !== null) return { isError: true, content: "This is a compiled React artifact. Use artifact_react_source and artifact_react_update; editing compiled files would detach the preview from its source." };
      let html = currentHtml(page) as string; // S1: the stored version, not the library copy
      if (html === null) return { content: "That page's file is gone. Publish it again with page_publish.", isError: true };
      const baseVersion = pageVersions.list(c.bot.id, rel)[0]?.id;
      if (baseVersion === undefined || (a.version !== undefined && a.version !== baseVersion)) return changedPage();
      const file = a.file ? cleanFileName(a.file) : null; const before = { html, files: pageFiles.list(c.bot.id, rel) }; // L157 « rien de perdu »
      if (a.file && !file) return { content: `"${String(a.file).slice(0, 80)}" is not an accepted file name (a relative name ending in ${EXTS}). Nothing was changed.`, isError: true };
      const current = file ? pageFiles.get(c.bot.id, rel, file) : html;
      const edits = (Array.isArray(a.edits) ? a.edits : []).slice(0, 20);
      if (!edits.length) return { content: "Give at least one edit.", isError: true };
      let text = current ?? "";
      // All or nothing: every edit must find its text exactly once (in the text as the previous edits left it). A new
      // file starts from a single edit with an empty find.
      if (current === null) {
        if (edits.length !== 1 || String(edits[0]?.find ?? "") !== "") return { content: `The page has no file "${file}". To add it, give one edit with an empty find and its whole content as replace. Nothing was changed.`, isError: true };
        text = String(edits[0]?.replace ?? "");
      } else {
        for (const [i, e] of edits.entries()) {
          const find = String(e?.find ?? "");
          if (!find) return { content: `Edit ${i + 1} has no text to find. Nothing was changed.`, isError: true };
          const count = text.split(find).length - 1;
          if (count !== 1) return { content: `Edit ${i + 1}: the text to find appears ${count} times (it must appear exactly once). Nothing was changed.`, isError: true, summary: "not applied" };
          text = text.replace(find, () => String(e?.replace ?? ""));
        }
      }
      const credits = file ? null : await withCommonsCredits(c.bot, text, before.files.filter((f) => /\.css$/i.test(f.file)).map((f) => f.content).join("\n")); // L157
      if (credits) text = credits.html;
      // The limits of the whole page, with the change.
      const others = pageFiles.list(c.bot.id, rel).filter((f) => f.file !== file).map((f) => ({ path: f.file, content: f.content }));
      try { checkFiles(c.user.id, file ? [...others, { path: file, content: text }] : others, Buffer.byteLength(file ? html : text)); }
      catch (err) { if (err instanceof PageFileError) return { content: `${err.message} Nothing was changed.`, isError: true }; throw err; }
      if (!pageUnchanged(page, baseVersion)) return changedPage();
      if (file) pageFiles.put(c.bot.id, rel, file, text); else { saveFile(c.bot.id, rel, text); html = text; }
      pageVersions.record(c.user.id, c.bot.id, rel, html, file ? `edited ${file}` : "edited");
      emit(c.user.id, { type: "pages", token: page.token });
      linkTurnObject(c.bot.id, c.bot.generation, c.thread ?? 0, "page", page.token, page.title);
      const kept = file ? "" : checkNothingLost(c, { token: page.token, title: page.title, path: rel }, before, html); // L157 (pagekeep.ts)
      return withPageCheck({ content: `Applied ${edits.length} edit${edits.length > 1 ? "s" : ""} to ${file ? `${file} of ` : ""}${page.url}. The previous version is kept (${pageLimits(c.user.id).versions} versions at most).${file ? "" : cdnWarning(html)}${blockedSourcesNote(c.bot.id, rel, html, pageFiles.list(c.bot.id, rel))}${credits ? creditsNote(credits) : ""}${kept ? `\n\n${kept}` : ""}`, summary: `${page.title} · ${edits.length}` }, c, html, filesOf(c.bot.id, rel)); // L56
    },
  }),
];
