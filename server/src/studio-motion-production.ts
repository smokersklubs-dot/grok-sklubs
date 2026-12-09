/** CS03.5: keep a single native timeline; use an optional transparent frame provider
 * only when its isolated rendering is equivalent to native source-over drawing. */
import {validateMotionPack} from "./studio-motion-pack.js";
import type {StudioLayer} from "./studiolayers.js";
import {validWords,type StudioWord} from "./studiowords.js";
export function motionRenderPlan(story:{layers?:StudioLayer[];scenes:{seconds:number}[];clips?:unknown[]},duration:number,width:number,height:number,fps:number,enabled:boolean){
 if(!enabled||!story.layers?.length||story.scenes.length!==1||story.clips?.length)return null;
 if(![width,height,fps].every(Number.isInteger)||width<16||height<16||width>3840||height>3840||fps<1||fps>60)return null;
 const frames=Math.ceil(duration*fps);
 if(!Number.isFinite(duration)||duration<=0||frames>1800||frames*width*height>400_000_000)return null;
 // Global adjustments, masks, compositing modes, fonts and effects must stay in the native renderer.
 if(story.layers.some(l=>l.kind!=="shape"||l.parent||l.mask||l.maskInvert||l.effects?.length||l.pulse||l.blend&&l.blend!=="normal"||l.off||[l.fill,l.stroke,...(l.keys??[]).map(k=>k.v)].some(x=>typeof x==="string"&&x.startsWith("@"))))return null;
 try{return validateMotionPack({format:"sklubot-motion-pack/1",duration,layers:story.layers});}catch{return null;}
}
/** Resolve exact existing transcript word times, then use the existing preset compiler.
 * Never invent a transcript or mutate the saved source words. */
export function resolveMotionVoiceStarts(input:unknown,words:StudioWord[]|undefined,duration:number){
 if(!Array.isArray(input))throw new TypeError("Invalid compositions");
 return input.map(item=>{
  if(!item||typeof item!=="object"||item.wordIndex===undefined)return item;
  if(item.start!==undefined||!Number.isInteger(item.wordIndex)||item.wordIndex<0||!words||!validWords(words,duration)||item.wordIndex>=words.length)throw new TypeError("Choose an existing transcript word or an explicit start, not both");
  const {wordIndex,...rest}=item;
  return {...rest,start:words[wordIndex].start};
 });
}
