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

/** CS04.10: measured similarity transforms on a fixed cover shot. Uses native keyframes only.
 * Existing scale/rotation animation is refused rather than silently overwritten. */
export function bakeSimilarityMaskTrack(layer:StudioLayer,rows:readonly (readonly number[])[],
 crop:readonly [number,number],focus:{x:number;y:number},mediaIn:number):StudioLayerKey[]{
 if(rows.length<2||rows.length>60||rows.some(r=>r.length!==5||!r.every(Number.isFinite)||r[3]<.65||r[3]>1.6||Math.abs(r[4])>75))
  throw Error("Invalid or lost similarity sample; mask unchanged.");
 if(layer.keys?.some(k=>k.p==="scale"||k.p==="rotation"))throw Error("Remove existing scale/rotation animation before similarity tracking.");
 if(Math.abs(rows[0][3]-1)>1e-6||Math.abs(rows[0][4])>1e-6)throw Error("Invalid initial similarity pose.");
 const baseScale=layer.scale??1,baseRotation=layer.rotation??0;
 if(baseScale<=0||rows.some(r=>baseScale*r[3]>20||Math.abs(baseRotation+r[4])>3600))throw Error("Mask transform outside native bounds.");
 // Validate all timestamps and cover positions with the existing engine.
 const position=bakeFixedMaskTrack(layer,rows.map(r=>r.slice(0,3)),crop,focus,mediaIn);
 const retained=position.filter(k=>k.p!=="x"&&k.p!=="y");
 const limit=Math.floor((MAX_LAYER_KEYS-retained.length)/4);
 if(limit<2)throw Error("Mask keyframe quota reached");
 // Fit all four properties together; normalized per-property tolerance at measured timestamps.
 const points=rows.map(r=>({t:Math.max(0,Math.min(layer.length,Math.round((r[0]-mediaIn)*1000)/1000)),
  values:[Math.min(1,Math.max(0,Math.min(0,Math.max(1-1/crop[0],.5-focus.x/crop[0]))+r[1]/crop[0])),
    Math.min(1,Math.max(0,Math.min(0,Math.max(1-1/crop[1],.5-focus.y/crop[1]))+r[2]/crop[1])),
    baseScale*r[3],baseRotation+r[4]]}));
 const tolerance=[.001,.001,.02,2];
 const keep=new Set([0,points.length-1]);const pending:[number,number][]=[[0,points.length-1]];
 while(pending.length){
  const [a,b]=pending.pop()!,start=points[a],end=points[b];
  let worst=1,index=-1;
  for(let i=a+1;i<b;i++){
   const p=points[i],f=(p.t-start.t)/(end.t-start.t);
   const err=Math.max(...p.values.map((v,j)=>Math.abs(v-(start.values[j]+(end.values[j]-start.values[j])*f))/tolerance[j]));
   if(err>worst){worst=err;index=i;}
  }
  if(index>=0){if(keep.size>=limit)throw Error("Similarity keyframe quota cannot preserve measured trajectory.");keep.add(index);pending.push([a,index],[index,b]);}
 }
 const props=["x","y","scale","rotation"] as const;
 return [...retained,...[...keep].sort((a,b)=>a-b).flatMap(i=>props.map((p,j):StudioLayerKey=>({p,t:points[i].t,v:points[i].values[j],e:"linear"})))];
}
