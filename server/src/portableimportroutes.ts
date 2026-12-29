import type { Context, Hono } from "hono";
import { bots, type UserRecord } from "./store.js";
import { PortableImportError } from "./portableimportparse.js";
import { commitPortableImport, deletePortableArchive, discardPortablePreview, listPortableArchives, previewArchiveRecord, previewPortableImport, readPortableArchive } from "./portablearchives.js";
import { PORTABLE_IMPORT_BODY_LIMIT } from "./clientshared/portablearchives.js";
import { refusalText } from "./apierrors.js";

/** Bound the bytes while streaming, even when Content-Length is absent or false. */
async function limitedBody(c: Context, max: number): Promise<Record<string, unknown>> {
  if (Number(c.req.header("content-length")) > max) throw new PortableImportError(413, "Import request is too large.");
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw new PortableImportError(400, "A JSON request body is required.");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) { await reader.cancel(); throw new PortableImportError(413, "Import request is too large."); }
      parts.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts))); }
  catch { throw new PortableImportError(400, "Invalid JSON request body."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PortableImportError(400, "Expected a JSON request object.");
  return value as Record<string, unknown>;
}

/** Registered after the session middleware; shared-bot permissions do not grant access to personal archives. */
export function registerPortableImportRoutes(api: Hono<any>) {
  const route = (fn: (c: Context, userId: string, botId: string) => Response | Promise<Response>) => async (c: Context) => {
    c.header("Cache-Control", "no-store");
    const user = c.get("user") as UserRecord | undefined;
    if (!user) return c.json({ error: refusalText(c, "Sign in to continue.") }, 401);
    const botId = c.req.param("id") ?? "";
    const bot = bots.owned(user.id, botId);
    if (!bot || bot.kind !== "agent") return c.json({ error: refusalText(c, "That bot does not exist.") }, 404);
    try { return await fn(c, user.id, botId); }
    catch (e) {
      if (e instanceof PortableImportError) return c.json({ error: refusalText(c, e.message), code: "portable_import" }, e.status);
      throw e;
    }
  };
  const root = "/bots/:id/portable-import";
  api.post(`${root}/preview`, route(async (c, userId, botId) => {
    const input = await limitedBody(c, PORTABLE_IMPORT_BODY_LIMIT);
    return c.json(previewPortableImport(userId, botId, input.files));
  }));
  api.get(`${root}/previews/:previewId/:recordId`, route((c, userId, botId) => c.json({ record: previewArchiveRecord(userId, botId, c.req.param("previewId")!, c.req.param("recordId")!) })));
  api.delete(`${root}/previews/:previewId`, route((c, userId, botId) => { discardPortablePreview(userId, botId, c.req.param("previewId")!); return c.json({ ok: true }); }));
  api.post(`${root}/commit`, route(async (c, userId, botId) => {
    const input = await limitedBody(c, 65_536);
    return c.json(commitPortableImport(userId, botId, input.previewId, input.selected));
  }));
  const archive = "/bots/:id/portable-archives";
  api.get(archive, route((c, userId, botId) => c.json(listPortableArchives(userId, botId, Number(c.req.query("offset") ?? 0)))));
  api.get(`${archive}/:archiveId`, route((c, userId, botId) => c.json({ record: readPortableArchive(userId, botId, c.req.param("archiveId")!) })));
  api.get(`${archive}/:archiveId/download`, route((c, userId, botId) => {
    const record = readPortableArchive(userId, botId, c.req.param("archiveId")!);
    c.header("Content-Type", "application/json; charset=utf-8");
    c.header("Content-Disposition", 'attachment; filename="portable-archive.json"');
    return c.body(JSON.stringify({ format: "sklubot-portable-archive", version: 1, record }, null, 2));
  }));
  api.delete(`${archive}/:archiveId`, route((c, userId, botId) => { deletePortableArchive(userId, botId, c.req.param("archiveId")!); return c.json({ ok: true }); }));
}
