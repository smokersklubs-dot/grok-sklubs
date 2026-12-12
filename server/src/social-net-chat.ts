/**
 * Social Studio — channels and blogs: Telegram channel, Discord, WordPress, Medium, dev.to (official APIs).
 *  - Telegram Bot API: https://core.telegram.org/bots/api#sendmessage — reuses the Telegram bot one of the owner's
 *    Sklubot bots already has (its token never leaves the server), or a token given for this channel. The bot must be an
 *    administrator of the channel allowed to post.
 *  - Discord webhooks: https://discord.com/developers/docs/resources/webhook#execute-webhook (?wait=true returns the message)
 *  - WordPress REST API with an application password: https://developer.wordpress.org/rest-api/reference/posts/#create-a-post
 *  - Medium API (legacy): https://github.com/Medium/medium-api-docs — Medium no longer issues integration tokens; only a
 *    token made before that still works.
 *  - Forem / dev.to API v1: https://developers.forem.com/api/v1#tag/articles/operation/createArticle
 */
import { fetchBytes, ok, qs } from "./social-http.js";
import { ProviderError, type AccountCtx, type Http, type NetworkModule } from "./social-types.js";

// ── Telegram ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Set by social-store.ts: the token of one of the owner's bots (checked to be theirs), or null. */
let botToken: (ownerId: string, botId: string) => string | null = () => null;
export const setTelegramTokenSource = (fn: typeof botToken) => { botToken = fn; };
function tgToken(acct: { ownerId: string; creds: Record<string, string> }): string {
  const t = acct.creds.fromBot ? botToken(acct.ownerId, acct.creds.fromBot) : acct.creds.botToken;
  if (!t) throw new ProviderError("Telegram bot token unavailable (the bot was disconnected?).", 401, false, "auth");
  return t;
}
const tg = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;
async function tgCall(http: Http, token: string, method: string, json: unknown, write = false) {
  const r = await http({ method: "POST", url: tg(token, method), json });
  if (!r.json?.ok) {
    if (r.status === 429) throw new ProviderError(`Telegram: wait ${r.json?.parameters?.retry_after ?? "?"} s`, 429, true, "rate_limit");
    if (write && r.status >= 500) ok(r, `Telegram ${method}`, true);
    throw new ProviderError(`Telegram ${method}: ${r.json?.description ?? r.status}`, r.status || 400, r.status >= 500, r.status === 401 ? "auth" : "provider");
  }
  return r.json.result;
}
const tgUrl = (acct: AccountCtx, msgId: string) => acct.meta.username ? `https://t.me/${acct.meta.username}/${msgId}` : undefined;
export const telegram: NetworkModule = {
  id: "telegram", label: "Telegram (chaîne)", auth: "token",
  api: { base: "https://api.telegram.org", version: "Bot API 9", docs: ["https://core.telegram.org/bots/api#sendmessage", "https://core.telegram.org/bots/api#sendmediagroup"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: false, nativeSchedule: false, delete: true, metrics: false,
    maxChars: 4096, counting: "utf16", maxMedia: 10,
    imageSpec: { formats: ["jpg", "jpeg", "png", "webp"], maxBytes: 5 * 1_048_576 },
    videoSpec: { formats: ["mp4"], maxBytes: 20 * 1_048_576 },
  },
  appFields: [],
  connectFields: [
    { key: "chatId", secret: false, required: true, placeholder: "@ma_chaine ou -100…" },
    { key: "fromBot", secret: false, required: false, placeholder: "bot Sklubot déjà relié à Telegram" },
    { key: "botToken", secret: true, required: false, kind: "password", placeholder: "123456:ABC… (si aucun bot relié)" },
  ],
  async identify(http, creds) {
    const token = creds.fromBot ? botToken(creds.ownerId ?? "", creds.fromBot) : creds.botToken;
    if (!token) throw new ProviderError("Choose a bot linked to Telegram or give a bot token.", 400, false, "config");
    const me = await tgCall(http, token, "getMe", {});
    const chat = await tgCall(http, token, "getChat", { chat_id: creds.chatId });
    const member = await tgCall(http, token, "getChatMember", { chat_id: chat.id, user_id: me.id });
    if (member.status !== "administrator" && member.status !== "creator") throw new ProviderError("The bot must be an administrator of the channel.", 403, false, "permission");
    if (member.status === "administrator" && member.can_post_messages === false) throw new ProviderError("The bot may not post in this channel.", 403, false, "permission");
    const keep: Record<string, string> = creds.fromBot ? { fromBot: creds.fromBot } : { botToken: creds.botToken };
    return [{ externalId: String(chat.id), handle: chat.username ? "@" + chat.username : String(chat.title), displayName: String(chat.title ?? chat.username), creds: keep, meta: (chat.username ? { username: String(chat.username) } : {}) as Record<string, string>, scopes: ["can_post_messages"], expiresAt: null }];
  },
  async publish(http, acct, post) {
    const token = tgToken(acct), chat_id = acct.externalId;
    const text = post.link && !post.text.includes(post.link) ? `${post.text}\n\n${post.link}` : post.text;
    let msgId: string;
    if (post.media.length > 1) {
      const media = post.media.map((m, i) => ({ type: m.kind === "video" ? "video" : "photo", media: m.url, ...(i === 0 ? { caption: text.slice(0, 1024) } : {}) }));
      const res = await tgCall(http, token, "sendMediaGroup", { chat_id, media }, true);
      msgId = String(res[0].message_id);
    } else if (post.media.length === 1) {
      const m = post.media[0];
      const res = await tgCall(http, token, m.kind === "video" ? "sendVideo" : "sendPhoto", { chat_id, [m.kind === "video" ? "video" : "photo"]: m.url, caption: text.slice(0, 1024) }, true);
      msgId = String(res.message_id);
    } else {
      const res = await tgCall(http, token, "sendMessage", { chat_id, text }, true);
      msgId = String(res.message_id);
    }
    return { externalId: msgId, url: tgUrl(acct, msgId), status: "published" };
  },
  async remove(http, acct, id) { await tgCall(http, tgToken(acct), "deleteMessage", { chat_id: acct.externalId, message_id: Number(id) }); },
};

// ── Discord ──────────────────────────────────────────────────────────────────────────────────────────────────────
function hook(url: string): string {
  const u = new URL(url);
  if (u.protocol !== "https:" || !/^(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)$/.test(u.hostname) || !/^\/api\/webhooks\/\d+\/[\w-]+$/.test(u.pathname)) {
    throw new ProviderError("Give a Discord webhook address (https://discord.com/api/webhooks/…).", 400, false, "config");
  }
  return `https://discord.com${u.pathname}`;
}
export const discord: NetworkModule = {
  id: "discord", label: "Discord (webhook)", auth: "webhook",
  api: { base: "https://discord.com/api/webhooks", version: "v10", docs: ["https://discord.com/developers/docs/resources/webhook#execute-webhook"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: false, nativeSchedule: false, delete: true, metrics: false,
    maxChars: 2000, counting: "utf16", maxMedia: 10,
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp"], maxBytes: 10 * 1_048_576 },
    videoSpec: { formats: ["mp4", "webm", "mov"], maxBytes: 10 * 1_048_576 },
  },
  appFields: [],
  connectFields: [{ key: "webhookUrl", secret: true, required: true, kind: "password", placeholder: "https://discord.com/api/webhooks/…" }],
  async identify(http, creds) {
    const url = hook(creds.webhookUrl);
    const r = ok(await http({ method: "GET", url }), "Webhook");
    return [{ externalId: String(r.json.id), handle: "#" + String(r.json.name), displayName: String(r.json.name), creds: { webhookUrl: url }, meta: { channelId: String(r.json.channel_id ?? "") }, scopes: ["webhook"], expiresAt: null }];
  },
  async publish(http, acct, post) {
    const url = hook(acct.creds.webhookUrl);
    const content = post.link && !post.text.includes(post.link) ? `${post.text}\n${post.link}` : post.text;
    const images = post.media.filter((m) => m.kind === "image"), videos = post.media.filter((m) => m.kind === "video");
    const files = [];
    for (const v of videos) files.push({ v, file: await fetchBytes(v.url, 10 * 1_048_576) });
    const payload = { content: content.slice(0, 2000), embeds: images.map((m) => ({ image: { url: m.url }, ...(m.alt ? { description: m.alt.slice(0, 200) } : {}) })), allowed_mentions: { parse: [] } };
    const r = files.length
      ? ok(await http({ method: "POST", url: `${url}?wait=true`, multipart: [{ name: "payload_json", value: JSON.stringify(payload) }, ...files.map((f, i) => ({ name: `files[${i}]`, value: f.file.bytes, filename: f.v.name ?? `video${i}.mp4`, type: f.v.mime }))] }), "Message", true)
      : ok(await http({ method: "POST", url: `${url}?wait=true`, json: payload }), "Message", true);
    const guild = r.json.guild_id ?? "@me";
    return { externalId: String(r.json.id), url: `https://discord.com/channels/${guild}/${r.json.channel_id}/${r.json.id}`, status: "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${hook(acct.creds.webhookUrl)}/messages/${id}` });
    if (r.status === 404) return { status: "deleted" };
    ok(r, "Status");
    return { status: "published" };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${hook(acct.creds.webhookUrl)}/messages/${id}` }), "Delete"); },
};

// ── WordPress ────────────────────────────────────────────────────────────────────────────────────────────────────
const site = (a: { creds: Record<string, string> }) => {
  const u = new URL(/^https?:\/\//.test(a.creds.site) ? a.creds.site : `https://${a.creds.site}`);
  if (u.protocol !== "https:") throw new ProviderError("The site must use https (application passwords need it).", 400, false, "config");
  return `${u.origin}${u.pathname.replace(/\/$/, "")}`;
};
const wpAuth = (a: { creds: Record<string, string> }) => ({ authorization: `Basic ${Buffer.from(`${a.creds.username}:${a.creds.appPassword.replace(/\s+/g, "")}`).toString("base64")}` });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Plain text → paragraphs (no HTML from the draft is trusted). */
export const toParagraphs = (s: string) => s.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("\n");
export const wordpress: NetworkModule = {
  id: "wordpress", label: "WordPress", auth: "app_password",
  api: { base: "https://<site>/wp-json/wp/v2", version: "wp/v2", docs: ["https://developer.wordpress.org/rest-api/reference/posts/#create-a-post", "https://developer.wordpress.org/rest-api/reference/media/#create-a-media-item"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: false, nativeSchedule: true, delete: true, metrics: false,
    maxChars: 100_000, counting: "chars", maxMedia: 10, title: { required: true, max: 200 },
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp", "avif"], maxBytes: 64 * 1_048_576 },
    videoSpec: { formats: ["mp4", "webm", "mov"], maxBytes: 256 * 1_048_576 },
    options: [{ key: "status", required: false, kind: "select", choices: ["publish", "draft"] }],
  },
  appFields: [],
  connectFields: [
    { key: "site", secret: false, required: true, kind: "url", placeholder: "https://monsite.fr" },
    { key: "username", secret: false, required: true, placeholder: "identifiant WordPress" },
    { key: "appPassword", secret: true, required: true, kind: "password", placeholder: "xxxx xxxx xxxx xxxx xxxx xxxx" },
  ],
  async identify(http, creds) {
    const base = site({ creds });
    const me = ok(await http({ method: "GET", url: `${base}/wp-json/wp/v2/users/me?context=edit`, headers: wpAuth({ creds }) }), "Profile");
    if (!(me.json.capabilities?.publish_posts)) throw new ProviderError("This WordPress user may not publish posts.", 403, false, "permission");
    return [{ externalId: `${new URL(base).host}#${me.json.id}`, handle: new URL(base).host, displayName: String(me.json.name), creds: { site: base, username: creds.username, appPassword: creds.appPassword }, scopes: ["publish_posts", "upload_files"], expiresAt: null }];
  },
  async publish(http, acct, post) {
    const base = site(acct), auth = wpAuth(acct);
    const ids: { id: number; url: string; kind: string; alt?: string }[] = [];
    for (const m of post.media) {
      const f = await fetchBytes(m.url, m.kind === "video" ? 256 * 1_048_576 : 64 * 1_048_576);
      const r = ok(await http({ method: "POST", url: `${base}/wp-json/wp/v2/media`, headers: { ...auth, "content-type": m.mime || f.type, "content-disposition": `attachment; filename="${(m.name ?? "media").replace(/[^\w.-]/g, "_")}"` }, body: f.bytes }), "Media");
      if (m.alt) await http({ method: "POST", url: `${base}/wp-json/wp/v2/media/${r.json.id}`, headers: auth, json: { alt_text: m.alt } }).catch(() => undefined);
      ids.push({ id: Number(r.json.id), url: String(r.json.source_url), kind: m.kind, alt: m.alt });
    }
    const body = [toParagraphs(post.text), post.link ? `<p><a href="${esc(post.link)}">${esc(post.link)}</a></p>` : "",
      ...ids.slice(1).map((x) => x.kind === "video" ? `<video controls src="${esc(x.url)}"></video>` : `<img src="${esc(x.url)}" alt="${esc(x.alt ?? "")}">`)].join("\n");
    const future = post.scheduledAt && Date.parse(post.scheduledAt) > Date.now() + 60_000;
    const r = ok(await http({ method: "POST", url: `${base}/wp-json/wp/v2/posts`, headers: auth, json: {
      title: post.title ?? "", content: body, status: post.options?.status === "draft" ? "draft" : future ? "future" : "publish",
      ...(future ? { date_gmt: new Date(post.scheduledAt!).toISOString().slice(0, 19) } : {}),
      ...(ids[0]?.kind === "image" ? { featured_media: ids[0].id } : {}),
    } }), "Post", true);
    return { externalId: String(r.json.id), url: r.json.link, status: r.json.status === "future" ? "scheduled" : "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${site(acct)}/wp-json/wp/v2/posts/${id}?context=edit`, headers: wpAuth(acct) });
    if (r.status === 404 || r.status === 410) return { status: "deleted" };
    ok(r, "Status");
    const s = r.json.status;
    return { status: s === "publish" ? "published" : s === "future" ? "scheduled" : s === "trash" ? "deleted" : "processing", url: r.json.link };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${site(acct)}/wp-json/wp/v2/posts/${id}`, headers: wpAuth(acct) }), "Delete"); },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${site(acct)}/wp-json/wp/v2/posts?${qs({ context: "edit", status: "publish,future,draft", after: new Date(since - 120_000).toISOString().slice(0, 19), per_page: 20 })}`, headers: wpAuth(acct) }), "Recent posts");
    const hit = (r.json ?? []).find((p: any) => (p.title?.raw ?? "") === (post.title ?? ""));
    return hit ? { externalId: String(hit.id), url: hit.link, status: "published" } : null;
  },
};

// ── Medium (legacy integration tokens) ───────────────────────────────────────────────────────────────────────────
const MD = "https://api.medium.com/v1";
export const medium: NetworkModule = {
  id: "medium", label: "Medium", auth: "token",
  api: { base: MD, version: "v1 (plus de nouveaux jetons depuis 2025)", docs: ["https://github.com/Medium/medium-api-docs", "https://help.medium.com/hc/en-us/articles/213480228"] },
  caps: {
    text: true, image: true, video: false, carousel: true, link: true, firstComment: false, nativeSchedule: false, delete: false, metrics: false,
    maxChars: 100_000, counting: "chars", maxMedia: 10, title: { required: true, max: 100 },
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif"], maxBytes: 25 * 1_048_576 },
  },
  appFields: [],
  connectFields: [{ key: "token", secret: true, required: true, kind: "password", placeholder: "Integration token (ancien)" }],
  async identify(http, creds) {
    const me = ok(await http({ method: "GET", url: `${MD}/me`, headers: { authorization: `Bearer ${creds.token}` } }), "Profile");
    return [{ externalId: String(me.json.data.id), handle: "@" + me.json.data.username, displayName: String(me.json.data.name), creds: { token: creds.token }, scopes: ["publishPost"], expiresAt: null }];
  },
  async publish(http, acct, post) {
    const content = [`# ${post.title ?? ""}`, post.text, ...post.media.map((m) => `![${m.alt ?? ""}](${m.url})`), post.link ?? ""].filter(Boolean).join("\n\n");
    const r = ok(await http({ method: "POST", url: `${MD}/users/${acct.externalId}/posts`, headers: { authorization: `Bearer ${acct.creds.token}` }, json: { title: post.title, contentFormat: "markdown", content, publishStatus: "public", ...(post.link ? { canonicalUrl: post.link } : {}) } }), "Post", true);
    return { externalId: String(r.json.data.id), url: r.json.data.url, status: "published" };
  },
};

// ── dev.to (Forem) ───────────────────────────────────────────────────────────────────────────────────────────────
const DEV = "https://dev.to/api";
const devH = (a: { creds: Record<string, string> }) => ({ "api-key": a.creds.apiKey, accept: "application/vnd.forem.api-v1+json" });
export const devto: NetworkModule = {
  id: "devto", label: "dev.to", auth: "api_key",
  api: { base: DEV, version: "Forem API v1", docs: ["https://developers.forem.com/api/v1#tag/articles/operation/createArticle"] },
  caps: {
    text: true, image: true, video: false, carousel: false, link: true, firstComment: false, nativeSchedule: false, delete: false, metrics: true,
    maxChars: 100_000, counting: "chars", maxMedia: 1, title: { required: true, max: 128 },
    imageSpec: { formats: ["jpg", "jpeg", "png", "gif", "webp"], maxBytes: 25 * 1_048_576 },
    options: [{ key: "tags", required: false, kind: "text" }],
  },
  appFields: [],
  connectFields: [{ key: "apiKey", secret: true, required: true, kind: "password", placeholder: "Clé d’API dev.to" }],
  async identify(http, creds) {
    const me = ok(await http({ method: "GET", url: `${DEV}/users/me`, headers: devH({ creds }) }), "Profile");
    return [{ externalId: String(me.json.id), handle: "@" + me.json.username, displayName: String(me.json.name), creds: { apiKey: creds.apiKey }, scopes: ["articles"], expiresAt: null }];
  },
  async publish(http, acct, post) {
    const tags = (post.options?.tags ?? "").split(/[\s,]+/).filter(Boolean).slice(0, 4);
    const r = ok(await http({ method: "POST", url: `${DEV}/articles`, headers: devH(acct), json: { article: { title: post.title, body_markdown: post.text + (post.link ? `\n\n${post.link}` : ""), published: true, tags, ...(post.media[0] ? { main_image: post.media[0].url } : {}) } } }), "Article", true);
    return { externalId: String(r.json.id), url: r.json.url, status: "published" };
  },
  async status(http, acct, id) {
    const r = await http({ method: "GET", url: `${DEV}/articles/${id}`, headers: devH(acct) });
    if (r.status === 404) return { status: "deleted" };
    ok(r, "Status");
    return { status: "published", url: r.json.url };
  },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${DEV}/articles/me/published?per_page=100`, headers: devH(acct) }), "Articles");
    const a = (r.json ?? []).find((x: any) => String(x.id) === id) ?? {};
    return { views: a.page_views_count ?? 0, reactions: a.public_reactions_count ?? 0, comments: a.comments_count ?? 0 };
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${DEV}/articles/me/all?per_page=10`, headers: devH(acct) }), "Recent articles");
    const hit = (r.json ?? []).find((x: any) => x.title === post.title && Date.parse(x.published_at ?? x.created_at ?? 0) >= since - 120_000);
    return hit ? { externalId: String(hit.id), url: hit.url, status: "published" } : null;
  },
};
