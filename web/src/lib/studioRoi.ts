/** Source-frame region; coordinates refer to the un-cropped video, not the output canvas. */
export type StudioRoi={x:number;y:number;w:number;h:number};
export function validStudioRoi(r:StudioRoi):boolean{
 return [r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.x>=0&&r.y>=0&&r.w>=.04&&r.h>=.04&&r.w<=.65&&r.h<=.65&&r.x+r.w<=1.000001&&r.y+r.h<=1.000001;
}
export function studioRoiFromPoints(a:{x:number;y:number},b:{x:number;y:number}):StudioRoi{
 const clamp=(n:number)=>Math.max(0,Math.min(1,n));
 const x=clamp(Math.min(a.x,b.x)),y=clamp(Math.min(a.y,b.y));
 return {x,y,w:clamp(Math.max(a.x,b.x))-x,h:clamp(Math.max(a.y,b.y))-y};
}
