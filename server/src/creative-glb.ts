import {parseScene3D,scene3dDigest,type Vec3} from "./creative-scene3d.js";
type Geometry={p:number[];n:number[];i:number[]};
export function primitiveGeometry(shape:"box"|"sphere"|"cylinder"):Geometry{
 const p:number[]=[],n:number[]=[],i:number[]=[];
 const vertex=(v:Vec3,normal:Vec3)=>{p.push(...v);n.push(...normal);return p.length/3-1;};
 const tri=(a:number,b:number,c:number)=>{const u=[p[b*3]-p[a*3],p[b*3+1]-p[a*3+1],p[b*3+2]-p[a*3+2]],v=[p[c*3]-p[a*3],p[c*3+1]-p[a*3+1],p[c*3+2]-p[a*3+2]],cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];if(Math.hypot(...cross)<1e-10)return;const dot=cross.reduce((sum,x,j)=>sum+x*(n[a*3+j]+n[b*3+j]+n[c*3+j]),0);if(dot<0)i.push(a,c,b);else i.push(a,b,c);};
 if(shape==="box"){
  for(const axis of [0,1,2])for(const sign of [-1,1]){
   const normal:Vec3=[0,0,0];normal[axis]=sign;const ids:number[]=[];
   for(const [u,v] of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]){const point:Vec3=[0,0,0];point[axis]=sign*.5;point[(axis+1)%3]=u;point[(axis+2)%3]=v;ids.push(vertex(point,normal));}
   tri(ids[0],ids[1],ids[2]);tri(ids[0],ids[2],ids[3]);
  }
 }else if(shape==="sphere"){
  const rows=16,cols=24;
  for(let r=0;r<=rows;r++){const t=Math.PI*r/rows;for(let c=0;c<=cols;c++){const a=2*Math.PI*c/cols;const normal:Vec3=[Math.sin(t)*Math.cos(a),Math.cos(t),Math.sin(t)*Math.sin(a)];vertex(normal.map(x=>x*.5) as Vec3,normal);}}
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){const a=r*(cols+1)+c,b=a+cols+1;tri(a,b,a+1);tri(a+1,b,b+1);}
 }else if(shape==="cylinder"){
  const cols=32;
  for(let c=0;c<=cols;c++){const a=2*Math.PI*c/cols,x=Math.cos(a),z=Math.sin(a);vertex([x*.5,-.5,z*.5],[x,0,z]);vertex([x*.5,.5,z*.5],[x,0,z]);}
  for(let c=0;c<cols;c++){const a=c*2;tri(a,a+1,a+2);tri(a+1,a+3,a+2);}
  for(const sign of [-1,1]){const center=vertex([0,sign*.5,0],[0,sign,0]);const ring:number[]=[];for(let c=0;c<cols;c++){const a=2*Math.PI*c/cols;ring.push(vertex([Math.cos(a)*.5,sign*.5,Math.sin(a)*.5],[0,sign,0]));}for(let c=0;c<cols;c++)tri(center,ring[c],ring[(c+1)%cols]);}
 }else throw Error("Unsupported mesh");
 return {p,n,i};
}
function quaternion(v:Vec3){
 const [x,y,z]=v.map(a=>a*Math.PI/360),a=Math.sin(x),b=Math.cos(x),c=Math.sin(y),d=Math.cos(y),e=Math.sin(z),f=Math.cos(z);
 return [a*d*f-b*c*e,b*c*f+a*d*e,b*d*e-a*c*f,b*d*f+a*c*e];
}
const linear=(h:string)=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
export function exportSceneGLB(raw:unknown){
 const s=parseScene3D(raw),chunks:Buffer[]=[],views:Record<string,unknown>[]=[],accessors:Record<string,unknown>[]=[];let size=0;
 function accessor(values:number[],type:"VEC3"|"SCALAR",componentType:5126|5125,target?:34962|34963,range=false){
  const count=values.length/(type==="VEC3"?3:1),buf=Buffer.alloc(values.length*4);
  values.forEach((v,i)=>componentType===5126?buf.writeFloatLE(v,i*4):buf.writeUInt32LE(v,i*4));
  const view=views.push({buffer:0,byteOffset:size,byteLength:buf.length,...(target?{target}:{})})-1;chunks.push(buf);size+=buf.length;
  const n=type==="VEC3"?3:1,min=Array(n).fill(Infinity),max=Array(n).fill(-Infinity);
  if(range)values.forEach((v,i)=>{const k=i%n,val=componentType===5126?Math.fround(v):v;min[k]=Math.min(min[k],val);max[k]=Math.max(max[k],val);});
  return accessors.push({bufferView:view,componentType,count,type,...(range?{min,max}:{})})-1;
 }
 const meshes:unknown[]=[],nodes:unknown[]=[],cached=new Map<string,{position:number;normal:number;indices:number;triangles:number}>();let triangles=0;
 for(const o of s.objects){
  let g=cached.get(o.shape);if(!g){const a=primitiveGeometry(o.shape);g={position:accessor(a.p,"VEC3",5126,34962,true),normal:accessor(a.n,"VEC3",5126,34962),indices:accessor(a.i,"SCALAR",5125,34963),triangles:a.i.length/3};cached.set(o.shape,g);}
  triangles+=g.triangles;
  const mesh=meshes.push({name:o.name,primitives:[{attributes:{POSITION:g.position,NORMAL:g.normal},indices:g.indices,material:s.materials.findIndex(m=>m.id===o.material),mode:4}]})-1;
  nodes.push({name:o.name,mesh,translation:o.position,rotation:quaternion(o.rotation),scale:o.scale,extras:{sceneObjectId:o.id,locked:o.locked}});
 }
 const animations=s.animation?[{name:s.animation.name,samplers:s.animation.tracks.map(t=>({input:accessor(t.keys.map(k=>k.time),"SCALAR",5126,undefined,true),output:accessor(t.keys.flatMap(k=>k.position),"VEC3",5126),interpolation:"LINEAR"})),channels:s.animation.tracks.map((t,i)=>({sampler:i,target:{node:s.objects.findIndex(o=>o.id===t.object),path:"translation"}}))}]:[];
 const json={asset:{version:"2.0",generator:"SKLUBOT procedural scene"},scene:0,scenes:[{name:s.title,nodes:s.objects.map((_,i)=>i)}],nodes,meshes,materials:s.materials.map(m=>({name:m.id,pbrMetallicRoughness:{baseColorFactor:[...linear(m.color),1],metallicFactor:m.metallic,roughnessFactor:m.roughness}})),accessors,bufferViews:views,buffers:[{byteLength:size}],...(animations.length?{animations}:{}),extras:{sceneDigest:scene3dDigest(s)}};
 const rawJson=Buffer.from(JSON.stringify(json)),jsonLen=Math.ceil(rawJson.length/4)*4,jsonChunk=Buffer.alloc(jsonLen,0x20);rawJson.copy(jsonChunk);
 const bin=Buffer.concat(chunks,size),header=Buffer.alloc(20);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(20+jsonLen+8+bin.length,8);header.writeUInt32LE(jsonLen,12);header.writeUInt32LE(0x4e4f534a,16);const binHead=Buffer.alloc(8);binHead.writeUInt32LE(bin.length,0);binHead.writeUInt32LE(0x004e4942,4);
 return {bytes:Buffer.concat([header,jsonChunk,binHead,bin]),scene:s,report:{format:"glb",objects:s.objects.length,triangles,materials:s.materials.length,animatedTracks:s.animation?.tracks.length??0,sceneDigest:scene3dDigest(s),blenderVerified:false,artisticQualityVerified:false}};
}
