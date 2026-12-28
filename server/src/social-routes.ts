/**
 * Social Studio — the owner's REST API (mounted after the session check: every route acts for the signed-in owner and
 * only on their own things; someone else's id is a 404) and the one public route networks fetch media from.
 * Approving, rejecting and resolving a check exist only here, for a signed-in human: no agent tool, no workflow node,
 * no Bot API key can reach them.
 */
import type { Context, Hono } from "hono";
import { localSocialAllowed, remoteSocialAllowed, socialAgentToolsEnabled, socialRemoteEnabled, socialRemoteNetworkAllowed } from "./social-local-policy.js";
import { NETWORKS, available, describe } from "./social-registry.js";
import { authorizeUrl, connectWithFields, finishOAuth, redirectUri } from "./social-oauth.js";
import { socialHttp } from "./social-http.js";
import { addLibraryMedia, addUrlMedia, importSm01Drafts, libraryMedia, mediaFile, privateSocialMedia, publisher, requireSocialApprovalNetworks, social, socialFeeds, telegramBots } from "./social-service.js";
import { socialConnectReturnPath } from "./clientshared/socialconnect.js";
import { SocialError } from "./social-store.js";
import { sandboxEnabled } from "./social-net-sandbox.js";
import { isNetworkId, NETWORK_IDS, ProviderError, type NetworkId } from "./social-types.js";
import type { UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

type E = { Variables: { user: UserRecord } };
const uid = (c: Context<E>) => c.get("user").id;

function fail(c: Context<E>, e: unknown) {
  if (e instanceof SocialError) return c.json({ error: refusalText(c, e.message), code: e.code, ...(e.issues ? { issues: e.issues } : {}) }, e.status);
  if (e instanceof ProviderError) return c.json({ error: refusalText(c, e.message), code: e.code, providerStatus: e.status }, 502);
  if (e instanceof SyntaxError) return c.json({ error: refusalText(c, "Invalid JSON."), code: "json" }, 400);
  throw e;
}
async function body(c: Context<E>): Promise<Record<string, any>> {
  const size = Number(c.req.header("content-length") || 0);
  if (!Number.isFinite(size) || size > 200_000) throw new SocialError(413, "Request too large.");
  const v: unknown = await c.req.json().catch(() => { throw new SyntaxError("json"); });
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new SocialError(400, "JSON object required.");
  return v as Record<string, any>;
}
const network = (c: Context<E>): NetworkId => {
  const n = c.req.param("network");
  if (!isNetworkId(n) || !available(n) || !socialRemoteNetworkAllowed(n)) throw new SocialError(404, "Unknown network.");
  return n;
};
const wrap = (fn: (c: Context<E>) => Promise<Response> | Response) => async (c: Context<E>) => { try { return await fn(c); } catch (e) { return fail(c, e); } };
const weekStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

export function registerSocialRoutes(api: Hono<E>) {
  // Local-only by default: private media previews, no public media endpoint, no publisher (social-local-policy.ts).
  // On a qualification server with SOCIAL_REMOTE_NETWORKS, the public media addresses of social-service.ts stay.
  if(!socialRemoteEnabled())social.setPublicUrl(m=>"/api/social/media/"+encodeURIComponent(m.id)+"/preview");
  api.use("/social/*",async(c,next)=>{
    c.header("Cache-Control","private, no-store");
    if(!localSocialAllowed(c.req.method,c.req.path)&&!remoteSocialAllowed(c.req.method,c.req.path))return c.json({ error: refusalText(c, "Social provider actions are not enabled."),code:"social_local_only"},403);
    await next();
  });
  api.get("/social/media/:id/preview",wrap(c=>{
    const f=privateSocialMedia(uid(c),c.req.param("id")!);
    if(!f)return c.text("Not found",404);
    return c.body(new Uint8Array(f.bytes),200,{"content-type":f.type,"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'","content-disposition":"inline"});
  }));
  // SO15: reusable signatures and RSS / Atom feeds that only ever make drafts (social-feeds.ts). Local mode included.
  api.get("/social/signatures", wrap((c) => c.json({ signatures: socialFeeds.signatures.list(uid(c)) })));
  api.post("/social/signatures", wrap(async (c) => c.json({ signature: socialFeeds.signatures.save(uid(c), await body(c)) })));
  api.put("/social/signatures/:id", wrap(async (c) => c.json({ signature: socialFeeds.signatures.save(uid(c), await body(c), c.req.param("id")!) })));
  api.delete("/social/signatures/:id", wrap((c) => { socialFeeds.signatures.remove(uid(c), c.req.param("id")!); return c.json({ ok: true }); }));
  api.get("/social/feeds", wrap((c) => c.json({ feeds: socialFeeds.feeds.list(uid(c)) })));
  api.post("/social/feeds", wrap(async (c) => c.json(await socialFeeds.feeds.add(uid(c), await body(c)))));
  api.put("/social/feeds/:id", wrap(async (c) => c.json({ feed: socialFeeds.feeds.update(uid(c), c.req.param("id")!, await body(c)) })));
  api.delete("/social/feeds/:id", wrap((c) => { socialFeeds.feeds.remove(uid(c), c.req.param("id")!); return c.json({ ok: true }); }));
  api.post("/social/feeds/:id/check", wrap(async (c) => c.json(await socialFeeds.feeds.checkNow(uid(c), c.req.param("id")!))));
  api.get("/social/overview", wrap((c) => {
    const owner = uid(c);
    const networks = NETWORK_IDS.filter((id) => available(id) && (!socialRemoteEnabled() || socialRemoteNetworkAllowed(id))).map((id) => ({ ...describe(id), appConfigured: social.apps.configured(owner, id), appShared: social.apps.shared(id), appKeys: social.apps.view(owner, id) }));
    return c.json({ stats: social.stats(owner, weekStart()), networks, accounts: social.accounts.list(owner), telegramBots: telegramBots(owner), sandbox: sandboxEnabled(), redirectUri: redirectUri(), remoteEnabled:socialRemoteEnabled(), agentToolsEnabled:socialAgentToolsEnabled() });
  }));

  // Developer apps (keys of the owner's own app at each network).
  api.put("/social/apps/:network", wrap(async (c) => { social.apps.save(uid(c), network(c), await body(c)); return c.json({ ok: true, appKeys: social.apps.view(uid(c), network(c)) }); }));
  api.delete("/social/apps/:network", wrap((c) => { social.apps.remove(uid(c), network(c)); return c.json({ ok: true }); }));

  // Connecting: OAuth networks get the sign-in address; the others are checked with a real identity call.
  api.post("/social/connect/:network", wrap(async (c) => {
    const n = network(c);
    if (NETWORKS[n].oauth) return c.json({ url: authorizeUrl(social, uid(c), n) });
    return c.json({ accounts: await connectWithFields(social, socialHttp, uid(c), n, await body(c)) });
  }));
  api.get("/social/oauth/callback", async (c) => {
    try { return c.redirect(socialConnectReturnPath(await finishOAuth(social, socialHttp, uid(c), c.req.query())), 302); }
    catch { return c.redirect(socialConnectReturnPath(), 302); }
  });
  api.delete("/social/accounts/:accountId", wrap(async (c) => {
    const owner = uid(c), id = c.req.param("accountId")!;
    const row = social.accounts.row(owner, id);
    if (!row) throw new SocialError(404, "Social account not found.");
    // Capture credentials only for the expressly requested remote disconnect, then stop local work synchronously.
    // The local revocation must not wait on OAuth/network latency; no further publisher call can use this account.
    let acct: ReturnType<typeof social.accounts.ctx> | undefined;
    if (row.status !== "revoked" && socialRemoteNetworkAllowed(row.network)) {
      try { acct = social.accounts.ctx(owner, id); } catch { /* local revocation still succeeds */ }
    }
    const result = social.accounts.revoke(owner, id);
    let revokedAtNetwork = false;
    try {
      if (acct) { const m = NETWORKS[acct.network]; if (socialRemoteNetworkAllowed(acct.network) && m.revoke) {
        const networkId = acct.network;
        await m.revoke(req => {
          if (!socialRemoteNetworkAllowed(networkId)) throw new SocialError(403, "This social network is not enabled.", "network_disabled");
          return socialHttp(req);
        }, acct);
        revokedAtNetwork = true;
      } }
    } catch { /* local disconnect remains complete */ }
    return c.json({ ...result, revokedAtNetwork });
  }));

  // Posts.
  api.get("/social/posts", wrap((c) => {
    const q = c.req.query();
    const num = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
    return c.json({ posts: social.posts.list(uid(c), { from: num(q.from), to: num(q.to), campaignId: q.campaign || undefined }) });
  }));
  api.post("/social/posts", wrap(async (c) => c.json({ post: social.posts.create(uid(c), await body(c), "user") }, 201)));
  api.get("/social/posts/:postId", wrap((c) => {
    const owner = uid(c), p = social.posts.view(owner, c.req.param("postId")!);
    if (!p) throw new SocialError(404, "Post not found.");
    return c.json({ post: p, attempts: Object.fromEntries(p.deliveries.map((d) => [d.accountId, social.pub.attempts(owner, p.id, d.accountId)])) });
  }));
  api.put("/social/posts/:postId", wrap(async (c) => {
    if (!social.posts.view(uid(c), c.req.param("postId")!)) throw new SocialError(404, "Post not found.");
    const b = await body(c);
    if (typeof b.expectedRevision !== "number") throw new SocialError(400, "Expected revision required.");
    return c.json({ post: social.posts.update(uid(c), c.req.param("postId")!, b.expectedRevision, b, "user") });
  }));
  api.delete("/social/posts/:postId", wrap((c) => { social.posts.remove(uid(c), c.req.param("postId")!, "user"); return c.json({ ok: true }); }));
  api.post("/social/posts/:postId/request-approval", wrap((c) => { requireSocialApprovalNetworks(uid(c), c.req.param("postId")!, "request"); return c.json({ post: social.posts.requestApproval(uid(c), c.req.param("postId")!, "user") }); }));
  api.post("/social/posts/:postId/approve", wrap(async (c) => {
    const b = await body(c);
    const accountIds = Array.isArray(b.accountIds) ? b.accountIds.map(String) : undefined;
    const pending = requireSocialApprovalNetworks(uid(c), c.req.param("postId")!, "approve", accountIds);
    const expectHash = b.expectHash;
    if (!expectHash || typeof expectHash !== "object" || Array.isArray(expectHash) ||
        pending.some(d => !Object.hasOwn(expectHash, d.accountId) || typeof expectHash[d.accountId] !== "string" || !/^[a-f0-9]{64}$/.test(expectHash[d.accountId])))
      throw new SocialError(409, "Review the current content for each delivery before approving.", "hash_required");
    return c.json({ post: social.posts.decide(uid(c), c.req.param("postId")!, "approved", `user:${uid(c)}`, { accountIds, expectHash }) });
  }));
  api.post("/social/posts/:postId/reject", wrap(async (c) => {
    const b = await body(c);
    return c.json({ post: social.posts.decide(uid(c), c.req.param("postId")!, "rejected", `user:${uid(c)}`, { note: typeof b.note === "string" ? b.note : undefined }) });
  }));
  api.post("/social/posts/:postId/cancel", wrap((c) => c.json({ post: social.posts.cancel(uid(c), c.req.param("postId")!, "user") })));
  api.post("/social/posts/:postId/reopen", wrap((c) => c.json({ post: social.posts.reopen(uid(c), c.req.param("postId")!, "user") })));
  api.post("/social/posts/:postId/check/:accountId", wrap(async (c) => {
    const b = await body(c);
    return c.json({ post: social.posts.resolveCheck(uid(c), c.req.param("postId")!, c.req.param("accountId")!, b.found === true, `user:${uid(c)}`, typeof b.url === "string" ? b.url : undefined) });
  }));
  api.post("/social/posts/:postId/metrics", wrap(async (c) => {
    const owner = uid(c), id = c.req.param("postId")!;
    if (!social.posts.view(owner, id)) throw new SocialError(404, "Post not found.");
    return c.json({ metrics: await publisher.refreshMetrics(owner, id) });
  }));
  api.delete("/social/posts/:postId/remote/:accountId", wrap(async (c) => {
    const owner = uid(c), id = c.req.param("postId")!;
    if (!social.posts.view(owner, id)) throw new SocialError(404, "Post not found.");
    await publisher.removeRemote(owner, id, c.req.param("accountId")!);
    return c.json({ post: social.posts.view(owner, id) });
  }));

  // Media: the owner's library (bots' files) and chosen media.
  api.get("/social/library", wrap((c) => c.json({ files: libraryMedia(uid(c)) })));
  api.get("/social/media", wrap((c) => c.json({ media: social.media.list(uid(c)).map((m) => ({ id: m.id, name: m.name, mime: m.mime, kind: m.kind, bytes: m.bytes, source: m.source, url: social.mediaUrl(m) })) })));
  api.post("/social/media", wrap(async (c) => {
    const b = await body(c), owner = uid(c);
    if(typeof b.url === "string"){
      if(!socialRemoteEnabled())throw new SocialError(400,"External media URLs are not enabled.","social_local_only");
      const m=addUrlMedia(owner,b.url,typeof b.alt==="string"?b.alt:undefined);
      return c.json({ media: { id: m.id, name: m.name, mime: m.mime, kind: m.kind, bytes: m.bytes, source: m.source, url: social.mediaUrl(m) } }, 201);
    }
    const m = addLibraryMedia(owner, String(b.botId ?? ""), String(b.path ?? ""), b.reuse === true);
    return c.json({ media: { id: m.id, name: m.name, mime: m.mime, kind: m.kind, bytes: m.bytes, source: m.source, url: social.mediaUrl(m) } }, 201);
  }));

  // Campaigns.
  api.get("/social/campaigns", wrap((c) => c.json({ campaigns: social.campaigns.list(uid(c)) })));
  api.post("/social/campaigns", wrap(async (c) => { const b = await body(c); return c.json({ id: social.campaigns.save(uid(c), { ...b, id: undefined }) }, 201); }));
  api.put("/social/campaigns/:campaignId", wrap(async (c) => !social.campaigns.list(uid(c)).some((x) => x.id === c.req.param("campaignId")) ? c.json({ error: refusalText(c, "Campaign not found.") }, 404) : c.json({ id: social.campaigns.save(uid(c), { ...(await body(c)), id: c.req.param("campaignId") }) })));
  api.delete("/social/campaigns/:campaignId", wrap((c) => { social.campaigns.remove(uid(c), c.req.param("campaignId")!); return c.json({ ok: true }); }));

  api.get("/social/audit", wrap((c) => c.json({ audit: social.auditLog(uid(c)) })));
  api.post("/social/import-sm01", wrap((c) => c.json({ imported: importSm01Drafts(uid(c)) })));
}

/**
 * Public: the address networks fetch a library image or video from (Instagram, Threads, TikTok and Pinterest pull media
 * by URL). The unguessable token IS the credential; only images and videos are served, never a page.
 */
export function registerSocialSiteRoutes(site: Hono) {
  site.get("/social-media/:token/:name", (c) => {
    if (!socialRemoteEnabled()) return c.text("Not found", 404);
    const f = mediaFile(c.req.param("token"));
    if (!f || !/^(image|video)\//.test(f.type)) return c.text("Not found", 404);
    return c.body(new Uint8Array(f.bytes), 200, { "content-type": f.type, "content-length": String(f.bytes.length), "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'", "content-disposition": "inline" });
  });
}
