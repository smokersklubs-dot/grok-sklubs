import {parseRichResponse,type RichResponse,type Block} from "./contract.ts";
import {toCsv} from "./advanced-math.ts";
import {materializeWidget,emptyFilter} from "./dashboard-engine.ts";
export const EXCHANGE_FORMAT="sklubot-rich-response";
export const EXCHANGE_MAX_BYTES=4_000_000;
export type Exchange={format:typeof EXCHANGE_FORMAT;version:1;title:string;response:RichResponse};
type Cell=string|number;
export type ReportSection={title:string;note?:string;columns?:string[];rows?:Cell[][];text?:string};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error("Invalid exchange object");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid exchange fields");return o;}
const bytes=(s:string)=>new TextEncoder().encode(s).byteLength;
export function createExchange(title:string,response:unknown):Exchange{
 if(typeof title!=="string"||!title.trim()||title.length>200)throw new Error("Invalid title");
 const result:Exchange={format:EXCHANGE_FORMAT,version:1,title,response:parseRichResponse(response)};
 if(bytes(JSON.stringify(result))>EXCHANGE_MAX_BYTES)throw new Error("Exchange size limit");
 return result;
}
export function importExchange(json:string):Exchange{
 if(typeof json!=="string"||json.length>EXCHANGE_MAX_BYTES||bytes(json)>EXCHANGE_MAX_BYTES)throw new Error("Exchange size limit");
 const o=exact(JSON.parse(json),["format","version","title","response"]);
 if(o.format!==EXCHANGE_FORMAT||o.version!==1||typeof o.title!=="string")throw new Error("Unsupported exchange format");
 return createExchange(o.title,o.response);
}
export function serializeExchange(e:Exchange){return JSON.stringify(createExchange(e.title,e.response));}
export function reportSections(e:Exchange):ReportSection[]{
 const x=createExchange(e.title,e.response),out:ReportSection[]=[];let cells=0;
 function add(s:ReportSection){if(out.length>=200)throw new Error("Report section limit");cells+=(s.rows??[]).reduce((n,r)=>n+r.length,0);if(cells>100000)throw new Error("Report cell limit");out.push(s);}
 const val=(v:string|number|null):Cell=>v===null?"Unavailable":v;
 function visit(b:Block,heading?:string){
  const title=heading??("title" in b&&typeof b.title==="string"?b.title:b.type);
  switch(b.type){
   case "group":b.children.forEach(c=>visit(c));return;
   case "row":case "column":case "grid":case "card":case "section":case "split":case "stack":if(b.title)add({title:b.title});b.children.forEach(c=>visit(c));return;
   case "tabs":case "accordion":b.items.forEach(i=>{add({title:i.label});i.children.forEach(c=>visit(c));});return;
   case "divider":if(b.label)add({title:b.label});return;
   case "spacer":return;
   case "badge":case "status":case "alert":case "notification":add({title:b.label,text:b.tone});return;
   case "progress":case "rating":case "counter":case "score":add({title:b.label,text:String(b.value)+" / "+b.max});return;
   case "stat-card":add({title:b.label,text:b.value,note:b.detail});return;
   case "delta":add({title:b.label,text:String(b.value)+" "+b.unit});return;
   case "trend":add({title:b.label,columns:["Index","Value"],rows:b.values.map((v,i)=>[i+1,v])});return;
   case "text-input": case "number-input": case "email-input": case "password-input": case "textarea": case "select": case "multiselect": case "checkbox": case "radio": case "date-input": case "time-input": case "file-input": case "range-input": case "color-input": add({title:b.label,note:"Local input definition only; entered values and selected files are never included."});return;
   case "link":add({title:b.label,note:"Unverified external destination (text only).",text:b.url});return;
   case "breadcrumb": case "pagination": case "stepper": case "menu": case "sidebar": case "toolbar": case "anchor": case "segmented-navigation": case "command-menu": add({title:b.title,note:"All navigation views from the original definition; local selections are not exported."});b.items.forEach(i=>{add({title:i.label});i.children.forEach(c=>visit(c));});return;
   case "search":case "filter":case "sort":case "refresh":add({title:b.label,note:"Original local data; not the live filtered view.",columns:["Label","Category","Value"],rows:b.items.map(i=>[i.label,i.category,i.value])});return;
   case "slider":case "increment":case "decrement":case "reset":add({title:b.label,text:String(b.initial),note:"Initial value, not live session state."});return;
   case "toggle":add({title:b.label,text:b.initial?"On":"Off",note:"Initial state only."});return;
   case "button":case "expand":case "collapse":case "copy":case "download":add({title:b.label,text:b.text,note:"Static text; no action executed."});return;
   case "submit":add({title:b.label,text:b.confirmation,note:"Local acknowledgement definition; no submission performed."});return;
   case "image":case "audio":case "video":add({title:b.item.label,text:b.item.caption,note:"Supplied media descriptor only. Local file bytes are not exported."});return;
   case "gallery":case "carousel":add({title:b.title,note:"Media descriptors only; local files not exported."});b.items.forEach(i=>add({title:i.label,text:i.caption,note:i.alt}));return;
   case "document-preview":add({title:b.title,text:b.excerpt,note:"Supplied document excerpt ("+b.format+"); not the original file."});return;
   case "code-preview":add({title:b.title,text:b.code,note:"Source text only ("+b.language+"); not executed."});return;
   case "svg-preview":add({title:b.title,note:"Structured SVG geometry is preserved in JSON only."});return;
   case "media-caption":add({title:"Caption",text:b.text,note:b.credit});return;
   case "file-card":add({title:b.name,text:b.description,note:"Supplied metadata only: "+b.format+"; "+(b.bytes===null?"unknown size":b.bytes+" bytes")});return;
   case "text":add({title,text:b.text});return;
   case "metric":add({title:heading??b.label,text:b.value});return;
   case "table":add({title,columns:b.columns,rows:b.rows});return;
   case "data-grid":add({title,columns:b.columns.map(c=>c.label),rows:b.rows.map(r=>r.cells.map(val))});return;
   case "line-chart":case "bar-chart":case "area-chart":case "pie-chart":case "sparkline":case "scatter-chart":
    add({title,note:"Underlying chart observations; not a rendered chart.",columns:b.type==="scatter-chart"?["Label","X","Value"]:["Label","Value"],rows:b.points.map(p=>b.type==="scatter-chart"?[p.label,p.x??"Unavailable",p.value]:[p.label,p.value])});return;
   case "timeline":case "calendar":case "kanban":
    add({title,columns:["Task","Owner","Planned start","Planned end","Actual start","Actual end","Progress %","Status","Dependencies"],rows:b.tasks.map(t=>[t.label,t.owner,t.start,t.end,val(t.actualStart),val(t.actualEnd),t.progress,t.status,t.dependencies.join(", ")])});return;
   case "comparison":
    add({title,note:"Supplied observations, not a live weighted ranking.",columns:["Alternative",...b.criteria.map(c=>c.label+(c.unit?" ("+c.unit+")":""))],rows:b.alternatives.map(a=>[a.label,...a.observations.map(o=>val(o.value))])});return;
   case "dashboard":
    add({title,text:b.description,note:"Unfiltered definition snapshot. Embedded widget session state is not captured."});
    b.sources.forEach(s=>add({title:s.label,text:s.attribution+" — "+s.asOf+" — "+s.unit}));
    b.widgets.forEach(w=>visit(materializeWidget(b,w,emptyFilter()),w.title));return;
   default:add({title,note:"Interactive or specialized component: static representation not available. Preserved in the portable JSON definition."});return;
  }
 }
 x.response.blocks.forEach(b=>visit(b));return out;
}
const escape=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function staticReportHtml(e:Exchange){
 const sections=reportSections(e);
 const body=sections.map(s=>`<section><h2>${escape(s.title)}</h2>${s.note?`<p class="note">${escape(s.note)}</p>`:""}${s.text!==undefined?`<p>${escape(s.text)}</p>`:""}${s.columns?`<table><thead><tr>${s.columns.map(c=>`<th scope="col">${escape(c)}</th>`).join("")}</tr></thead><tbody>${(s.rows??[]).map(r=>`<tr>${r.map(c=>`<td>${escape(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`:""}</section>`).join("");
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(e.title)}</title><style>@page{size:A4;margin:16mm}body{font:14px/1.5 system-ui,sans-serif;max-width:1000px;margin:24px auto;padding:0 16px;color:#172033}h1{font-size:26px}h2{font-size:18px}p,td,th{overflow-wrap:anywhere;white-space:pre-wrap}table{border-collapse:collapse;width:100%;margin-bottom:16px}th,td{border:1px solid #ccd2db;padding:6px;text-align:left}th{background:#edf1f5}thead{display:table-header-group}tr{break-inside:avoid}.note{color:#596475;font-size:12px}section{margin-bottom:18px}</style></head><body><h1>${escape(e.title)}</h1><p class="note">Definition snapshot — not live session state. Review private data before sharing.</p>${body}</body></html>`;
 if(bytes(html)>12_000_000)throw new Error("Report size limit");return html;
}
export function sectionCsv(section:ReportSection){if(!section.columns||!section.rows)throw new Error("No tabular data");return toCsv([section.columns,...section.rows]);}
