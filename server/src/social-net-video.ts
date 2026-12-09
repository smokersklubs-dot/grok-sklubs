/**
 * Social Studio — TikTok, YouTube and Google Business Profile, on their official APIs.
 *  - TikTok Content Posting API (Direct Post), v2: https://developers.tiktok.com/doc/content-posting-api-reference-direct-post
 *    Until the app passes TikTok's audit, every post is forced to SELF_ONLY (private) by TikTok itself.
 *  - YouTube Data API v3, resumable upload: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 *    A Short is an ordinary upload, vertical, 3 minutes at most.
 *  - Google Business Profile, localPosts (v4): https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts
 * Google sign-in uses PKCE (S256) with the client secret (a confidential web client).
 */
import { bearer, fetchBytes, ok, qs } from "./social-http.js";
import { ProviderError, type Http, type Identity, type NetworkModule } from "./social-types.js";

const TT = "https://open.tiktokapis.com/v2";

const keys = (id = "Client ID", secret = "Client Secret") => [
  { key: "clientId", secret: false, required: true, placeholder: id },
  { key: "clientSecret", secret: true, required: true, placeholder: secret },
];
export const TIKTOK_PRIVACY = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"];

export const tiktok: NetworkModule = {
  id: "tiktok", label: "TikTok", auth: "oauth2",
  api: { base: TT, version: "v2", docs: ["https://developers.tiktok.com/doc/content-posting-api-reference-direct-post", "https://developers.tiktok.com/doc/oauth-user-access-token-management"] },
  caps: {
    text: false, image: true, video: true, carousel: true, link: false, firstComment: false, nativeSchedule: false, delete: false, metrics: true,
    maxChars: 2200, counting: "utf16", maxMedia: 35, requiresMedia: "any",
    imageSpec: { formats: ["jpg", "jpeg", "webp"], maxBytes: 20 * 1_048_576 },
    videoSpec: { formats: ["mp4", "mov", "webm"], maxBytes: 4096 * 1_048_576, minSeconds: 3, maxSeconds: 600 },
    options: [{ key: "privacy_level", required: true, kind: "select", choices: TIKTOK_PRIVACY }],
  },
  appFields: keys("Client key", "Client secret"), connectFields: [],
  oauth: () => ({
    authorizeUrl: "https://www.tiktok.com/v2/auth/authorize/", tokenUrl: `${TT}/oauth/token/`,
    scopes: ["user.info.basic", "video.publish", "video.list"], pkce: false, scopeSep: ",", tokenAuth: "body", clientIdParam: "client_key",
    revokeUrl: `${TT}/oauth/revoke/`,
  }),
  async identify(http, creds) {
    const me = ok(await http({ method: "GET", url: `${TT}/user/info/?fields=open_id,display_name,username`, headers: bearer(creds.accessToken) }), "Profile");
    const u = me.json.data?.user ?? {};
    return [{ externalId: String(u.open_id), handle: "@" + (u.username ?? u.display_name), displayName: String(u.display_name ?? ""), creds: { accessToken: creds.accessToken, refreshToken: creds.refreshToken ?? "" }, expiresAt: creds.expiresIn ? Date.now() + Number(creds.expiresIn) * 1000 : null }];
  },
  async refresh(http, acct) {
    const r = ok(await http({ method: "POST", url: `${TT}/oauth/token/`, form: { client_key: acct.app.clientId, client_secret: acct.app.clientSecret, grant_type: "refresh_token", refresh_token: acct.creds.refreshToken } }), "Refresh");
    return { creds: { accessToken: r.json.access_token, refreshToken: r.json.refresh_token ?? acct.creds.refreshToken }, expiresAt: Date.now() + Number(r.json.expires_in) * 1000 };
  },
  async revoke(http, acct) { await http({ method: "POST", url: `${TT}/oauth/revoke/`, form: { client_key: acct.app.clientId, client_secret: acct.app.clientSecret, token: acct.creds.accessToken } }); },
  async publish(http, acct, post) {
    const tok = acct.creds.accessToken;
    // TikTok requires the privacy level to be one the creator offers right now (creator_info).
    const info = ok(await http({ method: "POST", url: `${TT}/post/publish/creator_info/query/`, headers: bearer(tok), json: {} }), "Creator info");
    const offered: string[] = info.json.data?.privacy_level_options ?? [];
    const privacy = post.options?.privacy_level ?? "SELF_ONLY";
    if (offered.length && !offered.includes(privacy)) throw new ProviderError(`TikTok offers only ${offered.join(", ")} for this account.`, 400, false, "option");
    const video = post.media.find((m) => m.kind === "video");
    let publishId: string;
    if (video) {
      const file = await fetchBytes(video.url, 4096 * 1_048_576);
      const size = file.bytes.length, CHUNK = size <= 64 * 1_048_576 ? size : 10 * 1_048_576;
      const count = Math.floor(size / CHUNK) || 1;
      const init = ok(await http({ method: "POST", url: `${TT}/post/publish/video/init/`, headers: bearer(tok), json: {
        post_info: { title: post.text, privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false },
        source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: CHUNK, total_chunk_count: count },
      } }), "Video init", true);
      publishId = String(init.json.data.publish_id);
      for (let i = 0; i < count; i++) {
        const start = i * CHUNK, end = i === count - 1 ? size - 1 : start + CHUNK - 1;
        ok(await http({ method: "PUT", url: init.json.data.upload_url, headers: { "content-type": video.mime || "video/mp4", "content-range": `bytes ${start}-${end}/${size}` }, body: file.bytes.subarray(start, end + 1) }), "Video chunk");
      }
    } else {
      const init = ok(await http({ method: "POST", url: `${TT}/post/publish/content/init/`, headers: bearer(tok), json: {
        post_info: { title: post.title ?? "", description: post.text, privacy_level: privacy, disable_comment: false },
        source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: post.media.map((m) => m.url) },
        post_mode: "DIRECT_POST", media_type: "PHOTO",
      } }), "Photo init", true);
      publishId = String(init.json.data.publish_id);
    }
    return { externalId: publishId, status: "processing" };
  },
  async status(http, acct, id) {
    const r = ok(await http({ method: "POST", url: `${TT}/post/publish/status/fetch/`, headers: bearer(acct.creds.accessToken), json: { publish_id: id } }), "Status");
    const s = String(r.json.data?.status ?? "");
    const postId = r.json.data?.publicaly_available_post_id?.[0];
    if (s === "PUBLISH_COMPLETE") return { status: "published", url: postId ? `https://www.tiktok.com/@/video/${postId}` : undefined, detail: postId ? String(postId) : undefined };
    if (s === "FAILED") return { status: "failed", detail: String(r.json.data?.fail_reason ?? "") };
    return { status: "processing" };
  },
  async metrics(http, acct, id): Promise<Record<string, number>> {
    const st = await tiktok.status!(http, acct, id);
    if (!st.detail) return {};
    const r = ok(await http({ method: "POST", url: `${TT}/video/query/?fields=id,like_count,comment_count,share_count,view_count`, headers: bearer(acct.creds.accessToken), json: { filters: { video_ids: [st.detail] } } }), "Video query");
    const v = r.json.data?.videos?.[0] ?? {};
    return { views: v.view_count ?? 0, likes: v.like_count ?? 0, comments: v.comment_count ?? 0, shares: v.share_count ?? 0 };
  },
};

