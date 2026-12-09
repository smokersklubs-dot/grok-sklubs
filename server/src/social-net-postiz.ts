/**
 * Social Studio — two providers that are not a network:
 *  - Postiz (optional): a SEPARATE Postiz instance the owner runs or subscribes to, reached server-side through its
 *    documented public REST API with the owner's API key (https://docs.postiz.com/public-api/introduction). Each channel
 *    connected in that Postiz becomes one account here. Nothing of Postiz's code (AGPL-3.0) is in Sklubot: only HTTP calls.
 *    Postiz limits its public API to 30 requests per hour: the publisher's rate limiter knows it.
 *  - Sandbox (« Bac à sable local »): a provider simulated inside the server, for development, the automated end-to-end
 *    test and demonstrations. It exists only when SOCIAL_SANDBOX=1, says so everywhere, and never reaches a network.
 */
import { createHash, randomUUID } from "node:crypto";
import { ok, qs } from "./social-http.js";
import { AmbiguousError, ProviderError, type AccountCtx, type NetworkModule, type PostPayload } from "./social-types.js";

const base = (a: { creds: Record<string, string> }) => {
  const raw = (a.creds.baseUrl || "https://api.postiz.com/public/v1").replace(/\/$/, "");
  const u = new URL(raw);
  if (u.protocol !== "https:") throw new ProviderError("The Postiz address must use https.", 400, false, "config");
  return raw;
};
const pzH = (a: { creds: Record<string, string> }) => ({ authorization: a.creds.apiKey });

