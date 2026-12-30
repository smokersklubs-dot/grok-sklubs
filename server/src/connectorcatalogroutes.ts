import { registerOpenApiImport } from "./openapiimport.js";
import { guardedFetch } from "./net.js";
import { readBodyWithinLimit } from "./hardening.js";
import { registryResults, registrySearch, validCursor, proxyDirectory } from "./marketRegistry.js";
import { registerReader } from "./webreading.js"; import { tr } from "./i18n.js";
import type { Hono } from "hono";
import { catalogFor } from "./catalog.js";
import { connectors, oauthRedirectUri } from "./connectors.js";
import { registerGithubApp } from "./githubapp.js";
import { accounts, NativeAuthError } from "./native/accounts.js";
import { slack } from "./native/tools.js";
import { searchPublicRepositories } from "./githubsearch.js";
import { isGithubConnector, repositoryName } from "./clientshared/chatmentions.js";
import { refusalText } from "./apierrors.js";
import { registerMcpDiscovery } from "./mcpdiscovery.js";
import { registerActivepiecesCatalog } from "./activepieces-catalog.js";
import { registerComposioAuth } from "./composioauth.js";
import { registerComposioCatalog } from "./composiocatalog.js";

export function registerConnectorCatalog(api: Hono<any>) {
  registerReader(api);
  registerOpenApiImport(api);
  registerMcpDiscovery(api, undefined, refusalText);
  registerComposioCatalog(api, undefined, refusalText);
  registerComposioAuth(api, refusalText);
  registerActivepiecesCatalog(api, refusalText);
  registerGithubApp(api, connectors, oauthRedirectUri());
  api.post("/native/accounts/:id/slack-check", async c => {
    const owner = c.get("user");
    const account = accounts.owned(owner.id, c.req.param("id"));
    if (!account || account.app !== "slack") return c.notFound();
    const reconnect = tr(owner.locale, "Reconnect this Slack account to check its access.");
    c.header("Cache-Control", "no-store");
    if (account.status !== "ready") return c.json({ error: reconnect }, 409);
    try {
      const identity = await slack(account, "auth.test", {}, true);
      const workspace = identity.team || identity.team_id;
      const bot = identity.user || identity.user_id;
      if (typeof workspace !== "string" || typeof bot !== "string") throw new Error("Incomplete Slack identity");
      return c.json({ workspace, bot, checkedAt: Date.now() });
    } catch (err) {
      if (err instanceof NativeAuthError) return c.json({ error: reconnect }, 409);
      return c.json({ error: tr(owner.locale, "Slack could not verify the connection. Try again shortly.") }, 502);
    }
  });
  api.post("/connectors/github/account-search", async c => {
    c.header("Cache-Control", "private, no-store");
    const body = await c.req.json().catch(() => null);
    const query = typeof body?.query === "string" && body.query.trim();
    if (!query || query.length > 240) return c.json({ error: refusalText(c, "Invalid query") }, 400);
    const user = c.get("user");
    const source = connectors.list(user.id).find(app => isGithubConnector(app.url) && app.status === "ready" && app.tools.some(t => t.name === "search_repositories" && t.readOnly));
    if (!source) return c.json({ error: tr(user.locale, "Connect GitHub to search your repositories.") }, 409);
    try {
      const result = await connectors.call(source.id, "search_repositories", { query, perPage: 8, minimal_output: true }, undefined, c.req.raw.signal);
      if (result.isError) throw new Error("GitHub search failed");
      const items = JSON.parse(result.text)?.items;
      if (!Array.isArray(items)) throw new Error("Unexpected search result");
      const repositories = items.slice(0, 8).flatMap(item => {
        const name = typeof item?.full_name === "string" && repositoryName(item.full_name);
        return name ? [{ name, description: typeof item.description === "string" ? item.description.slice(0, 320) : "", license: null }] : [];
      });
      return c.json({ repositories });
    } catch { return c.json({ error: tr(user.locale, "GitHub search unavailable. Check your account connection.") }, 502); }
  });
  api.get("/connectors/github/public-search", async c => {
    const query = c.req.query("q")?.trim();
    if (!query || query.length > 240) return c.json({ error: refusalText(c, "Invalid query") }, 400);
    try { return c.json({ repositories: await searchPublicRepositories(query, c.req.raw.signal) }); }
    catch { return c.json({ error: tr(c.get("user").locale, "Public GitHub search is unavailable. You can paste a repository link.") }, 503); }
  });
  // Only an explicit search sends a term. No user headers, redirects, or server execution.
  const cooldown = new Map<string, number>();
  api.post("/connectors/registry/search", async c => {
    c.header("Cache-Control", "private, no-store");
    const id = c.get("user")?.id;
    if (!id) return c.json({ error: refusalText(c, "Please sign in."), code: "unauthorized" }, 401);
    let url: URL;
    try {
      const body = JSON.parse(await readBodyWithinLimit(c.req.raw, 512) ?? "");
      url = registrySearch(body.query,body.cursor);
    } catch { return c.json({ error: refusalText(c, "Invalid query"), code: "invalid_search" }, 400); }
    const now = Date.now();
    for (const [k,v] of cooldown) if (now >= v) cooldown.delete(k);
    if (cooldown.has(id) || cooldown.size >= 24) return c.json({ error: refusalText(c, "Too many requests for now"), code: "rate_limit" }, 429);
    cooldown.set(id,now+3000);
    try {
      const transport = proxyDirectory(url,process.env) ? fetch : guardedFetch;
      const res = await transport(url,{redirect:"error", credentials:"omit", headers:{accept:"application/json"},
        signal:AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(8000)])});
      if(!res.ok || !res.headers.get("content-type")?.includes("application/json")) {
        await res.body?.cancel(); throw new Error("unavailable");
      }
      const raw = await readBodyWithinLimit(res, 1024*1024);
      const page = JSON.parse(raw ?? "");
      const cursor = page?.metadata?.nextCursor;
      return c.json({items:registryResults(page),cursor:validCursor(cursor)?cursor:undefined});
    } catch {return c.json({ error: refusalText(c, "The search was interrupted."), code: "registry_unavailable" }, 503);}
  });
  api.get("/connectors/catalog", (c) => c.json({ apps: catalogFor(c.get("user").locale), oauthRedirectUri: oauthRedirectUri() }));
  api.get("/connectors", (c) => c.json({ connectors: connectors.list(c.get("user").id), oauthRedirectUri: oauthRedirectUri() }));
}