// ── Google (YouTube, Business Profile) ───────────────────────────────────────────────────────────────────────────
const googleOauth = (scopes: string[]) => () => ({
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: "https://oauth2.googleapis.com/token",
  scopes, pkce: true, scopeSep: " ", tokenAuth: "body" as const, extraAuthParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  revokeUrl: "https://oauth2.googleapis.com/revoke",
});
async function googleRefresh(http: Http, acct: { creds: Record<string, string>; app: Record<string, string> }) {
  if (!acct.creds.refreshToken) throw new ProviderError("No refresh token: connect again.", 401, false, "auth");
  const r = ok(await http({ method: "POST", url: "https://oauth2.googleapis.com/token", form: { grant_type: "refresh_token", refresh_token: acct.creds.refreshToken, client_id: acct.app.clientId, client_secret: acct.app.clientSecret } }), "Refresh");
  return { creds: { accessToken: String(r.json.access_token), refreshToken: acct.creds.refreshToken }, expiresAt: Date.now() + Number(r.json.expires_in ?? 3600) * 1000 };
}
const googleRevoke = async (http: Http, acct: { creds: Record<string, string> }) => { await http({ method: "POST", url: "https://oauth2.googleapis.com/revoke", form: { token: acct.creds.refreshToken || acct.creds.accessToken } }); };
const googleCreds = (c: Record<string, string>) => ({ creds: { accessToken: c.accessToken, refreshToken: c.refreshToken ?? "" }, expiresAt: c.expiresIn ? Date.now() + Number(c.expiresIn) * 1000 : null });

