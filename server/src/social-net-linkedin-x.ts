/**
 * Social Studio — LinkedIn (member profile and company page) and X, on their official APIs.
 *  - LinkedIn Posts API, versioned (header Linkedin-Version 202611, X-Restli-Protocol-Version 2.0.0)
 *    https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
 *    Images / Videos / MultiImage APIs on the same version; « Sign In with LinkedIn using OpenID Connect » for the member.
 *  - X API v2: POST /2/tweets, media upload v2 (initialize / append / finalize), OAuth 2.0 with PKCE.
 *    https://docs.x.com/x-api/posts/creation-of-a-post  https://docs.x.com/x-api/media/quickstart/media-upload-chunked
 */
import { bearer, fetchBytes, ok, qs } from "./social-http.js";
import { ProviderError, type AccountCtx, type Capabilities, type Http, type Identity, type NetworkModule, type PostPayload } from "./social-types.js";

export const LINKEDIN_VERSION = "202611";
const LI = "https://api.linkedin.com/rest";
const liHeaders = (tok: string) => ({ ...bearer(tok), "linkedin-version": LINKEDIN_VERSION, "x-restli-protocol-version": "2.0.0" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const xTiming = { pollMs: 2000, polls: 60 };

/** « little » text format: these characters must be escaped or LinkedIn reads them as markup. */
export const littleEscape = (s: string) => s.replace(/[\\|{}@[\]()<>*_~]/g, (c) => "\\" + c);

const liCaps = (page: boolean): Capabilities => ({
  text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: false, delete: true, metrics: page,
  maxChars: 3000, counting: "chars", maxMedia: 20,
  imageSpec: { formats: ["jpg", "jpeg", "png", "gif"], maxBytes: 36_000_000 },
  videoSpec: { formats: ["mp4"], maxBytes: 500 * 1_048_576, minSeconds: 3, maxSeconds: 1800 },
});
const liApp = [
  { key: "clientId", secret: false, required: true, placeholder: "Client ID" },
  { key: "clientSecret", secret: true, required: true, placeholder: "Client Secret" },
];

async function liUpload(http: Http, tok: string, owner: string, m: PostPayload["media"][number]): Promise<string> {
  const max = m.kind === "video" ? 500 * 1_048_576 : 36_000_000;
  const file = await fetchBytes(m.url, max);
  if (m.kind === "image") {
    const init = ok(await http({ method: "POST", url: `${LI}/images?action=initializeUpload`, headers: liHeaders(tok), json: { initializeUploadRequest: { owner } } }), "Image upload");
    ok(await http({ method: "PUT", url: init.json.value.uploadUrl, headers: bearer(tok), body: file.bytes }), "Image bytes");
    return String(init.json.value.image);
  }
  const init = ok(await http({ method: "POST", url: `${LI}/videos?action=initializeUpload`, headers: liHeaders(tok), json: { initializeUploadRequest: { owner, fileSizeBytes: file.bytes.length, uploadCaptions: false, uploadThumbnail: false } } }), "Video upload");
  const v = init.json.value;
  const etags: string[] = [];
  for (const part of v.uploadInstructions ?? []) {
    const r = ok(await http({ method: "PUT", url: part.uploadUrl, body: file.bytes.subarray(part.firstByte, part.lastByte + 1) }), "Video part");
    etags.push(r.headers.etag ?? "");
  }
  ok(await http({ method: "POST", url: `${LI}/videos?action=finalizeUpload`, headers: liHeaders(tok), json: { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? "", uploadedPartIds: etags } } }), "Video finalize");
  return String(v.video);
}

function linkedinModule(page: boolean): NetworkModule {
  return {
    id: page ? "linkedin_page" : "linkedin", label: page ? "LinkedIn (page entreprise)" : "LinkedIn (profil)", auth: "oauth2",
    api: { base: LI, version: LINKEDIN_VERSION, docs: ["https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api", "https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2"] },
    caps: liCaps(page), appFields: liApp, connectFields: [],
    oauth: () => ({
      authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization", tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
      scopes: page ? ["w_organization_social", "r_organization_social", "rw_organization_admin"] : ["openid", "profile", "w_member_social"],
      pkce: false, scopeSep: " ", tokenAuth: "body",
    }),
    async identify(http, creds) {
      const tok = creds.accessToken;
      const keep = { accessToken: tok, ...(creds.refreshToken ? { refreshToken: creds.refreshToken } : {}) };
      const expiresAt = creds.expiresIn ? Date.now() + Number(creds.expiresIn) * 1000 : null;
      if (!page) {
        const me = ok(await http({ method: "GET", url: "https://api.linkedin.com/v2/userinfo", headers: bearer(tok) }), "Profile");
        return [{ externalId: `urn:li:person:${me.json.sub}`, handle: String(me.json.name ?? me.json.sub), displayName: String(me.json.name ?? ""), creds: keep, expiresAt }];
      }
      const acl = ok(await http({ method: "GET", url: `${LI}/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED`, headers: liHeaders(tok) }), "Pages");
      const out: Identity[] = [];
      for (const e of acl.json?.elements ?? []) {
        const urn = String(e.organization ?? e.organizationTarget ?? "");
        const id = urn.split(":").pop();
        const o = await http({ method: "GET", url: `${LI}/organizations/${id}`, headers: liHeaders(tok) }).catch(() => null);
        const name = String(o?.json?.localizedName ?? urn);
        out.push({ externalId: urn, handle: name, displayName: name, creds: keep, expiresAt });
      }
      return out;
    },
    async refresh(http, acct) {
      if (!acct.creds.refreshToken) throw new ProviderError("No refresh token: connect again.", 401, false, "auth");
      const r = ok(await http({ method: "POST", url: "https://www.linkedin.com/oauth/v2/accessToken", form: { grant_type: "refresh_token", refresh_token: acct.creds.refreshToken, client_id: acct.app.clientId, client_secret: acct.app.clientSecret } }), "Refresh");
      return { creds: { accessToken: r.json.access_token, refreshToken: r.json.refresh_token ?? acct.creds.refreshToken }, expiresAt: Date.now() + Number(r.json.expires_in) * 1000 };
    },
    async publish(http, acct, post) {
      const tok = acct.creds.accessToken, author = acct.externalId;
      const body: Record<string, unknown> = {
        author, commentary: littleEscape(post.text), visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
      };
      if (post.media.length > 1) {
        const images = [];
        for (const m of post.media) images.push({ id: await liUpload(http, tok, author, m), altText: m.alt ?? "" });
        body.content = { multiImage: { images } };
      } else if (post.media.length === 1) {
        const m = post.media[0];
        body.content = { media: { id: await liUpload(http, tok, author, m), ...(m.kind === "video" ? { title: post.title ?? "" } : { altText: m.alt ?? "" }) } };
      } else if (post.link) body.content = { article: { source: post.link, title: post.title || post.link } };
      const r = ok(await http({ method: "POST", url: `${LI}/posts`, headers: liHeaders(tok), json: body }), "Post", true);
      const urn = r.headers["x-restli-id"] ?? r.json?.id;
      if (!urn) throw new ProviderError("LinkedIn did not return the post id.", 502, false);
      if (post.firstComment?.trim()) {
        await http({ method: "POST", url: `${LI}/socialActions/${encodeURIComponent(urn)}/comments`, headers: liHeaders(tok), json: { actor: author, object: urn, message: { text: post.firstComment } } }).catch(() => undefined);
      }
      return { externalId: urn, url: `https://www.linkedin.com/feed/update/${urn}/`, status: "published" };
    },
    async status(http, acct, id) {
      const r = await http({ method: "GET", url: `${LI}/posts/${encodeURIComponent(id)}?viewContext=AUTHOR`, headers: liHeaders(acct.creds.accessToken) });
      if (r.status === 404) return { status: "deleted" };
      ok(r, "Status");
      const s = String(r.json.lifecycleState);
      return { status: s === "PUBLISHED" ? "published" : s === "PUBLISH_FAILED" ? "failed" : "processing", url: `https://www.linkedin.com/feed/update/${id}/` };
    },
    async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${LI}/posts/${encodeURIComponent(id)}`, headers: { ...liHeaders(acct.creds.accessToken), "x-restli-method": "DELETE" } }), "Delete"); },
    ...(page ? {
      async metrics(http: Http, acct: AccountCtx, id: string) {
        const r = ok(await http({ method: "GET", url: `${LI}/socialActions/${encodeURIComponent(id)}`, headers: liHeaders(acct.creds.accessToken) }), "Social actions");
        return { likes: Number(r.json.likesSummary?.totalLikes ?? 0), comments: Number(r.json.commentsSummary?.aggregatedTotalComments ?? 0) };
      },
      async find(http: Http, acct: AccountCtx, post: PostPayload, since: number) {
        const r = ok(await http({ method: "GET", url: `${LI}/posts?${qs({ author: acct.externalId, q: "author", count: 10, sortBy: "CREATED" })}`, headers: { ...liHeaders(acct.creds.accessToken), "x-restli-method": "FINDER" } }), "Recent posts");
        const want = littleEscape(post.text).trim();
        const hit = (r.json?.elements ?? []).find((p: any) => Number(p.createdAt) >= since - 60_000 && String(p.commentary ?? "").trim() === want);
        return hit ? { externalId: String(hit.id), url: `https://www.linkedin.com/feed/update/${hit.id}/`, status: "published" as const } : null;
      },
    } : {}),
  };
}
export const linkedin = linkedinModule(false);
export const linkedinPage = linkedinModule(true);

