import { createHash } from "node:crypto";

/**
 * ART-14: the exported copy of a creation (one-file standalone HTML, index.html of the tar/zip export) keeps working
 * offline. `window.sklubot` gets the same shape as the workshop SDK (sdk.ts) but is backed by the localStorage of the
 * browser that opens the file: nothing goes back to Sklubot, no approval window, no model.
 *
 * Only code goes into the export: no saved value, page token, session, account or server address. The app id is a
 * one-way hash of the bot and the creation's path, so two exported apps opened from the same folder (file:// shares one
 * storage in most browsers) keep their entries apart, and a later export of the same creation finds them again.
 */
export function standaloneAppId(botId: string, path: string): string {
  // Letters a–p only (one per hex digit): no number in the file can be mistaken for a saved amount.
  return createHash("sha256").update(`sklubot-standalone:${botId}:${path}`).digest("hex").slice(0, 16)
    .replace(/[0-9a-f]/g, (d) => String.fromCharCode(97 + parseInt(d, 16)));
}

const runtime = `(function(APP){
"use strict";
if(window.sklubot)return;
var P="sklubot:"+APP+":",MAX=65536,PER_APP=50000;
var NAME=/^[A-Za-z][A-Za-z0-9_-]{0,63}$/,ID=/^[A-Za-z0-9_-]{1,64}$/,FIELD=/^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
function fail(code){return Promise.reject(new Error(code))}
function store(){try{var s=window.localStorage;if(!s)throw 0;return s}catch(e){throw new Error("storage-unavailable")}}
function bytes(t){return new TextEncoder().encode(t).length}
function text(v){
 var t;
 try{t=JSON.stringify(v,function(k,x){if(typeof x==="number"&&(!isFinite(x)||(Math.floor(x)===x&&!Number.isSafeInteger(x))))throw 0;return x})}catch(e){throw new Error("invalid")}
 if(t===undefined)throw new Error("invalid");
 if(bytes(t)>MAX)throw new Error("quota");
 return t;
}
function read(k){var t=store().getItem(P+k);if(t===null)return null;try{return JSON.parse(t)}catch(e){return null}}
function write(k,v){
 var s=store();
 try{s.setItem(P+k,JSON.stringify(v))}catch(e){throw new Error(e&&(e.name==="QuotaExceededError"||e.code===22||e.code===1014)?"storage-full":"storage-unavailable")}
}
function scopeOf(s){if(s!=="personal"&&s!=="shared")throw new Error("invalid");return s}
function rev(r){if(typeof r!=="number"||!Number.isSafeInteger(r)||r<0)throw new Error("invalid");return r}
function run(f){try{return Promise.resolve(f())}catch(e){return Promise.reject(e instanceof Error?e:new Error("invalid"))}}
function epoch(sc){var t=store().getItem(P+"epoch/"+sc);if(t===null)return 1;var r;try{r=JSON.parse(t)}catch(e){throw new Error("storage-unavailable")}if(!Number.isSafeInteger(r)||r<1)throw new Error("storage-unavailable");return r}
function keys(prefix){var s=store(),out=[];for(var i=0;i<s.length;i++){var k=s.key(i);if(k&&k.indexOf(P+prefix)===0)out.push(k.slice(P.length))}return out}
function entry(k,r){return{id:k.slice(k.lastIndexOf("/")+1),revision:r.revision,value:r.value,createdAt:r.createdAt,updatedAt:r.updatedAt}}
function norm(v){return typeof v==="boolean"?(v?1:0):v}
function filterValue(v){return v==="true"?true:v==="false"?false:typeof v==="string"&&/^-?\\d{1,15}(\\.\\d+)?$/.test(v)?Number(v):v}
function load(scope){return run(function(){var r=read("v/"+scopeOf(scope||"personal"));return r?{revision:r.revision,value:r.value}:{revision:0,value:null}})}
function save(value,revision,scope){return run(function(){
 var k="v/"+scopeOf(scope||"personal"),t=text(value===undefined?null:value),r=rev(revision),old=read(k);
 if((old?old.revision:0)!==r)throw new Error("conflict");
 var next={revision:r+1,value:JSON.parse(t)};write(k,next);return{revision:next.revision,value:next.value};
})}
function records(collection,scope){
 var sc=scope===undefined?"personal":scope,ok=(sc==="personal"||sc==="shared")&&typeof collection==="string"&&NAME.test(collection);
 var base="r/"+sc+"/"+collection+"/";
 function id(x){if(!ok||typeof x!=="string"||!ID.test(x))throw new Error("invalid");return x}
 function valid(){if(!ok)throw new Error("invalid")}
 function newId(){var a=new Uint8Array(12);crypto.getRandomValues(a);return Array.prototype.map.call(a,function(b){return("0"+b.toString(16)).slice(-2)}).join("").slice(0,16)}
 return Object.freeze({
  list:function(query){return run(function(){
   valid();
   var q=query||{},needle=typeof q.q==="string"?q.q.trim().slice(0,200).toLowerCase():"";
   var where=Object.entries(q.where&&typeof q.where==="object"?q.where:{}).slice(0,8).filter(function(w){return FIELD.test(w[0])});
   var all=keys(base).map(function(k){var r=read(k);return r?entry(k,r):null}).filter(function(r){
    if(!r)return false;
    if(needle&&JSON.stringify(r.value).toLowerCase().indexOf(needle)<0)return false;
    var v=r.value;
    return where.every(function(w){return v!==null&&typeof v==="object"&&!Array.isArray(v)&&norm(v[w[0]])===norm(filterValue(w[1]))});
   });
   var by=q.order==="created"?"createdAt":"updatedAt",asc=q.dir==="asc";
   all.sort(function(a,b){return(a[by]-b[by])*(asc?1:-1)||(a.id<b.id?-1:a.id>b.id?1:0)});
   var limit=Math.max(1,Math.min(500,Math.trunc(q.limit||100)||100)),offset=Math.max(0,Math.trunc(q.offset||0)||0);
   var page=all.slice(offset,offset+limit);
   return{records:page,total:all.length,hasMore:offset+page.length<all.length};
  })},
  get:function(x){return run(function(){var r=read(base+id(x));if(!r)throw new Error("missing");return entry(base+x,r)})},
  create:function(value,x){return run(function(){
   valid();
   var t=text(value),k=x===undefined||x===null?newId():id(x);
   if(read(base+k))throw new Error("conflict");
   if(keys("r/"+sc+"/").length>=PER_APP)throw new Error("quota");
   var now=Date.now(),next=epoch(sc);write(base+k,{revision:next,value:JSON.parse(t),createdAt:now,updatedAt:now});
   return{id:k,revision:next,value:JSON.parse(t)};
  })},
  update:function(x,value,revision){return run(function(){
   var k=id(x),t=text(value),r=rev(revision),old=read(base+k);
   if(!old)throw new Error("missing");
   if(old.revision!==r)throw new Error("conflict");
   write(base+k,{revision:r+1,value:JSON.parse(t),createdAt:old.createdAt,updatedAt:Date.now()});
   return{id:k,revision:r+1,value:JSON.parse(t)};
  })},
  remove:function(x,revision){return run(function(){
   var k=id(x),r=rev(revision),old=read(base+k);
   if(!old)throw new Error("missing");
   if(old.revision!==r)throw new Error("conflict");
   // Persist the floor before deleting the row. If storage is full, keep the old record.
   var next=Math.max(epoch(sc),old.revision+1);
   if(!Number.isSafeInteger(next))throw new Error("quota");
   write("epoch/"+sc,next);
   store().removeItem(P+base+k);return{ok:true};
  })}
 });
}
function exportData(){return run(function(){
 var out={format:"sklubot-standalone-1",exportedAt:new Date().toISOString(),values:{},collections:{personal:Object.create(null),shared:Object.create(null)}};
 ["personal","shared"].forEach(function(sc){
  var v=read("v/"+sc);if(v)out.values[sc]={revision:v.revision,value:v.value};
  keys("r/"+sc+"/").sort().forEach(function(k){var r=read(k);if(!r)return;var name=k.split("/")[2];(out.collections[sc][name]=out.collections[sc][name]||[]).push(entry(k,r))});
 });
 return out;
})}
/* Adds what does not exist yet (a value only where none is saved, an entry only for a new id), all or nothing.
   Reads this format or a Sklubot records backup ({format:"sklubot-records-1",scope,collections}). */
function importData(data){return run(function(){
 if(!data||typeof data!=="object"||(data.format!=="sklubot-standalone-1"&&data.format!=="sklubot-records-1"))throw new Error("invalid");
 var cols=data.format==="sklubot-records-1"?Object.create(null):data.collections||{},writes=[],added=0,skipped=0,seen=new Set(),counts={personal:keys("r/personal/").length,shared:keys("r/shared/").length};
 if(data.format==="sklubot-records-1")cols[scopeOf(data.scope||"personal")]=data.collections||{};
 Object.keys(data.values||{}).forEach(function(sc){
  var v=data.values[sc],k="v/"+scopeOf(sc),old=read(k);
  if(old&&old.value!==null){skipped++;return}
  var val=v&&typeof v==="object"&&v.value!==undefined?v.value:null;
  writes.push([k,{revision:(old?old.revision:0)+1,value:JSON.parse(text(val))}]);added++;
 });
 Object.keys(cols).forEach(function(sc){scopeOf(sc);Object.keys(cols[sc]||{}).forEach(function(name){
  if(!NAME.test(name)||!Array.isArray(cols[sc][name]))throw new Error("invalid");
  cols[sc][name].forEach(function(e){
   if(!e||typeof e.id!=="string"||!ID.test(e.id))throw new Error("invalid");
   var k="r/"+sc+"/"+name+"/"+e.id;
   if(read(k)||seen.has(k)){skipped++;return}
   if(counts[sc]>=PER_APP)throw new Error("quota");
   counts[sc]++;seen.add(k);
   var now=Date.now(),c=typeof e.createdAt==="number"?e.createdAt:now;
   writes.push([k,{revision:epoch(sc),value:JSON.parse(text(e.value)),createdAt:c,updatedAt:typeof e.updatedAt==="number"?e.updatedAt:c}]);added++;
  });
 })});
 var done=[];
 try{writes.forEach(function(w){var before=store().getItem(P+w[0]);write(w[0],w[1]);done.push([w[0],before])})}
 catch(e){done.reverse().forEach(function(d){try{if(d[1]===null)store().removeItem(P+d[0]);else store().setItem(P+d[0],d[1])}catch(_){}});throw e}
 return{added:added,skipped:skipped};
})}
Object.defineProperty(window,"sklubot",{value:Object.freeze({
 standalone:true,
 load:load,save:save,
 records:function(collection,scope){return records(collection,scope)},
 exportData:exportData,importData:importData,
 ask:function(){return fail("unavailable")},
 connect:function(){return fail("unavailable")},
 notify:function(){return fail("unavailable")},
 copy:function(){return fail("unavailable")},
 saveFile:function(){return fail("unavailable")},
 openFile:function(){return fail("unavailable")},
 onChange:function(fn){if(typeof fn!=="function")throw new TypeError("callback");return function(){}}
})});
})`;

/** Adds the offline runtime at the very start (after the doctype), so it runs before the app's own scripts. */
export function withStandaloneRuntime(html: string, appId: string): string {
  if (!/^[a-p]{16}$/.test(appId)) return html;
  const at = /^\s*<!doctype\s+html[^>]*>/i.exec(html)?.[0].length ?? 0;
  const tag = `<script data-sklubot-standalone>${runtime}(${JSON.stringify(appId)});</script>`;
  return html.slice(0, at) + tag + html.slice(at);
}

/** The downloads of a creation (artifacts/…) carry the runtime; other pages and the served previews never do. */
export function forExport(html: string, page: { botId: string; path: string }): string {
  return page.path.startsWith("artifacts/") ? withStandaloneRuntime(html, standaloneAppId(page.botId, page.path)) : html;
}
