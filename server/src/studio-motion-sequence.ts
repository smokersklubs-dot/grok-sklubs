/** CS03.1: compile a bounded declarative sequence into the existing editable motion layers. */
import { buildPreset, presetById, gridPlaces, type GridPlace } from "./studiomotionpresets.js";
import { validLayers, MAX_LAYERS, type StudioLayer } from "./studiolayers.js";
import { validEffects } from "./studioeffects.js";
import { safeAreaOf, type StudioPlatform } from "./studioplatforms.js";

const finite=(v:unknown,lo:number,hi:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=lo&&v<=hi;
export function compileMotionSequence(input:unknown,duration:number,existing:StudioLayer[],makeId:()=>string,platform?:StudioPlatform){
 if(!finite(duration,.5,300)||!Array.isArray(input)||!input.length||input.length>20)throw new TypeError("Choose 1–20 compositions in a film up to 300 seconds");
 if(!Array.isArray(existing)||!validLayers(existing.length?existing:undefined,duration,validEffects))throw new TypeError("Invalid original layers");
 const layers=structuredClone(existing),groups:{id:string;preset:string;start:number;end:number}[]=[];
 const used=new Set(layers.map(l=>l.id));
 for(const item of input){
  if(!item||typeof item!=="object"||typeof item.preset!=="string"||!finite(item.start,0,duration))throw new TypeError("Invalid composition");
  const preset=presetById(item.preset);
  if(!preset)throw new TypeError("Unknown motion preset");
  if(item.place!==undefined&&!gridPlaces.includes(item.place as GridPlace))throw new TypeError("Invalid placement");
  if(item.backdrop!==undefined&&typeof item.backdrop!=="boolean")throw new TypeError("Invalid backdrop");
  if(item.seed!==undefined&&(!Number.isInteger(item.seed)||!finite(item.seed,0,99999)))throw new TypeError("Invalid seed");
  if(item.values!==undefined&&(!item.values||typeof item.values!=="object"||Array.isArray(item.values)||Object.keys(item.values).length>16||Object.keys(item.values).some(key=>!Object.hasOwn(preset.inputs,key))))throw new TypeError("Invalid composition values");
  const length=item.length??preset.length,min=preset.enter+preset.exit+.2;
  if(!finite(length,min-.000001,60)||item.start+length>duration+.000001)throw new TypeError("Composition does not fit the film; allow its entrance and exit");
  const gid=makeId();if(typeof gid!=="string"||!/^[-\w]{1,40}$/.test(gid))throw new TypeError("Invalid group identifier");
  const built=buildPreset({id:preset.id,start:item.start,length,place:item.place,values:item.values,backdrop:item.backdrop,seed:item.seed},gid,safeAreaOf(platform));
  if("error" in built)throw new TypeError(built.error);
  for(const l of built.layers){if(used.has(l.id))throw new TypeError("Duplicate motion layer identifier");used.add(l.id);}
  if(layers.length+built.layers.length>MAX_LAYERS)throw new TypeError("Motion layer quota reached");
  layers.push(...built.layers);
  groups.push({id:gid,preset:preset.id,start:built.layers[0].start,end:built.layers[0].start+built.layers[0].length});
 }
 if(!validLayers(layers,duration,validEffects))throw new TypeError("Composition did not pass the native project validator");
 return {layers,groups};
}
