// Données d'essai et contrôles de l'exercice de restauration (scripts/release/restore-drill-local.sh).
// Tout est synthétique : adresses en @relq.exemple.fr, mots de passe tirés au hasard, fichiers d'octets aléatoires.
// Jamais de vraie donnée, jamais de clé de service.
//
//   node drill-data.mjs seed <url> <seed.json> [--accounts 3] [--light]   crée comptes, bots, messages, souvenirs,
//                                                                          compétences, fichiers, coffre (par l'API)
//   node drill-data.mjs pages <code> <seed.json>                           publie 2 pages par le code du serveur
//                                                                          (serveur ARRÊTÉ ; DATA_DIR et SESSION_SECRET
//                                                                          dans l'environnement)
//   node drill-data.mjs snapshot <code|-> <seed.json> <out.json> [--url U] état mesurable : nombre et empreintes des lignes
//                                                                          de chaque table, user_version, intégrité, empreinte de
//                                                                          chaque fichier de DATA_DIR ; avec --url :
//                                                                          connexions et pages publiques ; avec <code> :
//                                                                          valeurs du coffre déchiffrées
//   node drill-data.mjs compare <avant.json> <après.json> [--allow t1,t2] [--allow-health-probe-time]
//                                                                          écarts ; code 1 s'il y en a. Après démarrage
//                                                                          seulement, la dernière option permet l'heure
//                                                                          de monitor[key=probe,value=write], mise à jour
//                                                                          par /api/health ; jamais pour une copie à froid.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };

async function call(base, cookie, method, path, body, headers = {}, timeoutMs = 15_000) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  let payload = body;
  if (body !== undefined && !(body instanceof Uint8Array)) { h["content-type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch(base + path, { method, headers: h, body: payload, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  const set = res.headers.getSetCookie?.() ?? [];
  const session = set.map((c) => c.split(";")[0]).find((c) => c.startsWith("sklubot_session="));
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, cookie: session ?? null };
}

async function seed(base, out, nAccounts, light) {
  const data = { base, at: new Date().toISOString(), accounts: [], files: [], vault: [], warnings: [] };
  for (let a = 0; a < nAccounts; a++) {
    const email = `compte${a + 1}@relq.exemple.fr`, password = randomBytes(12).toString("base64url");
    const s = await call(base, null, "POST", "/api/auth/signup", { email, name: `Compte ${a + 1}`, password, locale: "fr" });
    if (s.status !== 200 || !s.cookie) throw new Error(`signup ${email}: ${s.status} ${s.text.slice(0, 200)}`);
    const cookie = s.cookie;
    const acc = { email, password, bots: [] };
    data.accounts.push(acc);
    for (const name of ["Rédactrice", "Analyste"]) {
      const r = await call(base, cookie, "POST", "/api/bots", { name: `${name} ${a + 1}`, label: name, description: "Bot d'essai (exercice de restauration)" });
      if (r.status !== 200) data.warnings.push(`bot ${name}: ${r.status} ${r.text.slice(0, 120)}`);
    }
    const list = await call(base, cookie, "GET", "/api/bots");
    const bots = list.json?.bots ?? [];
    if (list.status !== 200 || !Array.isArray(bots) || !bots.length) throw new Error(`bots ${email}: liste absente ou vide (${list.status})`);
    for (const bot of bots) {
      acc.bots.push({ id: bot.id, name: bot.name });
      const msgs = light ? ["Bonjour, premier message d'essai."] : ["Bonjour, premier message d'essai.", "Peux-tu résumer la semaine ?", "Merci, c'est noté."];
      for (const text of msgs) {
        const r = await call(base, cookie, "POST", `/api/bots/${bot.id}/messages`, { text });
        if (r.status !== 200) data.warnings.push(`message ${bot.id}: ${r.status} ${r.text.slice(0, 120)}`);
        await waitIdle(base, cookie, bot.id);
      }
      for (const text of [`Le client préféré du ${bot.name} est la boulangerie Martin.`, "Les rapports partent le lundi matin."]) {
        const r = await call(base, cookie, "POST", `/api/bots/${bot.id}/memories`, { text });
        if (r.status !== 200) data.warnings.push(`memory ${bot.id}: ${r.status} ${r.text.slice(0, 120)}`);
      }
      const sk = await call(base, cookie, "POST", `/api/bots/${bot.id}/skills`, { name: `Rapport hebdo ${bot.id.slice(-4)}`, description: "Procédure d'essai", body: "1. Lire les chiffres.\n2. Écrire trois lignes.\n" });
      if (sk.status !== 200) data.warnings.push(`skill ${bot.id}: ${sk.status} ${sk.text.slice(0, 120)}`);
      for (const size of light ? [64 * 1024] : [64 * 1024, 1536 * 1024]) {
        const bytes = randomBytes(size), name = `essai-${size}-${bot.id.slice(-6)}.bin`;
        const r = await call(base, cookie, "POST", `/api/bots/${bot.id}/uploads`, new Uint8Array(bytes), { "x-sklubot-filename": encodeURIComponent(name), "content-type": "application/octet-stream" });
        if (r.status !== 200) data.warnings.push(`upload ${name}: ${r.status} ${r.text.slice(0, 120)}`);
        else data.files.push({ email, bot: bot.id, name, size, sha256: sha(bytes), path: r.json?.attachment?.path ?? null });
      }
    }
    for (let v = 0; v < 2; v++) {
      const name = `Portail essai ${a + 1}-${v + 1}`, secret = randomBytes(16).toString("base64url");
      const r = await call(base, cookie, "POST", "/api/vault", { kind: "login", name, site: "portail.exemple.fr", username: email, password: secret });
      if (r.status !== 200) data.warnings.push(`vault ${name}: ${r.status} ${r.text.slice(0, 120)}`);
      else data.vault.push({ email, name, secret });
    }
  }
  writeFileSync(out, JSON.stringify(data, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ accounts: data.accounts.length, bots: data.accounts.reduce((n, a) => n + a.bots.length, 0), files: data.files.length, vault: data.vault.length, warnings: data.warnings }));
  if (data.warnings.length) process.exitCode = 1;
}

