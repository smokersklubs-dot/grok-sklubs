import { mcpResult, type ConnectorToolResult } from "./connector-structured-result.js";
import { beginGithubSetup, GITHUB_READ_URL, GITHUB_WRITE_URL } from "./githubapp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { auth, discoverOAuthProtectedResourceMetadata, UnauthorizedError, type OAuthClientProvider, type OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { q } from "./db.js";
import { emit } from "./bus.js";
import { seal, unseal } from "./auth.js";
import { config } from "./config.js";
import { audit, newId, now, randomToken, rowScope, sha256 } from "./store.js"; import { connectorAllowedFor } from "./connectorbots.js"; import { watchAppEvents } from "./appevents.js"; import { callWithElicitation, watchElicitation } from "./mcpelicit.js";
import type { ToolSpec } from "./llm/types.js";
import type { Connector, ConnectorAuth } from "./shared.js";
import { fetchProblem, guardedFetch } from "./net.js";
import { connectWithFallback, fetchForConnector, privateConnectors } from "./mcptransport.js"; import { downLine, noteCallFailure } from "./connectorhealth.js";

/**
 * A connector is a remote tool server speaking the open Model Context Protocol over HTTP.
 * Any app that offers such an endpoint (many do, directly or through a gateway) can be plugged in.
 *
 * Three ways to prove who we are: nothing, an access token the user pasted, or an OAuth sign-in
 * following the MCP authorization spec (https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization):
 * protected-resource and authorization-server metadata discovery, PKCE, and dynamic client
 * registration when the server offers it — all driven by the SDK's own `auth()`.
 */

interface LiveConnector { client: Client; provider: ConnectorOAuth | null; tools: { name: string; description: string; readOnly: boolean; destructive: boolean; schema: ToolSpec["inputSchema"] }[] }
interface Entry { record: ConnectorRecord; live: LiveConnector | null; error: string | null; connecting: Promise<void> | null; needsAuth: boolean; failedAt?: number; errorStatus?: number; /** L51: when its tool calls last failed for want of an answer (connectorhealth.ts). */ callFailures?: number[]; /** The app answered 404/410 at its address: it is gone, its saved tools are not offered. */ gone?: boolean; /** L51 marked it down after calls got no answer: its saved tools are not offered either. */ downByCalls?: boolean }
interface ConnectorRecord { id: string; userId: string; name: string; url: string; tokenEnc: string | null; auth: ConnectorAuth }
type LiveTool = LiveConnector["tools"][number];

const entries = new Map<string, Entry>();
const authOf = (r: any): ConnectorAuth => (r.auth === "oauth" ? "oauth" : r.token_enc ? "token" : "none");
const toRecord = (r: any): ConnectorRecord => ({ id: r.id, userId: r.user_id, name: r.name, url: r.url, tokenEnc: r.token_enc, auth: authOf(r) });

const READ_WORDS = new Set(["get", "list", "search", "fetch", "find", "read", "retrieve", "query", "lookup", "check", "describe", "view", "count", "show"]);
/** A tool is treated as read-only when the server says so, or when its name reads like a lookup. */
export function looksReadOnly(name: string, hint?: boolean): boolean {
  // Arbitrary code execution is not read-only, even if a remote tool claims it is.
  if (/^execute_code$/i.test(name)) return false;
  if (/^(?:make_(?:conversation_)?call|buy_number|send_message|COMPOSIO_(?:MULTI_EXECUTE_TOOL|REMOTE_(?:BASH_TOOL|WORKBENCH)|MANAGE_CONNECTIONS))$/i.test(name)) return false;
  if (hint !== undefined) return hint;
  return name.split(/[^a-zA-Z0-9]+|(?<=[a-z])(?=[A-Z])/).some((word) => READ_WORDS.has(word.toLowerCase()));
}

/**
 * MCP ToolAnnotations (https://modelcontextprotocol.io/specification/2025-06-18/server/tools): `destructiveHint` "may
 * perform destructive updates", meaningful only when `readOnlyHint` is false. Its default is true, but most servers
 * never set it, so only an explicit true counts. Hints come from an untrusted server: this only ever ADDS the
 * "irreversible" warning on a card (agent/irreversible.ts), it never lets anything through.
 */
export function destructiveHint(a: { readOnlyHint?: boolean; destructiveHint?: boolean } | undefined): boolean {
  return a?.readOnlyHint !== true && a?.destructiveHint === true;
}

// ── OAuth ────────────────────────────────────────────────────────────────────

/** Where providers send the browser back after sign-in. Must be registered as is with apps that need a client ID. */
export const oauthRedirectUri = () => `${config.publicUrl}/api/connectors/oauth/callback`;

