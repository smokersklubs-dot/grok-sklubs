import { createHash } from "node:crypto";
import { createServer, request } from "node:http";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { createDeviceSessions, showDeviceLink } from "./crm-approval-device.mjs";

const path = "/api/integrations/sklubot/approvals";
const crmOrigin = "https://os.sklubs.fr";
const allowedOrigin = "https://sklubot.sklubs.fr";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const pageSize = 12;

class BridgeError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function reviewVersion(proposal) {
  return createHash("sha256").update(JSON.stringify([
    proposal.id, proposal.brand_id, proposal.project_id, proposal.document_id, proposal.payload, proposal.title,
  ])).digest("base64url");
}

function simpleRequest(proposal) {
  const p = proposal.payload;
  return !!p && uuid.test(p.brandId ?? "") && p.brandId === proposal.brand_id &&
    !proposal.document_id && !proposal.project_id && !p.projectDraft && !p.conversation &&
    !p.sourceText && !p.receivedAt && (!p.products || (Array.isArray(p.products) && p.products.length === 0));
}

function visibleProposal(proposal, brand) {
  return {
    id: proposal.id,
    title: proposal.title,
    summary: proposal.payload?.summary ?? "",
    client: brand?.name ?? proposal.payload?.brandName ?? "",
    channel: proposal.payload?.channel ?? "",
    requestType: proposal.payload?.requestType ?? "",
    createdAt: proposal.created_at,
    canApprove: simpleRequest(proposal) && brand?.id === proposal.brand_id,
    version: reviewVersion(proposal),
  };
}

async function readJson(req, maxBytes = 1024) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) throw new BridgeError(415, "json_required");
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) throw new BridgeError(413, "body_too_large");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new BridgeError(400, "invalid_decision"); }
}

async function submittedDecision(req) {
  const body = await readJson(req);
  if (!body || Object.keys(body).length !== 3 || !uuid.test(String(body.id)) ||
    !/^[a-zA-Z0-9_-]{43}$/.test(String(body.version)) || body.confirmed !== true) throw new BridgeError(400, "invalid_decision");
  return body;
}

