/**
 * Social Studio — Meta's networks on their official Graph APIs (pinned v27.0, Nov. 2026; Threads v1.0):
 *  - Facebook Pages      https://developers.facebook.com/docs/pages-api/posts
 *  - Instagram (Business, through Facebook Login)   https://developers.facebook.com/docs/instagram-platform/content-publishing
 *  - Instagram (Instagram Login, graph.instagram.com)  https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login
 *  - Threads             https://developers.facebook.com/docs/threads/posts
 * Facebook Login does not use PKCE for a confidential web client: the client secret stays on the server.
 */
import { bearer, ok, qs } from "./social-http.js";
import { AmbiguousError, ProviderError, type AccountCtx, type Capabilities, type Http, type Identity, type NetworkModule, type PostPayload, type PublishResult } from "./social-types.js";

export const GRAPH_VERSION = "v27.0";
export const THREADS_VERSION = "v1.0";
const FB = `https://graph.facebook.com/${GRAPH_VERSION}`;
const FB_VIDEO = `https://graph-video.facebook.com/${GRAPH_VERSION}`;
const IGL = `https://graph.instagram.com/${GRAPH_VERSION}`;
const TH = `https://graph.threads.net/${THREADS_VERSION}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Tests: no real waiting between container checks. */
export const metaTiming = { pollMs: 3000, polls: 40 };

const appFields = [
  { key: "clientId", secret: false, required: true, placeholder: "App ID" },
  { key: "clientSecret", secret: true, required: true, placeholder: "App secret" },
];
const fbOauth = (scopes: string[]) => (app: Record<string, string>) => ({
  authorizeUrl: `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`, tokenUrl: `${FB}/oauth/access_token`,
  scopes, pkce: false, scopeSep: ",", tokenAuth: "body" as const, extraAuthParams: app.configId ? { config_id: app.configId } : undefined,
});

/** Short-lived user token → long-lived (60 days); page tokens obtained from it do not expire. */
async function longLived(http: Http, token: string, app: Record<string, string>): Promise<string> {
  const r = ok(await http({ method: "GET", url: `${FB}/oauth/access_token?${qs({ grant_type: "fb_exchange_token", client_id: app.clientId, client_secret: app.clientSecret, fb_exchange_token: token })}` }), "Long-lived token");
  return r.json.access_token as string;
}

async function waitContainer(http: Http, base: string, id: string, token: string, field: "status_code" | "status"): Promise<void> {
  for (let i = 0; i < metaTiming.polls; i++) {
    const r = ok(await http({ method: "GET", url: `${base}/${id}?fields=${field}`, headers: bearer(token) }), "Container status");
    const s = String(r.json?.[field] ?? "");
    if (s === "FINISHED" || s === "PUBLISHED") return;
    if (s === "ERROR" || s === "EXPIRED") throw new ProviderError(`Media container ${s.toLowerCase()}.`, 422, false, "media");
    await sleep(metaTiming.pollMs);
  }
  throw new ProviderError("Media still processing after the waiting time; nothing was published.", 504, true, "processing");
}

// ── Facebook Pages ───────────────────────────────────────────────────────────────────────────────────────────────
const fbCaps: Capabilities = {
  text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: true, delete: true, metrics: true,
  maxChars: 63206, counting: "chars", maxMedia: 10,
  imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp"], maxBytes: 10 * 1_048_576 },
  videoSpec: { formats: ["mp4", "mov"], maxBytes: 1024 * 1_048_576, maxSeconds: 14_400 },
};
export const facebook: NetworkModule = {
  id: "facebook", label: "Facebook (Pages)", auth: "oauth2",
  api: { base: FB, version: GRAPH_VERSION, docs: ["https://developers.facebook.com/docs/pages-api/posts", "https://developers.facebook.com/docs/graph-api/changelog"] },
  caps: fbCaps, appFields, connectFields: [],
  oauth: fbOauth(["pages_show_list", "pages_manage_posts", "pages_read_engagement", "pages_manage_engagement"]),
  async identify(http, creds, app) {
    const user = await longLived(http, creds.accessToken, app);
    const r = ok(await http({ method: "GET", url: `${FB}/me/accounts?fields=id,name,access_token,tasks&limit=100`, headers: bearer(user) }), "Pages");
    return (r.json?.data ?? []).map((p: any): Identity => ({ externalId: String(p.id), handle: String(p.name), displayName: String(p.name), creds: { accessToken: String(p.access_token) }, expiresAt: null }));
  },
  async publish(http, acct, post) {
    const tok = acct.creds.accessToken, page = acct.externalId;
    const images = post.media.filter((m) => m.kind === "image"), video = post.media.find((m) => m.kind === "video");
    let id: string;
    if (video) {
      const r = ok(await http({ method: "POST", url: `${FB_VIDEO}/${page}/videos`, headers: bearer(tok), form: { file_url: video.url, description: post.text, ...(post.title ? { title: post.title } : {}) } }), "Video", true);
      id = String(r.json.id);
    } else if (images.length === 1) {
      const r = ok(await http({ method: "POST", url: `${FB}/${page}/photos`, headers: bearer(tok), form: { url: images[0].url, caption: post.text, ...(images[0].alt ? { alt_text_custom: images[0].alt } : {}) } }), "Photo", true);
      id = String(r.json.post_id ?? r.json.id);
    } else {
      const attached: string[] = [];
      for (const img of images) {
        const r = ok(await http({ method: "POST", url: `${FB}/${page}/photos`, headers: bearer(tok), form: { url: img.url, published: "false" } }), "Photo upload");
        attached.push(String(r.json.id));
      }
      const form: Record<string, string> = { message: post.text };
      if (post.link) form.link = post.link;
      attached.forEach((m, i) => { form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: m }); });
      const r = ok(await http({ method: "POST", url: `${FB}/${page}/feed`, headers: bearer(tok), form }), "Post", true);
      id = String(r.json.id);
    }
    if (post.firstComment?.trim()) await http({ method: "POST", url: `${FB}/${id}/comments`, headers: bearer(tok), form: { message: post.firstComment } }).catch(() => undefined);
    const p = await http({ method: "GET", url: `${FB}/${id}?fields=permalink_url`, headers: bearer(tok) }).catch(() => null);
    return { externalId: id, url: p?.json?.permalink_url, status: video ? "processing" : "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${FB}/${id}?fields=id,permalink_url,is_published`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404 || r.json?.error?.code === 100) return { status: "deleted" };
    ok(r, "Status");
    return { status: r.json.is_published === false ? "scheduled" : "published", url: r.json.permalink_url };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${FB}/${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${FB}/${id}?fields=reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares`, headers: bearer(acct.creds.accessToken) }), "Metrics");
    return { reactions: r.json.reactions?.summary?.total_count ?? 0, comments: r.json.comments?.summary?.total_count ?? 0, shares: r.json.shares?.count ?? 0 };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${FB}/${acct.externalId}/posts?${qs({ fields: "id,message,created_time,permalink_url", since: Math.floor(since / 1000) - 60, limit: 25 })}`, headers: bearer(acct.creds.accessToken) }), "Recent posts");
    const hit = (r.json?.data ?? []).find((p: any) => (p.message ?? "").trim() === post.text.trim());
    return hit ? { externalId: String(hit.id), url: hit.permalink_url, status: "published" } : null;
  },
};