/** Everything OAuth keeps for one connector, sealed as a whole in connectors.oauth_enc. Never sent to the browser. */
interface OAuthData {
  tokens?: OAuthTokens; savedAt?: number;
  client?: OAuthClientInformationMixed; manualClient?: boolean;
  discovery?: OAuthDiscoveryState;
}
function loadOAuth(id: string): OAuthData {
  const r = q.get<{ oauth_enc: string | null }>("SELECT oauth_enc FROM connectors WHERE id = ?", id);
  const plain = r?.oauth_enc ? unseal(r.oauth_enc) : null;
  try { return plain ? (JSON.parse(plain) as OAuthData) : {}; } catch { return {}; }
}
function saveOAuth(id: string, change: (d: OAuthData) => OAuthData) {
  const next = change(loadOAuth(id));
  q.run("UPDATE connectors SET oauth_enc = ? WHERE id = ?", Object.keys(next).length ? seal(JSON.stringify(next)) : null, id);
}
/** Expired, or about to: refresh a little before the end (a tenth of the lifetime, at most 30 s). */
function tokenExpired(d: OAuthData): boolean {
  const life = Number(d.tokens?.expires_in);
  if (!d.tokens || !d.savedAt || !Number.isFinite(life) || life <= 0) return false;
  return now() >= d.savedAt + life * 1000 - Math.min(30_000, life * 100);
}

type ProviderMode = { kind: "background" } | { kind: "start"; state: string } | { kind: "callback"; verifier: string };

/**
 * The SDK's OAuthClientProvider, backed by the sealed per-connector record.
 * "background": used by live connections; it refreshes tokens, and when a new sign-in would be needed
 * it only notes it (no browser here). "start" captures the authorization URL and PKCE verifier.
 * "callback" hands the verifier back to exchange the code.
 */
class ConnectorOAuth implements OAuthClientProvider {
  authorizeUrl: URL | null = null;
  verifier: string | null = null;
  needsSignIn = false;
  constructor(private readonly id: string, private readonly mode: ProviderMode) {}
  get redirectUrl() { return oauthRedirectUri(); }
  get clientMetadata(): OAuthClientMetadata {
    // RFC 7591 client metadata, used only for dynamic registration. A public client: PKCE, no secret.
    return { client_name: "Sklubot", redirect_uris: [oauthRedirectUri()], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }
  state() { return this.mode.kind === "start" ? this.mode.state : randomToken(24); }
  clientInformation() { return loadOAuth(this.id).client; }
  saveClientInformation(client: OAuthClientInformationMixed) { saveOAuth(this.id, (d) => ({ ...d, client })); }
  tokens() { return loadOAuth(this.id).tokens; }
  saveTokens(tokens: OAuthTokens) { saveOAuth(this.id, (d) => ({ ...d, tokens, savedAt: now() })); }
  redirectToAuthorization(url: URL) {
    if (this.mode.kind === "start") this.authorizeUrl = url;
    else this.needsSignIn = true;
  }
  saveCodeVerifier(verifier: string) { this.verifier = verifier; }
  codeVerifier() {
    if (this.mode.kind !== "callback") throw new Error("no sign-in is under way");
    return this.mode.verifier;
  }
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    saveOAuth(this.id, (d) => {
      const keepClient = d.manualClient; // a client ID the user pasted stays until they change it
      const out = { ...d };
      if (scope === "all" || scope === "tokens") { delete out.tokens; delete out.savedAt; }
      if (scope === "all" || scope === "discovery") delete out.discovery;
      if ((scope === "all" || scope === "client") && !keepClient) { delete out.client; delete out.manualClient; }
      return out;
    });
  }
  saveDiscoveryState(state: OAuthDiscoveryState) { saveOAuth(this.id, (d) => ({ ...d, discovery: state })); }
  discoveryState() { return loadOAuth(this.id).discovery; }
}

/** An OAuth failure in a few safe words: the standard error code when there is one, never the server's own text. */
function oauthProblem(err: unknown): string {
  const code = (err as { errorCode?: unknown })?.errorCode;
  return typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? `the sign-in server answered "${code}"` : "the sign-in server gave an unexpected answer";
}

/** Raised by startSignIn when the app has no dynamic registration and the user has not given a client ID yet. */
export class NeedsClientIdError extends Error {}

function markNeedsAuth(entry: Entry, why: string) {
  const was = entry.needsAuth;
  entry.live = null; entry.needsAuth = true; entry.error = null;
  if (!was && why) audit(entry.record.userId, "apps", `${entry.record.name} needs signing in again (${why})`);
}

// ── Connections ──────────────────────────────────────────────────────────────

