/** CS04.5: explicit motion/mask tracks in layer-local seconds and normalized frame coordinates. */
import {MAX_LAYER_KEYS,type StudioLayer,type StudioLayerKey} from "./studiolayers.js";
export function replaceLayerTrack(layer:StudioLayer,points:unknown):StudioLayerKey[]{
 if(!Array.isArray(points)||points.length<2||points.length>48)throw Error("Choose 2–48 measured positions");
 const existing=(layer.keys??[]).filter(k=>k.p!=="x"&&k.p!=="y");
 if(existing.length+points.length*2>MAX_LAYER_KEYS)throw Error("Keyframe quota reached");
 let last=-1;
 const result:StudioLayerKey[]=[...structuredClone(existing)];
 for(const point of points){
  if(!point||typeof point!=="object"||Object.keys(point).sort().join(",")!=="t,x,y"||![point.t,point.x,point.y].every(v=>typeof v==="number"&&Number.isFinite(v))||point.t<=last||point.t<0||point.t>layer.length||point.x<0||point.x>1||point.y<0||point.y>1)throw Error("Invalid or unordered layer-local tracking point");
  last=point.t;
  result.push({p:"x",t:point.t,v:point.x,e:"linear"},{p:"y",t:point.t,v:point.y,e:"linear"});
 }
 return result;
}
