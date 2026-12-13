/**
 * Social Studio — open networks: Bluesky (AT Protocol, app password) and Mastodon (any instance, access token).
 *  - Bluesky: https://docs.bsky.app/docs/advanced-guides/posts  (com.atproto.repo.createRecord, uploadBlob, facets)
 *  - Mastodon: https://docs.joinmastodon.org/methods/statuses/#create  (Idempotency-Key honoured by the server: a retry
 *    with the same key returns the same status, never a second one) and /api/v2/media.
 * Nostr lives in social-net-nostr.ts.
 */
import { bearer, fetchBytes, ok, qs } from "./social-http.js";
import { ProviderError, type AccountCtx, type Http, type NetworkModule, type PostPayload } from "./social-types.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const fediTiming = { pollMs: 2000, polls: 60 };

// ── Bluesky ──────────────────────────────────────────────────────────────────────────────────────────────────────
const pds = (acct: { creds: Record<string, string> }) => (acct.creds.service || "https://bsky.social").replace(/\/$/, "");
async function session(http: Http, service: string, identifier: string, password: string) {
  const r = ok(await http({ method: "POST", url: `${service}/xrpc/com.atproto.server.createSession`, json: { identifier, password } }), "Bluesky sign-in");
  return { did: String(r.json.did), handle: String(r.json.handle), jwt: String(r.json.accessJwt) };
}
/** Link facets: byte offsets in UTF-8, as the AT Protocol counts them. */
export function linkFacets(text: string) {
  const facets: unknown[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g)) {
    const byteStart = Buffer.byteLength(text.slice(0, m.index!), "utf8");
    facets.push({ index: { byteStart, byteEnd: byteStart + Buffer.byteLength(m[0], "utf8") }, features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }] });
  }
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]{1,64})/gu)) {
    const at = m.index! + m[1].length;
    const byteStart = Buffer.byteLength(text.slice(0, at), "utf8");
    facets.push({ index: { byteStart, byteEnd: byteStart + Buffer.byteLength("#" + m[2], "utf8") }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[2] }] });
  }
  return facets;
}
const rkeyOf = (uri: string) => uri.split("/").pop()!;
const bskyUrl = (handle: string, uri: string) => `https://bsky.app/profile/${handle.replace(/^@/, "")}/post/${rkeyOf(uri)}`;