async function connect(entry: Entry) {
  const { record } = entry;
  let provider: ConnectorOAuth | null = null;
  let headers: Record<string, string> | undefined;
  if (record.auth === "oauth") {
    const data = loadOAuth(record.id);
    // Never signed in (or signed out): nothing to try until the user signs in.
    if (!data.tokens) { entry.live = null; entry.needsAuth = true; entry.error = null; return; }
    provider = new ConnectorOAuth(record.id, { kind: "background" });
    if (tokenExpired(data)) {
      try { await auth(provider, { serverUrl: record.url, fetchFn: guardedFetch }); } catch { provider.needsSignIn = true; }
      if (provider.needsSignIn) return markNeedsAuth(entry, "the sign-in could not be renewed");
    }
    // Every request to the app — and to its sign-in servers — goes through the guarded fetch: public addresses only.
  } else {
    const token = record.tokenEnc ? unseal(record.tokenEnc) : null;
    if (token) headers = { authorization: `Bearer ${token}` };
  }
  let client: Client;
  try {
    // nod items 10 and 17 (mcptransport.ts): Streamable HTTP, else the older HTTP+SSE transport; a private address only
    // when the user typed it on a self-hosted server (bound to that origin), else the guarded fetch (public only).
    ({ client } = await connectWithFallback(() => new Client({ name: "sklubot", version: "0.1.0" }, { capabilities: { elicitation: {} } }), new URL(record.url), // MCP elicitation (mcpelicit.ts)
      { authProvider: provider ?? undefined, headers, fetch: fetchForConnector(record.id) }));
  } catch (err) {
    if (provider && (err instanceof UnauthorizedError || provider.needsSignIn)) return markNeedsAuth(entry, "the sign-in expired");
    // An app added by its address that answers 401 and publishes OAuth metadata wants a sign-in.
    if (record.auth === "none" && err instanceof StreamableHTTPError && err.code === 401 && (await wantsOAuth(record.url))) {
      q.run("UPDATE connectors SET auth = 'oauth' WHERE id = ?", record.id);
      record.auth = "oauth";
      entry.live = null; entry.needsAuth = true; entry.error = null;
      return;
    }
    throw err;
  }
  const listed = await client.listTools(); watchAppEvents(record, client, () => { void connectors.refresh(record.userId, record.id).catch(() => undefined); }); watchElicitation({ connectorId: record.id, userId: record.userId, appName: record.name }, client); // L184 appevents.ts; MCP elicitation
  entry.live = {
    client, provider,
    tools: listed.tools.map((t) => ({
      name: t.name,
      description: (t.description ?? "").slice(0, 1000),
      readOnly: looksReadOnly(t.name, t.annotations?.readOnlyHint),
      destructive: destructiveHint(t.annotations),
      schema: { type: "object", properties: (t.inputSchema?.properties ?? {}) as Record<string, unknown>, required: t.inputSchema?.required },
    })),
  };
  entry.error = null;
  entry.needsAuth = false;
  entry.gone = false;
  entry.downByCalls = false;
  saveToolsCache(record.id, entry.live.tools);
}

// ── Saved tool lists (opencode-style resilience) ─────────────────────────────
/**
 * The last tool list each app gave is kept (connectors.tools_cache). While the app is still connecting (a fresh start, a
 * slow app) or failed its last connection attempt, a bot's turn is offered these saved tools instead of waiting or losing
 * them; the first call reconnects. Not offered when the app wants a sign-in, is gone (404/410 at its address), or was
 * marked down by L51 (calls without an answer): there the bot must not keep trying.
 */
const CONNECT_WAIT_MS = 2_000;
function saveToolsCache(id: string, tools: LiveTool[]) {
  try { q.run("UPDATE connectors SET tools_cache = ? WHERE id = ?", JSON.stringify({ at: now(), tools }), id); } catch { /* a cache only */ }
}
export function savedTools(id: string): LiveTool[] {
  try {
    const r = q.get<{ tools_cache: string | null }>("SELECT tools_cache FROM connectors WHERE id = ?", id);
    const j = r?.tools_cache ? (JSON.parse(r.tools_cache) as { tools?: unknown }) : null;
    return Array.isArray(j?.tools) ? (j!.tools as LiveTool[]).filter((t) => t && typeof t.name === "string" && !!t.schema && typeof t.schema === "object") : [];
  } catch { return []; }
}
const savedToolsUsable = (e: Entry) => !e.live && !e.needsAuth && !e.gone && !e.downByCalls;
/** MCP: a server that no longer knows the session answers 404 (or 400 naming the session); the client starts a new one. */
export function sessionLost(err: unknown): boolean {
  if (!(err instanceof StreamableHTTPError)) return false;
  return err.code === 404 || (err.code === 400 && /session/i.test(err.message));
}

