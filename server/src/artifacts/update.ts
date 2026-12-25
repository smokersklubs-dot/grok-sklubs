import { emit } from "../bus.js";
import { saveFile } from "../computer.js";
import { config as appConfig } from "../config.js";
import { checkFiles, cleanFileName, pageFiles, PageFileError, pageLimits, pageVersions, type PageFile } from "../pagefiles.js";
import { withPageCheck } from "../pagecheck.js";
import { checkNothingLost } from "../pagekeep.js";
import { blockedSourcesNote } from "../pagelegacy.js";
import { currentHtml } from "../pagestore.js";
import { creditsNote, withCommonsCredits } from "../commonsphotos.js";
import { pages } from "../store.js";
import type { BuiltinTool } from "../agent/tools.js";
import { linkTurnObject } from "../agent/missionlinks.js"; // §7 automatic links: an updated artifact joins the turn's mission
import { invalidInput, validate } from "./schema.js";
import { artifactUpdateSchema, toolSchema } from "./schemas.js";
import { changedPage, pageUnchanged } from "./revision.js";
import { db } from "../db.js";
import { savedDataNote } from "./data-store.js";

/**
 * P0-3 — artifact_update: several files of an artifact changed in ONE new version; the files not listed stay exactly
 * as they were (same bytes). All or nothing: if one change cannot be applied (text not found exactly once, bad name,
 * limit), nothing is saved. Refused when `version` is given and a newer version exists (someone changed it meanwhile).
 * The base is the stored version (pagestore.ts), never the library copy. Only private artifacts: one shared by link
 * changes what visitors see, so it goes through page_edit and its approval rules (agent/authorize.ts) instead.
 */
const HTML = "index.html";
type Change = { path: string; edits?: { find: string; replace: string }[]; content?: string; remove?: true };
const fail = (text: string) => ({ content: `${text} Nothing was changed.`, isError: true as const });

