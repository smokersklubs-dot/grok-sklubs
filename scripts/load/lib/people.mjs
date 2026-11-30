// Simulated people: accounts, their main bot, and what an active person does in the app.
import { randomBytes } from "node:crypto";
import { User, request } from "./client.mjs";
import { pool, sleep } from "./stats.mjs";

const RUN = randomBytes(3).toString("hex");
// Plain sentences: none of the demo model's keywords (llm/demo.ts), so the bot only writes, it calls no tool.
export const CHAT_LINES = [
  "Bonjour, comment avance la semaine ?",
  "Peux-tu me résumer la journée en trois lignes ?",
  "Merci pour ton aide, à plus tard.",
  "Quel est le point le plus urgent ce matin ?",
  "Rappelle-moi ce qu'on a dit hier, en bref.",
];

/** Creates `n` accounts (sign-up, then a separate sign-in to measure it) and finds each one's main bot. */
export async function makeUsers(base, rec, n, { from = 0, concurrency = 8 } = {}) {
  const idx = Array.from({ length: n }, (_, i) => from + i);
  return pool(idx, concurrency, async (i) => {
    const u = new User(base, { email: `load-${RUN}-${i}@load.test`, rec });
    await u.signup();
    await u.login();
    await u.firstBot();
    return u;
  });
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

/** One upload (raw bytes, X-Sklubot-Filename) then the download of the same file; checks the size. */
export async function uploadAndDownload(u, bytes) {
  const name = `essai-${Date.now()}-${Math.floor(Math.random() * 1e6)}.bin`;
  const r = await u.call("upload", "POST", `/api/bots/${u.botId}/uploads`, { body: randomBytes(bytes), headers: { "x-sklubot-filename": encodeURIComponent(name), "content-type": "application/octet-stream" } });
  const path = r.data?.attachment?.path;
  if (!r.ok || !path) return;
  const d = await u.call("download", "GET", `/api/bots/${u.botId}/files/download?path=${encodeURIComponent(path)}`);
  if (d.ok && d.body.length !== bytes) u.rec.fail("download_size", `got ${d.body.length} bytes, sent ${bytes}`);
}

/** Asks the bot to publish a page (fake model only: tool_search → page_publish), then returns the page's token. */
export async function publishPage(u) {
  const r = await u.chat("Publie la page du rapport de la semaine, s'il te plaît.", { action: "publish" });
  if (!r.ok) return null;
  const list = await u.call("pages_list", "GET", "/api/pages");
  const token = list.data?.pages?.[0]?.token ?? null;
  if (!token) u.rec.fail("publish_page", "no page after the publish turn");
  return token;
}

/** A page opened by a visitor without an account (no cookie), as when the link is shared. */
export async function viewPage(base, rec, token) {
  let r = await request(base, "GET", `/p/${token}`, { headers: { "x-forwarded-for": "10.250.0.1" } });
  if (r.status === 302 && r.headers.location) r = await request(base, "GET", new URL(r.headers.location, base).pathname, { headers: { "x-forwarded-for": "10.250.0.1" } });
  if (r.status === 200) rec.time("page_view", r.ms); else rec.fail("page_view", `HTTP ${r.status}`);
}

/**
 * What one active person does until `until`: opens the chat, writes and waits for each answer, sends and fetches files,
 * opens a shared page, reloads. `think`: seconds between actions [min, max].
 */
export async function activeLoop(u, until, { think = [3, 8], uploadBytes = [50_000, 1_000_000], pages = true } = {}) {
  while (Date.now() < until) {
    const roll = Math.random();
    if (roll < 0.5) await u.chat(pick(CHAT_LINES));
    else if (roll < 0.65) await uploadAndDownload(u, Math.round(rand(uploadBytes[0], uploadBytes[1])));
    else if (roll < 0.8) await u.call("open_chat", "GET", `/api/bots/${u.botId}/rows?limit=50`);
    else if (roll < 0.9 && pages && u.pageToken) await viewPage(u.base, u.rec, u.pageToken);
    else await u.call("me", "GET", "/api/me");
    const wait = rand(think[0], think[1]) * 1000;
    if (Date.now() + wait > until) break;
    await sleep(wait);
  }
}
