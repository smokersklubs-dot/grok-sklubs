import { CHAT_LIMITS } from "./contabo-chat.js";
import { renderMarkdown } from "./contabo-chat-markdown.js";

const BASE = "/api/qualification/contabo/chat";

/**
 * The private chat page: one inline script (by nonce). Answers arrive as server-sent events from POST …/stream and are
 * shown live; the model's reasoning goes in a folded block, the answer is rendered by the safe Markdown renderer
 * (contabo-chat-markdown.ts, embedded by its source). User text is only ever shown with textContent.
 */
export function chatPage(nonce: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Qwen — conversation privée</title>
<style>:root{color-scheme:light dark;--bg:#f4f2ee;--fg:#1d1d1f;--mut:#5b5b60;--card:#fff;--line:#d9d6cf;--acc:#c2401c;--ok:#1f7a3f;--warn:#9a6700;--err:#b42318;--code:#f0ede7}
@media (prefers-color-scheme:dark){:root{--bg:#131416;--fg:#f2f2f2;--mut:#b4b4b8;--card:#1d1e21;--line:#34363a;--acc:#ff8a5c;--ok:#5cd08a;--warn:#e3b341;--err:#ff7b72;--code:#26282c}}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,sans-serif;background:var(--bg);color:var(--fg)}main{max-width:860px;margin:0 auto;padding:12px 14px;display:flex;flex-direction:column;min-height:100vh;min-height:100dvh}
header{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;justify-content:space-between}h1{font-size:19px;margin:6px 0}.note{color:var(--mut);font-size:13.5px;margin:4px 0 10px}
#state{font-weight:600;padding:5px 10px;border-radius:999px;border:1px solid var(--line);font-size:13.5px}#state[data-k=ready]{color:var(--ok)}#state[data-k=busy],#state[data-k=generating]{color:var(--warn)}#state[data-k=unavailable],#state[data-k=error]{color:var(--err)}
#log{flex:1;display:flex;flex-direction:column;gap:10px;padding:6px 0}.msg{padding:10px 12px;border-radius:12px;word-wrap:break-word;overflow-wrap:anywhere;max-width:94%}
.user{align-self:flex-end;background:var(--acc);color:#fff;white-space:pre-wrap}.assistant{align-self:flex-start;background:var(--card);border:1px solid var(--line);width:94%}
.meta{font-size:12px;color:var(--mut);margin-top:6px}.phase{font-size:12.5px;color:var(--warn);margin-bottom:4px}
details{margin:0 0 8px;border-left:3px solid var(--line);padding-left:8px}summary{cursor:pointer;color:var(--mut);font-size:13px}details pre{white-space:pre-wrap;font:12.5px/1.45 ui-monospace,monospace;color:var(--mut);max-height:320px;overflow:auto;margin:6px 0}
.md>*:first-child{margin-top:0}.md>*:last-child{margin-bottom:0}.md p{margin:.5em 0}.md h3,.md h4,.md h5,.md h6{margin:.8em 0 .4em;line-height:1.3}.md ul,.md ol{padding-left:1.4em;margin:.4em 0}
.md pre{background:var(--code);border:1px solid var(--line);border-radius:8px;padding:10px;overflow:auto;position:relative}.md code{font:13.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--code);padding:1px 4px;border-radius:4px}.md pre code{background:none;padding:0;white-space:pre}
.md pre[data-lang]::before{content:attr(data-lang);position:absolute;top:4px;right:8px;font-size:11px;color:var(--mut)}.md table{border-collapse:collapse;display:block;overflow:auto;margin:.5em 0}.md th,.md td{border:1px solid var(--line);padding:4px 8px;text-align:left}
.md blockquote{margin:.5em 0;padding-left:10px;border-left:3px solid var(--line);color:var(--mut)}.md a{color:var(--acc)}.md hr{border:0;border-top:1px solid var(--line)}
.copy{float:right;min-height:0;padding:2px 8px;font:12px system-ui;background:transparent;border:1px solid var(--line);color:var(--mut);border-radius:6px;margin-left:6px}
#err{color:var(--err);min-height:1.4em;margin:4px 0}form{display:flex;flex-direction:column;gap:8px;position:sticky;bottom:0;background:var(--bg);padding:8px 0}
textarea{width:100%;min-height:80px;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit;resize:vertical}
.row{display:flex;gap:8px;justify-content:space-between;align-items:center;flex-wrap:wrap}.modes{display:flex;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.modes label{padding:8px 12px;font:600 13.5px system-ui;cursor:pointer}.modes input{position:absolute;opacity:0}.modes label:has(input:checked){background:var(--acc);color:#fff}.modes label:has(input:focus-visible){outline:2px solid var(--acc)}
button{min-height:42px;padding:0 16px;border-radius:10px;border:0;font:600 15px system-ui;cursor:pointer}#send{background:var(--acc);color:#fff}#new,#stop{background:transparent;color:var(--fg);border:1px solid var(--line)}button:disabled{opacity:.5;cursor:default}[hidden]{display:none!important}</style></head>
<body><main><header><h1>Conversation privée avec Qwen</h1><span id="state" role="status" data-k="unknown">État : vérification…</span></header>
<p class="note">Calcul sur votre serveur Contabo. Conversation gardée seulement dans cette page : rien n'est enregistré, recharger la vide. Ne saisissez aucune donnée SKLUBS/MEKOpack. FAST répond sans réflexion ; THINK réfléchit d'abord ; DEEP THINK réfléchit puis relit et corrige sa réponse (environ deux fois plus long). <span id="via"></span></p>
<div id="log" aria-live="polite"></div><p id="err" role="alert"></p>
<form id="f"><label for="q" class="note">Votre question (Ctrl+Entrée pour envoyer)</label><textarea id="q" maxlength="${CHAT_LIMITS.turnChars}" required></textarea>
<div class="row"><div class="modes" role="radiogroup" aria-label="Mode"><label><input type="radio" name="mode" value="fast">FAST</label><label><input type="radio" name="mode" value="think" checked>THINK</label><label><input type="radio" name="mode" value="deep">DEEP THINK</label><label hidden data-m="work"><input type="radio" name="mode" value="work">WORK</label><label hidden data-m="code"><input type="radio" name="mode" value="code">WORK + CODE</label></div>
<div class="row"><button type="button" id="new">Nouvelle conversation</button><button type="button" id="stop" hidden>Arrêter</button><button type="submit" id="send">Envoyer</button></div></div></form></main>
<script nonce="${nonce}">
const __name=(f)=>f;const renderMarkdown=${renderMarkdown.toString()};
const BASE='${BASE}';const $=(i)=>document.getElementById(i);const log=$('log'),q=$('q'),send=$('send'),nw=$('new'),stop=$('stop'),st=$('state'),err=$('err'),f=$('f');
let convo=[],busy=false,timer=null,ctl=null;
const TEXT={ready:'Prêt',busy:'Occupé par une autre demande',unavailable:'Indisponible',generating:'Qwen travaille…',error:'Erreur'};
const PH={draft:'Brouillon (réflexion)…',verify:'Vérification et correction…',answer:''};const NAMES={fast:'FAST',think:'THINK',deep:'DEEP THINK',work:'WORK',code:'WORK + CODE'};
const ERR={gateway_busy:'Qwen est occupé par une autre demande. Réessayez dans un instant.',chat_busy:'Une réponse est déjà en cours.',gateway_timeout:"Qwen n'a pas répondu dans le délai prévu.",gateway_unavailable:'Qwen est indisponible (démarrage, arrêt ou panne).',gateway_unauthorized:"La clé d'accès privée de Qwen est refusée.",gateway_response_invalid:'Réponse de Qwen illisible ou inattendue.',pilot_not_configured:"La connexion à Qwen n'est pas configurée.",pilot_configuration_invalid:'La configuration de la connexion à Qwen est invalide.',conversation_too_long:'Conversation trop longue : commencez une nouvelle conversation.',invalid_conversation:'Message refusé (vide ou caractères non autorisés).',sign_in_required:'Connectez-vous à SKLUBOT.',operator_required:"Ce compte n'est pas autorisé.",probe_cancelled:'Réponse arrêtée.',stream_interrupted:'La connexion a été coupée pendant la réponse.',orchestrator_unavailable:"L'intelligence centrale est injoignable.",orchestrator_unauthorized:"L'intelligence centrale refuse la clé de cette application.",orchestrator_timeout:"L'intelligence centrale n'a pas terminé dans le délai prévu.",orchestrator_queue_full:"La file de l'intelligence centrale est pleine. Réessayez plus tard.",orchestrator_refused:'Demande refusée par l’intelligence centrale.',orchestrator_response_invalid:"Réponse illisible de l'intelligence centrale.",orchestrator_configuration_invalid:"La connexion à l'intelligence centrale est mal configurée.",job_failed:"La mission a échoué."};
function setState(k,extra){st.dataset.k=k;st.textContent='État : '+TEXT[k]+(extra?' — '+extra:'');}
function el(tag,cls,text){const d=document.createElement(tag);if(cls)d.className=cls;if(text!=null)d.textContent=text;return d;}
function scroll(d){d.scrollIntoView({block:'end'});}
function addCopy(box){for(const pre of box.querySelectorAll('pre')){const b=el('button','copy','Copier');b.type='button';b.addEventListener('click',()=>{navigator.clipboard?.writeText(pre.querySelector('code')?.textContent||'').then(()=>{b.textContent='Copié';setTimeout(()=>b.textContent='Copier',1500);});});pre.before(b);}}
async function refresh(){if(busy)return;try{const r=await fetch(BASE+'/state',{cache:'no-store'});const j=await r.json();if(!r.ok){setState('error',ERR[j.code]||j.code);return;}
if(Array.isArray(j.modes))for(const l of document.querySelectorAll('.modes label[data-m]')){const off=!j.modes.includes(l.dataset.m);l.hidden=off;if(off&&l.querySelector('input').checked)f.querySelector('input[value=think]').checked=true;}
$('via').textContent=j.via==='orchestrator'?'Connecté à l’intelligence centrale (orchestrateur '+(j.version||'')+') : même file de priorités et même moteur que les autres applications.'+(j.queued?' File : '+j.queued+'.':''):'';
setState(j.state,j.state==='ready'?j.model:(ERR[j.code]||''));}catch{setState('unavailable','serveur SKLUBOT injoignable');}}
const sec=(ms)=>(ms/1000).toFixed(1).replace('.',',')+' s';
function done(){clearInterval(timer);busy=false;ctl=null;send.disabled=false;nw.disabled=false;stop.hidden=true;}
async function ask(text,mode){busy=true;send.disabled=true;nw.disabled=true;stop.hidden=false;err.textContent='';convo.push({role:'user',content:text});const mine=el('div','msg user',text);log.appendChild(mine);
const box=el('div','msg assistant');const phase=el('div','phase');const prog=el('div','meta');const think=el('details');think.appendChild(el('summary',null,'Réflexion du modèle'));const tpre=el('pre');think.appendChild(tpre);think.hidden=true;const md=el('div','md');const meta=el('div','meta');box.append(phase,prog,think,md,meta);log.appendChild(box);scroll(box);
const t0=Date.now();let answer='',raf=0,result=null,failed=null;const tick=()=>setState('generating',Math.round((Date.now()-t0)/1000)+' s');tick();timer=setInterval(tick,1000);
const paint=()=>{raf=0;md.innerHTML=renderMarkdown(answer);scroll(box);};
const on=(ev,data)=>{let j;try{j=JSON.parse(data);}catch{return;}
if(ev==='phase'){phase.textContent=j.label!=null?j.label:(PH[j.phase]||'');if(j.phase==='verify'){answer='';paint();tpre.textContent+='\\n\\n— Vérification —\\n';}}
else if(ev==='reset'){answer='';paint();tpre.textContent+='\\n\\n— Correction —\\n';}
else if(ev==='progress'){prog.textContent=j.text;}
else if(ev==='thinking'){think.hidden=false;tpre.textContent+=j.text;}
else if(ev==='answer'){answer+=j.text;if(!raf)raf=requestAnimationFrame(paint);}
else if(ev==='done')result=j;else if(ev==='error'){failed=j.code||'pilot_unavailable';if(j.detail)failed+=':'+j.detail;}};
ctl=new AbortController();
try{const r=await fetch(BASE+'/stream',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:convo,mode}),signal:ctl.signal});
if(!r.ok||!(r.headers.get('content-type')||'').startsWith('text/event-stream')){let j={};try{j=await r.json();}catch{}throw new Error(j.code||('http_'+r.status));}
const rd=r.body.getReader(),dec=new TextDecoder();let buf='';
for(;;){const {value,done:end}=await rd.read();if(end)break;buf+=dec.decode(value,{stream:true});let k;while((k=buf.indexOf('\\n\\n'))>=0){const block=buf.slice(0,k);buf=buf.slice(k+2);let ev='message',data=[];for(const line of block.split('\\n')){if(line.startsWith('event:'))ev=line.slice(6).trim();else if(line.startsWith('data:'))data.push(line.slice(5).replace(/^ /,''));}on(ev,data.join('\\n'));}}
if(failed)throw new Error(failed);if(!result)throw new Error('stream_interrupted');
}catch(e){const full=e.name==='AbortError'?'probe_cancelled':e.message;const code=full.split(':')[0],detail=full.split(':')[1];convo.pop();phase.textContent='';
if(!answer){box.remove();mine.remove();q.value=text;}else{meta.textContent='Réponse incomplète, non gardée dans la conversation.';mine.remove();box.remove();q.value=text;}
err.textContent=(ERR[code]||('Erreur : '+code))+(detail?' ('+detail+')':'')+' Votre question est restée dans la zone de saisie.';setState(code==='gateway_busy'||code==='chat_busy'?'busy':(code==='probe_cancelled'?'ready':'error'));done();if(code==='probe_cancelled')refresh();return;}
if(raf)cancelAnimationFrame(raf);answer=result.answer||answer;paint();addCopy(md);phase.textContent='';prog.textContent='';if(!tpre.textContent.trim())think.remove();
const parts=[NAMES[result.mode]||mode,sec(result.elapsedMs)];if(result.via==='orchestrator')parts.push('intelligence centrale, mission '+result.job);if(result.execution)parts.push(result.execution.passed?'code exécuté, tests réussis':'code exécuté, tests en échec');if(result.firstTokenMs!=null)parts.push('1er élément en '+sec(result.firstTokenMs));if(result.completionTokens!=null)parts.push(result.completionTokens+' tokens');if(result.tokensPerSecond!=null)parts.push(String(result.tokensPerSecond).replace('.',',')+' tokens/s');if(result.truncated)parts.push('réponse coupée : limite de longueur atteinte');
meta.textContent=parts.join(' · ');if(!result.answer)md.textContent='(réponse vide : la limite a été atteinte pendant la réflexion)';
convo.push({role:'assistant',content:result.answer||'…'});q.value='';done();q.focus();refresh();}
f.addEventListener('submit',(e)=>{e.preventDefault();const t=q.value.trim();const m=(f.querySelector('input[name=mode]:checked')||{}).value||'think';if(t&&!busy)ask(t,m);});
q.addEventListener('keydown',(e)=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();f.requestSubmit();}});
stop.addEventListener('click',()=>{if(ctl)ctl.abort();});
nw.addEventListener('click',()=>{if(busy)return;convo=[];log.textContent='';err.textContent='';q.value='';q.focus();});
refresh();setInterval(refresh,15000);
</script></body></html>`;
}
