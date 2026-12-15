// The workflow studio (React Flow canvas, « Appel à un service », real run log) with fictitious data, light theme,
// at the Pixel Close size (1320×826). The weather template really calls Open-Meteo (free, no key).
//   npm run build -w web && node scripts/shots-workflows.mjs
// Starts its own server on a temporary data folder. Output: docs/screenshots/workflows/.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs/screenshots/workflows");
mkdirSync(OUT, { recursive: true });
const port = 18953, base = `http://localhost:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "sklubot-wf-shots-"));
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
  await call("POST", "/bots", { name: "Juno", label: "Cheffe d'orchestre", primary: true });
  const uptime = await call("POST", "/workflow-templates/use", { template: "uptime" });
  const weather = await call("POST", "/workflow-templates/use", { template: "weather" });
  // Point the « Surveiller un site » example at a real public address (fictitious data otherwise).
  const u = uptime.json.item;
  u.draft.nodes = u.draft.nodes.map((n) => n.id === "start" ? { ...n, config: { ...n.config, input: { site: "https://sklubot.sklubs.fr/api/health" } } } : n);
  await call("PUT", `/workflow-drafts/${u.draft.id}`, { draft: u.draft, expectedRevision: 1 });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1320, height: 826 }, colorScheme: "light", locale: "fr-FR", timezoneId: "Europe/Paris", deviceScaleFactor: 1, reducedMotion: "reduce" });
  const [n, v] = cookie.split("=");
  await ctx.addCookies([{ name: n, value: v, url: base }]);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  const open = async (label) => {
    await p.goto(`${base}/?view=workflows`, { timeout: 20000 });
    await p.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    await p.getByRole("button", { name: new RegExp(label) }).first().click();
    await p.waitForTimeout(800);
  };
  const shot = async (name, locator) => { await p.evaluate(() => document.fonts.ready); await (locator ?? p).screenshot({ path: join(OUT, `${name}.png`) }); };

  await open("Démarrage");
  await shot("01-studio");
  await shot("02-canevas", p.locator(".wf-rf"));
  await p.getByRole("button", { name: "Exécuter maintenant" }).click();
  await p.getByText("Réussi").first().waitFor({ timeout: 30000 });
  await p.waitForTimeout(500);
  await shot("03-canevas-apres-execution", p.locator(".wf-rf"));
  await shot("04-journal", p.locator(".wf-run"));
  await open("Toutes les 15 minutes");
  await p.getByRole("button", { name: "Exécuter maintenant" }).click();
  await p.getByText("Réussi").first().waitFor({ timeout: 30000 });
  await p.waitForTimeout(500);
  await shot("05-condition-branches", p.locator(".wf-rf"));
  await p.getByRole("button", { name: "Plein écran" }).click();
  await p.waitForTimeout(700);
  await shot("05b-plein-ecran");
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  await p.getByRole("button", { name: "Modèles" }).click();
  await p.waitForTimeout(600);
  await shot("06-modeles", p.locator(".wf-templates"));
  await p.getByRole("button", { name: "Gérer les clés" }).click();
  await shot("07-cles", p.locator(".wf-keys"));
  await p.locator(".wf-http").first().scrollIntoViewIfNeeded();
  await shot("08-appel-service", p.locator(".wf-http").first());
  await browser.close();
  const runs = await call("GET", `/workflow-drafts/${weather.json.item.draft.id}/runs`);
  console.log("weather run:", runs.json.runs[0]?.status, runs.json.runs[0]?.result?.slice(0, 200));
  const runs2 = await call("GET", `/workflow-drafts/${u.draft.id}/runs`);
  console.log("uptime run:", runs2.json.runs[0]?.status, runs2.json.runs[0]?.result?.slice(0, 200), runs2.json.runs[0]?.error, JSON.stringify(runs2.json.runs[0]?.steps?.map(s=>[s.label,s.status,s.error,s.attempts])));
  if (errors.length) console.log("Page errors:", errors);
} finally {
  try { process.kill(-child.pid); } catch { /* gone */ }
}
