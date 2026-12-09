/** CS03.2: portable native graphic layers, never executable third-party projects. */
import {validLayers,cleanLayers,layerFamily,MAX_LAYERS,type StudioLayer} from "./studiolayers.js";
import {validEffects,cleanEffects} from "./studioeffects.js";
import {presetById,presetValues,gridPlaces} from "./studiomotionpresets.js";
export const MAX_PACK_BYTES=256*1024;
export const MAX_PACK_LAYERS=120;
type MotionPack={format:"sklubot-motion-pack/1";duration:number;layers:StudioLayer[]};
const finite=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const exact=(v:object,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
function checkMasks(layers:StudioLayer[]){
 const byId=new Map(layers.map(l=>[l.id,l]));
 for(const l of layers){
  const seen=new Set<string>();let current:StudioLayer|undefined=l;
  while(current?.mask){if(seen.has(current.id))throw new TypeError("Cyclic mask references");seen.add(current.id);current=byId.get(current.mask);}
 }
}
function canonical(layers:StudioLayer[]){
 const cleaned=structuredClone(cleanLayers(layers,cleanEffects));
 for(const l of cleaned){
  if(l.count){
   const {from,to,decimals,prefix,suffix}=l.count;
   l.count={from,to,...(decimals!==undefined?{decimals}:{}),...(prefix!==undefined?{prefix}:{}),...(suffix!==undefined?{suffix}:{})};
  }
  if(l.preset){
   const p=presetById(l.preset.id);if(!p)throw new TypeError("Unknown preset metadata");
   const {place,backdrop,...values}=l.preset.values;
   if(Object.keys(values).some(key=>!Object.hasOwn(p.inputs,key)))throw new TypeError("Unknown preset input");
   if("error" in presetValues(p,values))throw new TypeError("Invalid preset inputs");
   if(place!==undefined&&!(gridPlaces as readonly unknown[]).includes(place))throw new TypeError("Invalid preset placement");
   if(backdrop!==undefined&&backdrop!==1)throw new TypeError("Invalid preset backdrop");
  }
 }
 checkMasks(cleaned);
 return cleaned;
}
export function validateMotionPack(input:unknown):MotionPack{
 if(!input||typeof input!=="object"||Array.isArray(input)||!exact(input,["format","duration","layers"]))throw new TypeError("Invalid motion pack");
 const p=input as Partial<MotionPack>;
 if(p.format!=="sklubot-motion-pack/1"||!finite(p.duration,.04,300)||!Array.isArray(p.layers)||!p.layers.length||p.layers.length>MAX_PACK_LAYERS||!validLayers(p.layers,p.duration,validEffects))throw new TypeError("Invalid motion pack layers");
 const layers=canonical(p.layers);
 // Reject any data not represented by the native schema, including executable or URL fields.
 function same(a:unknown,b:unknown):boolean{
  if(a===b)return true;
  if(!a||!b||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b))return false;
  const ak=Object.keys(a).filter(k=>(a as Record<string,unknown>)[k]!==undefined),bk=Object.keys(b);
  return ak.length===bk.length&&ak.every(k=>Object.hasOwn(b,k)&&same((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k]));
 }
 if(!same(p.layers,layers))throw new TypeError("Unsupported or noncanonical layer fields");
 const pack:MotionPack={format:"sklubot-motion-pack/1",duration:p.duration,layers};
 if(Buffer.byteLength(JSON.stringify(pack))>MAX_PACK_BYTES)throw new TypeError("Motion pack too large");
 return pack;
}
export function exportMotionPack(source:StudioLayer[],duration:number,rootIds?:unknown):MotionPack{
 if(!finite(duration,.04,300)||!validLayers(source,duration,validEffects))throw new TypeError("Invalid source layers");
 const roots=source.filter(l=>!l.parent);
 if(rootIds!==undefined&&(!Array.isArray(rootIds)||!rootIds.length||rootIds.length>MAX_PACK_LAYERS||new Set(rootIds).size!==rootIds.length||rootIds.some(id=>!roots.some(l=>l.id===id))))throw new TypeError("Select existing top-level layers or groups");
 const chosen=roots.filter(l=>rootIds===undefined||(rootIds as string[]).includes(l.id));
 if(!chosen.length)throw new TypeError("No motion layers");
 const selected=new Set(chosen.flatMap(l=>[...layerFamily(source,l.id)]));
 const offset=Math.min(...chosen.map(l=>l.start)),end=Math.max(...chosen.map(l=>l.start+l.length));
 const layers=canonical(source.filter(l=>selected.has(l.id))).map(l=>({...l,start:l.parent?l.start:l.start-offset}));
 return validateMotionPack({format:"sklubot-motion-pack/1",duration:end-offset,layers});
}
export function importMotionPack(input:unknown,duration:number,existing:StudioLayer[],start:number,makeId:()=>string){
 const p=validateMotionPack(input);
 if(!finite(duration,.04,300)||!finite(start,0,duration)||start+p.duration>duration+.000001||!Array.isArray(existing)||!validLayers(existing.length?existing:undefined,duration,validEffects)||existing.length+p.layers.length>MAX_LAYERS)throw new TypeError("Motion pack does not fit the target");
 const used=new Set(existing.map(l=>l.id)),map=new Map<string,string>();
 for(const l of p.layers){
  const id=makeId();if(typeof id!=="string"||!/^[-\w]{1,64}$/.test(id)||used.has(id))throw new TypeError("Duplicate or invalid new layer identifier");
  used.add(id);map.set(l.id,id);
 }
 const layers=p.layers.map(l=>({...l,id:map.get(l.id)!,...(l.parent?{parent:map.get(l.parent)!}:{}),...(l.mask?{mask:map.get(l.mask)!}:{}),start:l.parent?l.start:l.start+start}));
 const all=[...structuredClone(existing),...layers];
 if(!validLayers(all,duration,validEffects))throw new TypeError("Imported layers rejected");
 return {layers:all,imported:layers.length,roots:layers.filter(l=>!l.parent).map(l=>l.id)};
}
