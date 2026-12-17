import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Hono } from "hono";
import { html } from "hono/html";
import { readBodyWithinLimit } from "./hardening.js";
import { tr } from "./i18n.js";
import { guardedFetch } from "./net.js";
import { crmApprovalsPage } from "./sklubs-crm-approvals-page.js";
import { registerCrmApprovalDeviceRoutes } from "./sklubs-crm-approvals-device.js";
import { registerCrmOperationRoutes } from "./sklubs-crm-operations.js";
import { users, type UserRecord } from "./store.js";
import { textDir } from "./clientshared/locales.js";

type Env = { Variables: { user: UserRecord } };
const userId = /^usr_[a-f0-9]{20}$/;
const crmToken = /^sks_[a-f0-9]{64}$/;
const recordId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const noCache = { "cache-control": "private, no-store", vary: "Cookie" };
const crmAgent = "Sklubot CRM";
const linkTtl = 15 * 60_000;
const linkLimit = 200;
const brandPageSize = 100;
const brandPageLimit = 25;
type ProposalReceipt = { id: string; submittedAt: string };
type PrivateLink = { ownerId: string; clientId: string; expiresAt: number; proposal?: ProposalReceipt };

function normalizedName(name: string) {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export class CrmError extends Error {
  constructor(readonly status: 400 | 403 | 404 | 502, readonly code: string) { super(code); }
}

function configuredCrm(env: NodeJS.ProcessEnv) {
  const {
    SKLUBOT_CRM_ORIGIN: rawOrigin = "",
    SKLUBOT_CRM_OWNER_ID: ownerId = "",
    SKLUBOT_CRM_OWNER_TOKEN: ownerToken = "",
    SKLUBOT_CRM_CHARLEY_ID: charleyId = "",
    SKLUBOT_CRM_CHARLEY_EMAIL: rawCharleyEmail = "",
    SKLUBOT_CRM_CHARLEY_TOKEN: charleyToken = "",
  } = env;
  const origin = URL.parse(rawOrigin);
  const charleyEmail = rawCharleyEmail.trim().toLowerCase();
  if (!origin || origin.protocol !== "https:" || origin.username || origin.password ||
    origin.pathname !== "/" || origin.search || origin.hash ||
    !userId.test(ownerId) || !crmToken.test(ownerToken)) return null;
  const secondAccount = !!(charleyId || charleyToken);
  if (secondAccount && (!userId.test(charleyId) || ownerId === charleyId ||
    !/^[^\s@]+@[^\s@]+$/.test(charleyEmail) ||
    !crmToken.test(charleyToken) || ownerToken === charleyToken)) return null;
  return {
    origin: origin.origin,
    owner: { id: ownerId, token: ownerToken },
    charleyEmail,
    charley: secondAccount ? { id: charleyId, token: charleyToken } : null,
  };
}

function credentialSettings(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const path = env.SKLUBOT_CRM_CONFIG_FILE;
  if (!path) return env;
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([key, value]) => key.startsWith("SKLUBOT_CRM_") && typeof value === "string"));
  } catch {
    return {};
  }
}

