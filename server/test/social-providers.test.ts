// Social Studio: every network module's requests, against recorded answers (shapes from each network's documentation).
// No network: the HTTP is a fake that matches method + URL, records what was sent and replays the fixture.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-social-net-"));
process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret";
const { setSocialTransport, setLocalMediaLoader } = await import("../src/social-http.js");
const { NETWORKS } = await import("../src/social-registry.js");
const { metaTiming } = await import("../src/social-net-meta.js");
const { xTiming, littleEscape } = await import("../src/social-net-linkedin-x.js");
const { fediTiming, linkFacets } = await import("../src/social-net-fediverse.js");
const { pinTiming } = await import("../src/social-net-pins.js");
const { nostrRelay } = await import("../src/social-net-nostr.js");
const { setTelegramTokenSource } = await import("../src/social-net-chat.js");
import type { AccountCtx, Http, HttpReq, MediaRef, NetworkId, PostPayload } from "../src/social-types.js";

metaTiming.pollMs = 0; xTiming.pollMs = 0; fediTiming.pollMs = 0; pinTiming.pollMs = 0;
// Media bytes: our own media links are read locally.
setLocalMediaLoader((url) => (url.startsWith("https://media.test/") ? { bytes: Buffer.alloc(1024, 7), type: url.endsWith(".mp4") ? "video/mp4" : "image/jpeg" } : null));
setSocialTransport(async () => { throw new Error("no real network in tests"); });

type Route = [string, RegExp, number, unknown, Record<string, string>?];
function fake(routes: Route[]) {
  const sent: HttpReq[] = [];
  const http: Http = async (req) => {
    sent.push(req);
    const r = routes.find(([m, re]) => m === req.method && re.test(req.url));
    if (!r) throw new Error(`unexpected ${req.method} ${req.url}`);
    const json = typeof r[3] === "function" ? (r[3] as () => unknown)() : r[3];
    return { status: r[2], headers: r[4] ?? {}, json, text: JSON.stringify(json) };
  };
  return { http, sent, find: (m: string, re: RegExp) => sent.find((s) => s.method === m && re.test(s.url)) };
}
const acct = (network: NetworkId, creds: Record<string, string>, extra: Partial<AccountCtx> = {}): AccountCtx => ({ id: "sa_1", ownerId: "owner_A", network, externalId: "EXT", handle: "@h", meta: {}, creds, app: { clientId: "cid", clientSecret: "csec" }, ...extra });
const img: MediaRef = { url: "https://media.test/a.jpg", kind: "image", mime: "image/jpeg", alt: "Un chat", name: "a.jpg" };
const vid: MediaRef = { url: "https://media.test/v.mp4", kind: "video", mime: "video/mp4", name: "v.mp4" };
const post = (p: Partial<PostPayload> = {}): PostPayload => ({ text: "Bonjour le monde", media: [], ...p });

