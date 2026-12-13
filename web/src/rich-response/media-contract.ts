export const mediaKinds=["image","gallery","video","audio","document-preview","code-preview","svg-preview","carousel","media-caption","file-card"] as const;
export type MediaKind=typeof mediaKinds[number];
export type AssetKind="image"|"video"|"audio";
export type MediaItem={id:string;label:string;alt:string;caption:string};
export type SvgShape={kind:"rect";x:number;y:number;width:number;height:number;color:string}|{kind:"circle";cx:number;cy:number;r:number;color:string}|{kind:"line";x1:number;y1:number;x2:number;y2:number;color:string};
export type MediaBlock=
 {[K in AssetKind]:{type:K;item:MediaItem}}[AssetKind]|
 {type:"gallery";title:string;items:MediaItem[]}|
 {type:"carousel";title:string;items:MediaItem[]}|
 {type:"document-preview";title:string;format:"pdf"|"docx"|"xlsx"|"pptx"|"text";excerpt:string;pages:number|null}|
 {type:"code-preview";title:string;language:string;code:string}|
 {type:"svg-preview";title:string;width:number;height:number;shapes:SvgShape[]}|
 {type:"media-caption";text:string;credit:string}|
 {type:"file-card";name:string;format:string;bytes:number|null;description:string};
const invalid=():never=>{throw new Error("Invalid media component");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function num(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)return invalid();return v;}
function int(v:unknown,min:number,max:number){const n=num(v,min,max);if(!Number.isSafeInteger(n))return invalid();return n;}
export function parseMedia(raw:unknown,str:(v:unknown)=>string):MediaBlock{
 const type=(raw as {type?:unknown}|null)?.type;
 const short=(v:unknown,max:number,required=true)=>{const s=str(v);if(s.length>max||required&&!s.trim())return invalid();return s;};
 const item=(v:unknown):MediaItem=>{const o=exact(v,["id","label","alt","caption"]);if(typeof o.id!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(o.id))return invalid();return {id:o.id,label:short(o.label,160),alt:short(o.alt,300),caption:short(o.caption,500,false)};};
 if(type==="image"||type==="video"||type==="audio"){const o=exact(raw,["type","item"]);return {type,item:item(o.item)};}
 if(type==="gallery"||type==="carousel"){const o=exact(raw,["type","title","items"]);if(!Array.isArray(o.items)||!o.items.length||o.items.length>12)return invalid();const items=o.items.map(item);if(new Set(items.map(i=>i.id)).size!==items.length)return invalid();return {type,title:short(o.title,200),items};}
 if(type==="document-preview"){const o=exact(raw,["type","title","format","excerpt","pages"]);if(!["pdf","docx","xlsx","pptx","text"].includes(o.format as string))return invalid();return {type,title:short(o.title,200),format:o.format as "pdf"|"docx"|"xlsx"|"pptx"|"text",excerpt:short(o.excerpt,4000,false),pages:o.pages===null?null:int(o.pages,1,100000)};}
 if(type==="code-preview"){const o=exact(raw,["type","title","language","code"]),language=short(o.language,32);if(!/^[a-zA-Z0-9_+#.-]+$/.test(language))return invalid();return {type,title:short(o.title,200),language,code:short(o.code,4000,false)};}
 if(type==="media-caption"){const o=exact(raw,["type","text","credit"]);return {type,text:short(o.text,1000),credit:short(o.credit,300,false)};}
 if(type==="file-card"){const o=exact(raw,["type","name","format","bytes","description"]),name=short(o.name,160),format=short(o.format,24);if(/[\\/\u0000-\u001f]/u.test(name)||! /^[a-zA-Z0-9_.+-]+$/.test(format))return invalid();return {type,name,format,bytes:o.bytes===null?null:int(o.bytes,0,1000000000000),description:short(o.description,1000,false)};}
 if(type==="svg-preview"){
  const o=exact(raw,["type","title","width","height","shapes"]),width=int(o.width,1,1200),height=int(o.height,1,1200);
  if(!Array.isArray(o.shapes)||!o.shapes.length||o.shapes.length>200)return invalid();
  const color=(v:unknown)=>{const s=short(v,7);if(!/^#[0-9a-f]{6}$/i.test(s))return invalid();return s;};
  const shapes:SvgShape[]=o.shapes.map(v=>{const k=(v as {kind?:unknown}|null)?.kind;
   if(k==="rect"){const s=exact(v,["kind","x","y","width","height","color"]),x=num(s.x,0,width),y=num(s.y,0,height);return {kind:k,x,y,width:num(s.width,0,width-x),height:num(s.height,0,height-y),color:color(s.color)};}
   if(k==="circle"){const s=exact(v,["kind","cx","cy","r","color"]),cx=num(s.cx,0,width),cy=num(s.cy,0,height);return {kind:k,cx,cy,r:num(s.r,0,Math.min(cx,cy,width-cx,height-cy)),color:color(s.color)};}
   if(k==="line"){const s=exact(v,["kind","x1","y1","x2","y2","color"]);return {kind:k,x1:num(s.x1,0,width),y1:num(s.y1,0,height),x2:num(s.x2,0,width),y2:num(s.y2,0,height),color:color(s.color)};}
   return invalid();
  });return {type,title:short(o.title,200),width,height,shapes};
 }
 return invalid();
}
export const assetMimeTypes={image:["image/png","image/jpeg","image/webp","image/gif"],video:["video/mp4","video/webm"],audio:["audio/mpeg","audio/wav","audio/ogg","audio/mp4"]} as const;
export const assetMaxBytes={image:10_000_000,video:50_000_000,audio:20_000_000} as const;
export function validateAssetMetadata(kind:AssetKind,asset:{type:string;size:number}){
 if(!Object.hasOwn(assetMimeTypes,kind)||!assetMimeTypes[kind].some(m=>m===asset.type)||!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>assetMaxBytes[kind])return invalid();
}
export function moveCarousel(count:number,index:number,delta:-1|1){if(!Number.isInteger(count)||count<1||count>12||!Number.isInteger(index)||index<0||index>=count||(delta!==-1&&delta!==1))return invalid();return Math.max(0,Math.min(count-1,index+delta));}

export function createMediaBudget(maxBytes=100_000_000,maxAssets=12){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||!Number.isSafeInteger(maxAssets)||maxAssets<1)throw new Error("Invalid media budget");
 const reservations=new Map<symbol,number>();
 const total=()=>[...reservations.values()].reduce((s,n)=>s+n,0);
 return {
  reserve(key:symbol,size:number){if(typeof key!=="symbol"||!Number.isSafeInteger(size)||size<=0)throw new Error("Invalid reservation");
   if(total()-(reservations.get(key)??0)+size>maxBytes||!reservations.has(key)&&reservations.size>=maxAssets)throw new Error("Preview session quota exceeded");
   reservations.set(key,size);
  },
  release(key:symbol){reservations.delete(key);},
  usage(){return {bytes:total(),assets:reservations.size};}
 };
}
