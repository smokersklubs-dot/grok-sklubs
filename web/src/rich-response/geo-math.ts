import {position,type Position,type GeoBlock,type GeoPoint} from "./geo-contract.ts";
const rad=(v:number)=>v*Math.PI/180;
export function distanceKm(a:Position,b:Position){position(a);position(b);const dlat=rad(b[1]-a[1]),dlon=rad(b[0]-a[0]);const h=Math.sin(dlat/2)**2+Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(dlon/2)**2;return 6371.0088*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));}
export function routeLengthKm(points:Position[]){if(!Array.isArray(points)||points.length<2||points.length>2000)throw new Error("Invalid route");return points.slice(1).reduce((s,p,i)=>s+distanceKm(points[i],p),0);}
export function createProjection(g:GeoBlock,w=720,h=420){
 const coords=[...g.points.map(p=>p.position),...g.routes.flatMap(r=>r.coordinates),...g.zones.flatMap(z=>z.polygons.flatMap(p=>p.flat()))];
 if(!coords.length||!Number.isFinite(w)||!Number.isFinite(h)||w<=60||h<=60)throw new Error("Invalid projection");
 const minX=Math.min(...coords.map(p=>p[0])),maxX=Math.max(...coords.map(p=>p[0])),minY=Math.min(...coords.map(p=>p[1])),maxY=Math.max(...coords.map(p=>p[1]));
 const centerX=(minX+maxX)/2,centerY=(minY+maxY)/2,cos=Math.max(.01,Math.cos(rad(centerY)));
 const scale=Math.min((w-48)/Math.max(.001,(maxX-minX)*cos),(h-48)/Math.max(.001,maxY-minY));
 return (p:Position):Position=>[w/2+(p[0]-centerX)*cos*scale,h/2-(p[1]-centerY)*scale];
}
export function clusterPoints(points:GeoPoint[],project:(p:Position)=>Position,size=42){
 if(!Number.isFinite(size)||size<=0||points.length>500)throw new Error("Invalid cluster parameters");
 const cells=new Map<string,{x:number;y:number;points:GeoPoint[]}>();
 for(const p of points){const [x,y]=project(p.position),key=Math.floor(x/size)+":"+Math.floor(y/size),c=cells.get(key)??{x:0,y:0,points:[]};c.x+=x;c.y+=y;c.points.push(p);cells.set(key,c);}
 return [...cells.values()].map(c=>({...c,x:c.x/c.points.length,y:c.y/c.points.length}));
}
function ringContains(p:Position,ring:Position[]){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [x,y]=ring[i],[u,v]=ring[j];if((y>p[1])!==(v>p[1])&&p[0]<(u-x)*(p[1]-y)/(v-y)+x)inside=!inside;}return inside;}
export function zoneContains(p:Position,polygons:Position[][][]){return polygons.some(rings=>ringContains(p,rings[0])&&!rings.slice(1).some(r=>ringContains(p,r)));}
export function compareZones(g:GeoBlock){return g.zones.map(z=>{const points=g.points.filter(p=>zoneContains(p.position,z.polygons)),values=points.flatMap(p=>p.value===null?[]:[p.value]);return {id:z.id,label:z.label,value:z.value,count:points.length,sum:values.length?values.reduce((a,b)=>a+b,0):null};});}