export const postiz: NetworkModule = {
  id: "postiz", label: "Postiz (instance séparée)", auth: "api_key",
  api: { base: "https://api.postiz.com/public/v1", version: "public/v1", docs: ["https://docs.postiz.com/public-api/introduction", "https://docs.postiz.com/public-api/posts/create", "https://docs.postiz.com/public-api/integrations/list"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: false, nativeSchedule: true, delete: true, metrics: true,
    maxChars: 5000, counting: "chars", maxMedia: 10,
  },
  appFields: [],
  connectFields: [
    { key: "baseUrl", secret: false, required: false, kind: "url", placeholder: "https://api.postiz.com/public/v1" },
    { key: "apiKey", secret: true, required: true, kind: "password", placeholder: "Clé d’API Postiz" },
  ],
  async identify(http, creds) {
    const r = ok(await http({ method: "GET", url: `${base({ creds })}/integrations`, headers: pzH({ creds }) }), "Postiz channels");
    const keep = { baseUrl: base({ creds }), apiKey: creds.apiKey };
    return (Array.isArray(r.json) ? r.json : []).filter((i: any) => !i.disabled).map((i: any) => ({
      externalId: String(i.id), handle: `${i.identifier} · ${i.profile ?? i.name}`, displayName: String(i.name), creds: keep,
      meta: { identifier: String(i.identifier) }, scopes: ["public API"], expiresAt: null,
    }));
  },
  async publish(http, acct, post) {
    const image = [];
    for (const m of post.media) {
      const u = ok(await http({ method: "POST", url: `${base(acct)}/upload-from-url`, headers: pzH(acct), json: { url: m.url } }), "Postiz upload");
      image.push({ id: String(u.json.id), path: String(u.json.path), ...(m.alt ? { alt: m.alt } : {}) });
    }
    const content = post.link && !post.text.includes(post.link) ? `${post.text}\n${post.link}` : post.text;
    const r = ok(await http({ method: "POST", url: `${base(acct)}/posts`, headers: pzH(acct), json: {
      type: "now", date: new Date().toISOString(), shortLink: false, tags: [],
      posts: [{ integration: { id: acct.externalId }, value: [{ content, image }], settings: { __type: acct.meta.identifier, ...(post.title ? { title: post.title } : {}) } }],
    } }), "Postiz post", true);
    const first = Array.isArray(r.json) ? r.json[0] : null;
    if (!first?.postId) throw new ProviderError("Postiz did not return the post id.", 502, false);
    return { externalId: String(first.postId), status: "processing" };
  },
  async status(http, acct, id) {
    const day = 86_400_000;
    const r = ok(await http({ method: "GET", url: `${base(acct)}/posts?${qs({ startDate: new Date(Date.now() - 30 * day).toISOString(), endDate: new Date(Date.now() + 30 * day).toISOString() })}`, headers: pzH(acct) }), "Postiz posts");
    const p = (r.json?.posts ?? []).find((x: any) => String(x.id) === id);
    if (!p) return { status: "unknown" };
    return { status: p.state === "PUBLISHED" ? "published" : p.state === "ERROR" ? "failed" : "scheduled", url: p.releaseURL || undefined, detail: p.error ?? undefined };
  },
  async remove(http, acct, id) { ok(await http({ method: "DELETE", url: `${base(acct)}/posts/${id}`, headers: pzH(acct) }), "Postiz delete"); },
  async metrics(http, acct, id) {
    const r = ok(await http({ method: "GET", url: `${base(acct)}/analytics/post/${id}?date=30`, headers: pzH(acct) }), "Postiz analytics");
    return Object.fromEntries((r.json ?? []).map((m: any) => [String(m.label), Number(m.total ?? (m.data ?? []).reduce((n: number, d: any) => n + Number(d.total ?? 0), 0))]));
  },
  async find(http, acct, post, since) {
    const r = ok(await http({ method: "GET", url: `${base(acct)}/posts?${qs({ startDate: new Date(since - 3_600_000).toISOString(), endDate: new Date(Date.now() + 3_600_000).toISOString() })}`, headers: pzH(acct) }), "Postiz posts");
    const hit = (r.json?.posts ?? []).find((x: any) => x.integration?.id === acct.externalId && String(x.content ?? "").startsWith(post.text.slice(0, 200)));
    return hit ? { externalId: String(hit.id), url: hit.releaseURL || undefined, status: "processing" } : null;
  },
};

// ── Sandbox ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const sandboxEnabled = () => process.env.SOCIAL_SANDBOX === "1";
interface SandboxPost { id: string; account: string; text: string; at: number; deleted: boolean; likes: number }
/** The simulated network's own memory, and what it should do on the next publish (tests and the e2e). */
export const sandboxState = { posts: [] as SandboxPost[], failNext: [] as ("timeout-after-send" | "timeout-before-send" | "rate-limit" | "refuse")[], calls: 0 };
const sbUrl = (id: string) => `https://sandbox.sklubot.invalid/p/${id}`;
export const sandbox: NetworkModule = {
  id: "sandbox", label: "Bac à sable local", auth: "local",
  api: { base: "local", version: "1", docs: ["docs/SOCIAL-RESEAUX.md#bac-a-sable"] },
  caps: {
    text: true, image: true, video: true, carousel: true, link: true, firstComment: true, nativeSchedule: false, delete: true, metrics: true,
    maxChars: 500, counting: "chars", maxMedia: 4,
    imageSpec: { formats: ["jpg", "jpeg", "png", "webp", "gif"], maxBytes: 10 * 1_048_576 },
    videoSpec: { formats: ["mp4", "webm"], maxBytes: 100 * 1_048_576 },
  },
  appFields: [],
  connectFields: [{ key: "name", secret: false, required: true, placeholder: "Compte de test" }],
  async identify(_http, creds) {
    if (!sandboxEnabled()) throw new ProviderError("The local sandbox is off on this server (SOCIAL_SANDBOX=1).", 400, false, "config");
    const id = "sb_" + createHash("sha256").update(creds.name + (creds.ownerId ?? "")).digest("hex").slice(0, 12);
    return [{ externalId: id, handle: "@" + creds.name.replace(/\s+/g, "_").toLowerCase(), displayName: creds.name, creds: { token: randomUUID() }, scopes: ["sandbox.write", "sandbox.read"], expiresAt: null }];
  },
  async publish(_http, acct: AccountCtx, post: PostPayload) {
    sandboxState.calls++;
    const fail = sandboxState.failNext.shift();
    if (fail === "timeout-before-send") throw new AmbiguousError("No answer before the timeout.");
    if (fail === "rate-limit") throw new ProviderError("Sandbox: too many requests.", 429, true, "rate_limit");
    if (fail === "refuse") throw new ProviderError("Sandbox: refused.", 400, false);
    const id = "sbp_" + randomUUID().slice(0, 8);
    sandboxState.posts.push({ id, account: acct.externalId, text: post.text, at: Date.now(), deleted: false, likes: 0 });
    // The post exists on the network, but the answer never comes back.
    if (fail === "timeout-after-send") throw new AmbiguousError("No answer before the timeout.");
    return { externalId: id, url: sbUrl(id), status: "published" };
  },
  async status(_http, _acct, id) {
    const p = sandboxState.posts.find((x) => x.id === id);
    return !p ? { status: "unknown" } : p.deleted ? { status: "deleted" } : { status: "published", url: sbUrl(id) };
  },
  async remove(_http, _acct, id) { const p = sandboxState.posts.find((x) => x.id === id); if (p) p.deleted = true; },
  async metrics(_http, _acct, id) { const p = sandboxState.posts.find((x) => x.id === id); return { likes: p?.likes ?? 0 }; },
  async find(_http, acct, post, since) {
    const p = sandboxState.posts.find((x) => x.account === acct.externalId && x.text === post.text && x.at >= since - 1000 && !x.deleted);
    return p ? { externalId: p.id, url: sbUrl(p.id), status: "published" } : null;
  },
};