export function createSklubsCrm(env = process.env, fetchCrm = guardedFetch) {
  const credentials = credentialSettings(env);
  const links = new Map<string, PrivateLink>();
  const access = (user: UserRecord) => {
    const crm = configuredCrm(credentials);
    if (!crm) throw new CrmError(404, "crm_unavailable");
    const email = user.email.trim().toLowerCase();
    const account = user.id === crm.owner.id && email !== crm.charleyEmail ? crm.owner
      : user.id === crm.charley?.id && email === crm.charleyEmail ? crm.charley
      : null;
    if (!account) throw new CrmError(403, "crm_forbidden");
    return { origin: crm.origin, token: account.token };
  };
  const approvalDevice = (user: UserRecord) => {
    const config = configuredCrm(credentials);
    const secret = credentials.SKLUBOT_CRM_DEVICE_SECRET;
    if (!config || !secret || !/^[a-f0-9]{64}$/.test(secret)) return null;
    const email = user.email.trim().toLowerCase();
    if (user.id === config.owner.id && email !== config.charleyEmail) return { origin: config.origin, secret, account: "owner" as const };
    if (user.id === config.charley?.id && email === config.charleyEmail) return { origin: config.origin, secret, account: "charley" as const };
    return null;
  };
  const mcpRequest = async (user: UserRecord, path: string, signal: AbortSignal, body?: object): Promise<unknown> => {
    const { origin, token } = access(user);
    const endpoint = new URL("/api/ai/" + path, origin);
    const response = await fetchCrm(endpoint, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body && JSON.stringify(body), redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new CrmError(response.status === 401 || response.status === 403 ? 403 : response.status === 404 ? 404 : response.status === 422 ? 400 : 502, "crm_mcp_request_refused");
    }
    const raw = await readBodyWithinLimit(response, 4 * 1024 * 1024);
    if (raw === null) throw new CrmError(502, "crm_mcp_response_too_large");
    return JSON.parse(raw);
  };

  const findClient = async (user: UserRecord, name: string, signal: AbortSignal): Promise<string> => {
    const { origin, token } = access(user);
    const needle = normalizedName(name);
    if (needle.length < 2 || needle.length > 160) throw new CrmError(400, "invalid_client_name");
    const exact = new Set<string>();
    const partial = new Set<string>();
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
    let offset = 0;
    try {
      for (let page = 0; page < brandPageLimit; page++) {
        const url = new URL("/api/ai/read/records/brands", origin);
        url.searchParams.set("limit", String(brandPageSize));
        url.searchParams.set("offset", String(offset));
        const response = await fetchCrm(url, {
          headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": crmAgent },
          redirect: "error", signal: deadline,
        });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw new Error("CRM lookup failed");
        }
        const raw = await readBodyWithinLimit(response, 512 * 1024);
        const result = raw === null ? null : JSON.parse(raw) as { items?: unknown; nextOffset?: unknown } | null;
        if (!Array.isArray(result?.items) || result.items.length > brandPageSize) throw new Error("Invalid CRM list");
        for (const item of result.items) {
          if (typeof item?.id !== "string" || !recordId.test(item.id) || typeof item.name !== "string") throw new Error("Invalid CRM record");
          const label = normalizedName(item.name);
          const id = item.id.toLowerCase();
          if (label === needle) exact.add(id);
          else if (needle.length >= 3 && ` ${label} `.includes(` ${needle}`)) partial.add(id);
        }
        if (result.nextOffset === null) {
          const found = exact.size ? exact : partial;
          if (found.size > 1) throw new CrmError(400, "crm_client_ambiguous");
          const reference = found.values().next().value;
          if (!reference) throw new CrmError(404, "crm_client_not_found");
          return reference;
        }
        if (result.items.length === 0 || result.nextOffset !== offset + result.items.length) throw new Error("Invalid CRM pagination");
        offset += result.items.length;
      }
      throw new CrmError(502, "crm_search_incomplete");
    } catch (error) {
      if (error instanceof CrmError) throw error;
      throw new CrmError(502, "crm_upstream_error");
    }
  };

  const read = async (user: UserRecord, reference: string, signal: AbortSignal) => {
    const { origin, token } = access(user);
    const id = reference.toLowerCase();
    if (!recordId.test(id)) throw new CrmError(400, "invalid_client_id");
    try {
      const url = new URL(`/api/ai/read/records/brands/${id}`, origin);
      const response = await fetchCrm(url, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": crmAgent },
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 404) throw new CrmError(404, "crm_client_not_found");
        throw new Error("CRM request failed");
      }
      const raw = await readBodyWithinLimit(response, 64 * 1024);
      const record = raw === null ? null : JSON.parse(raw) as { id?: unknown; name?: unknown; status?: unknown } | null;
      if (record?.id !== id || typeof record.name !== "string" || typeof record.status !== "string") {
        throw new Error("Unexpected CRM record");
      }
      return {
        client: { id, name: record.name, status: record.status },
        verifiedAt: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof CrmError) throw error;
      throw new CrmError(502, "crm_upstream_error");
    }
  };

  const propose = async (user: UserRecord, reference: string, summary: string, signal: AbortSignal): Promise<ProposalReceipt> => {
    const { origin, token } = access(user);
    const brandId = reference.toLowerCase();
    const text = summary.trim();
    if (!recordId.test(brandId) || text.length < 3 || text.length > 2000) throw new CrmError(400, "invalid_crm_request");
    try {
      const response = await fetchCrm(new URL("/api/ai/proposals", origin), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json", "user-agent": crmAgent },
        body: JSON.stringify({
          action: "client_request", title: tr(user.locale, "Customer request from Sklubot"),
          payload: { brandId, channel: "autre", requestType: "autre", summary: text },
        }),
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
      });
      if (response.status !== 201) {
        void response.body?.cancel().catch(() => undefined);
        if ([400, 401, 403, 404, 422].includes(response.status)) throw new CrmError(403, "crm_proposal_refused");
        throw new CrmError(502, "crm_submission_unknown");
      }
      const responseBody = await readBodyWithinLimit(response, 64 * 1024);
      const receipt = responseBody === null ? null : JSON.parse(responseBody) as { id?: unknown; action?: unknown; status?: unknown } | null;
      if (typeof receipt?.id !== "string" || !recordId.test(receipt.id) || receipt.action !== "client_request" || receipt.status !== "pending") {
        throw new CrmError(502, "crm_submission_unknown");
      }
      return { id: receipt.id, submittedAt: new Date().toISOString() };
    } catch (error) {
      if (error instanceof CrmError) throw error;
      // The CRM may have received the POST before the connection failed. Leave reconciliation to the user.
      throw new CrmError(502, "crm_submission_unknown");
    }
  };

  return {
    checkAccess(user: UserRecord) { access(user); },
    approvalsOrigin(user: UserRecord): string {
      const { origin } = access(user);
      if (configuredCrm(credentials)?.owner.id !== user.id && approvalDevice(user)?.account !== "charley") throw new CrmError(403, "crm_approval_forbidden");
      return origin;
    },
    connectorToken(user: UserRecord): string { return access(user).token; },
    mcpRequest,
    connectorUser(authorization: string | undefined) {
      const token = /^Bearer (sks_[a-f0-9]{64})$/.exec(authorization ?? "")?.[1];
      const config = configuredCrm(credentials);
      if (!config || !token || !crmToken.test(token)) return null;
      const selected = [config.owner, config.charley].find(account => account && timingSafeEqual(Buffer.from(account.token), Buffer.from(token)));
      const user = selected && users.byId(selected.id);
      if (!user || !selected) return null;
      try { return access(user).token === selected.token ? user : null; }
      catch { return null; }
    },
    findClient,
    read,
    propose,
    linkToVerifiedClient(user: UserRecord, clientId: string, proposal?: ProposalReceipt): string {
      access(user);
      if (links.size >= linkLimit) links.delete(links.keys().next().value!);
      const key = randomUUID();
      links.set(key, { ownerId: user.id, clientId, expiresAt: Date.now() + linkTtl, proposal });
      return `/api/crm/lookups/${key}`;
    },
    approvalDevice,
    async open(user: UserRecord, key: string, signal: AbortSignal) {
      const entry = links.get(key);
      if (entry && entry.expiresAt <= Date.now()) links.delete(key);
      if (!entry || entry.expiresAt <= Date.now() || entry.ownerId !== user.id) throw new CrmError(404, "crm_lookup_unavailable");
      return { ...await read(user, entry.clientId, signal), proposal: entry.proposal };
    },
  };
}

