/**
 * Social Studio — the local sandbox (« Bac à sable local »): a provider simulated inside the server, for development, the
 * automated end-to-end test and demonstrations. It exists only when SOCIAL_SANDBOX=1, says so everywhere, and never
 * reaches a network.
 */
import { createHash, randomUUID } from "node:crypto";
import { AmbiguousError, ProviderError, type AccountCtx, type NetworkModule, type PostPayload } from "./social-types.js";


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