/** Waits until the bot's last row is an assistant reply (the demo model answers in a second or two), at most 20 s. */
async function waitIdle(base, cookie, botId) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    await sleep(Math.min(500, deadline - Date.now()));
    const remaining = Math.min(15_000, deadline - Date.now());
    if (remaining <= 0) break;
    const [r, state] = await Promise.all([
      call(base, cookie, "GET", `/api/bots/${botId}/rows?limit=5`, undefined, {}, remaining),
      call(base, cookie, "GET", "/api/bots", undefined, {}, remaining),
    ]);
    const rows = r.json?.rows, live = state.json?.live?.[botId];
    if (r.status !== 200 || !Array.isArray(rows) || state.status !== 200
      || !Array.isArray(state.json?.bots) || !state.json.bots.some((bot) => bot.id === botId)
      || !live || typeof live.running !== "boolean" || !Number.isInteger(live.queued) || live.queued < 0) {
      throw new Error(`État de fin du bot ${botId} non vérifiable (rows ${r.status}, bots ${state.status})`);
    }
    const last = rows[rows.length - 1]?.body;
    if (Date.now() < deadline && last?.role === "assistant" && !live.running && live.queued === 0 && !live.awaiting) return;
  }
  throw new Error(`Le bot ${botId} n'a pas terminé dans le délai de qualification de 20 secondes`);
}

async function pages(code, seedFile) {
  const data = JSON.parse(readFileSync(seedFile, "utf8"));
  const store = await import(join(code, "server/dist/store.js"));
  const { publishPage } = await import(join(code, "server/dist/agent/pagetools.js"));
  data.pages = [];
  for (const acc of data.accounts.slice(0, 2)) {
    const user = store.users.byEmail(acc.email), bot = store.bots.primary(user.id);
    const marker = randomBytes(24).toString("hex");
    const html = `<!doctype html><meta charset="utf-8"><title>Rapport ${acc.email}</title><h1>Rapport d'essai</h1><p>${marker}</p>`;
    const r = publishPage({ title: `Rapport ${acc.email}`, name: `rapport-essai`, html }, { bot, user, thread: undefined });
    const url = /Published at (\S+)/.exec(r.content)?.[1];
    if (r.isError || !url) throw new Error(`page: ${r.content}`);
    data.pages.push({ email: acc.email, url: new URL(url).pathname, marker });
  }
  writeFileSync(seedFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ pages: data.pages.length }));
  process.exit(0); // the server modules keep timers alive
}

const SKIP_FILE = /(^|\/)(sklubot\.db(-wal|-shm)?|sklubot\.db\.pre-v.*\.bak|(manual-)?backup-status\.json|restore-drill-status\.json|\.backup-tmp|db-snapshots|\.backup-app-tmp|\.lock|server\.lock)(\/|$)/;
function hashTree(dir) {
  const out = Object.create(null);
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name), rel = relative(dir, p);
      if (SKIP_FILE.test(rel)) continue;
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out[rel] = sha(readFileSync(p));
    }
  };
  walk(dir);
  return out;
}

