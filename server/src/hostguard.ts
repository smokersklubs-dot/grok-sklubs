import type { MiddlewareHandler } from "hono";
import { config } from "./config.js";

// Host allowlist (hardening, 2026-12-19): when a public URL is configured (or SKLUBOT_HOST_ALLOWLIST is set),
// only loopback, private-IP literals, single-label internal names, the public host itself and the listed extras
// reach the API — an unexpected Host header is refused before any handler runs. The Bot API (/v1/bot, /v1/mcp,
// key-authenticated and called from bot computers) is exempt. Inspired by OpenMuse's middleware; our own code.
function hostNameOf(raw: string | undefined | null): string {
  const t = (raw ?? "").trim().toLowerCase();
  if (!t) return "";
  if (t.startsWith("[")) { const end = t.indexOf("]"); return end > 0 ? t.slice(1, end) : t; }
  return t.split(":")[0] ?? "";
}
const HOST_ALLOW = new Set(["localhost", "127.0.0.1", "::1", "host.docker.internal", "host.containers.internal"]);
for (const raw of (process.env.SKLUBOT_HOST_ALLOWLIST ?? "").split(",")) { const h = hostNameOf(raw); if (h) HOST_ALLOW.add(h); }
let publicHost = "";
try { publicHost = new URL(config.publicUrl).hostname.toLowerCase(); } catch { /* keep loopback-only */ }
if (publicHost) HOST_ALLOW.add(publicHost.replace(/^\[(.*)\]$/, "$1"));
const hostGuardOn = !!process.env.SKLUBOT_HOST_ALLOWLIST?.trim() || (publicHost !== "" && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(publicHost));
function hostAllowed(host: string): boolean {
  if (!host || HOST_ALLOW.has(host)) return true;
  if (!host.includes(".")) return true; // single-label internal names (docker service names)
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host); // private IPv4 literals
}
export const hostGuard: MiddlewareHandler = async (c, next) => {
  if (!hostGuardOn) return next();
  const p = c.req.path;
  if (p.includes("/v1/bot") || p.includes("/v1/mcp")) return next();
  if (!hostAllowed(hostNameOf(c.req.header("host")))) return c.json({ error: "Unknown host." }, 403);
  return next();
};
