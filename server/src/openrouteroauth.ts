import { createHash, randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { apiProviders } from "./apimodels.js";
import { seal, SESSION_COOKIE, unseal, userForToken } from "./auth.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { FREE_LINKS, FREE_ROUTER, sharedFreeStatus } from "./freemodels.js";
import { RateWindow } from "./hardening.js";
import { byLocale, pickLocale, type LocaleTexts } from "./lang/index.js";
import { fetchProblem, guardedFetch } from "./net.js";
import { modelsFromCatalog, OPENROUTER_HEADERS, OPENROUTER_PRESET, openRouterBase, openRouterCatalog } from "./openrouter.js";
import type { ApiProviderModel, Locale } from "./shared.js";
import { audit, now, sha256, users, type UserRecord } from "./store.js";
import { textDir } from "./clientshared/locales.js";

/**
 * « Se connecter avec OpenRouter »: OpenRouter's OAuth PKCE flow (https://openrouter.ai/docs/guides/overview/auth/oauth,
 * read 2026-11-30), done on the server so the key never reaches the browser.
 *   1. POST /openrouter/oauth/start (session): a random code_verifier, sealed and kept here with a random `state`, bound
 *      to the caller's session, for 10 minutes; the answer is the documented address
 *      https://openrouter.ai/auth?callback_url=…&code_challenge=<base64url(sha256(verifier))>&code_challenge_method=S256
 *      &state=…&key_label=Sklubot ("Never put [the verifier] in a URL").
 *   2. GET /openrouter/oauth/callback?code=…&state=… (PUBLIC: OpenRouter sends the browser back here): the state must be
 *      known, unused, under 10 minutes old and opened in the same session; it is spent at once (single use). Then
 *      POST https://openrouter.ai/api/v1/auth/keys { code, code_verifier, code_challenge_method: "S256" } → { key }.
 *      "The code is single-use and expires after 10 minutes." A refused code (400/403/405) is a clear page, nothing saved.
 *   3. The key is the account's own OpenRouter key (its credits, its own free limits): sealed like every provider key
 *      (apimodels.ts), never sent back, never logged ("Keep it out of URLs and logs").
 * Behind the session, on the caller's own OpenRouter only:
 *   GET    /openrouter/status   connected?, its free requests left today and credit (GET /api/v1/key), or its share of
 *                               the server's free pool (freemodels.ts); links to buy credit / revoke
 *   DELETE /openrouter          forget the key here; the answer links to the key's page on openrouter.ai to revoke it
 *                               (https://openrouter.ai/keys/<sha256 hex of the key>, the doc's "Deep-link to the user's key").
 */
export const OPENROUTER_AUTH_URL = "https://openrouter.ai/auth";
const CALLBACK_PATH = "/api/openrouter/oauth/callback";
const TTL_MS = 10 * 60_000;

q.run(`CREATE TABLE IF NOT EXISTS openrouter_oauth (state TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL, verifier_enc TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
q.run(`CREATE TABLE IF NOT EXISTS openrouter_signins (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, provider_id TEXT NOT NULL, connected_at INTEGER NOT NULL)`);

const b64url = (b: Buffer) => b.toString("base64url");
export const challengeOf = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());
/** The callback address: https on PUBLIC_URL (a localhost address is accepted by OpenRouter for local tests). */
export function callbackUrl(): string | null {
  let u: URL;
  try { u = new URL(config.publicUrl); } catch { return null; }
  const local = u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  return u.protocol === "https:" || local ? `${u.origin}${CALLBACK_PATH}` : null;
}

type Msg = "ok" | "state" | "denied" | "code" | "network" | "save" | "https" | "busy";
const TEXT: LocaleTexts<Record<Msg | "back", string>> = {
  fr: {
    ok: "C'est fait : ton compte OpenRouter est connecté. Tu peux fermer cette fenêtre.",
    state: "Cette connexion n'est plus valable (lien déjà utilisé, trop ancien, ou ouvert dans un autre navigateur). Recommence depuis Sklubot.",
    denied: "La connexion a été annulée sur OpenRouter. Rien n'a changé.",
    code: "OpenRouter a refusé ce code : il a expiré (10 minutes) ou a déjà servi. Recommence depuis Sklubot.",
    network: "OpenRouter ne répond pas. Réessaie dans un moment.",
    save: "La clé n'a pas pu être enregistrée. Réessaie.",
    https: "La connexion à OpenRouter demande une adresse https pour ce serveur (PUBLIC_URL).",
    busy: "Trop d'essais. Attends un peu et réessaie.",
    back: "Retour à Sklubot",
  },
  en: {
    ok: "Done: your OpenRouter account is connected. You can close this window.",
    state: "This sign-in is no longer valid (link already used, too old, or opened in another browser). Start again from Sklubot.",
    denied: "The sign-in was cancelled on OpenRouter. Nothing changed.",
    code: "OpenRouter refused this code: it expired (10 minutes) or was already used. Start again from Sklubot.",
    network: "OpenRouter is not answering. Try again in a moment.",
    save: "The key could not be saved. Try again.",
    https: "Signing in with OpenRouter needs an https address for this server (PUBLIC_URL).",
    busy: "Too many tries. Wait a little and try again.",
    back: "Back to Sklubot",
  },
  es: {
    ok: "Listo: tu cuenta de OpenRouter está conectada. Puedes cerrar esta ventana.",
    state: "Esta conexión ya no es válida (enlace ya usado, demasiado antiguo o abierto en otro navegador). Empieza de nuevo desde Sklubot.",
    denied: "La conexión se canceló en OpenRouter. No ha cambiado nada.",
    code: "OpenRouter rechazó este código: caducó (10 minutos) o ya se usó. Empieza de nuevo desde Sklubot.",
    network: "OpenRouter no responde. Inténtalo de nuevo en un momento.",
    save: "No se pudo guardar la clave. Inténtalo de nuevo.",
    https: "Conectarse con OpenRouter necesita una dirección https para este servidor (PUBLIC_URL).",
    busy: "Demasiados intentos. Espera un poco y vuelve a intentarlo.",
    back: "Volver a Sklubot",
  },
  de: {
    ok: "Fertig: Dein OpenRouter-Konto ist verbunden. Du kannst dieses Fenster schließen.",
    state: "Diese Anmeldung ist nicht mehr gültig (Link schon benutzt, zu alt oder in einem anderen Browser geöffnet). Fang in Sklubot neu an.",
    denied: "Die Anmeldung wurde bei OpenRouter abgebrochen. Nichts wurde geändert.",
    code: "OpenRouter hat diesen Code abgelehnt: Er ist abgelaufen (10 Minuten) oder wurde schon benutzt. Fang in Sklubot neu an.",
    network: "OpenRouter antwortet nicht. Versuch es gleich noch einmal.",
    save: "Der Schlüssel konnte nicht gespeichert werden. Versuch es noch einmal.",
    https: "Die Anmeldung mit OpenRouter braucht eine https-Adresse für diesen Server (PUBLIC_URL).",
    busy: "Zu viele Versuche. Warte kurz und versuch es noch einmal.",
    back: "Zurück zu Sklubot",
  },
  it: {
    ok: "Fatto: il tuo account OpenRouter è collegato. Puoi chiudere questa finestra.",
    state: "Questo accesso non è più valido (link già usato, troppo vecchio o aperto in un altro browser). Ricomincia da Sklubot.",
    denied: "L'accesso è stato annullato su OpenRouter. Non è cambiato nulla.",
    code: "OpenRouter ha rifiutato questo codice: è scaduto (10 minuti) o è già stato usato. Ricomincia da Sklubot.",
    network: "OpenRouter non risponde. Riprova tra un momento.",
    save: "Non è stato possibile salvare la chiave. Riprova.",
    https: "L'accesso con OpenRouter richiede un indirizzo https per questo server (PUBLIC_URL).",
    busy: "Troppi tentativi. Aspetta un po' e riprova.",
    back: "Torna a Sklubot",
  },
  pt: {
    ok: "Pronto: sua conta do OpenRouter está conectada. Você pode fechar esta janela.",
    state: "Esta conexão não é mais válida (link já usado, antigo demais ou aberto em outro navegador). Comece de novo pelo Sklubot.",
    denied: "A conexão foi cancelada no OpenRouter. Nada mudou.",
    code: "O OpenRouter recusou este código: ele expirou (10 minutos) ou já foi usado. Comece de novo pelo Sklubot.",
    network: "O OpenRouter não está respondendo. Tente de novo daqui a pouco.",
    save: "Não foi possível salvar a chave. Tente de novo.",
    https: "Entrar com o OpenRouter precisa de um endereço https para este servidor (PUBLIC_URL).",
    busy: "Tentativas demais. Espere um pouco e tente de novo.",
    back: "Voltar ao Sklubot",
  },
  zh: {
    ok: "完成：你的 OpenRouter 账户已连接。你可以关闭此窗口。",
    state: "此次登录已失效（链接已用过、太久，或在另一个浏览器中打开）。请从 Sklubot 重新开始。",
    denied: "已在 OpenRouter 上取消登录。没有任何改动。",
    code: "OpenRouter 拒绝了此代码：它已过期（10 分钟）或已被使用。请从 Sklubot 重新开始。",
    network: "OpenRouter 没有响应。请稍后再试。",
    save: "无法保存密钥。请重试。",
    https: "使用 OpenRouter 登录需要此服务器有一个 https 地址（PUBLIC_URL）。",
    busy: "尝试次数太多。请稍等后再试。",
    back: "返回 Sklubot",
  },
  ja: {
    ok: "完了：OpenRouter アカウントがつながりました。このウィンドウは閉じてかまいません。",
    state: "このログインはもう有効ではありません（リンクが使用済み、古すぎる、または別のブラウザーで開かれた）。Sklubot からやり直してください。",
    denied: "OpenRouter でログインがキャンセルされました。何も変わっていません。",
    code: "OpenRouter がこのコードを拒否しました：期限切れ（10分）か、すでに使われています。Sklubot からやり直してください。",
    network: "OpenRouter が応答しません。少ししてからもう一度試してください。",
    save: "キーを保存できませんでした。もう一度試してください。",
    https: "OpenRouter でのログインには、このサーバーの https アドレス（PUBLIC_URL）が必要です。",
    busy: "試行回数が多すぎます。少し待ってからもう一度試してください。",
    back: "Sklubot に戻る",
  },
  ar: {
    ok: "تم: حسابك على OpenRouter متصل الآن. يمكنك إغلاق هذه النافذة.",
    state: "تسجيل الدخول هذا لم يعد صالحًا (رابط مستخدم من قبل، أو قديم جدًا، أو فُتح في متصفح آخر). ابدأ من جديد من Sklubot.",
    denied: "تم إلغاء تسجيل الدخول على OpenRouter. لم يتغير شيء.",
    code: "رفض OpenRouter هذا الرمز: انتهت صلاحيته (10 دقائق) أو استُخدم من قبل. ابدأ من جديد من Sklubot.",
    network: "OpenRouter لا يستجيب. حاول مرة أخرى بعد قليل.",
    save: "تعذّر حفظ المفتاح. حاول مرة أخرى.",
    https: "يحتاج تسجيل الدخول عبر OpenRouter إلى عنوان https لهذا الخادم (PUBLIC_URL).",
    busy: "محاولات كثيرة جدًا. انتظر قليلًا ثم حاول مرة أخرى.",
    back: "العودة إلى Sklubot",
  },
  hi: {
    ok: "हो गया: आपका OpenRouter अकाउंट जुड़ गया है। आप यह विंडो बंद कर सकते हैं।",
    state: "यह लॉग इन अब मान्य नहीं है (लिंक पहले ही इस्तेमाल हो चुका है, बहुत पुराना है, या किसी दूसरे ब्राउज़र में खोला गया)। Sklubot से फिर से शुरू करें।",
    denied: "OpenRouter पर लॉग इन रद्द कर दिया गया। कुछ नहीं बदला।",
    code: "OpenRouter ने यह कोड नहीं माना: इसकी समय सीमा (10 मिनट) खत्म हो गई या यह पहले ही इस्तेमाल हो चुका है। Sklubot से फिर से शुरू करें।",
    network: "OpenRouter जवाब नहीं दे रहा। थोड़ी देर में फिर कोशिश करें।",
    save: "key सेव नहीं हो सकी। फिर कोशिश करें।",
    https: "OpenRouter से लॉग इन करने के लिए इस सर्वर का https पता (PUBLIC_URL) चाहिए।",
    busy: "बहुत ज़्यादा कोशिशें। थोड़ा रुककर फिर कोशिश करें।",
    back: "Sklubot पर वापस जाएँ",
  },
};
const say = (loc: Locale | undefined, k: Msg | "back") => byLocale(loc, TEXT)[k];
const escHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** The page the browser lands on: says how it went, tells the app's tabs (BroadcastChannel), closes itself when it worked. */
function resultPage(c: Context, locale: Locale, ok: boolean, msg: Msg) {
  const script = `try{new BroadcastChannel("sklubot-openrouter").postMessage({ok:${ok}})}catch(e){}try{window.opener&&window.opener.postMessage({type:"sklubot-openrouter",ok:${ok}},${JSON.stringify(config.publicUrl)})}catch(e){}${ok ? 'setTimeout(function(){window.close();setTimeout(function(){location.replace("/")},400)},1200)' : ""}`;
  const html = `<!doctype html><html lang="${locale}" dir="${textDir(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Sklubot</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f6f8;color:#1d1d24;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}main{max-width:420px;background:#fff;border-radius:14px;padding:28px;box-shadow:0 6px 30px rgba(0,0,0,.08);text-align:center}p{line-height:1.5}.ok{color:#137a3f}.ko{color:#b3261e}a{color:#4f46e5}@media(prefers-color-scheme:dark){body{background:#15151a;color:#ececf1}main{background:#1f1f26}}</style></head>
<body><main><p class="${ok ? "ok" : "ko"}">${escHtml(say(locale, msg))}</p><p><a href="/">${escHtml(say(locale, "back"))}</a></p></main><script>${script}</script></body></html>`;
  const csp = `default-src 'none'; script-src 'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'`;
  return c.html(html, ok ? 200 : 400, { "referrer-policy": "no-referrer", "cache-control": "no-store", "content-security-policy": csp });
}

const ownRows = (userId: string) => q.all<{ id: string; key_enc: string | null }>("SELECT id, key_enc FROM user_providers WHERE user_id = ? AND preset = 'openrouter' ORDER BY created_at", userId);
const FREE_MODEL: ApiProviderModel = { id: FREE_ROUTER, contextWindow: null, input: 0, output: 0, cached: 0 };

/** Saves the key from the sign-in as the account's own OpenRouter (a new key replaces the previous one). */
async function saveKey(userId: string, key: string): Promise<string> {
  const cur = ownRows(userId)[0];
  if (cur) {
    const p = apiProviders.get(userId, cur.id);
    const models = p && !p.models.some((m) => m.id === FREE_ROUTER) ? [FREE_MODEL, ...p.models].slice(0, 30) : undefined;
    apiProviders.update(userId, cur.id, { key, ...(models ? { models } : {}) });
    return cur.id;
  }
  // The free router first (no credit needed), then the "Recommandés" paid models for when the person buys credit.
  let models: ApiProviderModel[] = [FREE_MODEL];
  try { const cat = await openRouterCatalog(); models = [FREE_MODEL, ...modelsFromCatalog(cat.recommended, cat, 29).filter((m) => m.id !== FREE_ROUTER)]; } catch { /* the router alone */ }
  return apiProviders.create(userId, { name: OPENROUTER_PRESET.name, baseUrl: openRouterBase(), key, models, preset: "openrouter", images: true }).id;
}

const starts = new RateWindow(10, 10 * 60_000);
const looks = new RateWindow(30, 60_000);

/** The public callback (before the session middleware): see the header. */
export function registerOpenRouterOAuthPublic(api: Hono<any>) {
  api.get("/openrouter/oauth/callback", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    const session = userForToken(token);
    let locale = pickLocale(session?.locale, c.req.header("accept-language"));
    const state = c.req.query("state") ?? "";
    const row = state && state.length <= 200 ? q.get<{ user_id: string; session_hash: string; verifier_enc: string; expires_at: number }>("SELECT * FROM openrouter_oauth WHERE state = ?", state) : undefined;
    if (!row) return resultPage(c, locale, false, "state");
    q.run("DELETE FROM openrouter_oauth WHERE state = ?", state); // single use, whatever happens next
    locale = users.localeOf(row.user_id);
    if (row.expires_at < now() || !token || sha256(token) !== row.session_hash || session?.id !== row.user_id) return resultPage(c, locale, false, "state");
    const code = c.req.query("code") ?? "";
    if (!code) return resultPage(c, locale, false, "denied");
    if (code.length > 2000) return resultPage(c, locale, false, "code");
    let key: string;
    try {
      const res = await guardedFetch(`${openRouterBase()}/auth/keys`, {
        method: "POST", headers: { "content-type": "application/json", ...OPENROUTER_HEADERS },
        body: JSON.stringify({ code, code_verifier: unseal(row.verifier_enc), code_challenge_method: "S256" }), signal: AbortSignal.timeout(15_000),
      });
      const j = (await res.json().catch(() => null)) as { key?: unknown } | null;
      if (!res.ok) { audit(row.user_id, "apps", `OpenRouter sign-in refused (${res.status})`); return resultPage(c, locale, false, res.status >= 500 ? "network" : "code"); }
      if (typeof j?.key !== "string" || !j.key.trim() || j.key.length > 400 || /[\s\0-\x1f]/.test(j.key)) return resultPage(c, locale, false, "code");
      key = j.key.trim();
    } catch (err) {
      console.error("[openrouter-oauth]", fetchProblem(err) ?? "exchange failed");
      return resultPage(c, locale, false, "network");
    }
    try {
      const pid = await saveKey(row.user_id, key);
      q.run("INSERT INTO openrouter_signins (user_id, provider_id, connected_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET provider_id = excluded.provider_id, connected_at = excluded.connected_at", row.user_id, pid, now());
      audit(row.user_id, "apps", "OpenRouter connected (Se connecter avec OpenRouter)");
    } catch { return resultPage(c, locale, false, "save"); }
    return resultPage(c, locale, true, "ok");
  });
}

export function registerOpenRouterOAuthRoutes(api: Hono<any>) {
  const user = (c: Context) => c.get("user") as UserRecord;
  api.post("/openrouter/oauth/start", (c) => {
    const u = user(c);
    const cb = callbackUrl();
    if (!cb) return c.json({ error: say(u.locale, "https") }, 409);
    if (starts.over(u.id)) return c.json({ error: say(u.locale, "busy") }, 429);
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) return c.json({ error: say(u.locale, "state") }, 401);
    const verifier = b64url(randomBytes(32));
    const state = b64url(randomBytes(24));
    const t = now();
    q.run("DELETE FROM openrouter_oauth WHERE expires_at < ?", t);
    // At most 5 sign-ins under way per account (several tabs); the oldest goes.
    q.run("DELETE FROM openrouter_oauth WHERE user_id = ? AND state NOT IN (SELECT state FROM openrouter_oauth WHERE user_id = ? ORDER BY created_at DESC LIMIT 4)", u.id, u.id);
    q.run("INSERT INTO openrouter_oauth (state, user_id, session_hash, verifier_enc, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)", state, u.id, sha256(token), seal(verifier), t, t + TTL_MS);
    const url = new URL(OPENROUTER_AUTH_URL);
    url.searchParams.set("callback_url", cb);
    url.searchParams.set("code_challenge", challengeOf(verifier));
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", state);
    url.searchParams.set("key_label", "Sklubot");
    return c.json({ url: url.toString(), expiresIn: TTL_MS / 1000 });
  });

  api.get("/openrouter/status", async (c) => {
    const u = user(c);
    const row = ownRows(u.id).find((r) => r.key_enc);
    const links = { credits: OPENROUTER_PRESET.creditsUrl, keys: OPENROUTER_PRESET.keysUrl, privacy: FREE_LINKS.privacy };
    const shared = sharedFreeStatus(u.id);
    if (!row?.key_enc) return c.json({ connected: false, viaSignIn: false, own: null, shared, links });
    const viaSignIn = !!q.get("SELECT 1 AS x FROM openrouter_signins WHERE user_id = ? AND provider_id = ?", u.id, row.id);
    let own: { freeRequests: { used: number; limit: number; remaining: number } | null; creditUsd: number | null; refused?: boolean } = { freeRequests: null, creditUsd: null };
    if (!looks.over(u.id)) {
      try {
        // GET /api/v1/key (https://openrouter.ai/docs/api-reference/limits): `free_model_daily_requests`, `limit_remaining`.
        const res = await guardedFetch(`${openRouterBase()}/key`, { headers: { authorization: `Bearer ${unseal(row.key_enc)}`, ...OPENROUTER_HEADERS }, signal: AbortSignal.timeout(10_000) });
        const j = (await res.json().catch(() => null)) as { data?: { limit_remaining?: unknown; free_model_daily_requests?: { used?: unknown; limit?: unknown; remaining?: unknown } } } | null;
        const f = j?.data?.free_model_daily_requests;
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
        if (res.status === 401 || res.status === 403) own = { ...own, refused: true };
        else if (res.ok) own = {
          freeRequests: f && n(f.used) !== null && n(f.limit) !== null && n(f.remaining) !== null ? { used: n(f.used)!, limit: n(f.limit)!, remaining: n(f.remaining)! } : null,
          creditUsd: n(j?.data?.limit_remaining),
        };
      } catch { /* not reachable now: shown as unknown */ }
    }
    return c.json({ connected: true, viaSignIn, own, shared, links });
  });

  api.delete("/openrouter", (c) => {
    const u = user(c);
    const rows = ownRows(u.id);
    const key = rows.find((r) => r.key_enc)?.key_enc;
    const plain = key ? unseal(key) : null;
    const revokeUrl = plain ? `https://openrouter.ai/keys/${createHash("sha256").update(plain).digest("hex")}` : OPENROUTER_PRESET.keysUrl;
    for (const r of rows) apiProviders.remove(u.id, r.id);
    q.run("DELETE FROM openrouter_signins WHERE user_id = ?", u.id);
    if (rows.length) audit(u.id, "apps", "OpenRouter disconnected (key forgotten here)");
    return c.json({ ok: true, removed: rows.length, revokeUrl, keysUrl: OPENROUTER_PRESET.keysUrl });
  });
}
