export function validateTimeline(raw){
 if(!Array.isArray(raw)||raw.length<2||raw.length>120)throw Error('Invalid timeline');
 let last=-1;return raw.map(k=>{if(!k||!Number.isFinite(k.time)||k.time<=last||k.time<0||k.time>120||!Array.isArray(k.position)||!Array.isArray(k.target)||k.position.length!==3||k.target.length!==3||![...k.position,...k.target].every(v=>Number.isFinite(v)&&Math.abs(v)<=1000)||!Number.isFinite(k.fov)||k.fov<20||k.fov>100)throw Error('Invalid keyframe');last=k.time;return {time:k.time,position:[...k.position],target:[...k.target],fov:k.fov};});
}
export function sampleTimeline(keys,t){
 if(!Number.isFinite(t))throw Error('Invalid time');keys=validateTimeline(keys);
 if(t<=keys[0].time)return keys[0];if(t>=keys.at(-1).time)return keys.at(-1);
 const b=keys.findIndex(k=>k.time>=t),a=keys[b-1],z=keys[b],u=(t-a.time)/(z.time-a.time),v=u*u*(3-2*u),lerp=(x,y)=>x.map((n,i)=>n+(y[i]-n)*v);
 return {time:t,position:lerp(a.position,z.position),target:lerp(a.target,z.target),fov:a.fov+(z.fov-a.fov)*v};
}
