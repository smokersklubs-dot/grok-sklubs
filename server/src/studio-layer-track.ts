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

type TrackPoint={t:number;x:number;y:number};
const MASK_TRACK_ERROR=.001; // per-axis share of output frame, at measured timestamps
/** Time-aware linear simplification; preserve endpoints and reject rather than loosen tolerance. */
function fitMaskTrack(points:TrackPoint[],limit:number):TrackPoint[]{
 if(limit<2)throw Error("Mask keyframe quota reached");
 if(points.length<=limit)return points;
 const keep=new Set<number>([0,points.length-1]);
 const pending:[number,number][]=[[0,points.length-1]];
 while(pending.length){
  const [a,b]=pending.pop()!;
  const start=points[a],end=points[b];
  let worst=MASK_TRACK_ERROR,index=-1;
  for(let i=a+1;i<b;i++){
   const p=points[i],f=(p.t-start.t)/(end.t-start.t);
   const error=Math.max(Math.abs(p.x-(start.x+(end.x-start.x)*f)),Math.abs(p.y-(start.y+(end.y-start.y)*f)));
   if(error>worst){worst=error;index=i;}
  }
  if(index!==-1){
   if(keep.size>=limit)throw Error("Mask keyframe quota cannot preserve measured trajectory; shorten the shot.");
   keep.add(index);pending.push([a,index],[index,b]);
  }
 }
 return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
}

/** CS04.9: bake a measured ROI trajectory into an existing root mask on a fixed full-bleed shot.
 * The normalized cover mapping matches drawCover at zoom=1 and zero pan. Decoder crop is approximate.
 * Do not fabricate positions through occlusions, off-screen targets or insufficient temporal coverage.
 */
export function bakeFixedMaskTrack(layer:StudioLayer, seen:readonly (readonly number[])[],
 crop:readonly [number,number],focus:{x:number;y:number},mediaIn:number):StudioLayerKey[]{
 const unit=(v:number)=>Number.isFinite(v)&&v>=0&&v<=1;
 if(layer.kind!=="shape"||layer.parent||layer.off||layer.pulse||layer.ax!==undefined&&layer.ax!==.5||layer.ay!==undefined&&layer.ay!==.5)
  throw Error("Choose an active root shape mask with a centered anchor and no audio pulse.");
 if(!Number.isFinite(mediaIn)||mediaIn<0||!Number.isFinite(layer.length)||layer.length<.5||
    !crop.every(v=>unit(v)&&v>=.01)||!unit(focus.x)||!unit(focus.y)||seen.length<2||seen.length>1200)
  throw Error("Invalid mask tracking interval or crop.");
 const origin=(f:number,c:number)=>Math.min(0,Math.max(1-1/c,.5-f/c));
 const [cx,cy]=crop,ox=origin(focus.x,cx),oy=origin(focus.y,cy);
 let previous=-Infinity;
 const points:{t:number;x:number;y:number}[]=[];
 for(const row of seen){
  if(row.length!==3||!row.every(Number.isFinite)||row[0]<=previous)throw Error("Invalid tracking samples.");
  previous=row[0];
  const t=row[0]-mediaIn;
  if(t<-.001||t>layer.length+.001)throw Error("Tracking sample outside the shot.");
  if(!unit(row[1])||!unit(row[2]))throw Error("Object lost or ambiguous; mask unchanged.");
  const x=ox+row[1]/cx,y=oy+row[2]/cy;
  if(x< -1e-8||x>1+1e-8||y< -1e-8||y>1+1e-8)throw Error("Object center outside the crop; mask unchanged.");
  const local=Math.max(0,Math.min(layer.length,Math.round(t*1000)/1000));
  if(points.length&&local<=points[points.length-1].t)throw Error("Duplicate tracking time; mask unchanged.");
  if(points.length&&local-points[points.length-1].t>.25)throw Error("Tracking gap; mask unchanged.");
  points.push({t:local,x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y))});
 }
 if(points[0].t>.001||layer.length-points[points.length-1].t>.25)throw Error("Incomplete shot analysis; mask unchanged.");
 // Preserve all observations when possible; otherwise fit within the native quota at a fixed error bound.
 const retained=(layer.keys??[]).filter(k=>k.p!=="x"&&k.p!=="y").length;
 const limit=Math.min(48,Math.floor((MAX_LAYER_KEYS-retained)/2));
 return replaceLayerTrack(layer,fitMaskTrack(points,limit));
}
