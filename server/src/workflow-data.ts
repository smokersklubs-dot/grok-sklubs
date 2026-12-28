/** Bounded JSON data operations. No eval, filesystem, network or model calls. */
export type Json = null|boolean|number|string|Json[]|{[k:string]:Json};
type Scalar = null|boolean|number|string;
const forbidden=new Set(["__proto__","prototype","constructor"]);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function bad():never{throw Error("Invalid or unsupported workflow data operation.");}
export function boundedJson(value:unknown):Json{
 let count=0,bytes=0;
 function visit(v:unknown,depth:number):Json{
  if(++count>10000||depth>24)bad();
  if(v===null||typeof v==="boolean")return v;
  if(typeof v==="number"){if(!Number.isFinite(v))bad();return v;}
  if(typeof v==="string"){bytes+=Buffer.byteLength(v);if(bytes>256000)bad();return v;}
  if(Array.isArray(v))return v.map(x=>visit(x,depth+1));
  if(!plain(v))return bad();
  const out:Record<string,Json>=Object.create(null);
  for(const [k,x] of Object.entries(v)){bytes+=Buffer.byteLength(k);if(forbidden.has(k)||bytes>256000)bad();out[k]=visit(x,depth+1);}
  return out;
 }
 const result=visit(value,0);
 if(Buffer.byteLength(JSON.stringify(result))>256000)bad();
 return result;
}
function pointer(path:unknown):string[]{
 if(typeof path!=="string"||path.length>500||(path!==""&&!path.startsWith("/")))bad();
 const p=path===""?[]:path.slice(1).split("/").map(s=>{if(/~(?![01])/.test(s))bad();return s.replace(/~1/g,"/").replace(/~0/g,"~");});
 if(p.length>24||p.some(s=>forbidden.has(s)))bad();return p;
}
function lookup(v:Json,path:string[]):{found:boolean;value:Json}{
 for(const key of path){
  if(v===null||typeof v!=="object"||!own(v,key)||(Array.isArray(v)&&!(/^(0|[1-9][0-9]*)$/.test(key))))return {found:false,value:null};
  v=(v as Record<string,Json>)[key]!;
 }
 return {found:true,value:v};
}
const scalar=(v:unknown):v is Scalar=>v===null||typeof v==="string"||typeof v==="boolean"||(typeof v==="number"&&Number.isFinite(v));
const TEXT_OPS=["contains","startsWith","endsWith"];
function predicate(raw:unknown,depth=0,budget={n:0}):(item:Json)=>boolean{
 if(!plain(raw)||depth>3||++budget.n>20)return bad();
 if(raw.all!==undefined||raw.any!==undefined){ // several tests: every one (ET) or at least one (OU)
  const list=raw.all!==undefined?raw.all:raw.any;
  if((raw.all!==undefined&&raw.any!==undefined)||!Array.isArray(list)||list.length<1||list.length>10)return bad();
  const subs=list.map(t=>predicate(t,depth+1,budget));
  return raw.all!==undefined?item=>subs.every(f=>f(item)):item=>subs.some(f=>f(item));
 }
 const path=pointer(raw.path),op=raw.op;
 if(op==="exists")return item=>lookup(item,path).found;
 if(op==="notExists")return item=>!lookup(item,path).found;
 if(op==="empty"||op==="notEmpty"){ // missing, null, "", [] or {} count as empty
  const isEmpty=(item:Json)=>{const g=lookup(item,path);if(!g.found||g.value===null||g.value==="")return true;if(Array.isArray(g.value))return g.value.length===0;return typeof g.value==="object"&&Object.keys(g.value).length===0;};
  return op==="empty"?isEmpty:item=>!isEmpty(item);
 }
 if(op==="in"){
  if(!Array.isArray(raw.value)||raw.value.length<1||raw.value.length>50||!raw.value.every(scalar))return bad();
  const set=raw.value as Scalar[];
  return item=>{const g=lookup(item,path);return g.found&&scalar(g.value)&&set.includes(g.value);};
 }
 if(TEXT_OPS.includes(String(op))){
  if(typeof raw.value!=="string"||raw.value.length>200)return bad();
  const needle=raw.value,ci=raw.ignoreCase===true;
  return item=>{const g=lookup(item,path);if(!g.found||typeof g.value!=="string")return false;const a=ci?g.value.toLowerCase():g.value,b=ci?needle.toLowerCase():needle;return op==="contains"?a.includes(b):op==="startsWith"?a.startsWith(b):a.endsWith(b);};
 }
 if(!["eq","ne","gt","gte","lt","lte"].includes(String(op))||!scalar(raw.value))return bad();
 const expected=raw.value;
 return item=>{
  const got=lookup(item,path);if(!got.found||!scalar(got.value))return false;
  const v=got.value;
  if(op==="eq")return v===expected;
  if(op==="ne")return v!==expected;
  if(typeof v!=="number"||typeof expected!=="number")return false;
  return op==="gt"?v>expected:op==="gte"?v>=expected:op==="lt"?v<expected:v<=expected;
 };
}
/** Several ordered cases (Switch): the index of the first case whose test holds, or -1. Same bounded tests as a condition. */
export function firstMatchingCase(input:unknown,tests:unknown):number{
 const data=boundedJson(input);
 if(!Array.isArray(tests)||tests.length<1||tests.length>10)return bad();
 const fs=tests.map(t=>predicate(t));
 return fs.findIndex(f=>f(data));
}
/** Join branches by an exact stable text/safe integer ID, never by row or edge position. */
export function parseJoinOperation(raw:unknown, incoming?:readonly string[]){
 const reject=(m:string):never=>{throw Error(`Jointure : ${m}`);};
 if(!plain(raw)||raw.kind!=="join"||Object.keys(raw).some(k=>!["kind","sources","mode"].includes(k))||!Array.isArray(raw.sources)||raw.sources.length<2||raw.sources.length>10)return reject("choisis de 2 à 10 entrées.");
 const mode=raw.mode??"strict";
 if(mode!=="strict"&&mode!=="inner")return reject("mode inconnu.");
 const ids=new Set<string>(),aliases=new Set<string>();
 const sources=raw.sources.map((v:unknown)=>{
  if(!plain(v)||Object.keys(v).sort().join(",")!=="as,nodeId,path"||typeof v.nodeId!=="string"||!(/^[A-Za-z0-9_-]{1,80}$/).test(v.nodeId)||forbidden.has(v.nodeId)||ids.has(v.nodeId))return reject("ID d’entrée invalide ou en double.");
  if(typeof v.as!=="string"||!(/^[A-Za-z_][A-Za-z0-9_-]{0,79}$/).test(v.as)||forbidden.has(v.as)||v.as==="key"||aliases.has(v.as))return reject("alias invalide, réservé ou en double.");
  const path=pointer(v.path);if(!path.length)return reject("indique le champ de clé.");
  ids.add(v.nodeId);aliases.add(v.as);return {nodeId:v.nodeId,as:v.as,path};
 });
 if(incoming&&(incoming.length!==sources.length||new Set(incoming).size!==incoming.length||incoming.some(id=>!ids.has(id))))return reject("les entrées reliées doivent correspondre exactement aux sources configurées.");
 return {sources,mode};
}
function keyedJoin(data:Json,operation:unknown):Json{
 const reject=(m:string):never=>{throw Error(`Jointure : ${m}`);};
 const {sources,mode}=parseJoinOperation(operation);
 if(!plain(data)||Object.keys(data).length!==sources.length||sources.some(s=>!own(data,s.nodeId)))return reject("une entrée est absente ou inattendue.");
 type Key=string|number;
 const index=sources.map(s=>{
  const rows=data[s.nodeId];if(!Array.isArray(rows)||rows.length>1000)return reject("chaque entrée doit contenir une liste (1000 lignes au plus).");
  const map=new Map<Key,Json>();
  for(const [i,row] of rows.entries()){
   if(!plain(row))return reject(`objet attendu dans l’entrée ${s.as}, ligne ${i+1}.`);
   const found=lookup(row,s.path);if(!found.found)return reject(`clé absente dans l’entrée ${s.as}, ligne ${i+1}.`);
   const key=found.value;
   if(!((typeof key==="string"&&key.trim()!==""&&key===key.trim()&&key.length<=500)||(typeof key==="number"&&Number.isSafeInteger(key))))return reject(`type ou valeur de clé invalide dans l’entrée ${s.as}, ligne ${i+1} (texte non vide ou entier sûr).`);
   if(map.has(key))return reject(`doublon de clé dans l’entrée ${s.as}, ligne ${i+1}.`);
   map.set(key,row);
  }
  return map;
 });
 const first=index[0]!;
 if(mode==="strict"&&index.some(m=>m.size!==first.size||[...first.keys()].some(k=>!m.has(k))))return reject("clés non appariées : vérifie les valeurs et leurs types, ou choisis explicitement l’intersection.");
 const out:Json[]=[];
 for(const key of first.keys()){
  if(index.some(m=>!m.has(key)))continue;
  const row:Record<string,Json>=Object.create(null);row.key=key;
  sources.forEach((s,i)=>{row[s.as]=index[i]!.get(key)!;});out.push(row);
 }
 return boundedJson(out);
}
export function evaluateWorkflowData(input:unknown,operation:unknown):Json{
 const data=boundedJson(input);
 if(!plain(operation))return bad();
 if(operation.kind==="join")return keyedJoin(data,operation);
 if(operation.kind==="select"){
  const got=lookup(data,pointer(operation.path));if(!got.found)return bad();return got.value;
 }
 if(operation.kind==="condition")return predicate(operation.test)(data);
 if(operation.kind==="filter"){
  if(!Array.isArray(data)||data.length>1000)return bad();
  return data.filter(predicate(operation.test));
 }
 if(operation.kind==="map"){
  if(!Array.isArray(data)||data.length>1000||!plain(operation.fields))return bad();
  const fields=Object.entries(operation.fields);
  if(!fields.length||fields.length>40||fields.some(([k])=>!k||k.length>80||forbidden.has(k)))return bad();
  const mappings=fields.map(([k,v])=>[k,pointer(v)] as const);
  return boundedJson(data.map(item=>{
   const out:Record<string,Json>=Object.create(null);
   for(const [k,path] of mappings){const got=lookup(item,path);if(!got.found)bad();out[k]=got.value;}
   return out;
  }));
 }
 const more=extraOperation(data,operation);
 if(more!==undefined)return more;
 if(operation.kind==="merge"){
  if(!Array.isArray(data)||data.length>100||data.some(v=>!Array.isArray(v)))return bad();
  return boundedJson(data.flat());
 }
 return bad();
}

