import { randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { originAllowed } from "./auth.js";
import { isLocale, textDir, type Locale } from "./clientshared/locales.js";
import { refusalText } from "./apierrors.js";
import { hostedMode, isOperator } from "./hosted.js";
import { HttpError } from "./routeinput.js";
import { pickLocale } from "./lang/index.js";
import { PAGE_REPORT_REASONS, pageReports, type PageReportReason } from "./pagemoderation.js";
import { PAGE_PUBLIC_TEXT } from "./pagepublic-text.js";
import { afterHead } from "./pagewebgl.js";

/**
 * What a visitor sees around a public page in hosted mode: « Page créée par un utilisateur » and « Signaler ».
 *
 * The mention is in a page of ours that frames the creation, never inside the creation's own HTML, where its author could
 * hide it. Only a page opened in a window is framed (Sec-Fetch-Dest: document, sent by the browser itself:
 * https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Dest): the app's previews, link
 * previews of other services and browsers without that header get the page as before. Not framed either: a page its own
 * author opens signed in, and an operator's page (the service's own).
 *
 * Inside the frame the creation keeps its policy (pagefiles.ts) and gets one more permission: opening another site in the
 * whole window when the visitor clicks, as it could when it had the window to itself (inFrame). The frame itself never
 * shows another site (frame-src).
 *
 *   GET, POST /p/<token>/~report   the report form (no file of a page can have that name), 5 per connection and quarter hour
 */
const esc = (s: string) => s.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[ch]!));
const FRAME_PARAM = "sk-frame";
const langOf = (c: Context): Locale => { const l = c.req.query("l"); return isLocale(l) ? l : pickLocale(undefined, c.req.header("accept-language")); };
const css = "html{color-scheme:light dark}body{margin:0;font:14px/1.5 system-ui,-apple-system,sans-serif;background:#f5f6f7;color:#1e2024}a{color:#2a5fa8}@media(prefers-color-scheme:dark){body{background:#131416;color:#eceef1}a{color:#79b0ee}}";
const head = (l: Locale, title: string, more: string) => `<!doctype html><html lang="${l}" dir="${textDir(l)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${css}${more}</style></head>`;
const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };

/** Whether this answer is a user's page a visitor opens in a window. */
export const framed = (c: Context, page: { userId: string }) => hostedMode() && !isOperator(page.userId) && c.req.method === "GET" && c.req.header("sec-fetch-dest") === "document"
  && !c.req.path.endsWith("/~report") && c.res.status === 200 && /^(text\/html|image\/svg)/.test(c.res.headers.get("content-type") ?? "");