const sqlName = (name) => `"${name.replaceAll('"', '""')}"`;
// Only hashes leave the database. Per-cell hashes let comparison project a newer schema onto the original
// columns without accepting changed row contents or mistaking an additive migration for data loss.
function fingerprintRows(db, table) {
  const columns = db.prepare(`PRAGMA table_info(${sqlName(table)})`).all().map((c) => c.name);
  const statement = db.prepare(`SELECT ${columns.map(sqlName).join(",")} FROM ${sqlName(table)}`);
  statement.setReadBigInts(true);
  const rows = statement.all().map((row) => columns.map((column) => {
    const value = row[column];
    if (value instanceof Uint8Array) return sha(Buffer.concat([Buffer.from("blob:"), value]));
    return sha(value === null ? "null:" : `${typeof value}:${String(value)}`);
  }));
  return { format: "sha256-cell-v1", columns, rows };
}

function validFingerprint(value, count) {
  return value?.format === "sha256-cell-v1" && Array.isArray(value.columns) && value.columns.length > 0
    && value.columns.every((column) => typeof column === "string") && new Set(value.columns).size === value.columns.length
    && Array.isArray(value.rows) && value.rows.length === count
    && value.rows.every((row) => Array.isArray(row) && row.length === value.columns.length
      && row.every((cell) => typeof cell === "string" && /^[a-f0-9]{64}$/.test(cell)));
}

function projectedRows(fingerprint, columns, allowHealthProbeTime = false) {
  const indexes = columns.map((column) => fingerprint.columns.indexOf(column));
  const key = fingerprint.columns.indexOf("key"), value = fingerprint.columns.indexOf("value"), at = fingerprint.columns.indexOf("at");
  // Native /api/health rewrites only this timestamp (server/src/monitor.ts). Match the exact key AND value
  // on each side, and require a single probe row: no other cell, row, or schema loss is exempted.
  const probes = allowHealthProbeTime && key >= 0 && value >= 0 && at >= 0
    ? fingerprint.rows.filter((row) => row[key] === sha("string:probe") && row[value] === sha("string:write")) : [];
  const probe = probes.length === 1 ? probes[0] : null;
  return fingerprint.rows.map((row) => sha(JSON.stringify(indexes.map((i) => row === probe && i === at ? null : row[i])))).sort();
}