// ── Instagram (both logins share the content API) ────────────────────────────────────────────────────────────────
const igCaps: Capabilities = {
  text: false, image: true, video: true, carousel: true, link: false, firstComment: true, nativeSchedule: false, delete: false, metrics: true,
  maxChars: 2200, counting: "chars", maxMedia: 10, requiresMedia: "any",
  imageSpec: { formats: ["jpg", "jpeg"], maxBytes: 8 * 1_048_576, ratio: "4:5 – 1.91:1" },
  videoSpec: { formats: ["mp4", "mov"], maxBytes: 300 * 1_048_576, minSeconds: 3, maxSeconds: 900 },
};
async function igPublish(http: Http, base: string, acct: AccountCtx, post: PostPayload): Promise<PublishResult> {
  const tok = acct.creds.accessToken, user = acct.externalId;
  const item = async (m: PostPayload["media"][number], child: boolean) => {
    const form: Record<string, string> = m.kind === "video" ? { media_type: child ? "VIDEO" : "REELS", video_url: m.url } : { image_url: m.url };
    if (child) form.is_carousel_item = "true"; else form.caption = post.text;
    if (m.kind === "image" && m.alt) form.alt_text = m.alt;
    const r = ok(await http({ method: "POST", url: `${base}/${user}/media`, headers: bearer(tok), form }), "Media container");
    const id = String(r.json.id);
    if (m.kind === "video") await waitContainer(http, base, id, tok, "status_code");
    return id;
  };
  let container: string;
  if (post.media.length > 1) {
    const children: string[] = [];
    for (const m of post.media) children.push(await item(m, true));
    const r = ok(await http({ method: "POST", url: `${base}/${user}/media`, headers: bearer(tok), form: { media_type: "CAROUSEL", children: children.join(","), caption: post.text } }), "Carousel container");
    container = String(r.json.id);
    await waitContainer(http, base, container, tok, "status_code");
  } else container = await item(post.media[0], false);
  const pub = ok(await http({ method: "POST", url: `${base}/${user}/media_publish`, headers: bearer(tok), form: { creation_id: container } }), "Publish", true);
  const id = String(pub.json.id);
  if (post.firstComment?.trim()) await http({ method: "POST", url: `${base}/${id}/comments`, headers: bearer(tok), form: { message: post.firstComment } }).catch(() => undefined);
  const p = await http({ method: "GET", url: `${base}/${id}?fields=permalink`, headers: bearer(tok) }).catch(() => null);
  return { externalId: id, url: p?.json?.permalink, status: "published" };
}
const igShared = (base: string) => ({
  publish: (http: Http, acct: AccountCtx, post: PostPayload) => igPublish(http, base, acct, post),
  async status(http: Http, acct: AccountCtx, id: string) {
    const r = await http({ method: "GET", url: `${base}/${id}?fields=id,permalink`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404 || r.status === 400) return { status: "deleted" as const };
    ok(r, "Status");
    return { status: "published" as const, url: r.json.permalink };
  },
  async metrics(http: Http, acct: AccountCtx, id: string) {
    const r = ok(await http({ method: "GET", url: `${base}/${id}/insights?metric=views,reach,likes,comments,shares,saved`, headers: bearer(acct.creds.accessToken) }), "Insights");
    return Object.fromEntries((r.json?.data ?? []).map((d: any) => [d.name, Number(d.values?.[0]?.value ?? d.total_value?.value ?? 0)]));
  },
  async find(http: Http, acct: AccountCtx, post: PostPayload, since: number) {
    const r = ok(await http({ method: "GET", url: `${base}/${acct.externalId}/media?fields=id,caption,timestamp,permalink&limit=25`, headers: bearer(acct.creds.accessToken) }), "Recent media");
    const hit = (r.json?.data ?? []).find((m: any) => Date.parse(m.timestamp) >= since - 60_000 && (m.caption ?? "").trim() === post.text.trim());
    return hit ? { externalId: String(hit.id), url: hit.permalink, status: "published" as const } : null;
  },
});
export const instagram: NetworkModule = {
  id: "instagram", label: "Instagram (Business, via Facebook)", auth: "oauth2",
  api: { base: FB, version: GRAPH_VERSION, docs: ["https://developers.facebook.com/docs/instagram-platform/content-publishing"] },
  caps: igCaps, appFields, connectFields: [],
  oauth: fbOauth(["instagram_basic", "instagram_content_publish", "instagram_manage_insights", "instagram_manage_comments", "pages_show_list", "pages_read_engagement"]),
  async identify(http, creds, app) {
    const user = await longLived(http, creds.accessToken, app);
    const r = ok(await http({ method: "GET", url: `${FB}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100`, headers: bearer(user) }), "Instagram accounts");
    return (r.json?.data ?? []).filter((p: any) => p.instagram_business_account).map((p: any): Identity => ({
      externalId: String(p.instagram_business_account.id), handle: "@" + String(p.instagram_business_account.username ?? p.name), displayName: String(p.name),
      creds: { accessToken: String(p.access_token) }, meta: { pageId: String(p.id) }, expiresAt: null,
    }));
  },
  ...igShared(FB),
};
export const instagramLogin: NetworkModule = {
  id: "instagram_login", label: "Instagram (Instagram Login)", auth: "oauth2",
  api: { base: IGL, version: GRAPH_VERSION, docs: ["https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login"] },
  caps: igCaps, appFields, connectFields: [],
  oauth: () => ({
    authorizeUrl: "https://www.instagram.com/oauth/authorize", tokenUrl: "https://api.instagram.com/oauth/access_token",
    scopes: ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_insights", "instagram_business_manage_comments"],
    pkce: false, scopeSep: ",", tokenAuth: "body",
  }),
  async identify(http, creds, app) {
    const ll = ok(await http({ method: "GET", url: `https://graph.instagram.com/access_token?${qs({ grant_type: "ig_exchange_token", client_secret: app.clientSecret, access_token: creds.accessToken })}` }), "Long-lived token");
    const tok = String(ll.json.access_token);
    const me = ok(await http({ method: "GET", url: `${IGL}/me?fields=user_id,username`, headers: bearer(tok) }), "Profile");
    return [{ externalId: String(me.json.user_id ?? me.json.id), handle: "@" + me.json.username, displayName: String(me.json.username), creds: { accessToken: tok }, expiresAt: Date.now() + Number(ll.json.expires_in ?? 5_184_000) * 1000 }];
  },
  async refresh(http, acct) {
    const r = ok(await http({ method: "GET", url: `https://graph.instagram.com/refresh_access_token?${qs({ grant_type: "ig_refresh_token", access_token: acct.creds.accessToken })}` }), "Refresh");
    return { creds: { accessToken: String(r.json.access_token) }, expiresAt: Date.now() + Number(r.json.expires_in ?? 5_184_000) * 1000 };
  },
  ...igShared(IGL),
};

// ── Threads ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const threads: NetworkModule = {
  id: "threads", label: "Threads", auth: "oauth2",
  api: { base: TH, version: THREADS_VERSION, docs: ["https://developers.facebook.com/docs/threads/posts", "https://developers.facebook.com/docs/threads/get-started/get-access-tokens-and-permissions"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: false, delete: true, metrics: true,
    maxChars: 500, counting: "chars", maxMedia: 20,
    imageSpec: { formats: ["jpg", "jpeg", "png"], maxBytes: 8 * 1_048_576 },
    videoSpec: { formats: ["mp4", "mov"], maxBytes: 1024 * 1_048_576, maxSeconds: 300 },
  },
  appFields, connectFields: [],
  oauth: () => ({
    authorizeUrl: "https://threads.net/oauth/authorize", tokenUrl: "https://graph.threads.net/oauth/access_token",
    scopes: ["threads_basic", "threads_content_publish", "threads_manage_insights", "threads_manage_replies", "threads_delete"],
    pkce: false, scopeSep: ",", tokenAuth: "body",
  }),
  async identify(http, creds, app) {
    const ll = ok(await http({ method: "GET", url: `https://graph.threads.net/access_token?${qs({ grant_type: "th_exchange_token", client_secret: app.clientSecret, access_token: creds.accessToken })}` }), "Long-lived token");
    const tok = String(ll.json.access_token);
    const me = ok(await http({ method: "GET", url: `${TH}/me?fields=id,username`, headers: bearer(tok) }), "Profile");
    return [{ externalId: String(me.json.id), handle: "@" + me.json.username, displayName: String(me.json.username), creds: { accessToken: tok }, expiresAt: Date.now() + Number(ll.json.expires_in ?? 5_184_000) * 1000 }];
  },
  async refresh(http, acct) {
    const r = ok(await http({ method: "GET", url: `https://graph.threads.net/refresh_access_token?${qs({ grant_type: "th_refresh_token", access_token: acct.creds.accessToken })}` }), "Refresh");
    return { creds: { accessToken: String(r.json.access_token) }, expiresAt: Date.now() + Number(r.json.expires_in ?? 5_184_000) * 1000 };
  },
  async publish(http, acct, post) {
    const tok = acct.creds.accessToken, user = acct.externalId;
    const container = async (form: Record<string, string>, video: boolean) => {
      const r = ok(await http({ method: "POST", url: `${TH}/${user}/threads`, headers: bearer(tok), form }), "Container");
      const id = String(r.json.id);
      if (video) await waitContainer(http, TH, id, tok, "status");
      return id;
    };
    const text = post.link && !post.text.includes(post.link) ? `${post.text}\n${post.link}` : post.text;
    const one = (m: PostPayload["media"][number], child: boolean) => container({
      media_type: m.kind === "video" ? "VIDEO" : "IMAGE", [m.kind === "video" ? "video_url" : "image_url"]: m.url,
      ...(child ? { is_carousel_item: "true" } : { text }), ...(m.alt ? { alt_text: m.alt } : {}),
    }, m.kind === "video");
    let id: string;
    if (!post.media.length) id = await container({ media_type: "TEXT", text }, false);
    else if (post.media.length === 1) id = await one(post.media[0], false);
    else {
      const kids: string[] = [];
      for (const m of post.media) kids.push(await one(m, true));
      id = await container({ media_type: "CAROUSEL", children: kids.join(","), text }, false);
    }
    const pub = ok(await http({ method: "POST", url: `${TH}/${user}/threads_publish`, headers: bearer(tok), form: { creation_id: id } }), "Publish", true);
    const postId = String(pub.json.id);
    if (post.firstComment?.trim()) {
      try {
        const reply = await container({ media_type: "TEXT", text: post.firstComment, reply_to_id: postId }, false);
        await http({ method: "POST", url: `${TH}/${user}/threads_publish`, headers: bearer(tok), form: { creation_id: reply } });
      } catch { /* the post itself is out; a failed reply is not a failed post */ }
    }
    const p = await http({ method: "GET", url: `${TH}/${postId}?fields=permalink`, headers: bearer(tok) }).catch(() => null);
    return { externalId: postId, url: p?.json?.permalink, status: "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${TH}/${id}?fields=id,permalink`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404 || r.status === 400) return { status: "deleted" };
    ok(r, "Status");
    return { status: "published", url: r.json.permalink };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${TH}/${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${TH}/${id}/insights?metric=views,likes,replies,reposts,quotes`, headers: bearer(acct.creds.accessToken) }), "Insights");
    return Object.fromEntries((r.json?.data ?? []).map((d: any) => [d.name, Number(d.values?.[0]?.value ?? d.total_value?.value ?? 0)]));
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${TH}/${acct.externalId}/threads?fields=id,text,timestamp,permalink&limit=25`, headers: bearer(acct.creds.accessToken) }), "Recent threads");
    const hit = (r.json?.data ?? []).find((m: any) => Date.parse(m.timestamp) >= since - 60_000 && (m.text ?? "").trim().startsWith(post.text.trim().slice(0, 200)));
    return hit ? { externalId: String(hit.id), url: hit.permalink, status: "published" } : null;
  },
};

export { AmbiguousError };