export const sklubsCrm = createSklubsCrm();

/** Mount behind Sklubot's session middleware. CRM data stays outside shared bot conversations. */
export function registerSklubsCrmRoutes(api: Hono<Env>, crm = sklubsCrm) {
  registerCrmApprovalDeviceRoutes(api, crm.approvalDevice);
  registerCrmOperationRoutes(api, crm.approvalDevice);
  api.get("/crm/approvals", (c) => {
    const user = c.get("user");
    if (!user) return c.json({ code: "unauthenticated" }, 401, noCache);
    try {
      const page = crmApprovalsPage(crm.approvalsOrigin(user), crm.approvalDevice(user)?.account);
      return c.html(page.body, 200, { ...noCache, "content-security-policy": page.csp, "referrer-policy": "no-referrer" });
    } catch (error) {
      if (error instanceof CrmError) return c.json({ code: error.code }, error.status, noCache);
      throw error;
    }
  });
  api.get("/crm/clients/:id", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ code: "unauthenticated" }, 401, noCache);
    try { return c.json(await crm.read(user, c.req.param("id"), c.req.raw.signal), 200, noCache); }
    catch (error) {
      if (error instanceof CrmError) return c.json({ code: error.code }, error.status, noCache);
      throw error;
    }
  });
  api.get("/crm/lookups/:key", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ code: "unauthenticated" }, 401, noCache);
    try {
      const { client, verifiedAt, proposal } = await crm.open(user, c.req.param("key"), c.req.raw.signal);
      const label = (english: string) => tr(user.locale, english);
      const date = (at: string) => new Intl.DateTimeFormat(user.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(at));
      return c.html(html`<!doctype html><html lang="${user.locale}" dir="${textDir(user.locale)}"><head>
        <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${label("Private CRM record")}</title>
        <style>body{font:1rem/1.5 system-ui,sans-serif;max-width:42rem;margin:3rem auto;padding:0 1rem;color:CanvasText;background:Canvas}dt{font-weight:600}dd{margin:0 0 1rem;overflow-wrap:anywhere}time{font-variant-numeric:tabular-nums}</style>
        </head><body><main><p>${label("Private CRM record")}</p><h1>${client.name}</h1>
        <dl><dt>${label("Reference")}</dt><dd>${client.id}</dd><dt>${label("Status")}</dt><dd>${client.status}</dd>
        <dt>${label("Verified on")}</dt><dd><time datetime="${verifiedAt}">${date(verifiedAt)}</time></dd></dl>
        ${proposal ? html`<section><h2>${label("Customer request")}</h2><p>${label("Sent for approval in the CRM.")}</p>
        <dl><dt>${label("Proposal reference")}</dt><dd>${proposal.id}</dd><dt>${label("Submitted on")}</dt>
        <dd><time datetime="${proposal.submittedAt}">${date(proposal.submittedAt)}</time></dd></dl></section>` : ""}</main></body></html>`, 200, {
        ...noCache, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
      });
    } catch (error) {
      if (error instanceof CrmError) return c.json({ code: error.code }, error.status, noCache);
      throw error;
    }
  });
}
