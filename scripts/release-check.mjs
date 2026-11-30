#!/usr/bin/env node
// « Version → build → installation → vérification » (docs/RECETTE.md): which build answers at an address, is it the one
// expected, and does the live site answer a visitor correctly? Read-only: GET requests only, no account, nothing written.
//
//   npm run release:check -- https://bots.example.fr                  compares with origin/main (run `git fetch` first)
//   npm run release:check -- https://bots.example.fr --ref v1.2.0     compares with a tag, a branch or a commit
//   npm run release:check -- http://localhost:3000 --ref HEAD
//
// Prints PASS / WARN / FAIL per item and exits 1 when anything FAILs (WARN does not fail: e.g. HSTS, which the proxy in
// front of Sklubot — Coolify, Caddy — usually adds, or a server « degraded » that still answers).
// The commit comes from GET /api/health (server/src/buildinfo.ts): it is « unknown » when the image was built without
// SOURCE_COMMIT (Coolify: Advanced > Build > Source commit availability, see Dockerfile.production).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 15_000;

/** Parses `URL [--ref REF]`. */
export function parseArgs(argv) {
  const o = { url: "", ref: "origin/main" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ref") o.ref = argv[++i] ?? "";
    else if (a.startsWith("--ref=")) o.ref = a.slice(6);
    else if (!o.url && !a.startsWith("-")) o.url = a;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!/^https?:\/\/[^/\s]+/i.test(o.url)) throw new Error("give the address to check, e.g. npm run release:check -- https://bots.example.fr");
  if (!o.ref) throw new Error("--ref needs a value (a tag, a branch or a commit)");
  o.url = o.url.replace(/\/+$/, "");
  return o;
}

/** The commit a Git ref names here, or null (not a checkout, unknown ref). */
export function resolveRef(ref, cwd = process.cwd()) {
  const r = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function get(fetchImpl, url, init = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { redirect: "manual", ...init, signal: ctl.signal, headers: { "user-agent": "sklubot-release-check", ...(init.headers ?? {}) } });
    const body = await res.text();
    return { status: res.status, headers: res.headers, body };
  } finally {
    clearTimeout(timer);
  }
}
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };

/**
 * Runs the checks against `base`. `expected`: the commit the build should be (null: not compared, a FAIL).
 * Returns [{ name, state: "PASS" | "WARN" | "FAIL", detail }].
 */
