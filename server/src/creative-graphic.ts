// Model supplies geometric data, never raw SVG, external URLs, CSS or executable source.
export type GraphicShape={kind:"rect";x:number;y:number;width:number;height:number;color:string}|{kind:"circle";cx:number;cy:number;r:number;color:string}|{kind:"line";x1:number;y1:number;x2:number;y2:number;stroke:number;color:string}|{kind:"text";x:number;y:number;size:number;text:string;color:string};
export type Graphic={version:1;title:string;width:number;height:number;background:string;shapes:GraphicShape[]};
const invalid=():never=>{throw new Error("Invalid graphic definition");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function n(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
function s(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))return invalid();return v;}
function color(v:unknown){if(typeof v!=="string"||!/^#[0-9a-f]{6}$/i.test(v))return invalid();return v;}
export function parseGraphic(raw:unknown):Graphic{
 const o=obj(raw,["version","title","width","height","background","shapes"]);if(o.version!==1)return invalid();
 const width=n(o.width,64,2048),height=n(o.height,64,2048);
 if(!Array.isArray(o.shapes)||!o.shapes.length||o.shapes.length>100)return invalid();
 const shapes:GraphicShape[]=Array.from(o.shapes,v=>{const kind=(v as {kind?:unknown}|null)?.kind;
 if(kind==="rect"){const a=obj(v,["kind","x","y","width","height","color"]),x=n(a.x,0,width-1),y=n(a.y,0,height-1);return {kind,x,y,width:n(a.width,1,width-x),height:n(a.height,1,height-y),color:color(a.color)};}
 if(kind==="circle"){const a=obj(v,["kind","cx","cy","r","color"]),cx=n(a.cx,0,width),cy=n(a.cy,0,height);return {kind,cx,cy,r:n(a.r,1,Math.min(cx,cy,width-cx,height-cy)),color:color(a.color)};}
 if(kind==="line"){const a=obj(v,["kind","x1","y1","x2","y2","stroke","color"]);return {kind,x1:n(a.x1,0,width),y1:n(a.y1,0,height),x2:n(a.x2,0,width),y2:n(a.y2,0,height),stroke:n(a.stroke,1,32),color:color(a.color)};}
 if(kind==="text"){const a=obj(v,["kind","x","y","size","text","color"]);return {kind,x:n(a.x,0,width),y:n(a.y,0,height),size:n(a.size,8,180),text:s(a.text,160),color:color(a.color)};}
 return invalid();
 });
 return {version:1,title:s(o.title,120),width,height,background:color(o.background),shapes};
}
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
export function compileGraphic(raw:unknown){
 const g=parseGraphic(raw);
 const body=g.shapes.map(a=>a.kind==="rect"?`<rect x="${a.x}" y="${a.y}" width="${a.width}" height="${a.height}" fill="${a.color}"/>`:a.kind==="circle"?`<circle cx="${a.cx}" cy="${a.cy}" r="${a.r}" fill="${a.color}"/>`:a.kind==="line"?`<line x1="${a.x1}" y1="${a.y1}" x2="${a.x2}" y2="${a.y2}" stroke-width="${a.stroke}" stroke="${a.color}"/>`:`<text x="${a.x}" y="${a.y}" font-family="sans-serif" font-size="${a.size}" fill="${a.color}">${esc(a.text)}</text>`).join("");
 return {graphic:g,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}"><title>${esc(g.title)}</title><rect width="${g.width}" height="${g.height}" fill="${g.background}"/>${body}</svg>`};
}
