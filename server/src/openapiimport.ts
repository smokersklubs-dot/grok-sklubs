import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { cleanBase, cleanEndpoints, apiConnectors, MAX_ENDPOINTS } from "./apiconnectors.js";
import { operation, publicBase } from "./clientshared/openapi.js";
import { readBodyWithinLimit } from "./hardening.js";
import { assertPublicUrl } from "./net.js";
import { bots, rows } from "./store.js";
import { emit } from "./bus.js";
import { refusalText } from "./apierrors.js";

export function registerOpenApiImport(api: Hono<any>) {
  api.post("/connectors/openapi", async c => {
    c.header("Cache-Control", "no-store");
    const id = c.get("user")?.id;
    if (!id) return c.json({error:refusalText(c, "Please sign in."),code:"unauthorized"},401);
    const invalid = () => c.json({error:refusalText(c, "Check the OpenAPI import: use a public HTTPS address, valid endpoints and explicit permission for write actions."),code:"invalid_import"},400);
    let data;
    try { data = JSON.parse(await readBodyWithinLimit(c.req.raw, 32768) ?? ""); }
    catch { return invalid(); }
    if (typeof data?.botId !== "string" || typeof data.name !== "string" ||
        !publicBase(data.baseUrl) || !Array.isArray(data.endpoints) ||
        !data.endpoints.length || data.endpoints.length > MAX_ENDPOINTS) return invalid();
    const name = data.name.trim();
    const base = cleanBase(data.baseUrl);
    const selected = data.endpoints.map((e: any) => operation(e?.method,e?.path));
    const endpoints = cleanEndpoints(selected);
    if (!base || !/^[\p{L}\p{N} ._()-]{1,60}$/u.test(name) ||
        endpoints.length !== selected.length ||
        (endpoints.some(e => e.method !== "GET") && data.allowWrites !== true)) return invalid();
    const owned = () => bots.owned(id,data.botId);
    const candidate = owned();
    if (!candidate || candidate.kind !== "agent" || candidate.disabledTools.includes("apps")) return c.notFound();
    try { await assertPublicUrl(base.baseUrl); } catch { return invalid(); }
    const bot = owned();
    if (!bot || bot.kind !== "agent" || bot.disabledTools.includes("apps")) return c.notFound();
    const list = apiConnectors.list(id);
    if (list.some(x => x.name.toLowerCase() === name.toLowerCase())) return c.json({error:refusalText(c, "A connector with this name already exists."),code:"duplicate"},409);
    if (list.filter(x => x.status === "pending").length >= 30) return c.json({error:refusalText(c, "Review existing pending connectors before importing another."),code:"pending_limit"},429);
    const secret = "OPENAPI_" + randomUUID().replaceAll("-","").toUpperCase();
    const fields = {name,...base,secret,endpoints};
    const conn = apiConnectors.create(id, bot.id, fields);
    try {
      rows.append(bot,{kind:"card",card:{type:"apiconnector",connectorId:conn.id,...fields,secretSaved:false,status:"pending"}});
    } catch (error) {
      apiConnectors.remove(id,conn.id);
      throw error;
    }
    bots.bumpUnread(bot.id);
    emit(id,{type:"apiConnectors"});
    return c.json({id:conn.id,status:"pending"},201);
  });
}
