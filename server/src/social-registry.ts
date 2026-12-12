/**
 * Social Studio — every network module, its rate limits and what the owner must set up first (docs/SOCIAL-RESEAUX.md).
 * `describe()` is what the browser sees: capabilities, scopes, fields to fill — never a credential.
 */
import { bluesky, mastodon } from "./social-net-fediverse.js";
import { devto, discord, medium, telegram, wordpress } from "./social-net-chat.js";
import { facebook, instagram, instagramLogin, threads } from "./social-net-meta.js";
import { linkedin, linkedinPage, x } from "./social-net-linkedin-x.js";
import { nostr } from "./social-net-nostr.js";
import { pinterest, reddit } from "./social-net-pins.js";
import { postiz, sandbox, sandboxEnabled } from "./social-net-postiz.js";
import { googleBusiness, tiktok, youtube } from "./social-net-video.js";
import type { NetworkId, NetworkModule } from "./social-types.js";

export const NETWORKS: Record<NetworkId, NetworkModule> = {
  facebook, instagram, instagram_login: instagramLogin, threads, linkedin, linkedin_page: linkedinPage, x, tiktok, youtube,
  pinterest, reddit, bluesky, mastodon, telegram, discord, google_business: googleBusiness, wordpress, medium, devto, nostr,
  postiz, sandbox,
};

/** Per account: at most `perDay` publishes in 24 h, and `minGapMs` between two (from each network's documented limits). */
export const RATE: Partial<Record<NetworkId, { perDay: number; minGapMs: number }>> = {
  instagram: { perDay: 100, minGapMs: 60_000 }, instagram_login: { perDay: 100, minGapMs: 60_000 },
  threads: { perDay: 250, minGapMs: 30_000 }, x: { perDay: 50, minGapMs: 60_000 }, tiktok: { perDay: 15, minGapMs: 120_000 },
  youtube: { perDay: 6, minGapMs: 300_000 }, reddit: { perDay: 20, minGapMs: 600_000 }, pinterest: { perDay: 100, minGapMs: 30_000 },
  linkedin: { perDay: 100, minGapMs: 60_000 }, linkedin_page: { perDay: 100, minGapMs: 60_000 }, google_business: { perDay: 20, minGapMs: 60_000 },
  postiz: { perDay: 200, minGapMs: 360_000 }, bluesky: { perDay: 300, minGapMs: 10_000 }, medium: { perDay: 10, minGapMs: 600_000 }, devto: { perDay: 10, minGapMs: 300_000 },
};
export const rateOf = (id: NetworkId) => RATE[id] ?? { perDay: 200, minGapMs: 5_000 };

/** What still blocks a network even with keys (the UI shows it next to the network; the guide explains it). */
export const SETUP_NOTE: Partial<Record<NetworkId, string>> = {
  facebook: "metaReview", instagram: "metaReview", instagram_login: "metaReview", threads: "metaReview",
  linkedin_page: "linkedinCommunity", tiktok: "tiktokAudit", youtube: "googleVerify", google_business: "gbpAccess",
  medium: "mediumClosed", pinterest: "pinterestTrial", x: "xTier", reddit: "redditRules",
};

export function available(id: NetworkId): boolean { return id !== "sandbox" || sandboxEnabled(); }

export function describe(id: NetworkId) {
  const m = NETWORKS[id];
  const oauth = m.oauth?.({});
  return {
    id, label: m.label, auth: m.auth, caps: m.caps, api: m.api,
    scopes: oauth?.scopes ?? [], pkce: !!oauth?.pkce,
    appFields: m.appFields, connectFields: m.connectFields,
    can: { status: !!m.status, remove: !!m.remove && m.caps.delete, metrics: !!m.metrics && m.caps.metrics, reconcile: !!m.find || !!m.idempotentRetry },
    rate: rateOf(id), note: SETUP_NOTE[id] ?? null, guide: `docs/SOCIAL-RESEAUX.md#${id.replace(/_/g, "-")}`,
  };
}
export type NetworkInfo = ReturnType<typeof describe>;
