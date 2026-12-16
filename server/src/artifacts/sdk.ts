/** Opt-in SDK exclusively for a signed version opened by the authenticated workshop.
 * Transfers a port from the document, never a session, credential or API URL into it.
 * The embedding application decides which requests to present for a human decision.
 */
const script = `<script>(function(){
"use strict";
if(parent===window || typeof MessageChannel==="undefined")return;
const channel=new MessageChannel(),port=channel.port1;
let pending,seq=0;
function finish(err,value){
 if(!pending)return;
 const p=pending;pending=null;clearTimeout(p.timer);
 if(err)p.reject(new Error(err));else p.resolve(value);
}
port.onmessage=function(e){
 const r=e.data;
 if(r&&pending&&r.id===pending.id)finish(r.ok===true?null:String(r.error||"denied"),r.value);
};
function request(action,fields){
 if(pending)return Promise.reject(new Error("busy"));
 return new Promise(function(resolve,reject){
  const id=++seq;
  const timer=setTimeout(()=>{if(pending&&pending.id===id){port.postMessage({id,action:"cancel"});finish("timeout")}},300000);
  pending={id,resolve,reject,timer};
  try{port.postMessage({id,action,...fields})}catch(e){finish("invalid")}
 });
}
Object.defineProperty(window,"sklubot",{value:Object.freeze({
 load:(scope="personal")=>request("load",{scope}),
 save:(value,revision,scope="personal")=>request("save",{scope,revision,value}),
 records:(collection,scope="personal")=>Object.freeze({
  list:query=>request("records",{scope,op:"list",collection,query:query||{}}),
  get:id=>request("records",{scope,op:"get",collection,recordId:id}),
  create:(value,id)=>request("records",{scope,op:"create",collection,value,recordId:id}),
  update:(id,value,revision)=>request("records",{scope,op:"update",collection,recordId:id,value,revision}),
  remove:(id,revision)=>request("records",{scope,op:"delete",collection,recordId:id,revision})
 }),
 ask:text=>request("ask",{text}),
 connect:(app,text)=>request("connect",{app,text})
})});
addEventListener("pagehide",()=>{finish("closed");port.close()},{once:true});
parent.postMessage({type:"sklubot.atelier.v1",nonce:new URL(location.href).searchParams.get("atelier")},"*",[channel.port2]);
})();</script>`;
export function withArtifactSDK(html: string, nonce?: string): string {
  if (!nonce || !/^[a-f0-9]{32}$/.test(nonce)) return html;
  // Do not change standards mode, on-disk HTML, original sources or the exported ZIP.
  const at = /^\s*<!doctype\s+html[^>]*>/i.exec(html)?.[0].length ?? 0;
  return html.slice(0,at) + script + html.slice(at);
}

export const artifactGuidance = [
  "For a web artifact that needs saved entries or a model, use window.sklubot inside its current authenticated workshop preview, after a user gesture only. Provide a clear offline state when absent.",
  "await window.sklubot.load(scope) returns {revision,value}, initially null value. await window.sklubot.save(value,revision,scope) commits JSON (64 KiB max, null clears); on conflict offer reload. Scope defaults to 'personal'; 'shared' requires explicit choice. Never store secrets.",
  "For many entries (clients, quotes, invoices…) use structured records instead of one value: const quotes=window.sklubot.records('quotes',scope); await quotes.list({q,where:{field:value},limit,offset}) returns {records:[{id,revision,value,createdAt,updatedAt}],total,hasMore}; await quotes.get(id); await quotes.create(value,id?) returns {id,revision}; await quotes.update(id,value,revision); await quotes.remove(id,revision). 64 KiB per entry, 50,000 entries per app; a stale revision is refused (offer reload). Collection names start with a letter (letters, digits, - and _). Each call is shown to the person for approval.",
  "await window.sklubot.ask(text) or await window.sklubot.connect(app,text) proposes a normal chat request. The person reviews the request and selects any answer to return as text. No direct credentials or tools. One request at a time; handle denial and timeout. Do not retry side effects automatically.",
  "A downloaded copy (standalone file or export) keeps working offline: there window.sklubot keeps the same calls but stores in that browser only (window.sklubot.standalone is true, no approvals, ask/connect reject 'unavailable'); offer a backup with await window.sklubot.exportData() and importData(json)."
].join(" ");