/* ---- n8n-style data blocks (items in, items out). Deterministic, bounded, no expressions evaluated as code. ---- */
const asItems=(data:Json):Json[]=>{if(Array.isArray(data)){if(data.length>1000)bad();return data;}return [data];};
const name=(k:unknown):string=>{if(typeof k!=="string"||!k||k.length>80||forbidden.has(k))return bad();return k;};
const rank=(v:Json|undefined):[number,string|number]=>typeof v==="number"?[0,v]:typeof v==="string"?[1,v]:typeof v==="boolean"?[2,v?1:0]:[3,0];
const cmp=(a:Json|undefined,b:Json|undefined)=>{const x=rank(a),y=rank(b);return x[0]-y[0]||(x[1]<y[1]?-1:x[1]>y[1]?1:0);};
const show=(v:Json|undefined):string=>v===undefined||v===null?"":typeof v==="string"?v:JSON.stringify(v);
const cell=(v:Json|undefined)=>show(v).replace(/\|/g,"\\|").replace(/\r?\n/g," ").slice(0,200);
const TRANSFORMS=new Set(["upper","lower","trim","length","toNumber","toText","round","abs","add","sub","mul","div","replace","concat","substring","date","addDays"]);
const text=(v:Json|undefined):string=>{const t=show(v);if(t.length>10000)bad();return t;};
const num=(v:Json|undefined):number=>{const n=typeof v==="number"?v:typeof v==="string"&&v.trim()!==""?Number(v):NaN;if(!Number.isFinite(n))return bad();return n;};
/** One computed value. The operand is `path` (a value of the item) or a constant `value`; `by` / `byPath` is the second operand. */
function applyTransform(item:Json,s:Record<string,unknown>):Json{
 const fn=String(s.fn);
 const operand=():Json=>{if(s.path!==undefined){const g=lookup(item,pointer(s.path));if(!g.found)return bad();return g.value;}if(s.value!==undefined&&scalar(s.value))return s.value as Json;return bad();};
 const second=():Json=>{if(s.byPath!==undefined){const g=lookup(item,pointer(s.byPath));if(!g.found)return bad();return g.value;}if(s.by!==undefined&&scalar(s.by))return s.by as Json;return bad();};
 if(fn==="concat"){
  if(!Array.isArray(s.parts)||!s.parts.length||s.parts.length>10)return bad();
  return s.parts.map(p=>{if(plain(p)&&p.path!==undefined){const g=lookup(item,pointer(p.path));return g.found?show(g.value):"";}if(scalar(p))return show(p as Json);return bad();}).join("").slice(0,10000);
 }
 const v=operand();
 switch(fn){
  case "upper":return text(v).toUpperCase();
  case "lower":return text(v).toLowerCase();
  case "trim":return text(v).trim();
  case "length":return Array.isArray(v)?v.length:text(v).length;
  case "toText":return text(v);
  case "toNumber":return num(v);
  case "abs":return Math.abs(num(v));
  case "round":{const d=s.digits===undefined?0:Number(s.digits);if(!Number.isInteger(d)||d<0||d>6)return bad();const f=10**d;return Math.round(num(v)*f)/f;}
  case "add":return num(v)+num(second());
  case "sub":return num(v)-num(second());
  case "mul":return num(v)*num(second());
  case "div":{const b=num(second());if(b===0)return bad();return num(v)/b;}
  case "replace":{const find=s.find;if(typeof find!=="string"||!find||find.length>200||typeof s.with!=="string"||s.with.length>200)return bad();return text(v).split(find).join(s.with);}
  case "substring":{const a=Number(s.start),b=s.end===undefined?undefined:Number(s.end);if(!Number.isInteger(a)||a<0||(b!==undefined&&(!Number.isInteger(b)||b<a)))return bad();return text(v).slice(a,b);}
  case "date":{
   const raw=typeof v==="number"?v:text(v);const d=new Date(raw);if(Number.isNaN(d.getTime()))return bad();
   const f=s.format===undefined?"iso":String(s.format);
   if(f==="iso")return d.toISOString();
   if(f==="date")return d.toISOString().slice(0,10);
   if(f==="time")return d.toISOString().slice(11,19);
   if(f==="fr"){const p=(n:number)=>String(n).padStart(2,"0");return `${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`;}
   if(f==="timestamp")return d.getTime();
   return bad();
  }
  case "addDays":{
   const d=new Date(typeof v==="number"?v:text(v));if(Number.isNaN(d.getTime()))return bad();
   const n=num(s.by as Json);if(!Number.isInteger(n)||Math.abs(n)>36500)return bad();
   d.setUTCDate(d.getUTCDate()+n);return d.toISOString();
  }
 }
 return bad();
}
function extraOperation(data:Json,op:Record<string,unknown>):Json|undefined{
 switch(op.kind){
  case "split":{ // Split Out: every element of the list found at `path` becomes its own item; `keep` copies parent fields onto each.
   const path=pointer(op.path),keep=op.keep===undefined?{}:op.keep;
   if(!plain(keep)||Object.keys(keep).length>20)bad();
   const keeps=Object.entries(keep).map(([k,v])=>[name(k),pointer(v)] as const);
   const out:Json[]=[];
   for(const parent of asItems(data)){
    const got=lookup(parent,path);if(!got.found||!Array.isArray(got.value))bad();
    for(const el of got.value as Json[]){
     if(keeps.length){
      const o:Record<string,Json>=Object.create(null);
      if(el!==null&&typeof el==="object"&&!Array.isArray(el))Object.assign(o,el);else o.value=el;
      for(const [k,p] of keeps){const g=lookup(parent,p);o[k]=g.found?g.value:null;}
      out.push(o);
     }else out.push(el);
     if(out.length>1000)bad();
    }
   }
   return boundedJson(out);
  }
  case "sort":{
   if(!Array.isArray(data)||data.length>1000)return bad();
   const path=pointer(op.path),dir=op.order==="desc"?-1:1;
   if(op.order!==undefined&&op.order!=="asc"&&op.order!=="desc")bad();
   return [...data].sort((a,b)=>{const x=lookup(a,path),y=lookup(b,path);if(!x.found||!y.found)return x.found===y.found?0:x.found?-1:1;return dir*cmp(x.value,y.value);});
  }
  case "limit":{
   if(!Array.isArray(data)||data.length>1000)return bad();
   const n=op.count;if(typeof n!=="number"||!Number.isInteger(n)||n<1||n>1000)return bad();
   if(op.from!==undefined&&op.from!=="start"&&op.from!=="end")bad();
   return op.from==="end"?data.slice(-n):data.slice(0,n);
  }
  case "unique":{
   if(!Array.isArray(data)||data.length>1000)return bad();
   const path=op.path===undefined?null:pointer(op.path),seen=new Set<string>(),out:Json[]=[];
   for(const it of data){const g=path?lookup(it,path):{found:true,value:it};const key=JSON.stringify(g.found?g.value:null);if(seen.has(key))continue;seen.add(key);out.push(it);}
   return out;
  }
  case "set":{ // Edit Fields: add/rename/keep fields on one item or every item.
   const fields=plain(op.fields)?op.fields:{},constants=plain(op.constants)?op.constants:{};
   const f=Object.entries(fields),c=Object.entries(constants);
   if(f.length+c.length<1||f.length+c.length>40||(op.fields!==undefined&&!plain(op.fields))||(op.constants!==undefined&&!plain(op.constants)))return bad();
   const maps=f.map(([k,v])=>[name(k),pointer(v)] as const);
   const consts=c.map(([k,v])=>{if(!scalar(v))bad();return [name(k),v as Scalar] as const;});
   const keepAll=op.keep!==false;
   const one=(item:Json):Json=>{
    const o:Record<string,Json>=Object.create(null);
    if(keepAll&&item!==null&&typeof item==="object"&&!Array.isArray(item))Object.assign(o,item);
    for(const [k,p] of maps){const g=lookup(item,p);o[k]=g.found?g.value:null;}
    for(const [k,v] of consts)o[k]=v;
    return o;
   };
   return boundedJson(Array.isArray(data)?asItems(data).map(one):one(data));
  }
  case "transform":{ // Text / number / date functions, one computed field per entry. No expression language, no regex, no code.
   const entries=plain(op.fields)?Object.entries(op.fields):[];
   if(!entries.length||entries.length>20)return bad();
   const specs=entries.map(([k,v])=>{if(!plain(v)||typeof v.fn!=="string"||!TRANSFORMS.has(v.fn))return bad();return {name:name(k),spec:v as Record<string,unknown>};});
   const keepAll=op.keep!==false;
   const one=(item:Json):Json=>{
    const o:Record<string,Json>=Object.create(null);
    if(keepAll&&item!==null&&typeof item==="object"&&!Array.isArray(item))Object.assign(o,item);
    for(const {name:k,spec} of specs)o[k]=applyTransform(item,spec);
    return o;
   };
   return boundedJson(Array.isArray(data)?asItems(data).map(one):one(data));
  }
  case "summarize":{ // Group + count/sum/avg/min/max.
   if(!Array.isArray(data)||data.length>1000)return bad();
   const group=op.groupBy===undefined?null:pointer(op.groupBy);
   const gname=typeof op.groupName==="string"?name(op.groupName):"groupe";
   const aggs=Array.isArray(op.aggregates)?op.aggregates:[];
   if(!aggs.length||aggs.length>10)return bad();
   const spec=aggs.map(a=>{if(!plain(a)||!["count","sum","avg","min","max"].includes(String(a.fn)))return bad();return {name:name(a.name),fn:String(a.fn),path:a.fn==="count"&&a.path===undefined?null:pointer(a.path)};});
   if(group&&spec.some(x=>x.name===gname))bad();
   const groups=new Map<string,{key:Json;items:Json[]}>();
   if(!group)groups.set("null",{key:null,items:[]});
   for(const it of data){const g=group?lookup(it,group):{found:true,value:null as Json};const key=g.found?g.value:null;const id=JSON.stringify(key);let e=groups.get(id);if(!e){if(groups.size>=200)bad();e={key,items:[]};groups.set(id,e);}e.items.push(it);}
   return boundedJson([...groups.values()].map(({key,items})=>{
    const o:Record<string,Json>=Object.create(null);
    if(group)o[gname]=key;
    for(const s of spec){
     const vals=s.path?items.map(i=>lookup(i,s.path!)).filter(g=>g.found).map(g=>g.value):items;
     if(s.fn==="count"){o[s.name]=vals.length;continue;}
     const nums=vals.map(v=>typeof v==="string"&&/^-?\d+(\.\d+)?$/.test(v.trim())?Number(v):v).filter((v):v is number=>typeof v==="number"&&Number.isFinite(v));
     o[s.name]=!nums.length?null:s.fn==="sum"?nums.reduce((a,b)=>a+b,0):s.fn==="avg"?nums.reduce((a,b)=>a+b,0)/nums.length:s.fn==="min"?Math.min(...nums):Math.max(...nums);
    }
    return o;
   }));
  }
  case "format":{ // Readable text for people: markdown table, bullet list, or a template per item.
   const items=asItems(data);
   const mode=op.mode;
   let text:string;
   if(mode==="table"||mode===undefined){
    let cols:(readonly [string,string[]])[];
    if(plain(op.columns)){cols=Object.entries(op.columns).map(([h,p])=>[name(h),pointer(p)] as const);}
    else{const keys=new Set<string>();for(const it of items)if(plain(it))for(const k of Object.keys(it))keys.add(k);cols=[...keys].slice(0,12).map(k=>[k,[k]] as const);if(!cols.length)cols=[["valeur",[]]];}
    if(!cols.length||cols.length>12)return bad();
    if(Array.isArray(data)&&!data.length)return "(aucun résultat)";
    text=[`| ${cols.map(c=>cell(c[0])).join(" | ")} |`,`| ${cols.map(()=>"---").join(" | ")} |`,...items.map(it=>`| ${cols.map(c=>{const g=lookup(it,c[1]);return cell(g.found?g.value:null);}).join(" | ")} |`)].join("\n");
   }else if(mode==="list"){
    text=items.map(it=>plain(it)?Object.entries(it).slice(0,30).map(([k,v])=>`- ${k} : ${show(v as Json)}`).join("\n"):`- ${show(it)}`).join("\n\n");
   }else if(mode==="text"){
    const t=op.template;if(typeof t!=="string"||t.length>2000)return bad();
    text=items.map(it=>t.replace(/\{\{\s*(\/[^{}\s]*|)\s*\}\}/g,(_m,p:string)=>{const g=lookup(it,pointer(p));return g.found?show(g.value):"";})).join("\n");
   }else return bad();
   if(Buffer.byteLength(text)>64000)bad();
   return text;
  }
 }
 return undefined;
}