function requestCrm(url, { method, headers, body, signal }) {
  // The backend verifies the public Host even when reached over the private Docker network.
  return new Promise((resolve, reject) => {
    const outgoing = request(url, { method, headers, signal }, incoming => {
      resolve(new Response(Readable.toWeb(incoming), { status: incoming.statusCode }));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

export function approvalHandler({ ownerId, charleyId, deviceSecret, deviceStatePath, upstream = "http://app:4192", fetchCrm = requestCrm }) {
  if (!/^[\w-]{6,80}$/.test(ownerId ?? "")) throw new Error("A CRM owner must be configured");
  if (charleyId && (!/^[\w-]{6,80}$/.test(charleyId) || charleyId === ownerId)) throw new Error("Invalid second CRM account");
  const devices = createDeviceSessions(deviceSecret, deviceStatePath);
  return async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Origin, Cookie");
    const reply = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(data));
    };
    const url = new URL(crmOrigin + (req.url ?? "/"));
    if (url.pathname !== path) return reply(404, { code: "not_found" });
    const mode = url.searchParams.get("mode");
    if (mode === "setup" && req.method === "GET") {
      res.writeHead(303, { Location: allowedOrigin + "/?connect=sklubs-crm", "Referrer-Policy": "no-referrer" });
      return res.end();
    }
    const brokerCall = mode === "start" || mode === "device";
    let binding;
    if (brokerCall) {
      binding = devices?.authenticate(req);
      if (!binding) return reply(403, { code: "origin_refused" });
      if (mode === "start") {
        if (req.method !== "POST") return reply(405, { code: "method_refused" });
        const code = devices.start(binding);
        return code ? reply(200, { code }) : reply(429, { code: "pairing_busy" });
      }
    } else if (mode === "link") {
      if (!devices) return reply(404, { code: "not_found" });
      if (req.method === "GET") return showDeviceLink(res);
      if (req.method !== "POST" || req.headers.origin !== crmOrigin) return reply(403, { code: "origin_refused" });
    } else {
      if (mode || req.headers.origin !== allowedOrigin) return reply(403, { code: "origin_refused" });
      res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" });
        return res.end();
      }
    }
    if (!["GET", "POST"].includes(req.method)) return reply(405, { code: "method_refused" });
    const pageParam = url.searchParams.get("page") ?? "1";
    if (!/^[1-9][0-9]{0,2}$/.test(pageParam)) return reply(400, { code: "invalid_page" });
    const cookies = String(req.headers.cookie ?? "").split(/;\s*/).filter(value => value.startsWith("sklubs_local_session="));
    const session = binding ? devices.get(binding) : cookies.length === 1 ? cookies[0] : "";
    if (!/^sklubs_local_session=[a-f0-9]{64}$/.test(session ?? "")) return reply(401, { code: "crm_sign_in" });
    const crm = async (endpoint, body, key) => {
      const headers = { host: "os.sklubs.fr", "x-forwarded-proto": "https", cookie: session, accept: "application/json" };
      if (body) Object.assign(headers, { origin: crmOrigin, "content-type": "application/json" });
      if (key) headers["idempotency-key"] = key;
      const response = await fetchCrm(new URL(endpoint, upstream), {
        headers, method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(body ? 18000 : 8000),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 401) throw new BridgeError(401, "crm_sign_in");
        if (response.status === 403) throw new BridgeError(403, "crm_access_refused");
        if (response.status === 409) throw new BridgeError(409, "proposal_changed");
        if (response.status === 404) throw new BridgeError(404, "not_found");
        if ([400, 422].includes(response.status)) throw new BridgeError(422, "crm_input_refused");
        throw new BridgeError(502, "crm_unavailable");
      }
      return response.json();
    };
    try {
      const { user, account } = await crm("/api/session");
      if (mode === "link") {
        const body = await readJson(req);
        if (!body || typeof body.code !== "string" || !/^[a-f0-9]{64}$/.test(body.code)) return reply(400, { code: "invalid_code" });
        const key = devices.accountForCode(body.code);
        if (!key) return reply(409, { code: "expired_code" });
        const expected = key === "charley" ? charleyId : ownerId;
        if (!expected || user?.id !== expected || account?.mustChangePassword) return reply(403, { code: "crm_account_refused" });
        return devices.link(body.code, session) ? reply(200, { status: "linked" }) : reply(409, { code: "expired_code" });
      }
      const expected = binding?.startsWith("charley:") ? charleyId : ownerId;
      if (!expected || user?.id !== expected || account?.mustChangePassword) return reply(403, { code: "crm_account_refused" });
      if (url.searchParams.get("view") === "operation") {
        if (mode !== "device" || req.method !== "POST") return reply(403, { code: "crm_access_refused" });
        const input = await readJson(req, 12 * 1024);
        const endpoint = input?.kind === "quote_create" ? "/api/quotes" :
          input?.kind === "quote_revise" && uuid.test(input.quoteId ?? "") ? "/api/quotes/" + input.quoteId + "/versions" :
          input?.kind === "money_record" ? "/api/money/movements" : null;
        if (!endpoint || !uuid.test(input?.key ?? "") || !input?.payload || input.confirmed !== true) return reply(400, { code: "invalid_decision" });
        const saved = await crm(endpoint, input.payload, input.key);
        if (!uuid.test(saved?.id ?? "")) throw new BridgeError(502, "crm_unavailable");
        return reply(200, { status: "saved" });
      }
      const decision = req.method === "POST" ? await submittedDecision(req) : null;
      const { proposals } = await crm("/api/ai-access");
      if (!Array.isArray(proposals)) throw new BridgeError(502, "crm_unavailable");
      const pending = proposals.filter(p => p.status === "pending" && p.action === "client_request" && uuid.test(p.id));
      const brandFor = async (proposal) => {
        if (!uuid.test(proposal.brand_id ?? "")) return null;
        try {
          const brand = await crm("/api/records/brands/" + proposal.brand_id);
          return brand?.id === proposal.brand_id ? brand : null;
        }
        catch (error) {
          if (error instanceof BridgeError && [403, 404].includes(error.status)) return null;
          throw error;
        }
      };
      if (!decision) {
        const pageCount = Math.max(1, Math.ceil(pending.length / pageSize));
        const page = Math.min(Number(pageParam), pageCount);
        const proposalsOnPage = pending.slice((page - 1) * pageSize, page * pageSize);
        const representatives = new Map(proposalsOnPage.map(proposal => [proposal.brand_id, proposal]));
        const brands = new Map(await Promise.all(
          [...representatives].map(async ([id, proposal]) => [id, await brandFor(proposal)]),
        ));
        return reply(200, {
          items: proposalsOnPage.map(proposal => visibleProposal(proposal, brands.get(proposal.brand_id))),
          total: pending.length, page, pageCount,
        });
      }
      const proposal = pending.find(item => item.id === decision.id);
      if (!proposal || reviewVersion(proposal) !== decision.version) return reply(409, { code: "proposal_changed" });
      if (!simpleRequest(proposal) || (await brandFor(proposal))?.id !== proposal.brand_id) return reply(403, { code: "review_required" });
      const result = await crm("/api/ai-access", {
        action: "decide", id: proposal.id, decision: "accepted", note: "Validation humaine depuis Sklubot",
      });
      if (result?.id !== proposal.id || !["accepted", "partial"].includes(result.status)) throw new BridgeError(502, "crm_unavailable");
      return reply(200, { status: result.status });
    } catch (error) {
      if (error instanceof BridgeError) {
        if (binding && error.status === 401) devices.clear(binding);
        return reply(error.status, { code: error.code });
      }
      if (!res.headersSent) return reply(502, { code: "crm_unavailable" });
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const secretPath = process.env.CRM_DEVICE_SECRET_FILE;
  const deviceSecret = secretPath ? readFileSync(secretPath, "utf8").trim() : undefined;
  const handler = approvalHandler({
    ownerId: process.env.CRM_APPROVAL_OWNER_ID, charleyId: process.env.CRM_APPROVAL_CHARLEY_ID, deviceSecret,
    deviceStatePath: process.env.CRM_DEVICE_STATE_FILE || undefined,
  });
  createServer(handler).listen(3080, "0.0.0.0");
}
