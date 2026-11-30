// Screenshots of the free launch (freemodels.ts, openrouteroauth.ts): the « Se connecter avec OpenRouter » button in
// the onboarding and in Settings → Models, the « part gratuite » card in the chat, and the connected state, at 390 and
// 1440 px, light and dark → docs/screenshots/openrouter-free/.
//   npm run build -w web && node scripts/shots-openrouter-free.mjs
// Starts its own server (hosted mode, free plan) on a temporary data folder with a local fake OpenRouter (nothing
// leaves the machine). A share of 1 request a day makes the card appear on the second message.
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs/screenshots/openrouter-free");
mkdirSync(OUT, { recursive: true });

const SERVER_KEY = "sk-or-v1-shots-server-0123456789";
const OWN_KEY = "sk-or-v1-shots-own-0123456789abc";
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const json = (s, o) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(o));
    if (process.env.SHOTS_DEBUG) console.log("FAKE", req.method, req.url, String(req.headers.authorization ?? "").slice(0, 14));
    if (req.url?.startsWith("/api/v1/models")) return json(200, { data: [] });
    if (req.url === "/api/v1/auth/keys") return json(200, { key: OWN_KEY });
    const auth = req.headers.authorization;
    if (auth !== `Bearer ${SERVER_KEY}` && auth !== `Bearer ${OWN_KEY}`) return json(401, {});
    if (req.url === "/api/v1/key") return json(200, { data: { limit_remaining: auth === `Bearer ${OWN_KEY}` ? 4.5 : null, free_model_daily_requests: auth === `Bearer ${OWN_KEY}` ? { used: 8, limit: 50, remaining: 42 } : { used: 120, limit: 1000, remaining: 880 } } });
    if (req.url === "/api/v1/chat/completions") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Bonjour ! Je réfléchis avec un modèle gratuit d’OpenRouter. Que veux-tu faire aujourd’hui ?" } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      return void res.end(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0 } })}\n\ndata: [DONE]\n\n`);
    }
    json(404, {});
  });
});
const fakePort = await new Promise((r) => { fake.listen(0, "127.0.0.1", () => r(fake.address().port)); });

const port = 18943;
const dataDir = mkdtempSync(join(tmpdir(), "sklubot-shots-orfree-"));
const env = { ...process.env, PORT: String(port), PUBLIC_URL: `http://localhost:${port}`, DATA_DIR: dataDir, SESSION_SECRET: "shots-secret-shots-secret-shots-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  HOSTED_MODE: "1", OPEN_SIGNUP: "1", SIGNUP_PER_IP: "1000", EMAIL_VERIFICATION: "0", FREE_PLAN_COMPUTER: "personal", ALLOW_PRIVATE_FETCH: "1", OPENROUTER_BASE_URL: `http://127.0.0.1:${fakePort}/api/v1`,
  OPENROUTER_API_KEY: SERVER_KEY, FREE_DAILY_REQUESTS_PER_ACCOUNT: "1" };
for (const k of ["PADDLE_ENV", "PADDLE_API_KEY", "PADDLE_WEBHOOK_SECRET", "PADDLE_CLIENT_TOKEN", "PADDLE_PRODUCT_ID", "GOOGLE_LOGIN_CLIENT_ID", "GOOGLE_LOGIN_CLIENT_SECRET", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "DEFAULT_MODEL", "DEMO_MODE"]) delete env[k];
const child = spawn("npx", ["tsx", "src/index.ts"], { cwd: join(ROOT, "server"), env, stdio: ["ignore", "pipe", "pipe"], detached: true });
child.stderr.on("data", (d) => { if (process.env.SHOTS_DEBUG || /error/i.test(String(d))) process.stderr.write(d); }); if (process.env.SHOTS_DEBUG) child.stdout.on("data", (d) => process.stderr.write(d));
const base = `http://localhost:${port}`;
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
const call = async (method, path, body, cookie = "") => {
  const r = await fetch(`${base}/api${path}`, { method, redirect: "manual", headers: { "content-type": "application/json", origin: base, cookie }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), cookie: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("sklubot_session=")) ?? "" };
};
await call("POST", "/auth/signup", { email: "owner@sklubot.example", password: "owner-password-1", name: "Owner", locale: "fr" });