export type FieldInfo={path:string;type:string;sample:string};
/** Field catalogue of a value (for the field picker): JSON-pointer path, type, short sample. Arrays are described by their first item (path uses /0). */
export function describeFields(value:Json,max=40,redact:(s:string)=>string=x=>x):FieldInfo[]{
 const out:FieldInfo[]=[];let bytes=0;
 const esc=(k:string)=>k.replace(/~/g,"~0").replace(/\//g,"~1");
 function walk(v:Json,path:string,depth:number){
  if(out.length>=max||bytes>8000||path.length>200)return;
  const t=v===null?"vide":Array.isArray(v)?"liste":typeof v==="object"?"objet":typeof v==="number"?"nombre":typeof v==="boolean"?"oui/non":"texte";
  if(path!==""||t==="liste"){const f={path:redact(path),type:t,sample:Array.isArray(v)?`${v.length} élément(s)`:t==="objet"?`${Object.keys(v as object).length} champ(s)`:redact(String(v)).slice(0,40)};bytes+=f.path.length+f.sample.length+20;out.push(f);}
  if(depth>=5)return;
  if(Array.isArray(v)){if(v.length)walk(v[0]!,path+"/0",depth+1);}
  else if(v&&typeof v==="object")for(const [k,x] of Object.entries(v).slice(0,40))if(!forbidden.has(k))walk(x,path+"/"+esc(k),depth+1);
 }
 walk(value,"",0);
 return out;
}
