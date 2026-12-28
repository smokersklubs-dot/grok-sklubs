/**
 * Social Studio — OAuth 2.0 authorization code flow for the networks that use it (RFC 6749), with PKCE S256 (RFC 7636)
 * where the network supports it. The owner's own developer app keys (social_apps) are used; the state is single-use,
 * bound to the signed-in owner and valid 10 minutes; the PKCE verifier waits sealed in the database.
 * Redirect address to register in every developer console: <PUBLIC_URL>/api/social/oauth/callback
 */
import { createHash, randomBytes } from "node:crypto";
import { config } from "./config.js";
import { ok } from "./social-http.js";
import { NETWORKS } from "./social-registry.js";
import { socialRemoteNetworkAllowed } from "./social-local-policy.js";
import { SocialError, type SocialStore } from "./social-store.js";
import type { Http, NetworkId } from "./social-types.js";

const requireNetwork = (network: NetworkId) => {
  if (!socialRemoteNetworkAllowed(network)) throw new SocialError(403, "This social network is not enabled.", "network_disabled");
};
export const redirectUri = () => `${config.publicUrl}/api/social/oauth/callback`;
export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export function authorizeUrl(store: SocialStore, ownerId: string, network: NetworkId): string {
  requireNetwork(network);
  const mod = NETWORKS[network];
  if (!mod.oauth) throw new SocialError(400, "This network does not connect with OAuth.", "not_oauth");
  if (!store.apps.configured(ownerId, network)) throw new SocialError(409, "Set up this network's developer app first.", "app_missing");
  const app = store.apps.keys(ownerId, network);
  const spec = mod.oauth(app);
  const verifier = randomBytes(48).toString("base64url");
  const state = store.oauth.begin(ownerId, network, verifier);
  const params = new URLSearchParams({
    [spec.clientIdParam ?? "client_id"]: app.clientId, redirect_uri: redirectUri(), response_type: "code",
    scope: spec.scopes.join(spec.scopeSep ?? " "), state, ...(spec.extraAuthParams ?? {}),
  });
  if (spec.pkce) { params.set("code_challenge", pkceChallenge(verifier)); params.set("code_challenge_method", "S256"); }
  return `${spec.authorizeUrl}?${params.toString()}`;
}

/** Exchanges the code, asks the network who signed in, and keeps every identity the grant gives (pages, channels…). */
export async function finishOAuth(store: SocialStore, http: Http, ownerId: string, q: { state?: string; code?: string; error?: string; error_description?: string }) {
  const pending = q.state ? store.oauth.take(ownerId, q.state) : null;
  if (!pending) throw new SocialError(400, "This sign-in link expired or was already used. Start again from Social Studio.", "bad_state");
  if (q.error || !q.code) throw new SocialError(400, `The network refused: ${q.error_description || q.error || "no code"}`, "refused");
  requireNetwork(pending.network);
  const mod = NETWORKS[pending.network];
  const app = store.apps.keys(ownerId, pending.network);
  const spec = mod.oauth!(app);
  const form: Record<string, string> = { grant_type: "authorization_code", code: q.code, redirect_uri: redirectUri(), [spec.clientIdParam ?? "client_id"]: app.clientId };
  const headers: Record<string, string> = { accept: "application/json" };
  if (spec.tokenAuth === "basic") headers.authorization = `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString("base64")}`;
  else form.client_secret = app.clientSecret;
  if (spec.pkce) form.code_verifier = pending.verifier;
  const checked: Http = request => { requireNetwork(pending.network); return http(request); };
  const tok = ok(await checked({ method: "POST", url: spec.tokenUrl, headers, form }), "Token exchange").json ?? {};
  const access = tok.access_token ?? tok.data?.access_token;
  if (!access) throw new SocialError(502, "The network gave no access token.", "no_token");
  const creds: Record<string, string> = { accessToken: String(access) };
  if (tok.refresh_token) creds.refreshToken = String(tok.refresh_token);
  if (tok.expires_in) creds.expiresIn = String(tok.expires_in);
  requireNetwork(pending.network);
  const ids = await mod.identify(checked, creds, app);
  requireNetwork(pending.network);
  if (!ids.length) throw new SocialError(400, "Connected, but this sign-in gives access to no page, account or channel that can publish.", "no_identity");
  const granted = typeof tok.scope === "string" ? tok.scope.split(/[\s,]+/).filter(Boolean) : spec.scopes;
  return ids.map((idn) => store.accounts.upsert(ownerId, pending.network, { ...idn, scopes: idn.scopes ?? granted }));
}

/** Non-OAuth networks: the fields are checked with a real identity call before anything is kept. */
export async function connectWithFields(store: SocialStore, http: Http, ownerId: string, network: NetworkId, input: Record<string, unknown>) {
  requireNetwork(network);
  const mod = NETWORKS[network];
  if (mod.oauth) throw new SocialError(400, "This network connects with its sign-in page.", "oauth_only");
  const creds: Record<string, string> = { ownerId };
  for (const f of mod.connectFields) {
    const v = input[f.key];
    if (typeof v === "string" && v.trim()) creds[f.key] = v.trim().slice(0, 4000);
    else if (f.required) throw new SocialError(400, `${f.key} is required.`, "missing_field");
  }
  const checked: Http = request => { requireNetwork(network); return http(request); };
  const ids = await mod.identify(checked, creds, store.apps.keys(ownerId, network));
  requireNetwork(network);
  if (!ids.length) throw new SocialError(400, "Nothing to publish to was found with these details.", "no_identity");
  return ids.map((idn) => store.accounts.upsert(ownerId, network, idn));
}
