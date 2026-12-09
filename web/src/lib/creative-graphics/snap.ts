import {computeSnap,type GuideLine} from "./vendor/canvix/snap.ts";
export type Bounds={x:number;y:number;width:number;height:number};
const finite=(v:number)=>Number.isFinite(v)&&Math.abs(v)<=1e7;
function check(b:Bounds){if(!b||![b.x,b.y,b.width,b.height].every(finite)||b.width<=0||b.height<=0)throw Error("Invalid graphic bounds");return {...b,rotation:0};}
// Bounds are page-space axis-aligned bounding boxes, already transformed by the caller.
// No implicit interpretation of rotated objects. Disable snapping on request.
export function snapGraphic(moving:Bounds,others:readonly Bounds[],page:{width:number;height:number},enabled=true):{dx:number;dy:number;guides:GuideLine[]}{
 if(!Array.isArray(others)||others.length>2000||!page||![page.width,page.height].every(finite)||page.width<=0||page.height<=0)throw Error("Invalid graphic page");
 const m=check(moving),o=others.map(check);
 return enabled?computeSnap(m,o,page):{dx:0,dy:0,guides:[]};
}
