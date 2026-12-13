/**
 * Social Studio — the shapes every network module shares (docs/SOCIAL-RESEAUX.md).
 *
 * One module per network, each on that network's OFFICIAL API (no scraping, no unofficial client). A module says what
 * the network accepts (capabilities), how an account is connected (OAuth 2 with PKCE where the network supports it, an
 * app password, a bot token, a webhook…), and how a post is published, read back, deleted and measured. Nothing here
 * holds a secret: credentials live sealed in social_accounts / social_apps (datakey.ts) and are opened only for a call.
 *
 * Clean-room: written from each network's public documentation. No code from Postiz (AGPL-3.0) or n8n.
 */

export const NETWORK_IDS = [
  "facebook", "instagram", "instagram_login", "threads", "linkedin", "linkedin_page", "x", "tiktok", "youtube",
  "pinterest", "reddit", "bluesky", "mastodon", "telegram", "discord", "google_business", "wordpress", "medium",
  "devto", "nostr", "postiz", "sandbox",
] as const;
export type NetworkId = (typeof NETWORK_IDS)[number];
export const isNetworkId = (v: unknown): v is NetworkId => typeof v === "string" && (NETWORK_IDS as readonly string[]).includes(v);

/** How an account of this network is connected. */
export type AuthKind = "oauth2" | "app_password" | "token" | "webhook" | "keypair" | "api_key" | "local";

export interface MediaSpec { formats: string[]; maxBytes: number; maxSeconds?: number; minSeconds?: number; ratio?: string }

/** What a network accepts. Every limit is from the network's documentation (see `docs` of the module). */
export interface Capabilities {
  text: boolean; image: boolean; video: boolean; carousel: boolean; link: boolean;
  /** A first comment posted right after the post (same API, same token). */
  firstComment: boolean;
  /** The network schedules itself (we still hold the approval); otherwise Sklubot's scheduler publishes at the time. */
  nativeSchedule: boolean;
  delete: boolean;
  /** Metrics the API grants with the scopes asked; false = « indisponible » in the UI, never a made-up number. */
  metrics: boolean;
  maxChars: number;
  /** How characters are counted: plain code points, graphemes (Bluesky), X's weighted count (URLs 23, CJK 2). */
  counting: "chars" | "graphemes" | "x-weighted" | "utf16";
  maxMedia: number;
  requiresMedia?: "image" | "video" | "any";
  title?: { required: boolean; max: number };
  imageSpec?: MediaSpec; videoSpec?: MediaSpec;
  /** Options the composer asks for this network (subreddit, Pinterest board, TikTok privacy…). */
  options?: { key: string; required: boolean; kind: "text" | "select"; choices?: string[] }[];
}

/** What the owner fills to connect: an app's keys (once per network) or an account's own secret. */
export interface FieldSpec { key: string; secret: boolean; required: boolean; kind?: "text" | "url" | "password" | "textarea"; placeholder?: string }

export interface OAuthSpec {
  authorizeUrl: string; tokenUrl: string; scopes: string[]; pkce: boolean;
  scopeSep?: string;
  /** How the client authenticates at the token endpoint. */
  tokenAuth: "basic" | "body";
  extraAuthParams?: Record<string, string>;
  /** TikTok calls the client id `client_key`. */
  clientIdParam?: string;
  revokeUrl?: string;
}

export interface MediaRef { url: string; kind: "image" | "video"; mime: string; bytes?: number; width?: number; height?: number; seconds?: number; alt?: string; name?: string }

/** One post as one network receives it (the variant of a post for one account). */
export interface PostPayload {
  text: string; title?: string; link?: string; media: MediaRef[]; firstComment?: string;
  options?: Record<string, string>;
  /** ISO time when the network schedules natively (nativeSchedule). */
  scheduledAt?: string | null;
  /** The delivery's own fixed time (ms), the same on every try: lets a network build the very same post again (Nostr). */
  stableTime?: number;
}

/** An account as a module sees it during one call: its opened credentials and the owner's app keys for the network. */
export interface AccountCtx {
  id: string; ownerId: string; network: NetworkId; externalId: string; handle: string;
  meta: Record<string, string>;
  creds: Record<string, string>;
  app: Record<string, string>;
}

export interface PublishResult { externalId: string; url?: string; status: "published" | "processing" | "scheduled" }
export interface RemoteStatus { status: "published" | "processing" | "scheduled" | "failed" | "deleted" | "unknown"; url?: string; detail?: string }
/** A connected identity (an OAuth grant can give several: Facebook pages, LinkedIn organisations…). */
export interface Identity { externalId: string; handle: string; displayName: string; creds: Record<string, string>; meta?: Record<string, string>; scopes?: string[]; expiresAt?: number | null }

/** The HTTP the modules use: injectable (tests replay recorded fixtures), guarded by default (social-http.ts). */
export interface HttpReq { method: string; url: string; headers?: Record<string, string>; json?: unknown; form?: Record<string, string>; body?: Buffer | string; multipart?: { name: string; value: string | Buffer; filename?: string; type?: string }[]; timeoutMs?: number }
export interface HttpRes { status: number; headers: Record<string, string>; json: any; text: string }
export type Http = (req: HttpReq) => Promise<HttpRes>;

export interface NetworkModule {
  id: NetworkId;
  label: string;
  auth: AuthKind;
  /** Official API base and pinned version, and the documentation the module was written from. */
  api: { base: string; version: string; docs: string[] };
  caps: Capabilities;
  /** What the owner's developer app gives (client id/secret, instance…): kept sealed per owner in social_apps. */
  appFields: FieldSpec[];
  /** What connecting one account asks (non-OAuth networks: handle + app password, bot token, webhook…). */
  connectFields: FieldSpec[];
  oauth?: (app: Record<string, string>) => OAuthSpec;
  /** After OAuth: the identities the grant gives. Non-OAuth: checks the fields with a real identity call. */
  identify(http: Http, creds: Record<string, string>, app: Record<string, string>): Promise<Identity[]>;
  publish(http: Http, acct: AccountCtx, post: PostPayload, idemKey: string): Promise<PublishResult>;
  status?(http: Http, acct: AccountCtx, externalId: string): Promise<RemoteStatus>;
  remove?(http: Http, acct: AccountCtx, externalId: string): Promise<void>;
  metrics?(http: Http, acct: AccountCtx, externalId: string): Promise<Record<string, number>>;
  /**
   * Reconciliation after an ambiguous outcome (timeout, connection cut after sending): looks among the account's recent
   * posts for this one (same text, after `since`). null = surely not there. Throws when it cannot tell.
   */
  find?(http: Http, acct: AccountCtx, post: PostPayload, since: number): Promise<PublishResult | null>;
  refresh?(http: Http, acct: AccountCtx): Promise<{ creds: Record<string, string>; expiresAt?: number | null }>;
  revoke?(http: Http, acct: AccountCtx): Promise<void>;
  /** The network itself deduplicates with this key (Mastodon's Idempotency-Key): a retry is always safe. */
  idempotentRetry?: boolean;
}

/** A refusal from the network that will not change on retry (bad request, permission). */
export class ProviderError extends Error {
  constructor(message: string, public readonly status: number, public readonly retryable: boolean, public readonly code = "provider") { super(message); }
}
/** The request may or may not have reached the network (timeout, connection reset after sending). */
export class AmbiguousError extends Error { constructor(message: string) { super(message); } }
