export type CameraKey={frame:number;position:number[];target:number[]};
export type CameraShot={id:string;label:string;start:number;end:number;lens:number;camera:CameraKey[]};
export type CameraSample={frame:number;shot:number;position:number[];target:number[];lens:number};
// Host supplies shots from the validated production contract. End is exclusive except final endpoint.
export function sampleCameraTimeline(shots:readonly CameraShot[],frame:number):CameraSample{
 if(!shots.length||!Number.isFinite(frame))throw Error("Invalid camera timeline");
 const last=shots[shots.length-1].end,t=Math.max(0,Math.min(last,frame));
 const index=shots.findIndex((s,i)=>t<s.end||i===shots.length-1);
 const s=shots[index],keys=s.camera;
 if(keys.length<2)throw Error("Missing camera keys");
 const hi=keys.findIndex(k=>k.frame>=t);
 const b=keys[hi<0?keys.length-1:hi],a=keys[Math.max(0,(hi<0?keys.length-1:hi)-1)];
 const f=b.frame===a.frame?0:Math.max(0,Math.min(1,(t-a.frame)/(b.frame-a.frame)));
 const lerp=(x:number[],y:number[])=>x.map((v,i)=>v+(y[i]-v)*f);
 return {frame:t,shot:index,position:lerp(a.position,b.position),target:lerp(a.target,b.target),lens:s.lens};
}
export function cameraFrameTable(shots:readonly CameraShot[]){
 const end=shots.at(-1)?.end;
 if(end===undefined||!Number.isSafeInteger(end)||end<1||end>1800)throw Error("Frame limit");
 return Array.from({length:end+1},(_,frame)=>sampleCameraTimeline(shots,frame));
}
