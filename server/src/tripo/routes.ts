/**
 * Tripo production routes — the server's owner (and operators) only; anyone else gets the same 404 as an unknown
 * address (as hostedroutes.ts does), so the routes do not admit they exist. No route ever returns the key.
 *
 *   GET  /tripo/status      mode (simulation/real), configured, caps, credits already engaged, documentation links
 *   GET  /tripo/balance     Tripo balance (simulated in simulation mode)
 *   GET  /tripo/characters  characters with views on disk
 *   GET  /tripo/tasks       every candidate kept, with its parameters, state, credits and files
 *   POST /tripo/estimate    { character, params?, maxCredits?, retry? } → estimate + confirmation token (nothing spent)
 *   POST /tripo/confirm     { id, token } → uploads the views and launches the paid task
 *   POST /tripo/refresh     { id } → asks Tripo now (also resumes a task stopped by the timeout)
 *   GET  /tripo/file?id=&kind=model|render  a downloaded output
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Context, Hono } from "hono";
import { isOperator } from "../hosted.js";
import type { UserRecord } from "../store.js";
import { TripoError } from "./client.js";
import { BOULE_PRESET, VIEWS } from "./costs.js";
import { tripoService, tripoSettings, tripoStatus } from "./server.js";
import { TripoRefusal } from "./service.js";

const NOT_FOUND = { error: "No such endpoint." };
const body = async (c: Context): Promise<Record<string, any>> => { const b = await c.req.json().catch(() => ({})); return b && typeof b === "object" ? b : {}; };

function owner(fn: (c: Context) => Promise<Response> | Response) {
  return async (c: Context) => {
    const user = c.get("user") as UserRecord | undefined;
    if (!user || !isOperator(user.id)) return c.json(NOT_FOUND, 404);
    try { return await fn(c); } catch (err) {
      if (err instanceof TripoRefusal) return c.json({ error: err.message, remedy: err.remedy, ...err.extra }, err.status as 400);
      if (err instanceof TripoError) return c.json({ error: err.message, remedy: err.remedy, code: err.code }, 502);
      if (/non configuré/.test((err as Error).message)) return c.json({ error: (err as Error).message, remedy: "Ajoute TRIPO_API_KEY dans l'environnement du serveur et redémarre-le, ou retire TRIPO_MODE=real pour rester en simulation.", code: "not_configured" }, 503);
      throw err;
    }
  };
}

export function registerTripoRoutes(api: Hono<any>) {
  api.get("/tripo/status", owner((c) => c.json(tripoStatus())));
  api.get("/tripo/balance", owner(async (c) => c.json({ balance: await tripoService().balance() })));
  api.get("/tripo/characters", owner((c) => {
    const dir = tripoSettings().viewsDir;
    const names = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^[a-z0-9][a-z0-9-]{0,39}$/.test(e.name)).map((e) => e.name) : [];
    return c.json({ characters: names.map((id) => ({ id, views: VIEWS.filter((v) => existsSync(path.join(dir, id, "views", `${v}.png`))) })), preset: BOULE_PRESET });
  }));
  api.get("/tripo/tasks", owner((c) => c.json({ tasks: tripoService().list().reverse() })));
  api.post("/tripo/estimate", owner(async (c) => {
    const b = await body(c);
    const out = await tripoService().prepare({ character: String(b.character ?? ""), params: b.params ?? BOULE_PRESET, maxCredits: typeof b.maxCredits === "number" ? b.maxCredits : undefined, retry: b.retry === true });
    return c.json(out);
  }));
  api.post("/tripo/confirm", owner(async (c) => { const b = await body(c); return c.json({ task: await tripoService().confirm(String(b.id ?? ""), String(b.token ?? "")) }); }));
  api.post("/tripo/refresh", owner(async (c) => { const b = await body(c); return c.json({ task: await tripoService().poll(String(b.id ?? ""), true) }); }));
  api.get("/tripo/file", owner((c) => {
    const id = c.req.query("id") ?? "", kind = c.req.query("kind") === "render" ? "render" : "model";
    const task = tripoService().list().find((t) => t.id === id);
    const file = task?.files[kind];
    const root = path.resolve(tripoSettings().outDir);
    if (!task || !file || !path.resolve(file).startsWith(root + path.sep) || !existsSync(file)) return c.json({ error: "Fichier introuvable." }, 404);
    return new Response(readFileSync(file), { headers: { "content-type": kind === "model" ? "model/gltf-binary" : "image/png", "cache-control": "private, no-store" } });
  }));
}