const browser = await chromium.launch();
const stop = () => { try { process.kill(-child.pid, "SIGTERM"); } catch { /* gone */ } fake.close(); };
process.on("uncaughtException", (e) => { console.error(e); stop(); process.exit(1); });
process.on("unhandledRejection", (e) => { console.error(e); stop(); process.exit(1); });
const VARIANTS = [["390", { width: 390, height: 844 }, "light"], ["1440", { width: 1440, height: 900 }, "light"], ["390", { width: 390, height: 844 }, "dark"], ["1440", { width: 1440, height: 900 }, "dark"]];
const shot = async (p, name, full = false) => { await p.waitForTimeout(500); await p.screenshot({ path: join(OUT, `${name}.png`), fullPage: full }); };
const openSettings = async (p, label, id) => {
  if (!(await p.$(".app-settings"))) { await p.waitForSelector(".shell"); await p.keyboard.press("Control+,"); await p.waitForSelector(".app-settings"); await p.waitForTimeout(400); }
  // A phone shows the sections as a list to pick from; a wide screen as buttons.
  const select = await p.$(".settings-mobile-select");
  if (select && (await select.isVisible())) await select.selectOption(id);
  else await p.click(`.app-settings-nav button:has-text('${label}')`, { timeout: 4000 });
  await p.waitForTimeout(700);
};
/** Until the bot's chat has `n` answers or cards (a turn takes a moment to start: "not running" is not "done"). */
const waitAnswers = async (cookie, botId, n) => {
  for (let i = 0; i < 600; i++) {
    const rows = (await call("GET", `/bots/${botId}/rows?limit=100`, undefined, cookie)).json?.rows ?? [];
    if (rows.filter((r) => (r.body.kind === "message" && r.body.role === "assistant") || (r.body.kind === "notice" && r.body.action?.kind === "plan")).length >= n) return;
    await new Promise((x) => setTimeout(x, 100));
  }
  throw new Error("the bot did not answer");
};

let n = 0;
for (const [w, size, scheme] of process.env.SHOTS_DEBUG ? VARIANTS.slice(0, 1) : VARIANTS) {
  const cust = await call("POST", "/auth/signup", { email: `camille-${++n}@example.org`, password: "camille-password-1", name: "Camille", locale: "fr", acceptTerms: true });
  const ctx = await browser.newContext({ viewport: size, colorScheme: scheme, locale: "fr-FR", deviceScaleFactor: 1 });
  const [cn, cv] = cust.cookie.split("=");
  await ctx.addCookies([{ name: cn, value: cv, url: base }]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  // 1. The first run: « Se connecter avec OpenRouter » on the OpenRouter card.
  await p.goto(`${base}/`);
  await p.waitForSelector(".onb .orc-signin");
  await p.evaluate(() => document.querySelector(".onb .orc")?.scrollIntoView({ block: "center" }));
  await shot(p, `onboarding-connect-${w}-${scheme}`);
  await p.click(".onb-foot .btn-ghost");
  await call("PUT", "/account/push-prompt", { status: "later" }, cust.cookie);
  // 2. The chat: one free answer, then the share of the day is used → the card with the connect button.
  const bot = (await call("GET", "/bots", undefined, cust.cookie)).json.bots.find((b) => b.primary);
  await call("POST", `/bots/${bot.id}/messages`, { text: "Bonjour !" }, cust.cookie);
  await waitAnswers(cust.cookie, bot.id, 1);
  await call("POST", `/bots/${bot.id}/messages`, { text: "Tu peux m’aider à préparer ma semaine ?" }, cust.cookie);
  await waitAnswers(cust.cookie, bot.id, 2);
  await p.goto(`${base}/`);
  await p.waitForSelector(".hosted-notice-actions .orc-signin");
  await p.evaluate(() => document.querySelector(".hosted-notice-actions")?.scrollIntoView({ block: "center" }));
  await shot(p, `chat-free-share-card-${w}-${scheme}`);
  // 3. Settings → Models: the OpenRouter card with the button and the share of the day.
  await openSettings(p, "Modèles", "models");
  await p.waitForSelector(".app-settings .orc-signin");
  await p.evaluate(() => document.querySelector(".app-settings .orc")?.scrollIntoView({ block: "center" }));
  await shot(p, `settings-models-connect-${w}-${scheme}`);
  // 4. Connected (the OAuth round trip done against the fake: start → callback in this session).
  const start = await call("POST", "/openrouter/oauth/start", {}, cust.cookie);
  const state = new URL(start.json.url).searchParams.get("state");
  await call("GET", `/openrouter/oauth/callback?code=shots-code&state=${state}`, undefined, cust.cookie);
  await p.keyboard.press("Escape").catch(() => undefined);
  await p.reload();
  await openSettings(p, "Modèles", "models");
  await p.waitForSelector(".app-settings .orc-ok", { timeout: 15000 });
  await p.evaluate(() => document.querySelector(".app-settings .orc")?.scrollIntoView({ block: "center" }));
  await shot(p, `settings-models-connected-${w}-${scheme}`);
  await ctx.close();
}
await browser.close();
stop();
console.log(`Screenshots in ${OUT}`);
process.exit(0);
