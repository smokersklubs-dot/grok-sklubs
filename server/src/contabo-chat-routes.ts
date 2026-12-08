import { randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ContaboPilotError, readContaboPilotConfig, type PilotConfig } from "./contabo-pilot.js";
import { CHAT_LIMITS, ChatInputError, chatContaboPilot, checkConversation, pilotModel } from "./contabo-chat.js";

/**
 * The private test conversation page with Qwen (contabo-chat.ts), for the operator of a private test instance only:
 * same switches as the qualification page (CONTABO_PILOT_ENABLED, CONTABO_PILOT_OPERATOR_ID, CONTABO_PILOT_TOKEN), and
 * mounted after the application's session, origin and suspension gates. Nothing is written to the database.
 */
type ChatEnv = { Variables: { user: { id: string } } };
type Environment = Record<string, string | undefined>;
class ChatRouteError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}
const BASE = "/qualification/contabo/chat";
const MAX_BODY = 64 * 1024;
const INPUT_TIMEOUT_MS = 10_000;

function chatNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!value || /[^0-9]/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) throw new ContaboPilotError("pilot_configuration_invalid");
  return n;
}
/** The gateway settings, with the conversation's own deadline (the model may think for minutes on this CPU). */
export function chatConfig(env: Environment): { config: PilotConfig; maxTokens: number } {
  const base = readContaboPilotConfig(env);
  return {
    config: { ...base, timeoutMs: chatNumber(env.CONTABO_CHAT_TIMEOUT_MS, 900_000, 10_000, 900_000) },
    maxTokens: chatNumber(env.CONTABO_CHAT_MAX_TOKENS, 2048, 64, 2048),
  };
}

async function readJson(request: Request): Promise<unknown> {
  const media = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (media !== "application/json" || !request.body) throw new ChatInputError("invalid_conversation");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > MAX_BODY) throw new ChatInputError("conversation_too_long");
          chunks.push(part.value);
        }
      })(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ChatInputError("invalid_conversation")), INPUT_TIMEOUT_MS); }),
    ]);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch (error) {
    if (error instanceof ChatInputError) throw error;
    throw new ChatInputError("invalid_conversation");
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
}

