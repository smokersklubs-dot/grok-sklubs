#!/usr/bin/env node
// « Version → build → installation → vérification » (docs/RECETTE.md): which build answers at an address, is it the one
// expected, and does the live site answer a visitor correctly? Read-only: GET requests only, no account, nothing written.
// Every app file the download page offers (/api/downloads) is probed too: its first byte only (Range: bytes=0-0).
//
//   npm run release:check -- https://bots.example.fr                  compares with origin/main (run `git fetch` first)
//   npm run release:check -- https://bots.example.fr --ref v1.2.0     compares with a tag, a branch or a commit
//   npm run release:check -- http://localhost:3000 --ref HEAD
//
// Add --strict for a commercial HTTPS candidate: warnings become release blockers.
// Add --companions to check the public two-size animation index and decode four WebP samples.
// Prints PASS / WARN / FAIL per item and exits 1 when anything FAILs (WARN does not fail: e.g. HSTS, which the proxy in
// front of Sklubot — Coolify, Caddy — usually adds, or a server « degraded » that still answers).
// The commit comes from GET /api/health (server/src/buildinfo.ts): it is « unknown » when the image was built without
// SOURCE_COMMIT (Coolify: Advanced > Build > Source commit availability, see Dockerfile.production).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 15_000;
const HELP = `Usage: npm run release:check -- URL [--ref REF] [--strict] [--companions[=full]]
  --ref REF     Compare the live build with this local Git ref (default origin/main).
  --strict      Require HTTPS and treat warnings as failures.
  --companions  Check 177 IDs and 2,850 indexed moods (each lists availability at 96 and 256 px).
                Decode four sample WebPs. This does not verify all 5,700 files or visual quality.
                Run from a checkout with npm ci and Node TypeScript support.
  --companions=full  Also hash all 5,700 versioned public files (817 MB) after verifying the commit.`;

