import type { Hono } from "hono";
import { config } from "./config.js";
import { audit, bots, pages, type UserRecord } from "./store.js";
import { readReactProject, saveReactArtifact } from "./reactartifacts.js";
import { ReactArtifactError } from "./reactartifact-compiler.js";

export function registerReactArtifactRoutes(api: Hono<any>) {
  api.get("/pages/:token/react-project", (c) => {
    const user = c.get("user") as UserRecord;
    const page = pages.byToken(c.req.param("token"), config.publicUrl);
    if (!page || page.userId !== user.id || !page.path.startsWith("artifacts/")) return c.json({ error: "React artifact not found." }, 404);
    const version = c.req.query("version");
    if (version !== undefined && (!/^[1-9]\d*$/.test(version) || !Number.isSafeInteger(Number(version)))) return c.json({ error: "Invalid version." }, 400);
    const result = readReactProject(page, version === undefined ? undefined : Number(version));
    c.header("Cache-Control", "private, no-store");
    return result ? c.json(result) : c.json({ error: "React artifact or version not found." }, 404);
  });
  api.put("/pages/:token/react-project", async (c) => {
    const user = c.get("user") as UserRecord;
    const page = pages.byToken(c.req.param("token"), config.publicUrl);
    if (!page || page.userId !== user.id || !readReactProject(page)) return c.json({ error: "React artifact not found." }, 404);
    const bot = bots.byId(page.botId);
    if (!bot || bot.userId !== user.id) return c.json({ error: "React artifact not found." }, 404);
    let body: { project?: unknown; expectedVersionId?: number };
    try { body = await c.req.json(); } catch { return c.json({ error: "Provide valid JSON." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "Provide a project and its expected version." }, 400);
    try {
      const result = await saveReactArtifact({ name: page.path.split("/").pop()!.replace(/\.html$/, ""), title: page.title, project: body.project, expectedVersionId: body.expectedVersionId }, { user, bot, signal: c.req.raw.signal });
      audit(user.id, "account", `React artifact compiled: version ${result.versionId}`, bot.id);
      c.header("Cache-Control", "private, no-store");
      return c.json({ versionId: result.versionId });
    } catch (error) {
      if (error instanceof ReactArtifactError) return c.json({ error: error.message, diagnostics: error.diagnostics }, error.status);
      throw error;
    }
  });
}