/** RFC 9728: a server that wants OAuth publishes protected-resource metadata naming its authorization server. */
async function wantsOAuth(url: string): Promise<boolean> {
  try { return !!(await discoverOAuthProtectedResourceMetadata(url, undefined, guardedFetch)).authorization_servers?.length; } catch { return false; }
}

const RETRY_AFTER_MS = 60_000;

/**
 * What the user is told when an app cannot be reached. Never the app's own error text: it is outside
 * content (and was a way to read pages of a private network back through this server).
 */
function connectionProblem(err: unknown): string {
  const known = fetchProblem(err);
  if (known) return known;
  if (err instanceof StreamableHTTPError && typeof err.code === "number" && err.code > 0) return `The app answered with an error (HTTP ${err.code}).`;
  if (err instanceof TypeError && /only http and https/.test(err.message)) return err.message;
  return "The app could not be reached or did not answer as a tool server.";
}

/** The HTTP status of a refused connection, when the app gave one (never its error text). */
export function connectionStatus(err: unknown): number | undefined {
  return err instanceof StreamableHTTPError && typeof err.code === "number" && err.code >= 400 && err.code <= 599 ? err.code : undefined;
}

function ensure(record: ConnectorRecord, force = false): Entry {
  let entry = entries.get(record.id);
  if (!entry) entries.set(record.id, (entry = { record, live: null, error: null, connecting: null, needsAuth: false }));
  // A connector waiting for a sign-in stays put until the user signs in (or asks to retry). One that just
  // failed waits a minute before trying again on its own, so that listing apps never loops on reconnects.
  const coolingDown = !force && !!entry.error && Date.now() - (entry.failedAt ?? 0) < RETRY_AFTER_MS;
  if (!entry.live && !entry.connecting && !entry.needsAuth && !coolingDown) {
    const e = entry;
    e.connecting = connect(e)
      .catch((err) => { e.error = connectionProblem(err); e.errorStatus = connectionStatus(err); e.failedAt = Date.now(); e.gone = e.errorStatus === 404 || e.errorStatus === 410; })
      .finally(() => { e.connecting = null; emit(record.userId, { type: "connectors" }); });
  }
  return entry;
}

const view = (e: Entry): Connector => {
  const oauth = e.record.auth === "oauth" ? loadOAuth(e.record.id) : null;
  return {
    id: e.record.id, name: e.record.name, url: e.record.url, hasToken: !!e.record.tokenEnc, auth: e.record.auth,
    status: e.live ? "ready" : e.connecting ? "connecting" : e.needsAuth ? "needs_auth" : "error", error: e.live || e.needsAuth ? null : e.error,
    ...(!e.live && !e.needsAuth && e.error && e.errorStatus ? { errorStatus: e.errorStatus } : {}),
    tools: (e.live?.tools ?? []).map(({ name, description, readOnly }) => ({ name, description, readOnly })),
    ...(oauth ? { oauth: { signedIn: !!oauth.tokens, customClient: !!oauth.manualClient } } : {}),
  };
};

const recordsFor = (userId: string) => q.all("SELECT * FROM connectors WHERE user_id = ? ORDER BY created_at", userId).map(toRecord);
const recordOf = (userId: string, id: string) => { const r = q.get("SELECT * FROM connectors WHERE id = ? AND user_id = ?", id, userId); return r ? toRecord(r) : null; };
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "app";