/** Parses `URL [--ref REF]`. */
export function parseArgs(argv) {
  const o = { url: "", ref: "origin/main" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--strict") o.strict = true;
    else if (a === "--companions") o.companions = true;
    else if (a === "--companions=full") o.companions = "full";
    else if (a === "--ref") o.ref = argv[++i] ?? "";
    else if (a.startsWith("--ref=")) o.ref = a.slice(6);
    else if (!o.url && !a.startsWith("-")) o.url = a;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!/^https?:\/\/[^/\s]+/i.test(o.url)) throw new Error("give the address to check, e.g. npm run release:check -- https://bots.example.fr");
  if (!o.ref) throw new Error("--ref needs a value (a tag, a branch or a commit)");
  const target = new URL(o.url);
  if (target.username || target.password || target.search || target.hash || target.pathname !== "/") throw new Error("give a bare server origin, without credentials, path, query or fragment");
  o.url = target.origin;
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

// Read bounded, same-origin public responses. No redirects, server-selected addresses or local asset fallback.
async function companionBytes(base, path, type, limit, fetchImpl) {
  const res = await fetchImpl(base + path, {
    redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "user-agent": "sklubot-release-check", accept: type },
  });
  if (res.status !== 200 || res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== type) {
    await res.body?.cancel();
    throw Error(`${path} → HTTP ${res.status}, expected ${type}`);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of res.body) {
    length += chunk.byteLength;
    if (length > limit) throw Error(`${path} exceeds ${limit} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

async function checkCompanions(base, fetchImpl, exhaustive) {
  const { COMPANION_IDS: ids } = await import("../server/src/companions.ts");
  const { COMPANION_MOODS: full, KEY_MOODS: key, COMPANION_LOOP_VERSION: version } =
    await import("../server/src/clientshared/companionAnimation.ts");
  if (ids.length !== 177 || new Set(ids).size !== 177 || !ids.includes("coeur-menthe") ||
      key.length !== 16 || new Set(key).size !== 16 || full.length !== 34 || new Set(full).size !== 34 ||
      !key.every(m => full.includes(m))) throw Error("Unexpected local companion catalogue");
  // The server checks both sizes per mood and accepts at most 18 IDs at a time.
  for (let i = 0; i < ids.length; i += 18) {
    const batch = ids.slice(i, i + 18);
    const path = "/companions/animations.json?ids=" + batch.map(encodeURIComponent).join(",");
    const index = json((await companionBytes(base, path, "application/json", 64 * 1024, fetchImpl)).toString("utf8"));
    if (!index || typeof index !== "object" || Array.isArray(index) || Object.keys(index).length !== batch.length)
      throw Error(`Invalid animation index for batch starting at ${batch[0]}`);
    for (const id of batch) {
      const want = id === "coeur-menthe" ? full : key;
      const got = index[id];
      if (!Array.isArray(got) || got.length !== want.length || !want.every(m => got.includes(m)))
        throw Error(`${id} requires exactly ${want.length} indexed moods at both sizes`);
    }
  }
  // Probe one bundled bonus and one restored loop, at both resolutions, independently of the index.
  const { default: sharp } = await import("sharp");
  for (const loop of ["coeur-menthe-talk_happy", "boule-menthe-talk"]) for (const px of [96, 256]) {
    const path = `/companions/anim/${px}/${loop}.webp`;
    const bytes = await companionBytes(base, path + "?v=" + version, "image/webp", 2_000_000, fetchImpl);
    try {
      if (bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WEBP") throw Error();
      const animation = sharp(bytes, { animated: true, limitInputPixels: px * px * 64, failOn: "warning" });
      const m = await animation.metadata();
      if (m.format !== "webp" || m.width !== px || m.pageHeight !== px || !m.hasAlpha ||
          !(m.pages >= 2) || m.delay?.length !== m.pages || !m.delay.every(ms => ms > 0)) throw Error();
      await animation.raw().toBuffer();
    } catch { throw Error(`${path} is not a valid animated ${px} px WebP`); }
  }
  if (!exhaustive) return "177 IDs, 2,850 indexed moods at 96 and 256 px. Decoded 4 samples out of 5,700 expected files.";
  const expected = JSON.parse(await readFile(new URL("./companions/fin03-runtime.json", import.meta.url), "utf8"));
  if (version !== expected.servedSha256.slice(0, 12)) throw Error("Companion cache version mismatch");
  const paths = ids.flatMap(id => (id === "coeur-menthe" ? full : key)
    .flatMap(m => [96, 256].map(size => `/companions/anim/${size}/${id}-${m}.webp`))).sort();
  const digest = createHash("sha256");
  let total = 0;
  // Four at a time, in deterministic byte order. No ZIP, credentials or private bucket needed.
  for (let i = 0; i < paths.length; i += 4) {
    const batch = paths.slice(i, i + 4);
    const files = await Promise.all(batch.map(p => companionBytes(base, p + "?v=" + version, "image/webp", 2_000_000, fetchImpl)));
    for (const [j, bytes] of files.entries()) {
      total += bytes.length;
      if (total > expected.servedBytes) throw Error("Companion transfer exceeds expected size");
      digest.update(createHash("sha256").update(bytes).digest("hex") + "  " + batch[j] + "\n");
    }
  }
  if (total !== expected.servedBytes || digest.digest("hex") !== expected.servedSha256)
    throw Error("The served animations differ from the approved FIN03 release");
  return `177 IDs, 2,850 moods, ${paths.length} WebPs, ${total} bytes. SHA-256 verified.`;
}

/** A file's first byte (Range: bytes=0-0), following redirects (GitHub sends release files to its storage); the rest is not downloaded. */
async function probe(fetchImpl, url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { redirect: "follow", signal: ctl.signal, headers: { "user-agent": "sklubot-release-check", range: "bytes=0-0" } });
    try { await res.body?.cancel(); } catch { /* already read */ }
    return res.status;
  } finally {
    clearTimeout(timer);
  }
}

/** What a file of /api/downloads must be called for its system (server/src/relay.ts DESKTOP_FILE, ANDROID_FILE). */
const NAME_FOR = {
  windows: /^Sklubot-\d+\.\d+\.\d+-win\.(exe|zip)$/,
  mac: /^Sklubot-\d+\.\d+\.\d+-mac\.(dmg|zip)$/,
  linux: /^Sklubot-\d+\.\d+\.\d+-linux\.(AppImage|deb|rpm)$/,
  android: /^sklubot-android-\d+\.\d+\.\d+\.apk$/,
};

/**
 * Every file /api/downloads offers: its name matches its system and kind, its version is the one in its name, the
 * link answers 200 or 206, and so does its SHA256SUMS.txt. No file at all only warns (a server without builds).
 */
export async function checkDownloadFiles(base, list, fetchImpl = globalThis.fetch) {
  const files = [];
  for (const f of Array.isArray(list?.desktop) ? list.desktop : []) files.push({ os: f.os, kind: f.kind, name: String(f.name ?? ""), url: String(f.url ?? ""), version: f.version, sums: f.sha256Url });
  if (list?.android && !list.android.legacy) files.push({ os: "android", kind: "apk", name: String(list.android.name ?? ""), url: String(list.android.url ?? ""), version: list.android.version, sums: list.android.sha256Url });
  if (!files.length) return { state: "WARN", detail: "no app file is offered (/api/downloads lists none)" };
  const bad = [];
  const sums = new Set();
  for (const f of files) {
    const rule = NAME_FOR[f.os];
    if (!rule || !rule.test(f.name)) { bad.push(`${f.name || "?"}: not a ${f.os} file name`); continue; }
    if (f.kind !== "apk" && !f.name.endsWith(`.${f.kind}`)) bad.push(`${f.name}: kind ${f.kind} does not match`);
    if (f.version && !f.name.includes(`-${f.version}`)) bad.push(`${f.name}: version ${f.version} does not match`);
    if (!f.url.endsWith(`/${encodeURIComponent(f.name)}`) && !f.url.endsWith(`/${f.name}`)) bad.push(`${f.name}: the link names another file (${f.url})`);
    const status = await probe(fetchImpl, new URL(f.url, `${base}/`).href);
    if (status !== 200 && status !== 206) bad.push(`${f.name} → HTTP ${status}`);
    if (f.sums) sums.add(f.sums);
  }
  for (const u of sums) {
    const status = await probe(fetchImpl, u);
    if (status !== 200 && status !== 206) bad.push(`SHA256SUMS.txt → HTTP ${status} (${u})`);
  }
  return bad.length ? { state: "FAIL", detail: bad.join(", ") } : { state: "PASS", detail: `${files.length} files answer (${files.map((f) => f.name).join(", ")})${sums.size ? `, ${sums.size} SHA256SUMS.txt` : ""}` };
}

/**
 * Runs the checks against `base`. `expected`: the commit the build should be (null: not compared, a FAIL).
 * Returns [{ name, state: "PASS" | "WARN" | "FAIL", detail }].
 */
export async function runChecks(base, { expected = null, ref = "", fetchImpl = globalThis.fetch, strict = false, companions = false } = {}) {
  const out = [];
  const add = (name, state, detail = "") => out.push({ name, state: strict && state === "WARN" ? "FAIL" : state, detail });
  if (strict && !base.startsWith("https://")) add("HTTPS", "FAIL", "commercial qualification requires HTTPS");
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
    else if (typeof commit !== "string" || !/^[a-f0-9]{40}$/i.test(commit) || typeof expected !== "string" || !/^[a-f0-9]{40}$/i.test(expected)) add("version", "FAIL", "full 40-character Git commit required for both live build and expected ref");
    else if (commit.toLowerCase() !== expected.toLowerCase()) add("version", "FAIL", `live ${commit.slice(0, 12)} ≠ ${ref} ${expected.slice(0, 12)} (version ${version}, built ${builtAt})`);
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

  if (companions) await safely("companions", async () => {
    const exhaustive = companions === "full";
    if (exhaustive && (!out.some(row => row.name === "version" && row.state === "PASS") || health?.ok !== true))
      throw Error("Full catalogue requires a verified live commit");
    add("companions", "PASS", await checkCompanions(base, fetchImpl, exhaustive));
  });

  // 3. Public routes answer; private ones refuse a visitor
  let downloads = null;
  await safely("public routes", async () => {
    const bad = [];
    const d = await get(fetchImpl, `${base}/api/downloads`);
    downloads = json(d.body);
    if (d.status !== 200 || !downloads) bad.push(`/api/downloads → ${d.status}`);
    for (const p of ["/telecharger", "/confidentialite"]) {
      const r = await get(fetchImpl, `${base}${p}`);
      if (r.status !== 200) bad.push(`${p} → ${r.status}`);
    }
    add("public routes", bad.length ? "FAIL" : "PASS", bad.join(", ") || "/api/downloads, /telecharger, /confidentialite");
  });
  if (downloads) await safely("download files", async () => { const r = await checkDownloadFiles(base, downloads, fetchImpl); add("download files", r.state, r.detail); });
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
    if (base.startsWith("https://")) {
      const hsts = h.get("strict-transport-security") ?? "";
      const ages = [...hsts.matchAll(/(?:^|;)\s*max-age\s*=\s*(\d+)\s*(?=;|$)/gi)];
      const age = ages.length === 1 ? Number(ages[0][1]) : 0;
      add("HSTS", Number.isSafeInteger(age) && age > 0 ? "PASS" : "WARN", hsts || "no Strict-Transport-Security (add it at the proxy)");
    }
  }
  return out;
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") return console.log(HELP);
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(String(e.message)); process.exit(2); }
  const expected = resolveRef(o.ref);
  console.log(`Sklubot release check: ${o.url} (expected: ${o.ref}${expected ? ` = ${expected.slice(0, 12)}` : ", unknown here"})`);
  const results = await runChecks(o.url, { expected, ref: o.ref, strict: o.strict, companions: o.companions });
  for (const r of results) console.log(`${r.state.padEnd(4)}  ${r.name.padEnd(17)} ${r.detail}`);
  const fails = results.filter((r) => r.state === "FAIL").length;
  const warns = results.filter((r) => r.state === "WARN").length;
  console.log(fails ? `\n${fails} FAIL, ${warns} WARN: not accepted.` : `\nRead-only checks passed${warns ? ` (${warns} WARN)` : ""}. This is not a full commercial acceptance.`);
  process.exit(fails ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
