/** Opt-in SDK exclusively for a signed version opened by the authenticated workshop.
 * Transfers a port from the document, never a session, credential or API URL into it.
 * The embedding application decides which requests to present for a human decision.
 */
const script = `<script>(function(){
"use strict";
if(parent===window || typeof MessageChannel==="undefined")return;
const channel=new MessageChannel(),port=channel.port1;
let pending,seq=0;
const watchers=new Set();
function finish(err,value){
 if(!pending)return;
 const p=pending;pending=null;clearTimeout(p.timer);
 if(err)p.reject(new Error(err));else p.resolve(value);
}
port.onmessage=function(e){
 const r=e.data;
 if(r&&r.type==="change"&&r.id===undefined){
  if(r.scope!=="personal"&&r.scope!=="shared")return;
  const c=typeof r.collection==="string"&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(r.collection)?r.collection:undefined;
  const notice=Object.freeze(c?{scope:r.scope,collection:c}:{scope:r.scope});
  watchers.forEach(function(fn){try{fn(notice)}catch(_){}});
  return;
 }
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
 onChange:fn=>{if(typeof fn!=="function")throw new TypeError("callback");watchers.add(fn);return()=>{watchers.delete(fn)}},
 ask:text=>request("ask",{text}),
 connect:(app,text)=>request("connect",{app,text}),
 notify:(title,body="")=>request("notify",{title,body}),
 copy:text=>request("copy",{text}),
 saveFile:(name,text,mime)=>request("saveFile",mime===undefined?{name,text}:{name,text,mime}),
 openFile:(accept="")=>request("openFile",{accept})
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
  "Saved data outlives the code: an update or a restore of the app keeps it. When you update an app that already stores data, keep reading what earlier versions saved: keep existing collection and field names, give new fields a default when absent, and convert an old entry when you read it (save or update it back only after a user action). Never drop or rename saved data silently.",
  "For many entries (clients, quotes, invoices…) use structured records instead of one value: const quotes=window.sklubot.records('quotes',scope); await quotes.list({q,where:{field:value},limit,offset}) returns {records:[{id,revision,value,createdAt,updatedAt}],total,hasMore}; await quotes.get(id); await quotes.create(value,id?) returns {id,revision}; await quotes.update(id,value,revision); await quotes.remove(id,revision). 64 KiB per entry, 50,000 entries per app; a stale revision is refused (offer reload). Always reuse the returned revision; it is opaque and can start above 1 after deletion. Collection names start with a letter (letters, digits, - and _). Each call is shown to the person for approval.",
  "If the connection drops while the app is open in Sklubot, reads may answer the last copy kept on the device with offline:true, and approved writes may answer queued:true (a provisional revision for a new record; reuse it for approved follow-up edits); they are sent in order when the network is back, a change someone made meanwhile is never overwritten, and the app then gets an onChange notice to reload. Show a small 'offline' hint when you see these flags.",
  "To stay in sync when others change shared data, register window.sklubot.onChange(({scope,collection})=>…) (returns an unsubscribe function); it only says what changed, never the data: offer or run a reload (load() or records(collection,scope).list()), which is approved like any read. Never overwrite silently: keep revisions.",
  "await window.sklubot.ask(text) or await window.sklubot.connect(app,text) proposes a normal chat request. The person reviews the request and selects any answer to return as text. No direct credentials or tools. One request at a time; handle denial and timeout. Do not retry side effects automatically.",
  "Device capabilities, each shown to the person and run only after approval: await window.sklubot.notify(title,body) shows a system notification (title 120 chars, body 500, not for invited guests); await window.sklubot.copy(text) copies text (64 KiB); await window.sklubot.saveFile(name,text,mime) offers a text download (name like 'report.csv' with extension txt, csv, json, md or html, 1 MiB max, mime optional among text/plain, text/csv, application/json, text/markdown, text/html); await window.sklubot.openFile(accept) lets the person choose a text file (accept like '.csv,.txt') and resolves {name,text} (1 MiB max). No other file, folder, terminal or system access exists.",
  "A downloaded copy (standalone file or export) keeps working offline: there window.sklubot keeps the same calls but stores in that browser only (window.sklubot.standalone is true, no approvals, ask/connect/notify/copy/saveFile/openFile reject 'unavailable'; onChange never fires there, since nobody else shares that copy); offer a backup with await window.sklubot.exportData() and importData(json)."
].join(" ");