async function snapshot(code, seedFile, out, url) {
  const dataDir = process.env.DATA_DIR, dbPath = process.env.DB_PATH ?? join(dataDir, "sklubot.db");
  const data = JSON.parse(readFileSync(seedFile, "utf8"));
  // A copy of the database (with its WAL) so the live file is never opened for writing by this check.
  const tmp = mkdtempSync(join(process.env.RELQ_TMP ?? tmpdir(), "relq-snap-"));
  for (const s of ["", "-wal"]) if (existsSync(dbPath + s)) copyFileSync(dbPath + s, join(tmp, "db" + s));
  const db = new DatabaseSync(join(tmp, "db"));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
  const counts = Object.create(null), rowFingerprints = Object.create(null);
  for (const t of tables) {
    counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${sqlName(t)}`).get().n;
    rowFingerprints[t] = fingerprintRows(db, t);
  }
  const snap = { at: new Date().toISOString(), userVersion: db.prepare("PRAGMA user_version").get().user_version, integrity: db.prepare("PRAGMA integrity_check").get().integrity_check, counts, rowFingerprints, files: hashTree(dataDir) };
  if (code !== "-") {
    const { unsealValue } = await import(join(code, "server/dist/datakey.js"));
    snap.vault = data.vault.map((v) => {
      const row = db.prepare("SELECT password_enc FROM vault WHERE name = ?").get(v.name);
      return { name: v.name, found: !!row, opens: !!row && unsealValue(row.password_enc) === v.secret };
    });
  }
  db.close(); rmSync(tmp, { recursive: true, force: true });
  snap.uploads = data.files.map((f) => ({ name: f.name, found: Object.entries(snap.files).some(([p, h]) => p.endsWith(f.name) && h === f.sha256) }));
  if (url) {
    snap.logins = [];
    for (const acc of data.accounts) {
      const r = await call(url, null, "POST", "/api/auth/login", { email: acc.email, password: acc.password });
      const b = r.cookie ? await call(url, r.cookie, "GET", "/api/bots") : null;
      const bad = await call(url, null, "POST", "/api/auth/login", { email: acc.email, password: acc.password + "x" });
      snap.logins.push({ email: acc.email, status: r.status, bots: b?.json?.bots?.length ?? null, wrongPasswordStatus: bad.status });
    }
    snap.pages = [];
    for (const p of data.pages ?? []) {
      const r = await fetch(url + p.url);
      const body = await r.text();
      snap.pages.push({ url: p.url, status: r.status, sameHtml: r.status === 200 && body.includes(p.marker) });
    }
  }
  writeFileSync(out, JSON.stringify(snap, null, 2));
  console.log(JSON.stringify({ userVersion: snap.userVersion, integrity: snap.integrity, tables: tables.length, rows: Object.values(counts).reduce((a, b) => a + b, 0), files: Object.keys(snap.files).length, vault: snap.vault?.filter((v) => v.opens).length, logins: snap.logins?.filter((l) => l.status === 200).length }));
}

function compare(aFile, bFile, allow, allowHealthProbeTime = false) {
  const a = JSON.parse(readFileSync(aFile, "utf8")), b = JSON.parse(readFileSync(bFile, "utf8"));
  const diffs = [], allowed = new Set(allow);
  if (allowHealthProbeTime) console.log("Tolérance après démarrage : seule la cellule monitor[key=probe,value=write].at peut varier");
  if (a.integrity !== "ok") diffs.push(`intégrité du snapshot d'origine : ${a.integrity}`);
  for (const [t, n] of Object.entries(a.counts)) {
    if (!(t in b.counts)) { diffs.push(`table ${t} absente après`); continue; }
    const before = a.rowFingerprints?.[t], after = b.rowFingerprints?.[t];
    if (!validFingerprint(before, n) || !validFingerprint(after, b.counts[t])) {
      diffs.push(`table ${t} : empreintes de contenu absentes ou invalides ; refaire les snapshots`);
      continue;
    }
    if (before.columns.some((column) => !after.columns.includes(column))) {
      diffs.push(`table ${t} : colonne d'origine absente après`);
      continue;
    }
    const allowProbeTime = allowHealthProbeTime && t === "monitor";
    const changed = JSON.stringify(projectedRows(before, before.columns, allowProbeTime)) !== JSON.stringify(projectedRows(after, before.columns, allowProbeTime));
    if (b.counts[t] !== n || changed) {
      const message = `table ${t} : ${n} avant, ${b.counts[t]} après${changed ? ", contenu des lignes différent" : ""}`;
      if (allowed.has(t)) console.log(`${message} (écart explicitement autorisé)`);
      else diffs.push(message);
    }
  }
  let same = 0;
  for (const [f, h] of Object.entries(a.files)) { if (b.files[f] === h) same++; else diffs.push(`fichier ${f} : ${b.files[f] ? "contenu différent" : "absent"}`); }
  for (const v of b.vault ?? []) if (!v.opens) diffs.push(`coffre ${v.name} : ne se déchiffre pas`);
  for (const u of b.uploads ?? []) if (!u.found) diffs.push(`fichier envoyé ${u.name} : introuvable ou différent`);
  for (const l of b.logins ?? []) if (l.status !== 200 || l.wrongPasswordStatus !== 401) diffs.push(`connexion ${l.email} : ${l.status} (mauvais mot de passe : ${l.wrongPasswordStatus})`);
  for (const p of b.pages ?? []) if (!p.sameHtml) diffs.push(`page ${p.url} : ${p.status}`);
  if (b.integrity !== "ok") diffs.push(`intégrité : ${b.integrity}`);
  console.log(`Fichiers identiques : ${same}/${Object.keys(a.files).length} ; tables comparées : ${Object.keys(a.counts).length}`);
  for (const d of diffs) console.log(`ÉCART : ${d}`);
  console.log(diffs.length ? `RÉSULTAT : ${diffs.length} écart(s)` : "RÉSULTAT : identique");
  process.exit(diffs.length ? 1 : 0);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "seed") await seed(rest[0], rest[1], Number(arg("accounts", 3)), process.argv.includes("--light"));
else if (cmd === "pages") await pages(rest[0], rest[1]);
else if (cmd === "snapshot") await snapshot(rest[0], rest[1], rest[2], arg("url"));
else if (cmd === "compare") compare(rest[0], rest[1], (arg("allow", "") || "").split(",").filter(Boolean), process.argv.includes("--allow-health-probe-time"));
else { console.error("usage: drill-data.mjs seed|pages|snapshot|compare …"); process.exit(2); }
