import sharp from "sharp";
import {inspectCreativeImage,IMAGE_INSPECTION_LIMITS} from "./creative-image-inspection.js";
export async function imageToMesh(image:Buffer,depth:Buffer|null,depthScale:number,resolution:number){
 if(!Number.isFinite(depthScale)||depthScale<0||depthScale>2||!Number.isInteger(resolution)||resolution<8||resolution>96||(!depth&&depthScale!==0))throw Error("Invalid relief settings");
 const report=await inspectCreativeImage(image);
 if(depth){const d=await inspectCreativeImage(depth);if(d.width!==report.width||d.height!==report.height||d.alphaPixels!==0)throw Error("Depth map must be opaque and match image dimensions");}
 const options={limitInputPixels:IMAGE_INSPECTION_LIMITS.pixels,failOn:"error" as const};
 const texture=await sharp(image,options).resize(1024,1024,{fit:"inside",withoutEnlargement:true}).png().toBuffer();
 if(texture.length>4_000_000)throw Error("Texture too large");
 const cols=depth?resolution:2,rows=depth?resolution:2;
 const values=depth?await sharp(depth,options).resize(cols,rows,{fit:"fill"}).greyscale().raw().toBuffer():Buffer.alloc(4);
 if(values.length!==cols*rows)throw Error("Depth map decode mismatch");
 const p:number[]=[],uv:number[]=[],indices:number[]=[],n:number[]=[],aspect=report.width/report.height,width=Math.min(1,aspect),height=Math.min(1,1/aspect);
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){const u=x/(cols-1),v=y/(rows-1);p.push((u-.5)*width,(.5-v)*height,values[y*cols+x]/255*depthScale);uv.push(u,v);n.push(0,0,0);}
 for(let y=0;y<rows-1;y++)for(let x=0;x<cols-1;x++){const a=y*cols+x,b=a+1,c=a+cols,d=c+1;indices.push(a,c,b,b,c,d);}
 for(let j=0;j<indices.length;j+=3){const [a,b,c]=indices.slice(j,j+3).map(i=>i*3),u=[0,1,2].map(k=>p[b+k]-p[a+k]),v=[0,1,2].map(k=>p[c+k]-p[a+k]),cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];for(const i of [a,b,c])for(let k=0;k<3;k++)n[i+k]+=cross[k];}
 for(let i=0;i<n.length;i+=3){const length=Math.hypot(n[i],n[i+1],n[i+2])||1;for(let k=0;k<3;k++)n[i+k]/=length;}
 const parts:Buffer[]=[],views:any[]=[],accessors:any[]=[];let offset=0;
 function add(bytes:Buffer,target?:number){const index=views.length;views.push({buffer:0,byteOffset:offset,byteLength:bytes.length,...(target?{target}:{})});const padding=Buffer.alloc((4-bytes.length%4)%4);parts.push(bytes,padding);offset+=bytes.length+padding.length;return index;}
 function accessor(values:number[],type:string,componentType:number,range=false){const bytes=Buffer.alloc(values.length*4);values.forEach((v,i)=>componentType===5125?bytes.writeUInt32LE(v,i*4):bytes.writeFloatLE(v,i*4));const width=type==="VEC3"?3:type==="VEC2"?2:1,view=add(bytes,componentType===5125?34963:34962);const min=Array(width).fill(Infinity),max=Array(width).fill(-Infinity);if(range)values.forEach((v,i)=>{min[i%width]=Math.min(min[i%width],Math.fround(v));max[i%width]=Math.max(max[i%width],Math.fround(v));});return accessors.push({bufferView:view,componentType,type,count:values.length/width,...(range?{min,max}:{})})-1;}
 const position=accessor(p,"VEC3",5126,true),normal=accessor(n,"VEC3",5126),texcoord=accessor(uv,"VEC2",5126),index=accessor(indices,"SCALAR",5125),textureView=add(texture);
 const doc={asset:{version:"2.0",generator:"SKLUBOT image surface"},scene:0,scenes:[{nodes:[0]}],nodes:[{name:"Image surface",mesh:0}],meshes:[{primitives:[{attributes:{POSITION:position,NORMAL:normal,TEXCOORD_0:texcoord},indices:index,material:0}]}],materials:[{doubleSided:true,alphaMode:"BLEND",pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1}}],textures:[{source:0}],images:[{bufferView:textureView,mimeType:"image/png"}],accessors,bufferViews:views,buffers:[{byteLength:offset}],extras:{sourceSha256:report.sha256,mode:depth?"depth-relief":"texture-plane"}};
 const json=Buffer.from(JSON.stringify(doc)),padded=Buffer.alloc(Math.ceil(json.length/4)*4,32);json.copy(padded);
 const header=Buffer.alloc(20);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(28+padded.length+offset,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);const bh=Buffer.alloc(8);bh.writeUInt32LE(offset,0);bh.writeUInt32LE(0x004e4942,4);
 return {bytes:Buffer.concat([header,padded,bh,...parts]),report:{sourceSha256:report.sha256,mode:depth?"depth-relief":"texture-plane",vertices:cols*rows,triangles:indices.length/3,depthScale,fullObjectReconstruction:false,editableGLB:true}};
}