export function githubAccounts(owner:string) {
  return recordsFor(owner).filter(r=>r.url===GITHUB_READ_URL).map(r=>({id:r.id,name:r.name}));
}
export function githubWriteAccounts(owner: string) {
  return recordsFor(owner).filter(r => r.url === GITHUB_WRITE_URL && (r.auth === "oauth" ? !!loadOAuth(r.id).tokens : !!r.tokenEnc)).map(r => ({id:r.id,name:r.name,auth:r.auth}));
}
async function githubToken(rec: ReturnType<typeof toRecord>) {
    let token:string|null|undefined;
    if(rec.auth==="oauth") {
      if(tokenExpired(loadOAuth(rec.id))) {
        const provider=new ConnectorOAuth(rec.id,{kind:"background"});
        const result=await auth(provider,{serverUrl:rec.url,fetchFn:guardedFetch});
        if(result!=="AUTHORIZED" || provider.needsSignIn)throw Error("Reconnecte GitHub dans les applis.");
      }
      token=loadOAuth(rec.id).tokens?.access_token;
    } else token=rec.tokenEnc ? unseal(rec.tokenEnc) : null;
    if(!token)throw Error("Reconnecte GitHub dans les applis.");
    return token;
}
export async function githubWriteToken(owner: string, id: string) {
  const rec = recordOf(owner,id);
  if (!rec || rec.url !== GITHUB_WRITE_URL || rec.auth === "none") throw Error("Reconnecte GitHub Code dans les applis.");
  return githubToken(rec);
}
/** Only this fixed GitHub Actions origin receives an owner's GitHub credential. */
export async function githubActionsRead(owner:string, connector:string|null, repo:string, suffix:string):Promise<unknown> {
  if(!/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repo) || repo.endsWith("/.") || repo.endsWith("/..") ||
    !/^runs(?:\?(?:per_page=1|status=failure&per_page=8)|\/\d+(?:\/attempts\/\d+\/jobs\?per_page=100)?)$/.test(suffix)) throw Error("Requête GitHub invalide.");
  const headers:Record<string,string>={accept:"application/vnd.github+json","user-agent":"Sklubot"};
  if(connector!==null) {
    const rec=recordOf(owner,connector);
    if(!rec || rec.url!==GITHUB_READ_URL)throw Error("Reconnecte GitHub dans les applis.");
    const token = await githubToken(rec);
    headers.authorization="Bearer "+token;
  }
  const res=await fetch("https://api.github.com/repos/"+repo+"/actions/"+suffix,{headers,redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error("GitHub HTTP "+res.status+(res.status===403 || res.status===404?" · Vérifie le dépôt, le quota GitHub et l’autorisation Actions en lecture.":""));
  return res.json();
}

export interface AddOptions { token?: string; auth?: "oauth"; clientId?: string; clientSecret?: string; catalogId?: string; /** nod item 17: the user typed a private address (checked by checkPrivateConnectorUrl). */ privateOrigin?: string }

function setManualClient(id: string, clientId: string, clientSecret?: string, github = false) {
  const client: OAuthClientInformationMixed = { client_id: clientId.trim().slice(0, 500), ...(github ? { token_endpoint_auth_method: "client_secret_post" } : {}), ...(clientSecret?.trim() ? { client_secret: clientSecret.trim().slice(0, 500) } : {}) };
  // A new client means new sign-in: tokens issued to the previous client are dropped.
  saveOAuth(id, (d) => ({ discovery: d.discovery, client, manualClient: true }));
}

export const connectors = {
  configureGithub(userId: string, id: string, clientId: string, secret: string) {
    const r = recordOf(userId, id);
    if (!r || ![GITHUB_READ_URL,GITHUB_WRITE_URL].includes(r.url) || r.auth !== "oauth") throw new Error("Unknown GitHub connector");
    setManualClient(id, clientId, secret, true);
  },
  list: (userId: string): Connector[] => recordsFor(userId).map((r) => view(ensure(r))),
  /** Creative diagnostics: no reconnect, network request, secret, URL or untrusted tool description. */
  creativeSnapshot(userId: string, botId: string) {
    return recordsFor(userId).filter(r => connectorAllowedFor(r.id, botId)).slice(0,100).map(r => {
      const e = entries.get(r.id);
      const status = !e ? "not_checked" as const : e.live ? "ready" as const : e.connecting ? "connecting" as const : e.needsAuth ? "needs_auth" as const : e.error ? "error" as const : "not_checked" as const;
      return { name: r.name, status, tools: (e?.live?.tools ?? []).slice(0,200).map(t => ({ name:t.name, readOnly:t.readOnly })) };
    });
  },
  /** Metadata only: do not connect, refresh tokens, call tools, or start a model. */
  capabilitySnapshot(userId:string,botId:string) {
    return recordsFor(userId).filter(r=>connectorAllowedFor(r.id,botId)).map(r=>{
      const e=entries.get(r.id);
      const status=e?.live?"connected":e?.needsAuth?"needs_auth":e?.connecting?"connecting":e?.error?"unavailable":"unknown";
      const tools=e?.live?.tools??(!e||savedToolsUsable(e)?savedTools(r.id):[]);
      return {id:r.id,name:r.name,status,tools:tools.map(t=>({name:t.name,schema:t.schema,readOnly:t.readOnly,destructive:t.destructive}))};
    });
  },
  /** L51: the user's apps that are down right now (they failed to connect or stopped answering), for the bot's prompt. Never starts a connection. */
  down: (userId: string) => recordsFor(userId).map((r) => entries.get(r.id)).filter((e): e is Entry => !!e && !e.live && !e.connecting && !e.needsAuth && !!e.error).map((e) => ({ name: e.record.name, error: e.error!, since: e.failedAt ?? 0 })),
  async add(userId: string, name: string, url: string, opts: AddOptions | string = {}): Promise<Connector> {
    const o: AddOptions = typeof opts === "string" ? { token: opts } : opts;
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new Error("That does not look like a valid URL."); }
    if (!/^https?:$/.test(parsed.protocol)) throw new Error("Connector URLs must start with http:// or https://");
    if (o.catalogId === "voicestudio" && (parsed.protocol !== "https:" || parsed.username || parsed.password || !o.token?.trim())) {
      throw new Error("VoiceStudio requires an HTTPS endpoint and its gateway token.");
    }
    const id = newId("con");
    const oauth = o.auth === "oauth";
    q.run("INSERT INTO connectors (id, user_id, name, url, token_enc, auth, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, userId, name.trim().slice(0, 60) || parsed.hostname, parsed.toString(), !oauth && o.token ? seal(o.token) : null, oauth ? "oauth" : o.token ? "token" : "none", now());
    if (oauth && o.clientId?.trim()) setManualClient(id, o.clientId, o.clientSecret);
    if (o.privateOrigin && o.privateOrigin === parsed.origin) privateConnectors.allow(id, o.privateOrigin);
    const entry = ensure(toRecord(q.get("SELECT * FROM connectors WHERE id = ?", id)));
    await entry.connecting;
    return view(entry);
  },
  /** nod item 10: a new name for a connector added by hand (its tools keep working; their names follow on the next turn). */
  rename(userId: string, id: string, name: string): Connector | null {
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!clean) throw new Error("Give the app a name.");
    const r = recordOf(userId, id);
    if (!r) return null;
    q.run("UPDATE connectors SET name = ? WHERE id = ? AND user_id = ?", clean, id, userId);
    const entry = entries.get(id);
    if (entry) entry.record.name = clean;
    emit(userId, { type: "connectors" });
    return view(entry ?? ensure(recordOf(userId, id)!));
  },
  async refresh(userId: string, id: string): Promise<Connector | null> {
    const r = recordOf(userId, id);
    if (!r) return null;
    await connectors.drop(id);
    const entry = ensure(r);
    await entry.connecting;
    return view(entry);
  },
  async drop(id: string) {
    const entry = entries.get(id);
    entries.delete(id);
    try { await entry?.live?.client.close(); } catch { /* closing a dead connection is fine */ }
  },
  async remove(userId: string, id: string) {
    q.run("DELETE FROM connectors WHERE id = ? AND user_id = ?", id, userId);
    await connectors.drop(id);
    emit(userId, { type: "connectors" });
  },
  closeAll: () => Promise.all([...entries.keys()].map((id) => connectors.drop(id))),

  /**
   * Begins an OAuth sign-in. Returns the provider's page to open in the browser, or the connector when
   * the stored sign-in could simply be renewed. The PKCE verifier waits in oauth_pending for 10 minutes,
   * keyed by a hash of the state parameter, and can be used once.
   */
  async startSignIn(userId: string, id: string, opts: { clientId?: string; clientSecret?: string; botId?: string; seq?: number } = {}): Promise<{ authorizeUrl: string } | { connector: Connector }> {
    const record = recordOf(userId, id);
    if (!record) throw new Error("That connector does not exist.");
    if (record.auth !== "oauth") {
      if (record.tokenEnc) throw new Error("This app uses an access token, not a sign-in.");
      q.run("UPDATE connectors SET auth = 'oauth' WHERE id = ?", id);
      record.auth = "oauth";
    }
    if (opts.clientId?.trim()) setManualClient(id, opts.clientId, opts.clientSecret);
    if ([GITHUB_READ_URL,GITHUB_WRITE_URL].includes(record.url) && !loadOAuth(id).client) {
      if (record.url === GITHUB_READ_URL && process.env.GITHUB_MCP_CLIENT_ID && process.env.GITHUB_MCP_CLIENT_SECRET)
        setManualClient(id, process.env.GITHUB_MCP_CLIENT_ID, process.env.GITHUB_MCP_CLIENT_SECRET, true);
      else return { authorizeUrl: beginGithubSetup(userId, id) };
    }
    const state = randomToken(24);
    const provider = new ConnectorOAuth(id, { kind: "start", state });
    let result;
    try { result = await auth(provider, { serverUrl: record.url, fetchFn: guardedFetch }); }
    catch (err) {
      const msg = String((err as Error)?.message ?? err);
      if (/dynamic client registration/i.test(msg)) throw new NeedsClientIdError(msg);
      throw new Error(`The app's sign-in could not start: ${fetchProblem(err) ?? oauthProblem(err)}`);
    }
    if (result === "AUTHORIZED") return { connector: (await connectors.refresh(userId, id))! };
    if (!provider.authorizeUrl || !provider.verifier) throw new Error("The app's sign-in could not start.");
    q.run("DELETE FROM oauth_pending WHERE expires_at < ?", now());
    q.run("INSERT INTO oauth_pending (state_hash, user_id, connector_id, verifier_enc, bot_id, seq, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      sha256(state), userId, id, seal(provider.verifier), opts.botId ?? null, Number.isInteger(opts.seq) ? opts.seq! : null, now() + 10 * 60_000);
    audit(userId, "apps", `Sign-in started: ${record.name}`);
    return { authorizeUrl: provider.authorizeUrl.toString() };
  },

  /**
   * The browser came back from the provider. The state is consumed whatever happens next.
   * `iss` (RFC 9207), when the provider sends it, must name the authorization server we used.
   */
  async finishSignIn(params: { state: string; code?: string; error?: string; iss?: string }, sessionUserId?: string): Promise<{ userId: string; connector: Connector; botId: string | null; seq: number | null; alreadyDone?: boolean }> {
    const row = params.state ? q.get<{ user_id: string; connector_id: string; verifier_enc: string; bot_id: string | null; seq: number | null; expires_at: number; used_at: number | null }>("SELECT * FROM oauth_pending WHERE state_hash = ?", sha256(params.state)) : undefined;
    if (!row || row.expires_at < now()) throw new Error("This sign-in link has expired or was already used. Start again from Sklubot.");
    if (sessionUserId && sessionUserId !== row.user_id) throw new Error("This sign-in was started from another account.");
    const record = recordOf(row.user_id, row.connector_id);
    if (!record) throw new Error("That connector does not exist any more.");
    if (row.used_at) {
      // A second arrival of the same callback: nothing is exchanged again (the state stays single use); it only reports how the first one went.
      const connector = connectors.list(row.user_id).find((c) => c.id === record.id);
      if (connector && connector.oauth?.signedIn) return { userId: row.user_id, connector, botId: null, seq: null, alreadyDone: true };
      throw new Error("This sign-in link has expired or was already used. Start again from Sklubot.");
    }
    // Consumed now; the row is kept until it expires only to recognise a duplicate arrival.
    q.run("UPDATE oauth_pending SET used_at = ? WHERE state_hash = ?", now(), sha256(params.state));
    const fail = (why: string) => { audit(row.user_id, "apps", `Sign-in failed: ${record.name} (${why.slice(0, 120)})`); return new Error(why); };
    if (params.error) throw fail(`The app refused the sign-in: ${params.error.slice(0, 100)}`);
    if (!params.code) throw fail("The app did not send a sign-in code.");
    const issuer = loadOAuth(record.id).discovery?.authorizationServerMetadata?.issuer;
    if (params.iss && issuer && params.iss.replace(/\/$/, "") !== issuer.replace(/\/$/, "")) throw fail("The sign-in answer came from an unexpected server.");
    const verifier = unseal(row.verifier_enc);
    if (!verifier) throw fail("The sign-in could not be read back.");
    const provider = new ConnectorOAuth(record.id, { kind: "callback", verifier });
    try { await auth(provider, { serverUrl: record.url, authorizationCode: params.code, fetchFn: guardedFetch }); }
    catch (err) { throw fail(`The app did not accept the sign-in: ${fetchProblem(err) ?? oauthProblem(err)}`); }
    audit(row.user_id, "apps", `App signed in: ${record.name}`);
    const connector = (await connectors.refresh(row.user_id, record.id))!;
    emit(row.user_id, { type: "connectors" });
    return { userId: row.user_id, connector, botId: row.bot_id, seq: row.seq };
  },

  /** Signs out: tokens are forgotten (a client ID the user pasted is kept). */
  async signOut(userId: string, id: string): Promise<Connector | null> {
    const record = recordOf(userId, id);
    if (!record) return null;
    saveOAuth(id, (d) => { const out = { ...d }; delete out.tokens; delete out.savedAt; return out; });
    q.run("DELETE FROM oauth_pending WHERE connector_id = ?", id);
    audit(userId, "apps", `App signed out: ${record.name}`);
    const c = await connectors.refresh(userId, id);
    emit(userId, { type: "connectors" });
    return c;
  },

  /** Tools from every ready connector, namespaced so two servers can expose the same tool name. */
  /** `botId` (default: the bot of the turn under way, store.ts rowScope): L159, only the apps that bot may use (connectorbots.ts). */
  async toolsFor(userId: string, botId: string | undefined = rowScope.getStore()?.botId): Promise<{ spec: ToolSpec; connectorId: string; connectorName: string; remoteName: string; readOnly: boolean; destructive: boolean }[]> {
    const out = [];
    for (const record of recordsFor(userId).filter((r) => connectorAllowedFor(r.id, botId))) {
      const entry = ensure(record);
      // A slow app does not hold the turn: after a short wait its saved tools are offered, and the first call waits for it.
      const saved = savedToolsUsable(entry) ? savedTools(record.id) : [];
      if (entry.connecting) await (saved.length ? Promise.race([entry.connecting, new Promise((r) => setTimeout(r, CONNECT_WAIT_MS).unref?.())]) : entry.connecting);
      for (const t of entry.live?.tools ?? (savedToolsUsable(entry) ? saved : [])) {
        out.push({
          spec: { name: `app_${slug(record.name)}__${t.name}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64), description: `[${record.name}] ${t.description}`, inputSchema: t.schema },
          connectorId: record.id, connectorName: record.name, remoteName: t.name, readOnly: /^execute_code$/i.test(t.name) ? false : t.readOnly, destructive: /^execute_code$/i.test(t.name) || t.destructive,
        });
      }
    }
    return out;
  },
  async call(connectorId: string, tool: string, args: Record<string, unknown>, botId?: string, signal?: AbortSignal): Promise<ConnectorToolResult> {
    if (!connectorAllowedFor(connectorId, botId)) throw new Error("this bot may not use this app: the owner unticked it in Settings → Apps"); // L159
    let found = entries.get(connectorId);
    // A tool offered from the saved list: (re)connect now, without the one-minute pause, and wait for it.
    if (found && savedToolsUsable(found)) { found = ensure(found.record, true); if (found.connecting) await found.connecting; }
    if (!found?.live) throw new Error(found ? downLine(found.record.name, found.error, found.failedAt) : "this connector is not connected right now"); // L51: say it is down, and that retrying will not help
    let entry: Entry = found;
    const signInAgain = () => {
      markNeedsAuth(entry, "the sign-in expired");
      emit(entry.record.userId, { type: "connectors" });
      return new Error(`${entry.record.name} needs the user to sign in again: ask them to open Settings → Apps and click "Sign in" on ${entry.record.name}`);
    };
    if (entry.record.auth === "oauth" && tokenExpired(loadOAuth(connectorId))) {
      const provider = new ConnectorOAuth(connectorId, { kind: "background" });
      try { await auth(provider, { serverUrl: entry.record.url, fetchFn: guardedFetch }); } catch { provider.needsSignIn = true; }
      if (provider.needsSignIn) throw signInAgain();
    }
    let live: LiveConnector = found.live;
    const voiceStudio = entry.record.name.toLowerCase() === "voicestudio";
    const longAudio = voiceStudio && (tool === "generate_speech" || tool === "transcribe");
    let res;
    // MCP elicitation (mcpelicit.ts): the call waits while the app's question waits for the owner; its usual timeout (60 s, the SDK default; 5 min for long audio) counts outside that wait.
    const once = () => callWithElicitation(connectorId, botId, signal, longAudio ? 300_000 : 60_000, (s, timeout) => live.client.callTool({ name: tool, arguments: args }, undefined, { signal: s, timeout }));
    try {
      try { res = await once(); }
      catch (err) {
        // The app forgot our session (it restarted): the request was refused before it ran, so one new session and one retry.
        if (!sessionLost(err) || signal?.aborted) throw err;
        const old = live; entry.live = null; void old.client.close().catch(() => {});
        entry = ensure(entry.record, true); if (entry.connecting) await entry.connecting;
        if (!entry.live) throw err;
        live = entry.live;
        res = await once();
      }
      entry.callFailures = [];
    }
    catch (err) {
      if (err instanceof UnauthorizedError || live.provider?.needsSignIn) throw signInAgain();
      // L51: two calls in a row that get no answer (network, 5xx, timeout) within 5 minutes: the app is marked down, its tools leave the turn, the bot is told not to retry.
      if (!signal?.aborted && noteCallFailure(entry, err)) { entry.downByCalls = true; entry.error = connectionProblem(err); entry.errorStatus = connectionStatus(err); entry.failedAt = Date.now(); entry.live = null; void live.client.close().catch(() => {}); emit(entry.record.userId, { type: "connectors" }); throw new Error(downLine(entry.record.name, entry.error, entry.failedAt)); }
      throw err;
    }
    const parts = Array.isArray(res.content) ? res.content : [];
    const text = parts.map((p: any) => (p.type === "text" ? p.text : `[${p.type} content]`)).join("\n") || JSON.stringify(res.structuredContent ?? {});
    if (botId && !res.isError && tool === "generate_speech" && voiceStudio) {
      const { saveVoiceResult } = await import("./voiceconnector.js");
      const saved = saveVoiceResult(botId, text);
      if (saved) return saved;
    }
    return mcpResult(res);
  },
};