export function registerContaboChatRoutes<E extends ChatEnv>(api: Hono<E>, environment: () => Environment = () => process.env, serverOwner: () => string | null = () => null) {
  let inFlight = false;
  const authorize = (c: Context<E>): Environment => {
    const env = environment();
    if (env.CONTABO_PILOT_ENABLED !== "1") throw new ChatRouteError("not_enabled", 404);
    const user = c.get("user");
    if (!user || typeof user.id !== "string") throw new ChatRouteError("sign_in_required", 401);
    const operator = env.CONTABO_PILOT_OPERATOR_ID;
    if (!operator || operator.length > 128 || operator.trim() !== operator) throw new ChatRouteError("operator_not_configured", 503);
    if (user.id !== (operator === "server-owner" ? serverOwner() : operator)) throw new ChatRouteError("operator_required", 403);
    c.header("Cache-Control", "no-store");
    return env;
  };
  const failure = (c: Context<E>, error: unknown) => {
    const known = error instanceof ContaboPilotError || error instanceof ChatRouteError;
    const code = known ? error.code : error instanceof ChatInputError ? error.message : "pilot_unavailable";
    const status = (known ? error.status : error instanceof ChatInputError ? 400 : 503) as ContentfulStatusCode;
    c.header("Cache-Control", "no-store");
    if (status === 429) c.header("Retry-After", "5");
    return c.json({ outcome: "failed", code }, status);
  };

  api.get(BASE, (c) => {
    try {
      authorize(c);
      const nonce = randomBytes(16).toString("base64");
      c.header("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
      return c.html(chatPage(nonce));
    } catch (error) {
      const code = error instanceof ChatRouteError || error instanceof ContaboPilotError ? error.code : "pilot_unavailable";
      const status = (error instanceof ChatRouteError || error instanceof ContaboPilotError ? error.status : 503) as ContentfulStatusCode;
      c.header("Cache-Control", "no-store");
      return c.html(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Qwen — accès refusé</title><p>Page indisponible. Code : <code>${code}</code>.</p></html>`, status);
    }
  });

  api.get(BASE + "/state", async (c) => {
    try {
      const env = authorize(c);
      if (inFlight) return c.json({ state: "busy" });
      const { config } = chatConfig(env);
      try { return c.json({ state: "ready", model: await pilotModel(config) }); } catch (error) {
        const code = error instanceof ContaboPilotError ? error.code : "gateway_unavailable";
        return c.json({ state: code === "gateway_busy" ? "busy" : "unavailable", code });
      }
    } catch (error) { return failure(c, error); }
  });

  api.post(BASE + "/reply", async (c) => {
    let ownsSlot = false;
    try {
      const env = authorize(c);
      if (c.req.header("sec-fetch-site") === "cross-site") throw new ChatRouteError("cross_site_refused", 403);
      const turns = checkConversation(await readJson(c.req.raw));
      if (inFlight) throw new ChatRouteError("chat_busy", 429);
      const { config, maxTokens } = chatConfig(env);
      inFlight = true;
      ownsSlot = true;
      return c.json({ outcome: "answered", ...(await chatContaboPilot(config, turns, maxTokens, c.req.raw.signal)) });
    } catch (error) { return failure(c, error); }
    finally { if (ownsSlot) inFlight = false; }
  });
}

/** The page: plain HTML and one inline script (by nonce), texts shown with textContent only. */
export function chatPage(nonce: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Qwen — conversation privée de test</title>
<style>:root{color-scheme:light dark;--bg:#f4f2ee;--fg:#1d1d1f;--mut:#5b5b60;--card:#fff;--line:#d9d6cf;--acc:#c2401c;--ok:#1f7a3f;--warn:#9a6700;--err:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#131416;--fg:#f2f2f2;--mut:#b4b4b8;--card:#1d1e21;--line:#34363a;--acc:#ff8a5c;--ok:#5cd08a;--warn:#e3b341;--err:#ff7b72}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}main{max-width:820px;margin:0 auto;padding:16px;display:flex;flex-direction:column;min-height:100vh}
header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}h1{font-size:20px;margin:8px 0}.note{color:var(--mut);font-size:14px;margin:4px 0 12px}
#state{font-weight:600;padding:6px 10px;border-radius:999px;border:1px solid var(--line);font-size:14px}#state[data-k=ready]{color:var(--ok)}#state[data-k=busy],#state[data-k=generating]{color:var(--warn)}#state[data-k=unavailable],#state[data-k=error]{color:var(--err)}
#log{flex:1;display:flex;flex-direction:column;gap:10px;padding:8px 0}.msg{padding:10px 12px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word;max-width:92%}
.user{align-self:flex-end;background:var(--acc);color:#fff}.assistant{align-self:flex-start;background:var(--card);border:1px solid var(--line)}.meta{font-size:12px;color:var(--mut);margin-top:6px;white-space:normal}
#err{color:var(--err);min-height:1.5em;margin:6px 0}form{display:flex;flex-direction:column;gap:8px;position:sticky;bottom:0;background:var(--bg);padding:8px 0}
textarea{width:100%;min-height:84px;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit;resize:vertical}
.row{display:flex;gap:8px;justify-content:space-between;align-items:center;flex-wrap:wrap}button{min-height:42px;padding:0 16px;border-radius:10px;border:0;font:600 15px system-ui;cursor:pointer}
#send{background:var(--acc);color:#fff}#new{background:transparent;color:var(--fg);border:1px solid var(--line)}button:disabled{opacity:.5;cursor:default}</style></head>
<body><main><header><h1>Conversation privée avec Qwen</h1><span id="state" role="status" data-k="unknown">État : vérification…</span></header>
<p class="note">Calcul effectué sur votre serveur Contabo. Conversation neuve, gardée seulement dans cette page : rien n'est enregistré, et recharger la page la vide. Ne saisissez aucune donnée SKLUBS/MEKOpack. Une réponse peut prendre plusieurs minutes.</p>
<div id="log" aria-live="polite"></div><p id="err" role="alert"></p>
<form id="f"><label for="q" class="note">Votre question (Ctrl+Entrée pour envoyer)</label><textarea id="q" maxlength="${CHAT_LIMITS.turnChars}" required></textarea>
<div class="row"><button type="button" id="new">Nouvelle conversation</button><button type="submit" id="send">Envoyer</button></div></form></main>
<script nonce="${nonce}">
const BASE='/api${BASE}';const log=document.getElementById('log'),q=document.getElementById('q'),send=document.getElementById('send'),nw=document.getElementById('new'),st=document.getElementById('state'),err=document.getElementById('err'),f=document.getElementById('f');
let convo=[],busy=false,timer=null;
const TEXT={ready:'Prêt',busy:'Occupé par une autre demande',unavailable:'Indisponible',generating:'Qwen génère la réponse…',error:'Erreur'};
const ERR={gateway_busy:'Qwen est occupé par une autre demande. Réessayez dans un instant.',chat_busy:'Une réponse est déjà en cours.',gateway_timeout:"Qwen n'a pas répondu dans le délai prévu.",gateway_unavailable:'Qwen est indisponible (démarrage, arrêt ou panne).',gateway_unauthorized:"La clé d'accès privée de Qwen est refusée.",gateway_response_invalid:'Réponse de Qwen illisible ou inattendue.',pilot_not_configured:"La connexion à Qwen n'est pas configurée.",pilot_configuration_invalid:'La configuration de la connexion à Qwen est invalide.',conversation_too_long:'Conversation trop longue : commencez une nouvelle conversation.',invalid_conversation:'Message refusé (vide ou caractères non autorisés).',sign_in_required:'Connectez-vous à SKLUBOT.',operator_required:"Ce compte n'est pas autorisé.",probe_cancelled:'Demande annulée.'};
function setState(k,extra){st.dataset.k=k;st.textContent='État : '+TEXT[k]+(extra?' — '+extra:'');}
function bubble(role,text,meta){const d=document.createElement('div');d.className='msg '+role;d.textContent=text;if(meta){const m=document.createElement('div');m.className='meta';m.textContent=meta;d.appendChild(m);}log.appendChild(d);d.scrollIntoView({block:'end'});return d;}
async function refresh(){if(busy)return;try{const r=await fetch(BASE+'/state',{cache:'no-store'});const j=await r.json();if(!r.ok){setState('error',ERR[j.code]||j.code);return;}setState(j.state,j.state==='ready'?j.model:(ERR[j.code]||''));}catch{setState('unavailable','serveur SKLUBOT injoignable');}}
function fmt(ms){return (ms/1000).toFixed(1).replace('.',',')+' s';}
async function ask(text){busy=true;send.disabled=true;nw.disabled=true;err.textContent='';convo.push({role:'user',content:text});const mine=bubble('user',text);const t0=Date.now();
setState('generating','0 s');timer=setInterval(()=>setState('generating',Math.round((Date.now()-t0)/1000)+' s'),1000);
try{const r=await fetch(BASE+'/reply',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:convo})});let j={};try{j=await r.json();}catch{}
if(!r.ok||j.outcome!=='answered'){throw new Error(j.code||('http_'+r.status));}
const parts=[fmt(j.elapsedMs)];if(j.completionTokens!=null)parts.push(j.completionTokens+' tokens générés');if(j.tokensPerSecond!=null)parts.push(String(j.tokensPerSecond).replace('.',',')+' tokens/s');if(j.truncated)parts.push('réponse coupée : limite de longueur atteinte');
const answer=j.answer||'(réponse vide : la limite a été atteinte pendant la réflexion)';convo.push({role:'assistant',content:j.answer||'…'});bubble('assistant',answer,parts.join(' · '));q.value='';
}catch(e){convo.pop();mine.remove();q.value=text;const code=e.message;err.textContent=(ERR[code]||('Erreur : '+code))+' Votre question est restée dans la zone de saisie.';setState(code==='gateway_busy'||code==='chat_busy'?'busy':'error');clearInterval(timer);busy=false;send.disabled=false;nw.disabled=false;return;}
clearInterval(timer);busy=false;send.disabled=false;nw.disabled=false;q.focus();refresh();}
f.addEventListener('submit',(e)=>{e.preventDefault();const t=q.value.trim();if(t&&!busy)ask(t);});
q.addEventListener('keydown',(e)=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();f.requestSubmit();}});
nw.addEventListener('click',()=>{if(busy)return;convo=[];log.textContent='';err.textContent='';q.value='';q.focus();});
refresh();setInterval(refresh,15000);
</script></body></html>`;
}