test("every network declares official API docs, a version and coherent capabilities", () => {
  for (const [id, m] of Object.entries(NETWORKS)) {
    assert.equal(m.id, id);
    assert.ok(m.api.docs.length > 0 && m.api.version, `${id}: docs and version`);
    assert.ok(m.caps.maxChars > 0, `${id}: limit`);
    if (m.auth === "oauth2") { const o = m.oauth!({ clientId: "x" }); assert.ok(o.scopes.length && /^https:\/\//.test(o.authorizeUrl) && /^https:\/\//.test(o.tokenUrl), `${id}: oauth`); }
    else assert.ok(m.connectFields.length > 0, `${id}: connect fields`);
    if (m.caps.delete) assert.ok(m.remove, `${id}: delete claimed but missing`);
    if (m.caps.metrics) assert.ok(m.metrics, `${id}: metrics claimed but missing`);
  }
  assert.equal(NETWORKS.x.oauth!({}).pkce, true);
  assert.equal(NETWORKS.youtube.oauth!({}).pkce, true);
});

test("Facebook Pages: long-lived token, pages; text+link post, photo, first comment, delete, metrics", async () => {
  const f = fake([
    ["GET", /graph\.facebook\.com\/v27\.0\/oauth\/access_token\?.*fb_exchange_token=short/, 200, { access_token: "long" }],
    ["GET", /\/me\/accounts\?fields=id,name,access_token/, 200, { data: [{ id: "P1", name: "Ma page", access_token: "pagetok" }] }],
    ["POST", /\/P1\/feed$/, 200, { id: "P1_9" }],
    ["POST", /\/P1\/photos$/, 200, { id: "ph1", post_id: "P1_10" }],
    ["POST", /\/P1_(9|10)\/comments$/, 200, { id: "c1" }],
    ["GET", /\/P1_(9|10)\?fields=permalink_url$/, 200, { permalink_url: "https://facebook.com/p/9" }],
    ["DELETE", /\/P1_9$/, 200, { success: true }],
    ["GET", /\/P1_9\?fields=reactions/, 200, { reactions: { summary: { total_count: 4 } }, comments: { summary: { total_count: 2 } }, shares: { count: 1 } }],
  ]);
  const m = NETWORKS.facebook;
  const ids = await m.identify(f.http, { accessToken: "short" }, { clientId: "cid", clientSecret: "csec" });
  assert.deepEqual(ids.map((i) => [i.externalId, i.creds.accessToken]), [["P1", "pagetok"]]);
  const a = acct("facebook", { accessToken: "pagetok" }, { externalId: "P1" });
  const r = await m.publish(f.http, a, post({ link: "https://sklubs.fr", firstComment: "Premier !" }), "k");
  assert.equal(r.externalId, "P1_9");
  const feed = f.find("POST", /\/P1\/feed$/)!;
  assert.equal(feed.form!.message, "Bonjour le monde");
  assert.equal(feed.form!.link, "https://sklubs.fr");
  assert.equal(feed.headers!.authorization, "Bearer pagetok");
  assert.equal(f.find("POST", /comments$/)!.form!.message, "Premier !");
  const r2 = await m.publish(f.http, a, post({ media: [img] }), "k");
  assert.equal(r2.externalId, "P1_10");
  assert.equal(f.find("POST", /\/P1\/photos$/)!.form!.url, img.url);
  await m.remove!(f.http, a, "P1_9");
  assert.deepEqual(await m.metrics!(f.http, a, "P1_9"), { reactions: 4, comments: 2, shares: 1 });
});

test("Instagram (Facebook login): container → status → media_publish; carousel children", async () => {
  const f = fake([
    ["POST", /\/IG1\/media$/, 200, { id: "C1" }],
    ["GET", /\/C1\?fields=status_code$/, 200, { status_code: "FINISHED" }],
    ["POST", /\/IG1\/media_publish$/, 200, { id: "M1" }],
    ["POST", /\/M1\/comments$/, 200, { id: "cm" }],
    ["GET", /\/M1\?fields=permalink$/, 200, { permalink: "https://instagram.com/p/x" }],
    ["GET", /\/M1\/insights\?metric=views,reach/, 200, { data: [{ name: "views", values: [{ value: 10 }] }, { name: "likes", values: [{ value: 3 }] }] }],
  ]);
  const a = acct("instagram", { accessToken: "t" }, { externalId: "IG1" });
  const r = await NETWORKS.instagram.publish(f.http, a, post({ media: [img], firstComment: "#tags" }), "k");
  assert.equal(r.externalId, "M1");
  assert.equal(r.url, "https://instagram.com/p/x");
  const c = f.find("POST", /\/IG1\/media$/)!;
  assert.equal(c.form!.image_url, img.url);
  assert.equal(c.form!.caption, "Bonjour le monde");
  assert.equal(c.form!.alt_text, "Un chat");
  assert.equal(f.find("POST", /media_publish$/)!.form!.creation_id, "C1");
  f.sent.length = 0;
  await NETWORKS.instagram.publish(f.http, a, post({ media: [img, img] }), "k");
  const conts = f.sent.filter((s) => s.method === "POST" && /\/IG1\/media$/.test(s.url));
  assert.equal(conts.length, 3);
  assert.equal(conts[0].form!.is_carousel_item, "true");
  assert.equal(conts[2].form!.media_type, "CAROUSEL");
  assert.deepEqual(await NETWORKS.instagram.metrics!(f.http, a, "M1"), { views: 10, likes: 3 });
  assert.equal(NETWORKS.instagram.caps.requiresMedia, "any");
});

test("Instagram Login: graph.instagram.com, long-lived exchange and refresh", async () => {
  const f = fake([
    ["GET", /graph\.instagram\.com\/access_token\?grant_type=ig_exchange_token/, 200, { access_token: "LL", expires_in: 5184000 }],
    ["GET", /graph\.instagram\.com\/v27\.0\/me\?fields=user_id,username/, 200, { user_id: "17841", username: "sklubs" }],
    ["GET", /graph\.instagram\.com\/refresh_access_token\?grant_type=ig_refresh_token/, 200, { access_token: "LL2", expires_in: 5184000 }],
  ]);
  const ids = await NETWORKS.instagram_login.identify(f.http, { accessToken: "short" }, { clientSecret: "s" });
  assert.equal(ids[0].handle, "@sklubs");
  const r = await NETWORKS.instagram_login.refresh!(f.http, acct("instagram_login", { accessToken: "LL" }));
  assert.equal(r.creds.accessToken, "LL2");
});

test("Threads: TEXT container then threads_publish, reply as first comment, delete", async () => {
  let n = 0;
  const f = fake([
    ["POST", /graph\.threads\.net\/v1\.0\/U1\/threads$/, 200, () => ({ id: `C${++n}` })],
    ["POST", /\/U1\/threads_publish$/, 200, { id: "T1" }],
    ["GET", /\/T1\?fields=permalink$/, 200, { permalink: "https://threads.net/@x/post/1" }],
    ["DELETE", /\/T1$/, 200, { success: true }],
  ]);
  const a = acct("threads", { accessToken: "t" }, { externalId: "U1" });
  const r = await NETWORKS.threads.publish(f.http, a, post({ link: "https://sklubs.fr", firstComment: "suite" }), "k");
  assert.equal(r.externalId, "T1");
  const first = f.sent.find((s) => /\/U1\/threads$/.test(s.url))!;
  assert.equal(first.form!.media_type, "TEXT");
  assert.match(first.form!.text, /Bonjour le monde\nhttps:\/\/sklubs\.fr/);
  assert.ok(f.sent.some((s) => s.form?.reply_to_id === "T1"));
  await NETWORKS.threads.remove!(f.http, a, "T1");
  assert.equal(NETWORKS.threads.caps.maxChars, 500);
});

test("LinkedIn: versioned headers, escaped commentary, image upload, post id from x-restli-id, page metrics", async () => {
  const f = fake([
    ["GET", /api\.linkedin\.com\/v2\/userinfo$/, 200, { sub: "abc", name: "Léa" }],
    ["POST", /\/rest\/images\?action=initializeUpload$/, 200, { value: { uploadUrl: "https://www.linkedin.com/dms-uploads/x", image: "urn:li:image:I1" } }],
    ["PUT", /dms-uploads\/x$/, 201, {}],
    ["POST", /\/rest\/posts$/, 201, {}, { "x-restli-id": "urn:li:share:99" }],
    ["POST", /\/rest\/socialActions\/urn%3Ali%3Ashare%3A99\/comments$/, 201, {}],
    ["GET", /\/rest\/socialActions\/urn%3Ali%3Ashare%3A99$/, 200, { likesSummary: { totalLikes: 5 }, commentsSummary: { aggregatedTotalComments: 1 } }],
    ["DELETE", /\/rest\/posts\/urn%3Ali%3Ashare%3A99$/, 204, null],
  ]);
  const ids = await NETWORKS.linkedin.identify(f.http, { accessToken: "t" }, {});
  assert.equal(ids[0].externalId, "urn:li:person:abc");
  const a = acct("linkedin_page", { accessToken: "t" }, { externalId: "urn:li:organization:5" });
  const r = await NETWORKS.linkedin_page.publish(f.http, a, post({ text: "Prix (bas) @ SKLUBS", media: [img], firstComment: "ok" }), "k");
  assert.equal(r.externalId, "urn:li:share:99");
  const p = f.find("POST", /\/rest\/posts$/)!;
  assert.equal(p.headers!["linkedin-version"], "202611");
  assert.equal(p.headers!["x-restli-protocol-version"], "2.0.0");
  const body = p.json as any;
  assert.equal(body.commentary, "Prix \\(bas\\) \\@ SKLUBS");
  assert.equal(body.author, "urn:li:organization:5");
  assert.equal(body.content.media.id, "urn:li:image:I1");
  assert.equal(body.content.media.altText, "Un chat");
  assert.deepEqual(await NETWORKS.linkedin_page.metrics!(f.http, a, "urn:li:share:99"), { likes: 5, comments: 1 });
  await NETWORKS.linkedin_page.remove!(f.http, a, "urn:li:share:99");
  assert.equal(littleEscape("a_b*c"), "a\\_b\\*c");
  assert.equal(NETWORKS.linkedin.caps.metrics, false, "member metrics need a restricted scope: unavailable");
});

test("X: media upload v2 (initialize/append/finalize), alt text, post, reply, metrics, refresh with Basic auth", async () => {
  const f = fake([
    ["POST", /api\.x\.com\/2\/media\/upload\/initialize$/, 200, { data: { id: "MED1" } }],
    ["POST", /\/2\/media\/upload\/MED1\/append$/, 200, {}],
    ["POST", /\/2\/media\/upload\/MED1\/finalize$/, 200, { data: { id: "MED1" } }],
    ["POST", /\/2\/media\/metadata$/, 200, {}],
    ["POST", /\/2\/tweets$/, 201, { data: { id: "T9", text: "x" } }],
    ["GET", /\/2\/tweets\/T9\?tweet\.fields=public_metrics$/, 200, { data: { public_metrics: { like_count: 2, retweet_count: 1, reply_count: 0, quote_count: 0, impression_count: 50 } } }],
    ["POST", /\/2\/oauth2\/token$/, 200, { access_token: "new", refresh_token: "r2", expires_in: 7200 }],
  ]);
  const a = acct("x", { accessToken: "t", refreshToken: "r1" });
  const r = await NETWORKS.x.publish(f.http, a, post({ media: [img], firstComment: "suite" }), "k");
  assert.equal(r.externalId, "T9");
  const init = f.find("POST", /initialize$/)!.json as any;
  assert.equal(init.media_category, "tweet_image");
  assert.equal(init.total_bytes, 1024);
  const tweets = f.sent.filter((s) => /\/2\/tweets$/.test(s.url));
  assert.deepEqual((tweets[0].json as any).media.media_ids, ["MED1"]);
  assert.equal((tweets[1].json as any).reply.in_reply_to_tweet_id, "T9");
  assert.equal((f.find("POST", /metadata$/)!.json as any).metadata.alt_text.text, "Un chat");
  assert.equal((await NETWORKS.x.metrics!(f.http, a, "T9")).views, 50);
  const rf = await NETWORKS.x.refresh!(f.http, a);
  assert.equal(rf.creds.refreshToken, "r2");
  assert.match(f.find("POST", /oauth2\/token$/)!.headers!.authorization, /^Basic /);
});

test("TikTok: creator_info privacy check, FILE_UPLOAD init + chunk PUT, status fetch", async () => {
  const f = fake([
    ["POST", /\/v2\/post\/publish\/creator_info\/query\/$/, 200, { data: { privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"] } }],
    ["POST", /\/v2\/post\/publish\/video\/init\/$/, 200, { data: { publish_id: "PUB1", upload_url: "https://open-upload.tiktokapis.com/u/1" } }],
    ["PUT", /open-upload\.tiktokapis\.com\/u\/1$/, 201, {}],
    ["POST", /\/v2\/post\/publish\/status\/fetch\/$/, 200, { data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [7123] } }],
  ]);
  const a = acct("tiktok", { accessToken: "t" });
  const r = await NETWORKS.tiktok.publish(f.http, a, post({ media: [vid], options: { privacy_level: "SELF_ONLY" } }), "k");
  assert.equal(r.externalId, "PUB1");
  const init = f.find("POST", /video\/init/)!.json as any;
  assert.equal(init.source_info.source, "FILE_UPLOAD");
  assert.equal(init.source_info.video_size, 1024);
  assert.equal(init.post_info.privacy_level, "SELF_ONLY");
  assert.equal(f.find("PUT", /u\/1$/)!.headers!["content-range"], "bytes 0-1023/1024");
  assert.equal((await NETWORKS.tiktok.status!(f.http, a, "PUB1")).status, "published");
  await assert.rejects(NETWORKS.tiktok.publish(f.http, a, post({ media: [vid], options: { privacy_level: "MUTUAL_FOLLOW_FRIENDS" } }), "k"), /offers only/);
});

test("YouTube: resumable upload session then PUT, scheduled publishAt; status and statistics", async () => {
  const f = fake([
    ["POST", /upload\/youtube\/v3\/videos\?uploadType=resumable&part=snippet,status$/, 200, {}, { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=U1" }],
    ["PUT", /upload_id=U1$/, 200, { id: "VID1" }],
    ["GET", /youtube\/v3\/videos\?part=status,processingDetails&id=VID1$/, 200, { items: [{ status: { uploadStatus: "processed", privacyStatus: "public" } }] }],
    ["GET", /youtube\/v3\/videos\?part=statistics&id=VID1$/, 200, { items: [{ statistics: { viewCount: "12", likeCount: "3", commentCount: "1" } }] }],
  ]);
  const a = acct("youtube", { accessToken: "t" });
  const r = await NETWORKS.youtube.publish(f.http, a, post({ title: "Mon short", media: [vid], scheduledAt: "2026-12-20T10:00:00.000Z" }), "k");
  assert.equal(r.externalId, "VID1");
  assert.equal(r.status, "scheduled");
  const meta = f.find("POST", /resumable/)!.json as any;
  assert.equal(meta.snippet.title, "Mon short");
  assert.equal(meta.status.privacyStatus, "private");
  assert.equal(meta.status.publishAt, "2026-12-20T10:00:00.000Z");
  assert.equal((await NETWORKS.youtube.status!(f.http, a, "VID1")).status, "published");
  assert.deepEqual(await NETWORKS.youtube.metrics!(f.http, a, "VID1"), { views: 12, likes: 3, comments: 1 });
});

test("Google Business Profile: accounts → locations, localPosts with call to action and photo", async () => {
  const f = fake([
    ["GET", /mybusinessaccountmanagement\.googleapis\.com\/v1\/accounts$/, 200, { accounts: [{ name: "accounts/1" }] }],
    ["GET", /mybusinessbusinessinformation\.googleapis\.com\/v1\/accounts\/1\/locations\?readMask=name,title/, 200, { locations: [{ name: "locations/9", title: "SKLUBS Paris" }] }],
    ["POST", /mybusiness\.googleapis\.com\/v4\/accounts\/1\/locations\/9\/localPosts$/, 200, { name: "accounts/1/locations/9/localPosts/LP1", state: "LIVE", searchUrl: "https://g.page/x" }],
  ]);
  const ids = await NETWORKS.google_business.identify(f.http, { accessToken: "t", refreshToken: "r" }, {});
  assert.equal(ids[0].externalId, "accounts/1/locations/9");
  const r = await NETWORKS.google_business.publish(f.http, acct("google_business", { accessToken: "t" }, { externalId: "accounts/1/locations/9" }), post({ link: "https://sklubs.fr", media: [img] }), "k");
  assert.equal(r.status, "published");
  const b = f.find("POST", /localPosts$/)!.json as any;
  assert.equal(b.callToAction.url, "https://sklubs.fr");
  assert.equal(b.media[0].sourceUrl, img.url);
  assert.equal(b.topicType, "STANDARD");
});

test("Pinterest: pin with board and image URL; sandbox base; analytics", async () => {
  const f = fake([
    ["POST", /api-sandbox\.pinterest\.com\/v5\/pins$/, 201, { id: "PIN1" }],
    ["GET", /api-sandbox\.pinterest\.com\/v5\/pins\/PIN1\/analytics\?/, 200, { all: { lifetime_metrics: { IMPRESSION: 7, SAVE: 2, PIN_CLICK: 1, OUTBOUND_CLICK: 0 } } }],
  ]);
  const a = acct("pinterest", { accessToken: "t" }, { app: { clientId: "c", clientSecret: "s", sandbox: "yes" } });
  const r = await NETWORKS.pinterest.publish(f.http, a, post({ title: "Pin", link: "https://sklubs.fr", media: [img], options: { board_id: "B1" } }), "k");
  assert.equal(r.externalId, "PIN1");
  const b = f.find("POST", /pins$/)!.json as any;
  assert.equal(b.board_id, "B1");
  assert.deepEqual(b.media_source, { source_type: "image_url", url: img.url });
  assert.equal(b.alt_text, "Un chat");
  assert.equal((await NETWORKS.pinterest.metrics!(f.http, a, "PIN1")).impressions, 7);
});

test("Reddit: self post to the subreddit with a descriptive User-Agent; errors become refusals", async () => {
  const f = fake([
    ["POST", /oauth\.reddit\.com\/api\/submit$/, 200, { json: { errors: [], data: { name: "t3_abc", url: "https://reddit.com/r/x/abc" } } }],
    ["POST", /oauth\.reddit\.com\/api\/comment$/, 200, { json: { errors: [] } }],
  ]);
  const a = acct("reddit", { accessToken: "t" }, { app: { clientId: "c", clientSecret: "s", redditUser: "lea" } });
  const r = await NETWORKS.reddit.publish(f.http, a, post({ title: "Titre", options: { subreddit: "r/sklubs" }, firstComment: "merci" }), "k");
  assert.equal(r.externalId, "t3_abc");
  const s = f.find("POST", /submit$/)!;
  assert.equal(s.form!.sr, "sklubs");
  assert.equal(s.form!.kind, "self");
  assert.match(s.headers!["user-agent"], /by \/u\/lea/);
  const bad = fake([["POST", /api\/submit$/, 200, { json: { errors: [["SUBREDDIT_NOEXIST", "that subreddit doesn't exist", "sr"]] } }]]);
  await assert.rejects(NETWORKS.reddit.publish(bad.http, a, post({ title: "T", options: { subreddit: "nope" } }), "k"), /SUBREDDIT_NOEXIST/);
});

test("Bluesky: session, blob upload, images embed with alt, link facets in UTF-8 bytes, reply", async () => {
  let rec = 0;
  const f = fake([
    ["POST", /bsky\.social\/xrpc\/com\.atproto\.server\.createSession$/, 200, { did: "did:plc:me", handle: "lea.bsky.social", accessJwt: "jwt" }],
    ["POST", /com\.atproto\.repo\.uploadBlob$/, 200, { blob: { $type: "blob", ref: { $link: "bafy" }, mimeType: "image/jpeg", size: 1024 } }],
    ["POST", /com\.atproto\.repo\.createRecord$/, 200, () => ({ uri: `at://did:plc:me/app.bsky.feed.post/3k${++rec}`, cid: "cid" })],
  ]);
  const a = acct("bluesky", { identifier: "lea.bsky.social", password: "app-pass" }, { externalId: "did:plc:me", handle: "@lea.bsky.social" });
  const r = await NETWORKS.bluesky.publish(f.http, a, post({ text: "Été 🌞 https://sklubs.fr #promo", media: [img], firstComment: "et plus" }), "k");
  assert.equal(r.url, "https://bsky.app/profile/lea.bsky.social/post/3k1");
  const recs = f.sent.filter((s) => /createRecord$/.test(s.url)).map((s) => s.json as any);
  assert.equal(recs[0].record.embed.$type, "app.bsky.embed.images");
  assert.equal(recs[0].record.embed.images[0].alt, "Un chat");
  const facet = recs[0].record.facets[0];
  assert.equal(facet.index.byteStart, Buffer.byteLength("Été 🌞 ", "utf8"));
  assert.equal(facet.features[0].uri, "https://sklubs.fr");
  assert.equal(recs[1].record.reply.parent.uri, "at://did:plc:me/app.bsky.feed.post/3k1");
  assert.equal(linkFacets("#a").length, 1);
});

test("Mastodon: media v2, status with the Idempotency-Key header, instance limit", async () => {
  const f = fake([
    ["GET", /social\.example\/api\/v1\/accounts\/verify_credentials$/, 200, { id: "1", acct: "lea", display_name: "Léa" }],
    ["GET", /social\.example\/api\/v2\/instance$/, 200, { configuration: { statuses: { max_characters: 1000 } } }],
    ["POST", /social\.example\/api\/v2\/media$/, 200, { id: "M1" }],
    ["POST", /social\.example\/api\/v1\/statuses$/, 200, { id: "S1", url: "https://social.example/@lea/S1" }],
  ]);
  const ids = await NETWORKS.mastodon.identify(f.http, { instance: "social.example", accessToken: "t" }, {});
  assert.equal(ids[0].handle, "@lea@social.example");
  assert.equal(ids[0].meta!.maxChars, "1000");
  const a = acct("mastodon", { instance: "https://social.example", accessToken: "t" });
  const r = await NETWORKS.mastodon.publish(f.http, a, post({ media: [img] }), "IDEM-1");
  assert.equal(r.externalId, "S1");
  const st = f.find("POST", /statuses$/)!;
  assert.equal(st.headers!["idempotency-key"], "IDEM-1");
  assert.deepEqual((st.json as any).media_ids, ["M1"]);
  assert.equal(NETWORKS.mastodon.idempotentRetry, true);
  await assert.rejects(NETWORKS.mastodon.identify(f.http, { instance: "http://social.example", accessToken: "t" }, {}), /https/);
});

test("Telegram: reuses the owner's bot token, checks admin rights, sendPhoto with caption", async () => {
  setTelegramTokenSource((owner, bot) => (owner === "owner_A" && bot === "bot1" ? "123:ABC" : null));
  const f = fake([
    ["POST", /api\.telegram\.org\/bot123:ABC\/getMe$/, 200, { ok: true, result: { id: 42 } }],
    ["POST", /\/getChat$/, 200, { ok: true, result: { id: -1001, title: "SKLUBS", username: "sklubs" } }],
    ["POST", /\/getChatMember$/, 200, { ok: true, result: { status: "administrator", can_post_messages: true } }],
    ["POST", /\/sendPhoto$/, 200, { ok: true, result: { message_id: 77 } }],
  ]);
  const ids = await NETWORKS.telegram.identify(f.http, { ownerId: "owner_A", chatId: "@sklubs", fromBot: "bot1" }, {});
  assert.deepEqual(ids[0].creds, { fromBot: "bot1" }, "the token itself is not copied");
  const a = acct("telegram", { fromBot: "bot1" }, { externalId: "-1001", meta: { username: "sklubs" } });
  const r = await NETWORKS.telegram.publish(f.http, a, post({ media: [img] }), "k");
  assert.equal(r.url, "https://t.me/sklubs/77");
  assert.equal((f.find("POST", /sendPhoto$/)!.json as any).caption, "Bonjour le monde");
  await assert.rejects(NETWORKS.telegram.publish(f.http, { ...a, ownerId: "owner_B" }, post(), "k"), /token unavailable/);
});

test("Discord: only discord.com webhooks, ?wait=true, embeds for images, no mentions", async () => {
  const f = fake([
    ["GET", /discord\.com\/api\/webhooks\/123\/tok$/, 200, { id: "123", name: "annonces", channel_id: "c1" }],
    ["POST", /discord\.com\/api\/webhooks\/123\/tok\?wait=true$/, 200, { id: "m1", channel_id: "c1", guild_id: "g1" }],
  ]);
  const ids = await NETWORKS.discord.identify(f.http, { webhookUrl: "https://discord.com/api/webhooks/123/tok" }, {});
  assert.equal(ids[0].handle, "#annonces");
  const r = await NETWORKS.discord.publish(f.http, acct("discord", { webhookUrl: "https://discord.com/api/webhooks/123/tok" }), post({ media: [img] }), "k");
  assert.equal(r.url, "https://discord.com/channels/g1/c1/m1");
  const b = f.find("POST", /wait=true$/)!.json as any;
  assert.deepEqual(b.allowed_mentions, { parse: [] });
  assert.equal(b.embeds[0].image.url, img.url);
  await assert.rejects(NETWORKS.discord.identify(f.http, { webhookUrl: "https://evil.example/api/webhooks/1/x" }, {}), /Discord webhook/);
});

test("WordPress: application password (Basic), media upload, featured image, escaped paragraphs", async () => {
  const f = fake([
    ["POST", /monsite\.fr\/wp-json\/wp\/v2\/media$/, 201, { id: 5, source_url: "https://monsite.fr/a.jpg" }],
    ["POST", /monsite\.fr\/wp-json\/wp\/v2\/media\/5$/, 200, {}],
    ["POST", /monsite\.fr\/wp-json\/wp\/v2\/posts$/, 201, { id: 31, link: "https://monsite.fr/?p=31", status: "publish" }],
  ]);
  const a = acct("wordpress", { site: "https://monsite.fr", username: "lea", appPassword: "abcd efgh" });
  const r = await NETWORKS.wordpress.publish(f.http, a, post({ title: "Titre", text: "Ligne <b>1</b>\n\nLigne 2", media: [img] }), "k");
  assert.equal(r.externalId, "31");
  const p = f.find("POST", /posts$/)!;
  assert.equal(p.headers!.authorization, `Basic ${Buffer.from("lea:abcdefgh").toString("base64")}`);
  const b = p.json as any;
  assert.equal(b.featured_media, 5);
  assert.equal(b.content.split("\n")[0], "<p>Ligne &lt;b&gt;1&lt;/b&gt;</p>");
});

test("Medium (legacy token) and dev.to: articles with title", async () => {
  const f = fake([
    ["POST", /api\.medium\.com\/v1\/users\/U1\/posts$/, 201, { data: { id: "md1", url: "https://medium.com/@l/md1" } }],
    ["POST", /dev\.to\/api\/articles$/, 201, { id: 9, url: "https://dev.to/l/x" }],
  ]);
  const m = await NETWORKS.medium.publish(f.http, acct("medium", { token: "tok" }, { externalId: "U1" }), post({ title: "Titre" }), "k");
  assert.equal(m.externalId, "md1");
  assert.equal((f.find("POST", /medium/)!.json as any).contentFormat, "markdown");
  const d = await NETWORKS.devto.publish(f.http, acct("devto", { apiKey: "k" }), post({ title: "Titre", options: { tags: "js, web" } }), "k");
  assert.equal(d.externalId, "9");
  const dv = f.find("POST", /dev\.to/)!;
  assert.equal(dv.headers!["api-key"], "k");
  assert.deepEqual((dv.json as any).article.tags, ["js", "web"]);
  assert.equal(NETWORKS.medium.caps.delete, false);
});

test("Nostr: signed kind-1 note sent to relays; same time → same event id (idempotent retry)", async () => {
  const seen: unknown[][] = [];
  nostrRelay.send = async (_relay, msg) => { seen.push(msg); const ev = msg[1] as { id: string }; return [["OK", ev.id, true, ""]]; };
  const a = acct("nostr", { secretKey: "0000000000000000000000000000000000000000000000000000000000000003", relays: "wss://relay.one" });
  const ids = await NETWORKS.nostr.identify(async () => { throw new Error("no http"); }, a.creds, {});
  assert.equal(ids[0].externalId, "f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9");
  const r1 = await NETWORKS.nostr.publish(async () => { throw new Error(); }, a, post({ stableTime: 1_765_000_000_000 }), "k");
  const r2 = await NETWORKS.nostr.publish(async () => { throw new Error(); }, a, post({ stableTime: 1_765_000_000_000 }), "k");
  assert.equal(r1.externalId, r2.externalId);
  assert.equal((seen[0][1] as { kind: number }).kind, 1);
});

test("Postiz adapter: API key header, upload-from-url, post type now with the channel's provider type", async () => {
  const f = fake([
    ["GET", /api\.postiz\.com\/public\/v1\/integrations$/, 200, [{ id: "int1", name: "SKLUBS", identifier: "linkedin", profile: "sklubs", disabled: false }, { id: "int2", identifier: "x", name: "off", disabled: true }]],
    ["POST", /\/public\/v1\/upload-from-url$/, 200, { id: "up1", path: "https://uploads.postiz.com/a.jpg" }],
    ["POST", /\/public\/v1\/posts$/, 200, [{ postId: "pz1", integration: "int1" }]],
    ["DELETE", /\/public\/v1\/posts\/pz1$/, 200, {}],
  ]);
  const ids = await NETWORKS.postiz.identify(f.http, { apiKey: "KEY" }, {});
  assert.equal(ids.length, 1, "disabled channels are left out");
  assert.equal(f.sent[0].headers!.authorization, "KEY");
  const a = acct("postiz", { apiKey: "KEY", baseUrl: "https://api.postiz.com/public/v1" }, { externalId: "int1", meta: { identifier: "linkedin" } });
  const r = await NETWORKS.postiz.publish(f.http, a, post({ media: [img] }), "k");
  assert.equal(r.externalId, "pz1");
  const b = f.find("POST", /\/posts$/)!.json as any;
  assert.equal(b.type, "now");
  assert.equal(b.posts[0].integration.id, "int1");
  assert.equal(b.posts[0].settings.__type, "linkedin");
  assert.deepEqual(b.posts[0].value[0].image[0], { id: "up1", path: "https://uploads.postiz.com/a.jpg", alt: "Un chat" });
  await NETWORKS.postiz.remove!(f.http, a, "pz1");
});

test("a 5xx on a write is ambiguous, a 4xx is a refusal, a 429 is retryable", async () => {
  const { AmbiguousError, ProviderError } = await import("../src/social-types.js");
  const a = acct("x", { accessToken: "t" });
  const five = fake([["POST", /\/2\/tweets$/, 503, { title: "Service Unavailable" }]]);
  await assert.rejects(NETWORKS.x.publish(five.http, a, post(), "k"), (e) => e instanceof AmbiguousError);
  const four = fake([["POST", /\/2\/tweets$/, 403, { detail: "You are not permitted" }]]);
  await assert.rejects(NETWORKS.x.publish(four.http, a, post(), "k"), (e) => e instanceof ProviderError && !e.retryable && e.code === "permission");
  const many = fake([["POST", /\/2\/tweets$/, 429, { title: "Too Many Requests" }]]);
  await assert.rejects(NETWORKS.x.publish(many.http, a, post(), "k"), (e) => e instanceof ProviderError && e.retryable);
});