export function framePage(c: Context, page: { token: string; title: string }): Response {
  const l = pickLocale(undefined, c.req.header("accept-language")), t = PAGE_PUBLIC_TEXT[l], nonce = randomBytes(16).toString("base64");
  const u = new URL(c.req.url);
  u.searchParams.set(FRAME_PARAM, "1");
  // The part after # is the page's; a site the page tried to open by itself is offered, and the page is shown again (once).
  const script = `let back=0;const f=document.querySelector("iframe"),base=f.getAttribute("src"),go=()=>{if(location.hash)f.src=base+location.hash};go();addEventListener("hashchange",go);f.addEventListener("load",()=>f.focus());
document.addEventListener("securitypolicyviolation",(e)=>{if(e.effectiveDirective!=="frame-src"||!/^https?:/.test(e.blockedURI))return;const p=document.querySelector("#away"),a=p.querySelector("a");a.href=e.blockedURI;a.textContent=new URL(e.blockedURI).host;p.hidden=false;if(!back++)go(f.src=base)});`;
  const body = `<body><iframe src="${esc(u.pathname + u.search)}" title="${esc(page.title)}" sandbox="allow-scripts allow-forms allow-popups allow-top-navigation-by-user-activation" allow="fullscreen *; autoplay *; clipboard-write *; gamepad *; accelerometer *; gyroscope *"></iframe>
<footer><span>${esc(t.by)}</span><span id="away" hidden>${esc(t.away)} <a rel="noreferrer"></a></span><a href="/p/${esc(page.token)}/~report?l=${l}" rel="nofollow">${esc(t.report)}</a></footer><script nonce="${nonce}">${script}</script></body></html>`;
  return new Response(head(l, page.title, "body{display:flex;flex-direction:column;height:100vh;height:100dvh}iframe{flex:1;border:0;width:100%;min-height:0;background:#fff}footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 16px;padding:0 14px;font-size:13px;line-height:32px}footer a{padding:0 4px}") + body, { headers: {
    ...HEADERS, vary: "Sec-Fetch-Dest, Accept-Language",
    "content-security-policy": `default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  } });
}

// Links, « location.href = » and location.assign/replace towards another page: in the whole window on a click; without a
// click, left to the frame, whose policy refuses it and offers the site under the page (framePage).
const LINKS = `<script>(function(){function u(x){return new URL(x,document.baseURI)}function same(x){return x.href.split("#")[0]===location.href.split("#")[0]}
function go(x){var to=u(x);if(!same(to)&&navigator.userActivation&&navigator.userActivation.isActive)top.location.href=to.href;else location.href=to.href}
window.skNav={set href(x){go(x)},assign:go,replace:go};
document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(a&&(!a.target||a.target==="_self")&&/^https?:$/.test(a.protocol)&&!same(a))a.target="_top"},true)})()</script>`;
const NAVIGATE = /(?<![\w$.])(?:(?:(?:window|document|self)\s*\.\s*)?location\s*\.\s*(?:href\s*=(?![=>])|(assign|replace)\s*\()|(?:window|document|self)\s*\.\s*location\s*=(?![=>]))/g;
const navigating = (code: string) => code.replace(NAVIGATE, (_m, call: string | undefined) => (call ? `skNav.${call}(` : "skNav.href="));
export const scriptInFrame = (c: Context, file: string, content: string) => (c.req.query(FRAME_PARAM) === "1" && /\.m?js$/i.test(file) ? navigating(content) : content);
// A script (up to the end of the page when nothing closes it, or its tag) or an on…="…" attribute: each part of the page is
// read once, whatever it holds. The page's own script files get the parameter too.
const CODE = /<script\b[^>]*(?:>[\s\S]*?(?:<\/script|$)|$)|\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi;
const ownScript = (code: string) => {
  const end = code.indexOf(">") + 1;
  return /^<script/i.test(code) ? code.slice(0, end).replace(/(\ssrc\s*=\s*)(["'])([^"'?#:/][^"'?#:]*)\2/i, `$1$2$3?${FRAME_PARAM}=1$2`) + code.slice(end) : code;
};
/** The creation as the frame above shows it: what opens another site opens it in the whole window. */
export function inFrame(c: Context, html: string): string {
  if (c.req.query(FRAME_PARAM) !== "1") return html;
  const out = html.replace(CODE, (code) => ownScript(navigating(code)));
  return afterHead(out, LINKS) ?? LINKS + out;
}
export function frameHeaders(c: Context, headers: Record<string, string>): Record<string, string> {
  if (c.req.query(FRAME_PARAM) !== "1") return headers;
  const csp = headers["content-security-policy"].replace(/^sandbox [^;]*/, (s) => `${s} allow-top-navigation-by-user-activation`).replace(/frame-ancestors (?!'self')/, "frame-ancestors 'self' ");
  return { ...headers, "content-security-policy": csp };
}

export interface PagePublicDeps { throttle(key: string, limit?: number): void; clientIp(c: Context): string }
export function registerPageReport(site: Hono<any>, pageOf: (c: Context) => { botId: string; path: string; title: string; token: string; userId: string; visibility: string } | null, deps: PagePublicDeps) {
  const formCss = "body{padding:24px 16px}main{max-width:560px;margin:0 auto}h1{font-size:1.35rem;margin:0 0 8px}fieldset{border:0;padding:0;margin:16px 0}legend{font-weight:600;padding:0 0 6px}label{display:block;padding:6px 0}input[type=email],textarea{font:inherit;width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #8a9099;border-radius:8px;background:transparent;color:inherit;margin-top:4px}button{font:inherit;min-height:44px;padding:9px 16px;border:0;border-radius:8px;background:#1b2f5c;color:#fff;cursor:pointer}.note{padding:10px 12px;border:1px solid #8a9099;border-radius:8px}.muted{opacity:.8;font-size:.93em}";
  const answer = (c: Context, l: Locale, body: string, status: 200 | 400 | 404 | 429 = 200) => c.body(`${head(l, PAGE_PUBLIC_TEXT[l].title, formCss)}<body><main>${body}</main></body></html>`, status, { ...HEADERS, "referrer-policy": "same-origin" /* no-referrer: the browser would send « Origin: null » with the form */, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
  const target = (c: Context) => { const p = hostedMode() ? pageOf(c) : null; return p && !isOperator(p.userId) ? p : null; };
  const form = (c: Context, l: Locale, page: { title: string; visibility: string }, error = "") => {
    const t = PAGE_PUBLIC_TEXT[l];
    return answer(c, l, `<h1>${esc(t.title)}</h1><p>${esc(t.lead.replace("{title}", () => (page.visibility === "link" ? page.title : "…")))}</p>${error ? `<p class="note" role="alert">${esc(error)}</p>` : ""}<form method="post" action="?l=${l}"><fieldset><legend>${esc(t.why)}</legend>${PAGE_REPORT_REASONS.map((r) => `<label><input type="radio" name="reason" value="${r}" required> ${esc(t[r])}</label>`).join("")}</fieldset><label>${esc(t.note)}<textarea name="note" rows="4" maxlength="1000"></textarea></label><label>${esc(t.contact)}<input type="email" name="contact" maxlength="200" autocomplete="email"></label><p class="muted">${esc(t.kept)}</p><button type="submit">${esc(t.send)}</button></form>`, error ? 400 : 200);
  };
  site.get("/p/:token/~report", (c) => { const l = langOf(c), page = target(c); return page ? form(c, l, page) : answer(c, l, `<p>${esc(PAGE_PUBLIC_TEXT[l].gone)}</p>`, 404); });
  site.post("/p/:token/~report", async (c) => {
    if (!originAllowed(c.req.header("origin") ?? null, c.req.header("host") ?? null)) return c.text("Forbidden", 403);
    const l = langOf(c), t = PAGE_PUBLIC_TEXT[l], page = target(c);
    try { deps.throttle(`page-report:${deps.clientIp(c)}`, 5); } catch (err) { if (!(err instanceof HttpError)) throw err; return answer(c, l, `<p class="note" role="alert">${esc(refusalText(c, err.message))}</p>`, 429); }
    if (!page) return answer(c, l, `<p>${esc(t.gone)}</p>`, 404);
    const f = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
    const reason = String(f.reason ?? "") as PageReportReason;
    if (!PAGE_REPORT_REASONS.includes(reason)) return form(c, l, page, t.why);
    pageReports.file(page, { reason, note: typeof f.note === "string" ? f.note : "", contact: typeof f.contact === "string" ? f.contact : "" });
    return answer(c, l, `<h1>${esc(t.thanks)}</h1><p>${esc(t.thanksMore)}</p>`);
  });
}
