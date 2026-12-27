import { createDoc, assertDoc, serializeDoc, MAX_JSON, MAX_PIXELS, MAX_SIDE, type GraphicDoc, type Layer } from "./document.ts";

/** Portable, provider-neutral composition. Inline raster assets only; no URLs, files, scripts, or provider credentials. */
export const LAYER_MANIFEST = "ollobu.canvix.layers.v1";
const MAX_MANIFEST_LAYERS = 100, MAX_TOTAL_PIXELS = 64_000_000;
const own = (o: object, key:string) => Object.prototype.hasOwnProperty.call(o,key);
const record=(o:unknown):Record<string,unknown>=>{if(!o||typeof o!=="object"||Array.isArray(o))throw Error("Invalid layer manifest");return o as Record<string,unknown>};
const exact=(o:Record<string,unknown>, keys:readonly string[])=>{if(Object.keys(o).some(k=>!keys.includes(k)))throw Error("Unexpected layer manifest field")};
const ascii=(b:Uint8Array,start:number,n:number)=>String.fromCharCode(...b.subarray(start,start+n));
const le24=(b:Uint8Array,i:number)=>b[i]+b[i+1]*256+b[i+2]*65536;
const dimension=(w:number,h:number)=>{if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>MAX_SIDE||h>MAX_SIDE||w*h>MAX_PIXELS)throw Error("Invalid image dimensions");return {width:w,height:h}};
/** Read encoded dimensions before browser decode. Animated assets are not static layer files. */
export function rasterHeader(src:string) {
  const match=typeof src==="string"&&src.match(/^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!match||src.length>=6_000_000)throw Error("Invalid embedded PNG/WebP image");
  let bytes:Uint8Array;try{const raw=atob(match[2]);bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))}catch{throw Error("Invalid image bytes")}
  const d=new DataView(bytes.buffer);
  if(match[1]==="png"){
    if(bytes.length<33||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||d.getUint32(8)!==13||ascii(bytes,12,4)!=="IHDR")throw Error("Invalid PNG");
    const dims=dimension(d.getUint32(16),d.getUint32(20));let at=8,ended=false;
    while(at+12<=bytes.length){const size=d.getUint32(at),kind=ascii(bytes,at+4,4);if(size>bytes.length-at-12)throw Error("Invalid PNG chunk");if(kind==="acTL")throw Error("Animated PNG is not a static layer");at+=12+size;if(kind==="IEND"){ended=size===0;break}}
    if(!ended||at!==bytes.length)throw Error("Incomplete PNG");return {...dims,bytes,mime:"image/png"};
  }
  if(bytes.length<20||ascii(bytes,0,4)!=="RIFF"||ascii(bytes,8,4)!=="WEBP"||d.getUint32(4,true)!==bytes.length-8)throw Error("Invalid WebP");
  let at=12, dims:{width:number;height:number}|undefined, frame=false;
  while(at+8<=bytes.length){const kind=ascii(bytes,at,4),n=d.getUint32(at+4,true),i=at+8;if(n>bytes.length-i)throw Error("Invalid WebP chunk");
    if(kind==="ANIM"||kind==="ANMF")throw Error("Animated WebP is not a static layer");
    if(kind==="VP8X"){if(n!==10||bytes[i]&2)throw Error("Invalid WebP features");dims=dimension(le24(bytes,i+4)+1,le24(bytes,i+7)+1)}
    if(kind==="VP8L"){if(n<5||bytes[i]!==47)throw Error("Invalid WebP lossless header");const w=1+bytes[i+1]+((bytes[i+2]&63)<<8),h=1+(bytes[i+2]>>6)+(bytes[i+3]<<2)+((bytes[i+4]&15)<<10);const wh=dimension(w,h);if(!dims)dims=wh;else if(dims.width!==w||dims.height!==h)throw Error("WebP dimension mismatch");frame=true}
    if(kind==="VP8 "){if(n<10||bytes[i+3]!==157||bytes[i+4]!==1||bytes[i+5]!==42)throw Error("Invalid WebP frame");const wh=dimension(d.getUint16(i+6,true)&16383,d.getUint16(i+8,true)&16383);if(!dims)dims=wh;else if(dims.width!==wh.width||dims.height!==wh.height)throw Error("WebP dimension mismatch");frame=true}
    at=i+n+(n%2);
  }
  if(!dims||!frame||at!==bytes.length)throw Error("Incomplete WebP");return {...dims,bytes,mime:"image/webp"};
}
const browserDecode=async(src:string,matte=false)=>{
  const img=new Image();img.src=src;await img.decode();dimension(img.naturalWidth,img.naturalHeight);
  if(matte){const c=document.createElement("canvas");c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext("2d");if(!g)throw Error("Canvas unavailable");g.drawImage(img,0,0);const rgba=g.getImageData(0,0,c.width,c.height).data;let kept=false,cut=false;for(let i=3;i<rgba.length;i+=4){if(rgba[i]>0)kept=true;if(rgba[i]<255)cut=true;if(kept&&cut)break}if(!kept||!cut)throw Error("Mask must contain both visible and transparent pixels")}
  return {width:img.naturalWidth,height:img.naturalHeight};
};
export type RasterDecoder=(src:string,matte?:boolean)=>Promise<{width:number;height:number}>;
/** Manifest order is z-order (back to front). Each original source is embedded unchanged; every text remains editable. */
export async function importLayerManifest(json:string,decode:RasterDecoder=browserDecode):Promise<{doc:GraphicDoc;title:string}>{
  if(typeof json!=="string"||json.length>MAX_JSON)throw Error("Document too large");
  const m=record(JSON.parse(json));exact(m,["schema","title","width","height","background","layers"]);
  if(m.schema!==LAYER_MANIFEST||!Array.isArray(m.layers)||m.layers.length<1||m.layers.length>MAX_MANIFEST_LAYERS)throw Error("Invalid layer manifest");
  if(m.title!==undefined&&(typeof m.title!=="string"||m.title.length>120))throw Error("Invalid title");
  if(typeof m.width!=="number"||typeof m.height!=="number")throw Error("Invalid page size");
  dimension(m.width,m.height);
  if(m.background!==undefined&&typeof m.background!=="string")throw Error("Invalid background");
  const doc=createDoc(m.width,m.height,typeof m.background==="string"?m.background:"#ffffff");
  let pixels=0;const originals:{src:string;w:number;h:number;digest?:string;matte?:boolean}[]=[];
  for(const raw of m.layers){const r=record(raw);exact(r,["id","type","name","x","y","width","height","rotation","opacity","visible","locked","src","sha256","text","fontSize","fontFamily","typography","fill","mask","maskSha256"]);
    const l:Layer={id:r.id as string,type:r.type as Layer["type"],name:r.name as string,x:r.x as number,y:r.y as number,width:r.width as number,height:r.height as number,rotation:(r.rotation??0) as number,opacity:(r.opacity??1) as number,visible:(r.visible??true) as boolean,locked:(r.locked??false) as boolean,provenance:{source:"import"}};
    if(r.type==="image"){
      if(r.text!==undefined||r.fontSize!==undefined||r.fill!==undefined||r.fontFamily!==undefined||own(r,"typography"))throw Error("Unexpected image fields");
      const check=(src:unknown,digest:unknown,matte=false)=>{if(typeof src!=="string")throw Error("Missing image source");const h=rasterHeader(src);pixels+=h.width*h.height;if(pixels>MAX_TOTAL_PIXELS)throw Error("Images too large");if(digest!==undefined&&(typeof digest!=="string"||!(/^[a-f0-9]{64}$/i).test(digest)))throw Error("Invalid image digest");originals.push({src,w:h.width,h:h.height,digest:digest as string|undefined,matte});return h};
      const h=check(r.src,r.sha256);l.src=r.src as string;
      if(r.mask!==undefined){const mask=check(r.mask,r.maskSha256,true);if(mask.width!==h.width||mask.height!==h.height)throw Error("Mask dimensions must match image");l.mask=r.mask as string}else if(r.maskSha256!==undefined)throw Error("Missing mask");
    }else if(r.type==="text"){
      if(["src","sha256","mask","maskSha256"].some(k=>own(r,k)))throw Error("Unexpected text asset");
      l.text=r.text as string;l.fontSize=r.fontSize as number;l.fill=(r.fill??"#000000") as string;if(r.fontFamily!==undefined)l.fontFamily=r.fontFamily as Layer["fontFamily"];if(own(r,"typography"))l.typography=r.typography as Layer["typography"];
    }else throw Error("Unsupported layer type");
    doc.layers.push(l);
  }
  assertDoc(doc);if(serializeDoc(doc).length>MAX_JSON)throw Error("Document too large");
  for(const a of originals){if(a.digest){const h=rasterHeader(a.src);const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",h.bytes.buffer as ArrayBuffer)),b=>b.toString(16).padStart(2,"0")).join("");if(sha!==a.digest.toLowerCase())throw Error("Image digest mismatch")}
    const actual=await decode(a.src,a.matte);if(actual.width!==a.w||actual.height!==a.h)throw Error("Image decode dimensions changed");}
  return {doc,title:typeof m.title==="string"?m.title:""};
}
