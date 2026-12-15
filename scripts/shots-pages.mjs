// Every main screen of the app at the size of the owner's Pixel Close mockups (1320×826, light, fr-FR), with fictitious
// data (Léa, Juno, Nova, Atlas), plus a side-by-side sheet « maquette | app » for the six screens that have a mockup.
//   npm run build -w web && node scripts/shots-pages.mjs
// Starts its own server on a temporary data folder; nothing leaves the machine. Output: docs/screenshots/pages/.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs/screenshots/pages");
const REFS = join(ROOT, "docs/product/pixel-close-references");
mkdirSync(OUT, { recursive: true });
const port = 18952, base = `http://localhost:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "sklubot-pages-"));
const env = { ...process.env, PORT: String(port), PUBLIC_URL: base, DATA_DIR: dataDir, SESSION_SECRET: "shots-secret-shots-secret-shots-secret", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", TZ: "Europe/Paris" };
const child = spawn("npx", ["tsx", "src/index.ts"], { cwd: join(ROOT, "server"), env, stdio: ["ignore", "pipe", "pipe"], detached: true });
child.stderr.on("data", (d) => { if (/error/i.test(String(d))) process.stderr.write(d); });
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  let cookie = "";
  const call = async (method, path, body) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { "content-type": "application/json", origin: base, cookie }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("sklubot_session="));
    if (set) cookie = set;
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  await call("POST", "/auth/signup", { email: "lea@sklubot.example", password: "owner-password-1", name: "Léa", locale: "fr" });
  const juno = (await call("POST", "/bots", { name: "Juno", label: "Cheffe d'orchestre", primary: true })).json.bot;
  const nova = (await call("POST", "/bots", { name: "Nova", label: "Réseaux sociaux" })).json.bot;
  const atlas = (await call("POST", "/bots", { name: "Atlas", label: "Analyste SEO" })).json.bot;

  const DAY = 86_400_000, H = 3_600_000, now = Date.now();
  const db = new DatabaseSync(join(dataDir, "sklubot.db"));
  const add = (id, bot, title, state, due) => {
    const gen = db.prepare("SELECT generation FROM bots WHERE id=?").get(bot.id).generation;
    db.prepare("INSERT INTO tasks(id,bot_id,title,state,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(id, bot.id, title, state, "", now - 2 * H, now - H);
    db.prepare("INSERT INTO task_continuity(task,generation,thread,deadline) VALUES (?,?,0,?)").run(id, gen, due);
  };
  add("t-1", juno, "Préparer le planning de la semaine", "working", now + DAY);
  add("t-2", nova, "Rédiger 3 publications Instagram (exemple)", "working", now + 2 * DAY);
  add("t-3", atlas, "Audit SEO de la page d'accueil (exemple)", "waiting", now + 3 * DAY);
  add("t-4", juno, "Relire le devis fournisseur (exemple)", "done", null);
  db.close();
  const created = await call("POST", "/creations", { botId: atlas.id, title: "Page d'accueil de la boutique (exemple)", kind: "page" });
  const creationId = created.json?.creation?.id ?? created.json?.id;

  const views = [
    ["01-accueil", "home"], ["02-applications", "apps"], ["03-connaissances", "knowledge"], ["04-missions", "missions"],
    ["05-agents", "agents"], ["06-creations", "creations"], ["07-conversations", `conversations&bot=${juno.id}`],
    ["08-decisions", "decisions"], ["09-agenda", "missions&agenda=1"], ["10-workflows", "workflows"], ["11-social", "social"],
  ];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1320, height: 826 }, colorScheme: "light", locale: "fr-FR", timezoneId: "Europe/Paris", deviceScaleFactor: 1, reducedMotion: "reduce" });
  const [n, v] = cookie.split("=");
  await ctx.addCookies([{ name: n, value: v, url: base }]);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  for (const [name, view] of views) {
    await p.goto(`${base}/?view=${view}`, { timeout: 20000 }).catch((e) => errors.push(name + ": " + e.message));
    await p.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(1200);
    await p.screenshot({ path: join(OUT, `${name}.png`) });
  }
  // The open creation (« Atelier » in the mockups).
  if (creationId) {
    await p.goto(`${base}/?view=creations&creation=${creationId}`, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(2000);
    await p.screenshot({ path: join(OUT, "06-atelier.png") });
  } else console.log("creation not created:", JSON.stringify(created.json));
  await browser.close();
  if (errors.length) console.log("Page errors:", errors);

  // Side-by-side sheets for the screens with a mockup (ImageMagick when present).
  const pairs = ["01-accueil", "02-applications", "03-connaissances", "04-missions", "05-agents", "06-atelier"];
  for (const s of pairs) {
    const app = join(OUT, `${s}.png`);
    if (!existsSync(app)) continue;
    try { execFileSync("convert", [join(REFS, `${s}.png`), app, "+append", join(OUT, `compare-${s}.png`)]); } catch { /* no ImageMagick */ }
  }
  console.log("Screenshots in", OUT);
} finally {
  try { process.kill(-child.pid); } catch { /* gone */ }
}
