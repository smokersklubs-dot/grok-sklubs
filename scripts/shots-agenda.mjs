// Screenshots of the Agenda of Missions (AgendaView.tsx) with a fictitious week (« étudiant + musique »): bot slots, a
// slot the owner fixed, a due date, an unavailable Wednesday → docs/screenshots/agenda/ (1320×826 like the owner's
// mockups, 1440 light/dark, 390 phone).
//   npm run build -w web && node scripts/shots-agenda.mjs
// Starts its own server on a temporary data folder; nothing leaves the machine.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs/screenshots/agenda");
mkdirSync(OUT, { recursive: true });
const port = 18951, base = `http://localhost:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "sklubot-agenda-"));
const env = { ...process.env, PORT: String(port), PUBLIC_URL: base, DATA_DIR: dataDir, SESSION_SECRET: "shots-secret-shots-secret-shots-secret", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", TZ: "UTC" };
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
  const bot = (await call("POST", "/bots", { name: "Juno" })).json.bot;

  // The week shown (this week, UTC): Monday 00:00.
  const DAY = 86_400_000, H = 3_600_000;
  const d = new Date(); d.setUTCHours(0, 0, 0, 0); const mon = d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY;
  const db = new DatabaseSync(join(dataDir, "sklubot.db"));
  const gen = db.prepare("SELECT generation FROM bots WHERE id=?").get(bot.id).generation;
  const now = Date.now();
  const add = (id, title, slot, due, owner) => {
    db.prepare("INSERT INTO tasks(id,bot_id,title,state,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(id, bot.id, title, "working", "", now, now);
    db.prepare("INSERT INTO task_continuity(task,generation,thread,deadline) VALUES (?,?,0,?)").run(id, gen, due);
    if (slot) db.prepare("INSERT INTO task_plan(task,starts_at,ends_at,owner_at) VALUES (?,?,?,?)").run(id, slot[0], slot[1], owner ? now : null);
  };
  add("t-analyse", "Réviser l'analyse", [mon + 18 * H, mon + 20 * H], null, false);
  add("t-repet", "Répétition du groupe", [mon + DAY + 20 * H, mon + DAY + 22 * H], null, true);
  add("t-algebre", "Réviser l'algèbre", [mon + 3 * DAY + 18 * H, mon + 3 * DAY + 20 * H], null, false);
  add("t-fiches", "Fiches d'analyse", [mon + 3 * DAY + 20 * H, mon + 3 * DAY + 22 * H], null, false);
  add("t-exam", "Examen de maths", null, mon + 5 * DAY + 9 * H, false);
  for (const id of ["t-algebre", "t-fiches"]) db.prepare("INSERT INTO task_history(task,at,state,note) VALUES (?,?,?,?)").run(id, now - 12 * 60_000, "plan", "slot moved from Wednesday");
  db.close();
  const put = await call("PUT", "/continuity/availability", { days: [[1080, 1320], [1200, 1380], "off", [1080, 1380], [1020, 1200], null, null], tz: "UTC" });
  if (put.status !== 200) throw new Error("availability: " + JSON.stringify(put.json));

  const browser = await chromium.launch();
  const variants = [["mockup", { width: 1320, height: 826 }, "light"], ["1440-light", { width: 1440, height: 900 }, "light"], ["1440-dark", { width: 1440, height: 900 }, "dark"], ["390", { width: 390, height: 844 }, "light"]];
  for (const [name, size, scheme] of variants) {
    const ctx = await browser.newContext({ viewport: size, colorScheme: scheme, locale: "fr-FR", timezoneId: "UTC", deviceScaleFactor: 1 });
    const [n, v] = cookie.split("=");
    await ctx.addCookies([{ name: n, value: v, url: base }]);
    const p = await ctx.newPage();
    await p.goto(`${base}/?view=missions&agenda=1`);
    await p.waitForSelector(".agenda-ev", { timeout: 15000 });
    await p.waitForTimeout(800);
    await p.screenshot({ path: join(OUT, `agenda-${name}.png`) });
    if (name === "mockup") {
      await p.getByRole("button", { name: "Modifier" }).click();
      await p.waitForTimeout(400);
      await p.screenshot({ path: join(OUT, "agenda-availability-edit.png") });
    }
    await ctx.close();
  }
  await browser.close();
  console.log("Screenshots in", OUT);
} finally {
  try { process.kill(-child.pid); } catch { /* gone */ }
}
