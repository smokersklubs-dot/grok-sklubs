/**
 * Social Studio — Pinterest and Reddit, on their official APIs.
 *  - Pinterest API v5: https://developers.pinterest.com/docs/api/v5/pins-create  (OAuth: https://developers.pinterest.com/docs/getting-started/authentication-and-scopes/)
 *    An app on « Trial » access writes only to the sandbox (api-sandbox.pinterest.com): the owner chooses it in the app keys.
 *  - Reddit API: https://www.reddit.com/dev/api/#POST_api_submit  (OAuth: https://github.com/reddit-archive/reddit/wiki/OAuth2)
 *    Reddit requires a descriptive User-Agent naming the app and its author (Reddit's API rules).
 */
import { bearer, fetchBytes, ok, qs } from "./social-http.js";
import { ProviderError, type AccountCtx, type NetworkModule } from "./social-types.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const pinTiming = { pollMs: 3000, polls: 40 };
const keys = [
  { key: "clientId", secret: false, required: true, placeholder: "App ID" },
  { key: "clientSecret", secret: true, required: true, placeholder: "App secret" },
];
const basic = (a: Record<string, string>) => ({ authorization: `Basic ${Buffer.from(`${a.clientId}:${a.clientSecret}`).toString("base64")}` });

// ── Pinterest ────────────────────────────────────────────────────────────────────────────────────────────────────
const pinBase = (a: { app: Record<string, string> }) => a.app.sandbox === "yes" ? "https://api-sandbox.pinterest.com/v5" : "https://api.pinterest.com/v5";
export const pinterest: NetworkModule = {
  id: "pinterest", label: "Pinterest", auth: "oauth2",
  api: { base: "https://api.pinterest.com/v5", version: "v5", docs: ["https://developers.pinterest.com/docs/api/v5/pins-create", "https://developers.pinterest.com/docs/api/v5/media-create"] },
  caps: {
    text: false, image: true, video: true, carousel: true, link: true, firstComment: false, nativeSchedule: false, delete: true, metrics: true,
    maxChars: 800, counting: "chars", maxMedia: 5, requiresMedia: "any", title: { required: false, max: 100 },
    imageSpec: { formats: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "tiff"], maxBytes: 20 * 1_048_576 },
    videoSpec: { formats: ["mp4", "mov", "m4v"], maxBytes: 2048 * 1_048_576, minSeconds: 4, maxSeconds: 900 },
    options: [{ key: "board_id", required: true, kind: "text" }],
  },
  appFields: [...keys, { key: "sandbox", secret: false, required: false, placeholder: "yes / no" }],
  connectFields: [],
  oauth: () => ({
    authorizeUrl: "https://www.pinterest.com/oauth/", tokenUrl: "https://api.pinterest.com/v5/oauth/token",
    scopes: ["user_accounts:read", "boards:read", "pins:read", "pins:write"], pkce: false, scopeSep: ",", tokenAuth: "basic",
  }),
  async identify(http, creds, app) {
    const base = app.sandbox === "yes" ? "https://api-sandbox.pinterest.com/v5" : "https://api.pinterest.com/v5";
    const me = ok(await http({ method: "GET", url: `${base}/user_account`, headers: bearer(creds.accessToken) }), "Profile");
    const boards = await http({ method: "GET", url: `${base}/boards?page_size=100`, headers: bearer(creds.accessToken) }).catch(() => null);
    const list = (boards?.json?.items ?? []).map((b: any) => `${b.id}:${b.name}`).join("|").slice(0, 4000);
    return [{ externalId: String(me.json.username), handle: "@" + me.json.username, displayName: String(me.json.business_name || me.json.username), creds: { accessToken: creds.accessToken, refreshToken: creds.refreshToken ?? "" }, meta: { boards: list }, expiresAt: creds.expiresIn ? Date.now() + Number(creds.expiresIn) * 1000 : null }];
  },
  async refresh(http, acct) {
    const r = ok(await http({ method: "POST", url: "https://api.pinterest.com/v5/oauth/token", headers: basic(acct.app), form: { grant_type: "refresh_token", refresh_token: acct.creds.refreshToken } }), "Refresh");
    return { creds: { accessToken: r.json.access_token, refreshToken: r.json.refresh_token ?? acct.creds.refreshToken }, expiresAt: Date.now() + Number(r.json.expires_in) * 1000 };
  },
  async publish(http, acct, post) {
    const base = pinBase(acct), tok = acct.creds.accessToken;
    const video = post.media.find((m) => m.kind === "video");
    let media_source: Record<string, unknown>;
    if (video) {
      const reg = ok(await http({ method: "POST", url: `${base}/media`, headers: bearer(tok), json: { media_type: "video" } }), "Media register");
      const file = await fetchBytes(video.url, 2048 * 1_048_576);
      const params = Object.entries(reg.json.upload_parameters ?? {}).map(([name, value]) => ({ name, value: String(value) }));
      const up = await http({ method: "POST", url: reg.json.upload_url, multipart: [...params, { name: "file", value: file.bytes, filename: video.name ?? "video.mp4", type: video.mime }] });
      if (up.status >= 300) throw new ProviderError(`Video upload: HTTP ${up.status}`, up.status, up.status >= 500, "media");
      for (let i = 0; i < pinTiming.polls; i++) {
        const s = ok(await http({ method: "GET", url: `${base}/media/${reg.json.media_id}`, headers: bearer(tok) }), "Media status");
        if (s.json.status === "succeeded") break;
        if (s.json.status === "failed") throw new ProviderError("Pinterest could not process the video.", 422, false, "media");
        await sleep(pinTiming.pollMs);
      }
      media_source = { source_type: "video_id", media_id: String(reg.json.media_id), cover_image_key_frame_time: 0 };
    } else if (post.media.length > 1) {
      media_source = { source_type: "multiple_image_urls", items: post.media.map((m) => ({ url: m.url, ...(m.alt ? { description: m.alt } : {}) })) };
    } else media_source = { source_type: "image_url", url: post.media[0].url };
    const r = ok(await http({ method: "POST", url: `${base}/pins`, headers: bearer(tok), json: {
      board_id: post.options?.board_id, title: post.title ?? "", description: post.text, ...(post.link ? { link: post.link } : {}),
      ...(post.media[0]?.alt ? { alt_text: post.media[0].alt.slice(0, 500) } : {}), media_source,
    } }), "Pin", true);
    return { externalId: String(r.json.id), url: `https://www.pinterest.com/pin/${r.json.id}/`, status: "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${pinBase(acct)}/pins/${id}`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404) return { status: "deleted" };
    ok(r, "Status");
    return { status: "published", url: `https://www.pinterest.com/pin/${id}/` };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${pinBase(acct)}/pins/${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async metrics(http, acct, id) {
    const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
    const r = ok(await http({ method: "GET", url: `${pinBase(acct)}/pins/${id}/analytics?${qs({ start_date: day(30), end_date: day(0), metric_types: "IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK" })}`, headers: bearer(acct.creds.accessToken) }), "Analytics");
    const all = r.json.all?.lifetime_metrics ?? r.json.all?.summary_metrics ?? {};
    return { impressions: all.IMPRESSION ?? 0, saves: all.SAVE ?? 0, clicks: all.PIN_CLICK ?? 0, outbound: all.OUTBOUND_CLICK ?? 0 };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${pinBase(acct)}/pins?page_size=25`, headers: bearer(acct.creds.accessToken) }), "Recent pins");
    const hit = (r.json.items ?? []).find((p: any) => p.description === post.text && Date.parse(p.created_at) >= since - 60_000);
    return hit ? { externalId: String(hit.id), url: `https://www.pinterest.com/pin/${hit.id}/`, status: "published" } : null;
  },
};

// ── Reddit ───────────────────────────────────────────────────────────────────────────────────────────────────────
const RD = "https://oauth.reddit.com";
const ua = (a: { app: Record<string, string> }) => `server:sklubot-social:1.0 (by /u/${a.app.redditUser || "sklubot"})`;
const rdHeaders = (a: AccountCtx) => ({ ...bearer(a.creds.accessToken), "user-agent": ua(a) });
export const reddit: NetworkModule = {
  id: "reddit", label: "Reddit", auth: "oauth2",
  api: { base: RD, version: "v1 (OAuth2)", docs: ["https://www.reddit.com/dev/api/#POST_api_submit", "https://github.com/reddit-archive/reddit/wiki/OAuth2"] },
  caps: {
    text: true, image: false, video: false, carousel: false, link: true, firstComment: true, nativeSchedule: false, delete: true, metrics: true,
    maxChars: 40000, counting: "chars", maxMedia: 0, title: { required: true, max: 300 },
    options: [{ key: "subreddit", required: true, kind: "text" }],
  },
  appFields: [...keys.map((k) => ({ ...k, placeholder: k.key === "clientId" ? "client id" : "secret" })), { key: "redditUser", secret: false, required: true, placeholder: "ton_pseudo_reddit" }],
  connectFields: [],
  oauth: () => ({
    authorizeUrl: "https://www.reddit.com/api/v1/authorize", tokenUrl: "https://www.reddit.com/api/v1/access_token",
    scopes: ["identity", "submit", "read", "edit", "history"], pkce: false, scopeSep: " ", tokenAuth: "basic", extraAuthParams: { duration: "permanent" },
    revokeUrl: "https://www.reddit.com/api/v1/revoke_token",
  }),
  async identify(http, creds, app) {
    const me = ok(await http({ method: "GET", url: `${RD}/api/v1/me`, headers: { ...bearer(creds.accessToken), "user-agent": ua({ app }) } }), "Profile");
    return [{ externalId: String(me.json.name), handle: "u/" + me.json.name, displayName: String(me.json.name), creds: { accessToken: creds.accessToken, refreshToken: creds.refreshToken ?? "" }, expiresAt: Date.now() + Number(creds.expiresIn ?? 3600) * 1000 }];
  },
  async refresh(http, acct) {
    const r = ok(await http({ method: "POST", url: "https://www.reddit.com/api/v1/access_token", headers: { ...basic(acct.app), "user-agent": ua(acct) }, form: { grant_type: "refresh_token", refresh_token: acct.creds.refreshToken } }), "Refresh");
    return { creds: { accessToken: r.json.access_token, refreshToken: acct.creds.refreshToken }, expiresAt: Date.now() + Number(r.json.expires_in ?? 3600) * 1000 };
  },
  async revoke(http, acct) { await http({ method: "POST", url: "https://www.reddit.com/api/v1/revoke_token", headers: { ...basic(acct.app), "user-agent": ua(acct) }, form: { token: acct.creds.refreshToken || acct.creds.accessToken, token_type_hint: acct.creds.refreshToken ? "refresh_token" : "access_token" } }); },
  async publish(http, acct, post) {
    const sr = String(post.options?.subreddit ?? "").replace(/^\/?r\//, "");
    const form: Record<string, string> = { api_type: "json", sr, title: post.title ?? "", resubmit: "true", sendreplies: "true" };
    if (post.link && !post.text.trim()) Object.assign(form, { kind: "link", url: post.link });
    else Object.assign(form, { kind: "self", text: post.link && !post.text.includes(post.link) ? `${post.text}\n\n${post.link}` : post.text });
    const r = ok(await http({ method: "POST", url: `${RD}/api/submit`, headers: rdHeaders(acct), form }), "Submit", true);
    const errs = r.json?.json?.errors ?? [];
    if (errs.length) throw new ProviderError(`Reddit: ${errs.map((e: string[]) => e.join(" ")).join("; ")}`, 400, false);
    const d = r.json.json.data;
    if (post.firstComment?.trim()) await http({ method: "POST", url: `${RD}/api/comment`, headers: rdHeaders(acct), form: { api_type: "json", thing_id: d.name, text: post.firstComment } }).catch(() => undefined);
    return { externalId: String(d.name), url: d.url, status: "published" };
  },
  async status(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${RD}/api/info?id=${id}`, headers: rdHeaders(acct) }), "Status");
    const p = r.json.data?.children?.[0]?.data;
    if (!p || p.removed_by_category || p.author === "[deleted]") return { status: "deleted" };
    return { status: "published", url: `https://www.reddit.com${p.permalink}` };
  },
  async remove(http, acct, id) { ok(await http({ method: "POST", url: `${RD}/api/del`, headers: rdHeaders(acct), form: { id } }), "Delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${RD}/api/info?id=${id}`, headers: rdHeaders(acct) }), "Metrics");
    const p = r.json.data?.children?.[0]?.data ?? {};
    return { score: p.score ?? 0, comments: p.num_comments ?? 0, upvoteRatio: p.upvote_ratio ?? 0 };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${RD}/user/${acct.externalId}/submitted?limit=10`, headers: rdHeaders(acct) }), "Recent posts");
    const hit = (r.json.data?.children ?? []).map((c: any) => c.data).find((p: any) => p.title === post.title && p.created_utc * 1000 >= since - 60_000);
    return hit ? { externalId: String(hit.name), url: `https://www.reddit.com${hit.permalink}`, status: "published" } : null;
  },
};