export async function runChecks(base, { expected = null, ref = "", fetchImpl = globalThis.fetch } = {}) {
  const out = [];
  const add = (name, state, detail = "") => out.push({ name, state, detail });
  const safely = async (name, fn) => { try { await fn(); } catch (e) { add(name, "FAIL", e.name === "AbortError" ? "no answer in time" : String(e.message ?? e).split("\n")[0]); } };

  // 1. Health and version
  let health = null;
  await safely("health", async () => {
    const r = await get(fetchImpl, `${base}/api/health`);
    health = json(r.body);
    if (r.status !== 200 || !health || health.ok !== true) return add("health", "FAIL", `HTTP ${r.status} ${r.body.slice(0, 120)}`);
    add("health", health.status === "ok" ? "PASS" : "WARN", `status=${health.status} code=${health.code}`);
  });
  if (health) {
    const { version = "?", commit = "unknown", builtAt = "unknown" } = health;
    if (!("commit" in health)) add("version", "FAIL", "this server does not say its build (older than buildinfo.ts)");
    else if (commit === "unknown") add("version", "FAIL", `version ${version}, commit unknown: the image was built without SOURCE_COMMIT (docs/RECETTE.md)`);
    else if (!expected) add("version", "FAIL", `version ${version}, commit ${commit}, built ${builtAt}; ${ref || "the ref"} is not known here (git fetch?)`);
    else if (commit !== expected.toLowerCase() && !expected.toLowerCase().startsWith(commit)) add("version", "FAIL", `live ${commit.slice(0, 12)} ≠ ${ref} ${expected.slice(0, 12)} (version ${version}, built ${builtAt})`);
    else add("version", "PASS", `version ${version}, commit ${commit.slice(0, 12)} = ${ref}, built ${builtAt}`);
  }

  // 2. The web app loads, with its files
  let html = "", page = null;
  await safely("web app", async () => {
    page = await get(fetchImpl, `${base}/`);
    html = page.body;
    const type = page.headers.get("content-type") ?? "";
    if (page.status !== 200 || !type.includes("text/html") || !/<div id="root"/.test(html)) return add("web app", "FAIL", `HTTP ${page.status} ${type}`);
    add("web app", "PASS", `${html.length} bytes`);
  });
  await safely("static files", async () => {
    const refs = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))];
    if (!refs.length) return add("static files", "FAIL", "the page names no /assets/ file");
    const bad = [];
    for (const p of refs.slice(0, 8)) {
      const r = await get(fetchImpl, `${base}${p}`);
      if (r.status !== 200 || !r.body.length) bad.push(`${p} → ${r.status}`);
    }
    for (const p of ["/manifest.webmanifest", "/icon.svg"]) {
      const r = await get(fetchImpl, `${base}${p}`);
      if (r.status !== 200) bad.push(`${p} → ${r.status}`);
    }
    add("static files", bad.length ? "FAIL" : "PASS", bad.length ? bad.join(", ") : `${Math.min(refs.length, 8)} assets, manifest, icon`);
  });

  // 3. Public routes answer; private ones refuse a visitor
  await safely("public routes", async () => {
    const bad = [];
    const d = await get(fetchImpl, `${base}/api/downloads`);
    if (d.status !== 200 || !json(d.body)) bad.push(`/api/downloads → ${d.status}`);
    for (const p of ["/telecharger", "/confidentialite"]) {
      const r = await get(fetchImpl, `${base}${p}`);
      if (r.status !== 200) bad.push(`${p} → ${r.status}`);
    }
    add("public routes", bad.length ? "FAIL" : "PASS", bad.join(", ") || "/api/downloads, /telecharger, /confidentialite");
  });
  await safely("visitor /api/me", async () => {
    const r = await get(fetchImpl, `${base}/api/me`);
    const me = json(r.body);
    add("visitor /api/me", r.status === 200 && me && me.user === null ? "PASS" : "FAIL", `HTTP ${r.status}${me ? `, user=${me.user === null ? "null" : "SET"}` : ""}`);
  });
  await safely("private routes", async () => {
    const bad = [];
    for (const p of ["/api/bots", "/api/health/deep"]) {
      const r = await get(fetchImpl, `${base}${p}`);
      if (r.status !== 401) bad.push(`${p} → ${r.status}`);
    }
    add("private routes", bad.length ? "FAIL" : "PASS", bad.join(", ") || "/api/bots and /api/health/deep refuse a visitor (401)");
  });

  // 4. Security headers (server/src/hardening.ts securityHeaders; HSTS is the HTTPS proxy's)
  if (page) {
    const h = page.headers;
    const missing = [];
    const csp = h.get("content-security-policy") ?? "";
    if (!csp.includes("frame-ancestors 'none'") || !csp.includes("object-src 'none'")) missing.push("content-security-policy");
    if (h.get("x-content-type-options") !== "nosniff") missing.push("x-content-type-options");
    if (!h.get("referrer-policy")) missing.push("referrer-policy");
    if (!/deny/i.test(h.get("x-frame-options") ?? "")) missing.push("x-frame-options");
    add("security headers", missing.length ? "FAIL" : "PASS", missing.length ? `missing: ${missing.join(", ")}` : "CSP, nosniff, referrer-policy, x-frame-options");
    if (base.startsWith("https://")) add("HSTS", /max-age=\d+/.test(h.get("strict-transport-security") ?? "") ? "PASS" : "WARN", h.get("strict-transport-security") ?? "no Strict-Transport-Security (add it at the proxy)");
  }
  return out;
}

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(String(e.message)); process.exit(2); }
  const expected = resolveRef(o.ref);
  console.log(`Sklubot release check: ${o.url} (expected: ${o.ref}${expected ? ` = ${expected.slice(0, 12)}` : ", unknown here"})`);
  const results = await runChecks(o.url, { expected, ref: o.ref });
  for (const r of results) console.log(`${r.state.padEnd(4)}  ${r.name.padEnd(17)} ${r.detail}`);
  const fails = results.filter((r) => r.state === "FAIL").length;
  const warns = results.filter((r) => r.state === "WARN").length;
  console.log(fails ? `\n${fails} FAIL, ${warns} WARN: not accepted.` : `\nAll checks passed${warns ? ` (${warns} WARN)` : ""}.`);
  process.exit(fails ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