export const artifactUpdateTool: BuiltinTool = {
  spec: {
    name: "artifact_update",
    description: "Change several files of an artifact you created (its HTML as \"index.html\", its CSS/JS/data files) in ONE new version, instead of one page_edit per file. Files you do not list stay exactly as they are. Each change gives exactly one of: edits (exact replacements; each find must appear exactly once), content (the whole new file, or a new file), remove: true. All or nothing. Give `version` (the version you read) so a newer change is never overwritten. Read the source first with page_source.",
    inputSchema: toolSchema(artifactUpdateSchema),
  },
  activity: "saving", label: "Updating an artifact", group: "pages", audited: true,
  detail: (a) => `${String(a.name ?? "")} · ${Array.isArray(a.changes) ? a.changes.map((c) => String(c?.path ?? "")).join(", ").slice(0, 120) : ""}`,
  run: async (a, c) => {
    const problems = validate(artifactUpdateSchema, a);
    if (problems.length) return invalidInput(problems);
    const rel = `artifacts/${String(a.name)}.html`;
    const page = pages.forPath(c.bot.id, rel, appConfig.publicUrl);
    if (!page || page.userId !== c.user.id) return fail(`You have no artifact called "${String(a.name)}". Create it with artifact_create.`);
    if (page.visibility !== "private") return fail("This artifact is shared by link: change it with page_edit (one file at a time).");
    // A React artifact (its source in artifact-project.json, compiled into the HTML) is changed as a project, so its source
    // and its preview never disagree (PR #10 reactartifacts.ts: artifact_react_update).
    if (pageFiles.get(c.bot.id, rel, "artifact-project.json") !== null) return fail("This is a React artifact: change its project with artifact_react_update.");
    const before = currentHtml(page);
    if (before === null) return fail("That artifact's page is gone. Create it again with artifact_create.");
    const head = pageVersions.list(c.bot.id, rel)[0];
    if (!head) return changedPage();
    if (a.version !== undefined && a.version !== head.id) return fail(`The artifact changed since version ${a.version}: read it again with page_source (current version: ${head.id}).`);
    const beforeFiles = pageFiles.list(c.bot.id, rel);
    let html = before;
    const files = new Map<string, string>(beforeFiles.map((f) => [f.file, f.content]));
    const changes = a.changes as Change[];
    const seen = new Set<string>();
    const touched: string[] = [];
    for (const [i, ch] of changes.entries()) {
      const isHtml = ch.path === HTML;
      const file = isHtml ? HTML : cleanFileName(ch.path);
      if (!file) return fail(`Change ${i + 1}: "${ch.path.slice(0, 80)}" is not an accepted file name (index.html, or a relative name like css/site.css).`);
      if (seen.has(file)) return fail(`Change ${i + 1}: "${file}" is listed twice; put all its edits in one change.`);
      seen.add(file);
      const ways = [ch.edits !== undefined, ch.content !== undefined, ch.remove === true].filter(Boolean).length;
      if (ways !== 1) return fail(`Change ${i + 1} ("${file}"): give exactly one of edits, content or remove.`);
      const current = isHtml ? html : files.get(file);
      if (ch.remove) {
        if (isHtml) return fail(`Change ${i + 1}: the HTML cannot be removed.`);
        if (current === undefined) return fail(`Change ${i + 1}: there is no file "${file}" to remove.`);
        files.delete(file);
      } else if (ch.content !== undefined) {
        if (isHtml && !ch.content.trim()) return fail(`Change ${i + 1}: the HTML cannot be empty.`);
        if (isHtml) html = ch.content; else files.set(file, ch.content);
      } else {
        if (current === undefined) return fail(`Change ${i + 1}: there is no file "${file}"; to add it, give its whole content.`);
        let text = current;
        for (const [j, e] of ch.edits!.entries()) {
          const count = text.split(e.find).length - 1;
          if (count !== 1) return fail(`Change ${i + 1} ("${file}"), edit ${j + 1}: the text to find appears ${count} times (it must appear exactly once).`);
          text = text.replace(e.find, () => e.replace);
        }
        if (isHtml) html = text; else files.set(file, text);
      }
      if ((isHtml ? before : beforeFiles.find((f) => f.file === file)?.content) !== (isHtml ? html : files.get(file))) touched.push(file);
    }
    if (!touched.length) return fail("These changes leave every file as it was.");
    let credits = null;
    if (html !== before) { credits = await withCommonsCredits(c.bot, html, [...files].filter(([f]) => /\.css$/i.test(f)).map(([, v]) => v).join("\n")); html = credits.html; }
    const next: PageFile[] = [...files].map(([file, content]) => ({ file, content }));
    try { checkFiles(c.user.id, next.map((f) => ({ path: f.file, content: f.content })), Buffer.byteLength(html)); }
    catch (err) { if (err instanceof PageFileError) return fail(err.message); throw err; }
    if (!pageUnchanged(page, head.id)) return changedPage();
    if (html !== before) saveFile(c.bot.id, rel, html);
    pageFiles.replace(c.bot.id, rel, next);
    pageVersions.record(c.user.id, c.bot.id, rel, html, `edited ${touched.join(", ")}`, "bot");
    emit(c.user.id, { type: "pages", token: page.token });
    linkTurnObject(c.bot.id, c.bot.generation, c.thread ?? 0, "page", page.token, page.title);
    const kept = html !== before ? checkNothingLost(c, { token: page.token, title: page.title, path: rel }, { html: before, files: beforeFiles }, html) : "";
    const untouched = [HTML, ...next.map((f) => f.file)].filter((f) => !touched.includes(f) && (f === HTML || files.has(f)));
    const now = pageVersions.list(c.bot.id, rel)[0];
    // ART-11: saved data outlives the code; say so at once if the new code no longer names a collection that holds entries.
    const dataNote = savedDataNote(db, page.token, [html, ...next.map((f) => f.content)]);
    return withPageCheck({
      content: `Updated ${touched.join(", ")} in one new version (version id ${now?.id}). Unchanged: ${untouched.length ? untouched.join(", ") : "nothing else"}. The previous version is kept (${pageLimits(c.user.id).versions} versions at most).${credits ? creditsNote(credits) : ""}${blockedSourcesNote(c.bot.id, rel, html, next)}${dataNote}${kept ? `\n\n${kept}` : ""}`,
      summary: `${page.title} · ${touched.length}`,
    }, c, html, next.map((f) => ({ path: f.file, content: f.content })));
  },
};