// ── X ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const XA = "https://api.x.com/2";
async function xUpload(http: Http, tok: string, m: PostPayload["media"][number]): Promise<string> {
  const file = await fetchBytes(m.url, m.kind === "video" ? 512 * 1_048_576 : 5 * 1_048_576);
  const init = ok(await http({ method: "POST", url: `${XA}/media/upload/initialize`, headers: bearer(tok), json: { media_type: m.mime, total_bytes: file.bytes.length, media_category: m.kind === "video" ? "tweet_video" : "tweet_image" } }), "Media initialize");
  const id = String(init.json.data?.id ?? init.json.id);
  const SEG = 4 * 1_048_576;
  for (let i = 0, seg = 0; i < file.bytes.length; i += SEG, seg++) {
    ok(await http({ method: "POST", url: `${XA}/media/upload/${id}/append`, headers: bearer(tok), multipart: [{ name: "segment_index", value: String(seg) }, { name: "media", value: file.bytes.subarray(i, i + SEG), filename: "chunk", type: "application/octet-stream" }] }), "Media append");
  }
  let fin = ok(await http({ method: "POST", url: `${XA}/media/upload/${id}/finalize`, headers: bearer(tok) }), "Media finalize").json;
  for (let n = 0; (fin?.data ?? fin)?.processing_info && n < xTiming.polls; n++) {
    const info = (fin.data ?? fin).processing_info;
    if (info.state === "succeeded") break;
    if (info.state === "failed") throw new ProviderError("X could not process the media.", 422, false, "media");
    await sleep(Math.max(xTiming.pollMs, Number(info.check_after_secs ?? 0) * 1000));
    fin = ok(await http({ method: "GET", url: `${XA}/media/upload?${qs({ command: "STATUS", media_id: id })}`, headers: bearer(tok) }), "Media status").json;
  }
  if (m.alt && m.kind === "image") await http({ method: "POST", url: `${XA}/media/metadata`, headers: bearer(tok), json: { id, metadata: { alt_text: { text: m.alt.slice(0, 1000) } } } }).catch(() => undefined);
  return id;
}
export const x: NetworkModule = {
  id: "x", label: "X", auth: "oauth2",
  api: { base: XA, version: "2", docs: ["https://docs.x.com/x-api/posts/creation-of-a-post", "https://docs.x.com/x-api/media/quickstart/media-upload-chunked", "https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: false, delete: true, metrics: true,
    maxChars: 280, counting: "x-weighted", maxMedia: 4,
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp"], maxBytes: 5 * 1_048_576 },
    videoSpec: { formats: ["mp4", "mov"], maxBytes: 512 * 1_048_576, maxSeconds: 140 },
  },
  appFields: liApp, connectFields: [],
  oauth: () => ({
    authorizeUrl: "https://x.com/i/oauth2/authorize", tokenUrl: "https://api.x.com/2/oauth2/token",
    scopes: ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"], pkce: true, scopeSep: " ", tokenAuth: "basic",
    revokeUrl: "https://api.x.com/2/oauth2/revoke",
  }),
  async identify(http, creds) {
    const me = ok(await http({ method: "GET", url: `${XA}/users/me`, headers: bearer(creds.accessToken) }), "Profile");
    return [{ externalId: String(me.json.data.id), handle: "@" + me.json.data.username, displayName: String(me.json.data.name), creds: { accessToken: creds.accessToken, refreshToken: creds.refreshToken ?? "" }, expiresAt: creds.expiresIn ? Date.now() + Number(creds.expiresIn) * 1000 : null }];
  },
  async refresh(http, acct) {
    const basic = Buffer.from(`${acct.app.clientId}:${acct.app.clientSecret}`).toString("base64");
    const r = ok(await http({ method: "POST", url: "https://api.x.com/2/oauth2/token", headers: { authorization: `Basic ${basic}` }, form: { grant_type: "refresh_token", refresh_token: acct.creds.refreshToken, client_id: acct.app.clientId } }), "Refresh");
    return { creds: { accessToken: r.json.access_token, refreshToken: r.json.refresh_token ?? acct.creds.refreshToken }, expiresAt: Date.now() + Number(r.json.expires_in ?? 7200) * 1000 };
  },
  async revoke(http, acct) {
    const basic = Buffer.from(`${acct.app.clientId}:${acct.app.clientSecret}`).toString("base64");
    await http({ method: "POST", url: "https://api.x.com/2/oauth2/revoke", headers: { authorization: `Basic ${basic}` }, form: { token: acct.creds.refreshToken || acct.creds.accessToken, client_id: acct.app.clientId } });
  },
  async publish(http, acct, post) {
    const tok = acct.creds.accessToken;
    const ids: string[] = [];
    for (const m of post.media) ids.push(await xUpload(http, tok, m));
    const text = post.link && !post.text.includes(post.link) ? `${post.text}\n${post.link}` : post.text;
    const r = ok(await http({ method: "POST", url: `${XA}/tweets`, headers: bearer(tok), json: { text, ...(ids.length ? { media: { media_ids: ids } } : {}) } }), "Post", true);
    const id = String(r.json.data.id);
    if (post.firstComment?.trim()) await http({ method: "POST", url: `${XA}/tweets`, headers: bearer(tok), json: { text: post.firstComment, reply: { in_reply_to_tweet_id: id } } }).catch(() => undefined);
    return { externalId: id, url: `https://x.com/i/web/status/${id}`, status: "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${XA}/tweets/${id}`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404 || (r.json?.errors && !r.json?.data)) return { status: "deleted" };
    ok(r, "Status");
    return { status: "published", url: `https://x.com/i/web/status/${id}` };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${XA}/tweets/${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${XA}/tweets/${id}?tweet.fields=public_metrics`, headers: bearer(acct.creds.accessToken) }), "Metrics");
    const m = r.json.data?.public_metrics ?? {};
    return { likes: m.like_count ?? 0, reposts: m.retweet_count ?? 0, replies: m.reply_count ?? 0, quotes: m.quote_count ?? 0, views: m.impression_count ?? 0 };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${XA}/users/${acct.externalId}/tweets?${qs({ max_results: 10, start_time: new Date(since - 60_000).toISOString(), "tweet.fields": "created_at" })}`, headers: bearer(acct.creds.accessToken) }), "Recent posts");
    const head = post.text.trim().slice(0, 100);
    const hit = (r.json?.data ?? []).find((t: any) => String(t.text ?? "").startsWith(head));
    return hit ? { externalId: String(hit.id), url: `https://x.com/i/web/status/${hit.id}`, status: "published" } : null;
  },
};