export const bluesky: NetworkModule = {
  id: "bluesky", label: "Bluesky", auth: "app_password",
  api: { base: "https://bsky.social/xrpc", version: "AT Protocol (lexicons app.bsky.*)", docs: ["https://docs.bsky.app/docs/advanced-guides/posts", "https://docs.bsky.app/docs/api/com-atproto-repo-create-record"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: false, delete: true, metrics: true,
    maxChars: 300, counting: "graphemes", maxMedia: 4,
    imageSpec: { formats: ["jpg", "jpeg", "png", "webp", "gif"], maxBytes: 1_000_000 },
    videoSpec: { formats: ["mp4"], maxBytes: 100 * 1_048_576, maxSeconds: 180 },
  },
  appFields: [],
  connectFields: [
    { key: "identifier", secret: false, required: true, placeholder: "nom.bsky.social" },
    { key: "password", secret: true, required: true, kind: "password", placeholder: "xxxx-xxxx-xxxx-xxxx" },
    { key: "service", secret: false, required: false, kind: "url", placeholder: "https://bsky.social" },
  ],
  async identify(http, creds) {
    const service = (creds.service || "https://bsky.social").replace(/\/$/, "");
    const s = await session(http, service, creds.identifier, creds.password);
    return [{ externalId: s.did, handle: "@" + s.handle, displayName: s.handle, creds: { identifier: creds.identifier, password: creds.password, service }, scopes: ["app password"], expiresAt: null }];
  },
  async publish(http, acct, post) {
    const service = pds(acct);
    const s = await session(http, service, acct.creds.identifier, acct.creds.password);
    const auth = bearer(s.jwt);
    let embed: Record<string, unknown> | undefined;
    const blobs = [];
    for (const m of post.media) {
      const file = await fetchBytes(m.url, m.kind === "video" ? 100 * 1_048_576 : 1_000_000);
      const r = ok(await http({ method: "POST", url: `${service}/xrpc/com.atproto.repo.uploadBlob`, headers: { ...auth, "content-type": m.mime || file.type }, body: file.bytes }), "Upload");
      blobs.push({ blob: r.json.blob, m });
    }
    const video = blobs.find((b) => b.m.kind === "video");
    if (video) embed = { $type: "app.bsky.embed.video", video: video.blob, ...(video.m.alt ? { alt: video.m.alt } : {}) };
    else if (blobs.length) embed = { $type: "app.bsky.embed.images", images: blobs.map((b) => ({ image: b.blob, alt: b.m.alt ?? "" })) };
    else if (post.link) embed = { $type: "app.bsky.embed.external", external: { uri: post.link, title: post.title ?? post.link, description: "" } };
    const record = (text: string, extra: Record<string, unknown> = {}) => ({ $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString(), facets: linkFacets(text), ...extra });
    const r = ok(await http({ method: "POST", url: `${service}/xrpc/com.atproto.repo.createRecord`, headers: auth, json: { repo: s.did, collection: "app.bsky.feed.post", record: record(post.text, embed ? { embed } : {}) } }), "Post", true);
    const uri = String(r.json.uri), cid = String(r.json.cid);
    if (post.firstComment?.trim()) {
      const ref = { uri, cid };
      await http({ method: "POST", url: `${service}/xrpc/com.atproto.repo.createRecord`, headers: auth, json: { repo: s.did, collection: "app.bsky.feed.post", record: record(post.firstComment, { reply: { root: ref, parent: ref } }) } }).catch(() => undefined);
    }
    return { externalId: uri, url: bskyUrl(s.handle, uri), status: "published" };
  },
  async status(http, acct, uri) {
    const r = await http({ method: "GET", url: `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${qs({ uris: uri })}` });
    ok(r, "Status");
    return r.json.posts?.length ? { status: "published", url: bskyUrl(acct.handle, uri) } : { status: "deleted" };
  },
  async remove(http, acct, uri) {
    const s = await session(http, pds(acct), acct.creds.identifier, acct.creds.password);
    ok(await http({ method: "POST", url: `${pds(acct)}/xrpc/com.atproto.repo.deleteRecord`, headers: bearer(s.jwt), json: { repo: s.did, collection: "app.bsky.feed.post", rkey: rkeyOf(uri) } }), "Delete");
  },
  async metrics(http, _acct, uri) {
    const r = ok(await http({ method: "GET", url: `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${qs({ uris: uri })}` }), "Metrics");
    const p = r.json.posts?.[0] ?? {};
    return { likes: p.likeCount ?? 0, reposts: p.repostCount ?? 0, replies: p.replyCount ?? 0, quotes: p.quoteCount ?? 0 };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?${qs({ actor: acct.externalId, limit: 15, filter: "posts_no_replies" })}` }), "Recent posts");
    const hit = (r.json.feed ?? []).map((f: any) => f.post).find((p: any) => p?.record?.text === post.text && Date.parse(p.record.createdAt) >= since - 60_000);
    return hit ? { externalId: String(hit.uri), url: bskyUrl(acct.handle, hit.uri), status: "published" } : null;
  },
};

// ── Mastodon ─────────────────────────────────────────────────────────────────────────────────────────────────────
const instance = (a: { creds: Record<string, string> }) => {
  const u = new URL(/^https?:\/\//.test(a.creds.instance) ? a.creds.instance : `https://${a.creds.instance}`);
  if (u.protocol !== "https:") throw new ProviderError("The instance must use https.", 400, false, "config");
  return u.origin;
};
async function mastoMedia(http: Http, acct: AccountCtx, m: PostPayload["media"][number]): Promise<string> {
  const base = instance(acct), tok = acct.creds.accessToken;
  const file = await fetchBytes(m.url, m.kind === "video" ? 99 * 1_048_576 : 16 * 1_048_576);
  const r = ok(await http({ method: "POST", url: `${base}/api/v2/media`, headers: bearer(tok), multipart: [{ name: "file", value: file.bytes, filename: m.name ?? (m.kind === "video" ? "video.mp4" : "image.jpg"), type: m.mime || file.type }, ...(m.alt ? [{ name: "description", value: m.alt }] : [])] }), "Media");
  const id = String(r.json.id);
  // 202: still processing (video); the status may only be posted once the media has a URL.
  for (let i = 0; r.status === 202 && i < fediTiming.polls; i++) {
    await sleep(fediTiming.pollMs);
    const s = await http({ method: "GET", url: `${base}/api/v1/media/${id}`, headers: bearer(tok) });
    if (s.status === 200 && s.json?.url) break;
  }
  return id;
}
export const mastodon: NetworkModule = {
  id: "mastodon", label: "Mastodon", auth: "token", idempotentRetry: true,
  api: { base: "https://<instance>/api", version: "v1 statuses, v2 media", docs: ["https://docs.joinmastodon.org/methods/statuses/#create", "https://docs.joinmastodon.org/methods/media/#v2"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: true, delete: true, metrics: true,
    maxChars: 500, counting: "chars", maxMedia: 4,
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp", "avif"], maxBytes: 16 * 1_048_576 },
    videoSpec: { formats: ["mp4", "webm", "mov"], maxBytes: 99 * 1_048_576 },
    options: [{ key: "visibility", required: false, kind: "select", choices: ["public", "unlisted", "private"] }],
  },
  appFields: [],
  connectFields: [
    { key: "instance", secret: false, required: true, kind: "url", placeholder: "https://mastodon.social" },
    { key: "accessToken", secret: true, required: true, kind: "password", placeholder: "Jeton d’accès (read write:statuses write:media)" },
  ],
  async identify(http, creds) {
    const base = instance({ creds });
    const me = ok(await http({ method: "GET", url: `${base}/api/v1/accounts/verify_credentials`, headers: bearer(creds.accessToken) }), "Profile");
    const inst = await http({ method: "GET", url: `${base}/api/v2/instance` }).catch(() => null);
    const max = inst?.json?.configuration?.statuses?.max_characters;
    return [{ externalId: String(me.json.id), handle: `@${me.json.acct}@${new URL(base).host}`, displayName: String(me.json.display_name || me.json.username), creds: { instance: base, accessToken: creds.accessToken }, meta: (max ? { maxChars: String(max) } : {}) as Record<string, string>, scopes: ["read", "write:statuses", "write:media"], expiresAt: null }];
  },
  async publish(http, acct, post, idemKey) {
    const base = instance(acct), tok = acct.creds.accessToken;
    const ids: string[] = [];
    for (const m of post.media) ids.push(await mastoMedia(http, acct, m));
    const status = post.link && !post.text.includes(post.link) ? `${post.text}\n\n${post.link}` : post.text;
    const r = ok(await http({ method: "POST", url: `${base}/api/v1/statuses`, headers: { ...bearer(tok), "idempotency-key": idemKey }, json: { status, media_ids: ids, visibility: post.options?.visibility || "public", ...(post.title ? { spoiler_text: "" } : {}) } }), "Status", true);
    const id = String(r.json.id);
    if (post.firstComment?.trim()) await http({ method: "POST", url: `${base}/api/v1/statuses`, headers: { ...bearer(tok), "idempotency-key": `${idemKey}-c1` }, json: { status: post.firstComment, in_reply_to_id: id, visibility: post.options?.visibility || "public" } }).catch(() => undefined);
    return { externalId: id, url: r.json.url, status: "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${instance(acct)}/api/v1/statuses/${id}`, headers: bearer(acct.creds.accessToken) });
    if (r.status === 404) return { status: "deleted" };
    ok(r, "Status");
    return { status: "published", url: r.json.url };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${instance(acct)}/api/v1/statuses/${id}`, headers: bearer(acct.creds.accessToken) }), "Delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${instance(acct)}/api/v1/statuses/${id}`, headers: bearer(acct.creds.accessToken) }), "Metrics");
    return { favourites: r.json.favourites_count ?? 0, boosts: r.json.reblogs_count ?? 0, replies: r.json.replies_count ?? 0 };
  },
};
