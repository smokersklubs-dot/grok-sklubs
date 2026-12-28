import { tr } from "./i18n.js";
import { readDraftCheckBody } from "./reactartifact-check-body.js";
import type { Hono } from "hono";
import { config } from "./config.js";
import { audit, bots, pages, type UserRecord } from "./store.js";
import { checkReactArtifactDraft, readReactProject, saveReactArtifact } from "./reactartifacts.js";
import { ReactArtifactError } from "./reactartifact-compiler.js";
import { refusalText } from "./apierrors.js";

export function registerReactArtifactRoutes(api: Hono<any>) {
  // The client supplies its selected portable starter. Only the server chooses its path,
  // account and visibility. Use the same compiler, build budget and history as chat.
  api.post("/bots/:id/artifacts/starter", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const user = c.get("user") as UserRecord;
    const bot = bots.byId(c.req.param("id"));
    if (!bot || bot.userId !== user.id || bot.kind !== "agent" || bot.hidden) return c.json({ error: tr(user.locale, "Agent not found.") }, 404);
    try {
      const body = await readDraftCheckBody(c.req.raw);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 2 ||
          !("project" in body) || !("title" in body) || typeof body.title !== "string" || !body.title.trim() || body.title.length > 120) {
        return c.json({ error: tr(user.locale, "Provide a starter project and title.") }, 400);
      }
      const result = await saveReactArtifact({ project: body.project, title: body.title }, {
        user, bot, signal: c.req.raw.signal,
        beforePublish() {
          const latest = bots.byId(bot.id);
          if (!latest || latest.hidden || latest.kind !== "agent" || latest.userId !== user.id || latest.generation !== bot.generation) {
            throw new ReactArtifactError(tr(user.locale, "Agent changed. Reload before creating an artifact."), 409);
          }
        },
      });
      audit(user.id, "account", "Created private React artifact from starter", bot.id);
      return c.json({ token: result.token, versionId: result.versionId }, 201);
    } catch (error) {
      if (error instanceof ReactArtifactError) return c.json({ error: refusalText(c, error.message), diagnostics: error.diagnostics }, error.status);
      throw error;
    }
  });
  api.get("/pages/:token/react-project", (c) => {
    const user = c.get("user") as UserRecord;
    const page = pages.byToken(c.req.param("token"), config.publicUrl);
    if (!page || page.userId !== user.id || !page.path.startsWith("artifacts/")) return c.json({ error: refusalText(c, "React artifact not found.") }, 404);
    const version = c.req.query("version");
    if (version !== undefined && (!/^[1-9]\d*$/.test(version) || !Number.isSafeInteger(Number(version)))) return c.json({ error: refusalText(c, "Invalid version.") }, 400);
    const result = readReactProject(page, version === undefined ? undefined : Number(version));
    c.header("Cache-Control", "private, no-store");
    return result ? c.json(result) : c.json({ error: refusalText(c, "React artifact or version not found.") }, 404);
  });
  api.post("/pages/:token/react-project/check", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const user = c.get("user") as UserRecord;
    const page = pages.byToken(c.req.param("token"), config.publicUrl);
    const bot = page && bots.byId(page.botId);
    if (!page || page.userId !== user.id || !bot || bot.userId !== user.id || !page.path.startsWith("artifacts/") || !readReactProject(page)) return c.json({ error: refusalText(c, "React artifact not found.") }, 404);
    let body: unknown;
    try { body = await readDraftCheckBody(c.req.raw); } catch (error) { if (error instanceof ReactArtifactError) return c.json({ error: refusalText(c, error.message) }, error.status); throw error; }
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 2 || !Object.hasOwn(body, "project") || !Object.hasOwn(body, "expectedVersionId")) return c.json({ error: refusalText(c, "Provide a project and its expected version.") }, 400);
    const input = body as { project: unknown; expectedVersionId: unknown };
    try {
      return c.json(await checkReactArtifactDraft(page, input.expectedVersionId, input.project, { user, bot, signal: c.req.raw.signal }));
    } catch (error) {
      if (error instanceof ReactArtifactError) return c.json({ error: refusalText(c, error.message), diagnostics: error.diagnostics }, error.status);
      throw error;
    }
  });
  api.put("/pages/:token/react-project", async (c) => {
    const user = c.get("user") as UserRecord;
    const page = pages.byToken(c.req.param("token"), config.publicUrl);
    if (!page || page.userId !== user.id || !readReactProject(page)) return c.json({ error: refusalText(c, "React artifact not found.") }, 404);
    const bot = bots.byId(page.botId);
    if (!bot || bot.userId !== user.id) return c.json({ error: refusalText(c, "React artifact not found.") }, 404);
    let body: { project?: unknown; expectedVersionId?: number };
    try { body = await c.req.json(); } catch { return c.json({ error: refusalText(c, "Provide valid JSON.") }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: refusalText(c, "Provide a project and its expected version.") }, 400);
    try {
      const result = await saveReactArtifact({ name: page.path.split("/").pop()!.replace(/\.html$/, ""), title: page.title, project: body.project, expectedVersionId: body.expectedVersionId }, { user, bot, signal: c.req.raw.signal });
      audit(user.id, "account", `React artifact compiled: version ${result.versionId}`, bot.id);
      c.header("Cache-Control", "private, no-store");
      return c.json({ versionId: result.versionId });
    } catch (error) {
      if (error instanceof ReactArtifactError) return c.json({ error: refusalText(c, error.message), diagnostics: error.diagnostics }, error.status);
      throw error;
    }
  });
}
