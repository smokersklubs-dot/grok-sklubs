import { createHash } from "node:crypto";
import { getCookie } from "hono/cookie";
import type { Context, Hono } from "hono";
import { SESSION_COOKIE } from "./auth.js";
import { config as serverConfig } from "./config.js";
import { readBodyWithinLimit } from "./hardening.js";
import { guardedFetch } from "./net.js";
import type { UserRecord } from "./store.js";

type Env = { Variables: { user: UserRecord } };
type Config = { origin: string; secret: string; account: "owner" | "charley" };
const noCache = { "cache-control": "private, no-store", vary: "Cookie" };
const hexKey = /^[a-f0-9]{64}$/;

export function registerCrmApprovalDeviceRoutes(
  api: Hono<Env>, configuration: (user: UserRecord) => Config | null,
  fetchBroker = guardedFetch,
) {
  const forward = async (c: Context<Env>, mode: "start" | "device") => {
    const user = c.get("user");
    const session = getCookie(c, SESSION_COOKIE);
    if (!user || !session) return c.json({ code: "unauthenticated" }, 401, noCache);
    const config = configuration(user);
    if (!config) return c.json({ code: "crm_forbidden" }, 403, noCache);
    const isPost = c.req.method === "POST";
    if (isPost && c.req.header("origin") !== new URL(serverConfig.publicUrl).origin) {
      return c.json({ code: "origin_refused" }, 403, noCache);
    }
    const endpoint = new URL("/api/integrations/sklubot/approvals", config.origin);
    endpoint.searchParams.set("mode", mode);
    const headers: Record<string, string> = {
      authorization: `Bearer ${config.secret}`,
      "x-sklubot-session-binding": createHash("sha256").update(session).digest("hex"),
      "x-sklubot-crm-account": config.account,
      accept: "application/json",
    };
    let body;
    if (mode === "device" && isPost) {
      if (!c.req.header("content-type")?.startsWith("application/json")) {
        return c.json({ code: "json_required" }, 415, noCache);
      }
      body = await readBodyWithinLimit(c.req.raw, 1024);
      if (body === null) return c.json({ code: "body_too_large" }, 413, noCache);
      headers["content-type"] = "application/json";
    }
    if (mode === "device" && !isPost) endpoint.searchParams.set("page", c.req.query("page") ?? "1");
    try {
      const response = await fetchBroker(endpoint, {
        method: c.req.method, headers, body, redirect: "error", signal: AbortSignal.timeout(25_000),
      });
      if (mode !== "start" || !response.ok) {
        return new Response(response.body, {
          status: response.status, headers: { ...noCache, "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" },
        });
      }
      const { code } = await response.json() as { code?: string };
      if (!hexKey.test(code ?? "")) return c.json({ code: "crm_unavailable" }, 502, noCache);
      endpoint.searchParams.set("mode", "link");
      endpoint.hash = code!;
      return c.json({ link: endpoint.href }, 200, noCache);
    } catch {
      return c.json({ code: "crm_unavailable" }, 502, noCache);
    }
  };
  api.post("/crm/approvals/device/start", c => forward(c, "start"));
  api.get("/crm/approvals/device", c => forward(c, "device"));
  api.post("/crm/approvals/device", c => forward(c, "device"));
}