const YT = "https://www.googleapis.com/youtube/v3";
export const youtube: NetworkModule = {
  id: "youtube", label: "YouTube (vidéos et Shorts)", auth: "oauth2",
  api: { base: YT, version: "v3", docs: ["https://developers.google.com/youtube/v3/docs/videos/insert", "https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol"] },
  caps: {
    text: false, image: false, video: true, carousel: false, link: true, firstComment: false, nativeSchedule: true, delete: true, metrics: true,
    maxChars: 5000, counting: "chars", maxMedia: 1, requiresMedia: "video", title: { required: true, max: 100 },
    videoSpec: { formats: ["mp4", "mov", "webm", "avi"], maxBytes: 256 * 1024 * 1_048_576 },
    options: [{ key: "privacyStatus", required: false, kind: "select", choices: ["public", "unlisted", "private"] }],
  },
  appFields: keys(), connectFields: [],
  oauth: googleOauth(["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"]),
  async identify(http, creds) {
    const r = ok(await http({ method: "GET", url: `${YT}/channels?part=snippet&mine=true`, headers: bearer(creds.accessToken) }), "Channel");
    return (r.json.items ?? []).map((c: any): Identity => ({ externalId: String(c.id), handle: String(c.snippet?.customUrl ?? c.snippet?.title), displayName: String(c.snippet?.title ?? ""), ...googleCreds(creds) }));
  },
  refresh: googleRefresh, revoke: googleRevoke,
  async publish(http, acct, post) {
    const tok = acct.creds.accessToken, v = post.media[0];
    const file = await fetchBytes(v.url, 256 * 1024 * 1_048_576);
    const privacy = post.options?.privacyStatus ?? "public";
    const description = post.link && !post.text.includes(post.link) ? `${post.text}\n\n${post.link}` : post.text;
    const meta = { snippet: { title: post.title ?? "", description, categoryId: "22" }, status: { privacyStatus: post.scheduledAt ? "private" : privacy, selfDeclaredMadeForKids: false, ...(post.scheduledAt ? { publishAt: post.scheduledAt } : {}) } };
    const start = ok(await http({ method: "POST", url: `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, headers: { ...bearer(tok), "x-upload-content-type": v.mime || "video/*", "x-upload-content-length": String(file.bytes.length) }, json: meta }), "Upload session");
    const where = start.headers.location;
    if (!where) throw new ProviderError("YouTube gave no upload address.", 502, true);
    const up = ok(await http({ method: "PUT", url: where, headers: { ...bearer(tok), "content-type": v.mime || "video/*" }, body: file.bytes, timeoutMs: 15 * 60_000 }), "Upload", true);
    const id = String(up.json.id);
    return { externalId: id, url: `https://www.youtube.com/watch?v=${id}`, status: post.scheduledAt ? "scheduled" : "processing" };
  },
  async status(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${YT}/videos?part=status,processingDetails&id=${id}`, headers: bearer(acct.creds.accessToken) }), "Status");
    const it = r.json.items?.[0];
    if (!it) return { status: "deleted" };
    const s = it.status?.uploadStatus;
    if (s === "rejected" || s === "failed") return { status: "failed", detail: it.status?.rejectionReason ?? it.status?.failureReason };
    if (it.status?.publishAt && it.status?.privacyStatus === "private") return { status: "scheduled", url: `https://www.youtube.com/watch?v=${id}` };
    return { status: s === "processed" ? "published" : "processing", url: `https://www.youtube.com/watch?v=${id}` };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${YT}/videos?id=${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${YT}/videos?part=statistics&id=${id}`, headers: bearer(acct.creds.accessToken) }), "Statistics");
    const s = r.json.items?.[0]?.statistics ?? {};
    return { views: Number(s.viewCount ?? 0), likes: Number(s.likeCount ?? 0), comments: Number(s.commentCount ?? 0) };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${YT}/search?${qs({ part: "snippet", forMine: "true", type: "video", order: "date", maxResults: 10 })}`, headers: bearer(acct.creds.accessToken) }), "Recent videos");
    const hit = (r.json.items ?? []).find((i: any) => i.snippet?.title === post.title && Date.parse(i.snippet?.publishedAt) >= since - 60_000);
    return hit ? { externalId: String(hit.id.videoId), url: `https://www.youtube.com/watch?v=${hit.id.videoId}`, status: "processing" } : null;
  },
};

const GBP = "https://mybusiness.googleapis.com/v4";
export const googleBusiness: NetworkModule = {
  id: "google_business", label: "Google Business Profile", auth: "oauth2",
  api: { base: GBP, version: "v4 (localPosts) + v1 (comptes, établissements)", docs: ["https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts/create", "https://developers.google.com/my-business/content/prereqs"] },
  caps: {
    text: true, image: true, video: false, carousel: false, link: true, firstComment: false, nativeSchedule: false, delete: true, metrics: false,
    maxChars: 1500, counting: "chars", maxMedia: 1,
    imageSpec: { formats: ["jpg", "jpeg", "png"], maxBytes: 5 * 1_048_576 },
  },
  appFields: keys(), connectFields: [],
  oauth: googleOauth(["https://www.googleapis.com/auth/business.manage"]),
  async identify(http, creds) {
    const accts = ok(await http({ method: "GET", url: "https://mybusinessaccountmanagement.googleapis.com/v1/accounts", headers: bearer(creds.accessToken) }), "Accounts");
    const out: Identity[] = [];
    for (const a of accts.json.accounts ?? []) {
      const locs = ok(await http({ method: "GET", url: `https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?readMask=name,title&pageSize=100`, headers: bearer(creds.accessToken) }), "Locations");
      for (const l of locs.json.locations ?? []) {
        const name = `${a.name}/${l.name}`;
        out.push({ externalId: name, handle: String(l.title), displayName: String(l.title), ...googleCreds(creds) });
      }
    }
    return out;
  },
  refresh: googleRefresh, revoke: googleRevoke,
  async publish(http, acct, post) {
    const body: Record<string, unknown> = { languageCode: post.options?.languageCode || "fr", summary: post.text, topicType: "STANDARD" };
    if (post.link) body.callToAction = { actionType: "LEARN_MORE", url: post.link };
    if (post.media[0]) body.media = [{ mediaFormat: "PHOTO", sourceUrl: post.media[0].url }];
    const r = ok(await http({ method: "POST", url: `${GBP}/${acct.externalId}/localPosts`, headers: bearer(acct.creds.accessToken), json: body }), "Local post", true);
    return { externalId: String(r.json.name), url: r.json.searchUrl, status: r.json.state === "LIVE" ? "published" : "processing" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${GBP}/${id}`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404) return { status: "deleted" };
    ok(r, "Status");
    return { status: r.json.state === "LIVE" ? "published" : r.json.state === "REJECTED" ? "failed" : "processing", url: r.json.searchUrl };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${GBP}/${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${GBP}/${acct.externalId}/localPosts?pageSize=10`, headers: bearer(acct.creds.accessToken) }), "Recent posts");
    const hit = (r.json.localPosts ?? []).find((p: any) => p.summary === post.text && Date.parse(p.createTime) >= since - 60_000);
    return hit ? { externalId: String(hit.name), url: hit.searchUrl, status: "published" } : null;
  },
};
