/** CS05: bounded, offline image measurements, not semantic AI recognition.
 * Existing Sharp decoder only. No model download, external service, or persistent index. */
import sharp from "sharp";
export const MAX_VISUAL_BYTES=12_000_000;
const LIMIT_PIXELS=24_000_000;
const round=(v:number)=>Math.round(v*1000)/1000;
const hex=(n:number)=>Math.round(n).toString(16).padStart(2,"0");
export async function inspectStudioImage(bytes:Buffer,signal?:AbortSignal){
 signal?.throwIfAborted();
 if(!bytes.length||bytes.length>MAX_VISUAL_BYTES)throw Error("Image exceeds local analysis byte limit");
 const input=sharp(bytes,{limitInputPixels:LIMIT_PIXELS,failOn:"error",animated:false});
 const meta=await input.metadata();
 if(!meta.width||!meta.height||!["jpeg","png","webp"].includes(meta.format??"")||meta.width*meta.height>LIMIT_PIXELS||(meta.pages??1)>1)throw Error("Unsupported or oversized still image");
 const {data,info}=await input.rotate().resize({width:192,height:192,fit:"inside",withoutEnlargement:true}).toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
 signal?.throwIfAborted();
 const w=info.width,h=info.height,n=w*h;
 let weight=0,light=0,square=0,dark=0,bright=0,transparent=0;
 let minX=w,minY=h,maxX=-1,maxY=-1,occupied=0;
 const histogram=Array(8).fill(0) as number[];
 const buckets=new Map<number,{weight:number;r:number;g:number;b:number}>();
 const ys=new Float32Array(n);
 for(let i=0;i<n;i++){
  const p=i*4,r=data[p],g=data[p+1],b=data[p+2],a=data[p+3]/255;
  if(a<.99)transparent++;
  if(a>=.5){const x=i%w,y=Math.floor(i/w);minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);occupied++;}
  const l=(.2126*r+.7152*g+.0722*b)/255;ys[i]=l;
  if(a<.05)continue;
  weight+=a;light+=a*l;square+=a*l*l;if(l<.08)dark+=a;if(l>.95)bright+=a;
  histogram[Math.min(7,Math.floor(l*8))]+=a;
  const key=(r>>5)*64+(g>>5)*8+(b>>5),v=buckets.get(key)??{weight:0,r:0,g:0,b:0};
  v.weight+=a;v.r+=r*a;v.g+=g*a;v.b+=b*a;buckets.set(key,v);
 }
 let edges=0,edgeWeight=0,ex=0,ey=0;
 const thirds=Array(9).fill(0) as number[];
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=y*w+x;
  if([i,i-1,i+1,i-w,i+w].some(k=>data[k*4+3]<250))continue;
  const energy=Math.abs(4*ys[i]-ys[i-1]-ys[i+1]-ys[i-w]-ys[i+w]);
  const nx=(x+.5)/w,ny=(y+.5)/h;
  edges+=energy;edgeWeight++;ex+=energy*nx;ey+=energy*ny;
  thirds[Math.floor(ny*3)*3+Math.floor(nx*3)]+=energy;
 }
 const mean=weight?light/weight:0;
 const swap=[5,6,7,8].includes(meta.orientation??1),width=swap?meta.height:meta.width,height=swap?meta.width:meta.height;
 const alphaBounds=occupied?{x:round(minX/w),y:round(minY/h),width:round((maxX-minX+1)/w),height:round((maxY-minY+1)/h)}:null;
 const framing=alphaBounds&&transparent>0?{method:"sampled-alpha-bounds/1",bounds:alphaBounds,occupied:round(occupied/n),center:{x:round((minX+maxX+1)/(2*w)),y:round((minY+maxY+1)/(2*h))},note:"Approximate visible-pixel framing at alpha >= 0.5; not semantic subject detection. Use as a suggestion, not an automatic crop."}:null;
 // Do not assign a composition center to flat or transparent-only images.
 const composition=edges>1e-6&&edgeWeight>0?{
  method:"sampled-luminance-edge-distribution/1",center:{x:round(ex/edges),y:round(ey/edges)},
  thirds:thirds.map(v=>round(v/edges)),sampleCoverage:round(edgeWeight/n),
  note:"Row-major 3x3 share of opaque luminance-edge energy; not a saliency, subject or aesthetic score."
 }:null;
 return {method:"local-pixel-measurements/1",framing,composition,format:meta.format,width,height,aspect:round(width/height),sample:{width:w,height:h},transparency:round(transparent/n),brightness:weight?round(mean):null,contrast:weight?round(Math.sqrt(Math.max(0,square/weight-mean*mean))):null,shadows:weight?round(dark/weight):null,highlights:weight?round(bright/weight):null,edgeDetail:edgeWeight?round(edges/edgeWeight):null,histogram:histogram.map(v=>weight?round(v/weight):0),palette:[...buckets.values()].sort((a,b)=>b.weight-a.weight).slice(0,5).map(v=>({color:"#"+hex(v.r/v.weight)+hex(v.g/v.weight)+hex(v.b/v.weight),share:round(v.weight/weight)})),limitations:"Sampled pixel statistics, not object recognition, identity, OCR, or a calibrated sharpness score."};
}

/** Compare aligned normalized samples. Not perceptual identity, semantic similarity, or a quality score.
 * Different aspect ratios are reported but not stretched into a misleading pixel comparison. */
export async function compareStudioImages(source:Buffer,reference:Buffer,signal?:AbortSignal){
 const first=await inspectStudioImage(source,signal);
 const second=await inspectStudioImage(reference,signal);
 const diff=(a:number|null,b:number|null)=>a===null||b===null?null:round(a-b);
 const sameAspect=Math.abs(first.width/first.height-second.width/second.height)<=.01*Math.max(first.width/first.height,second.width/second.height);
 let pixelDifference:number|null=null,alphaDifference:number|null=null;
 if(sameAspect){
  const sample=(bytes:Buffer)=>sharp(bytes,{limitInputPixels:LIMIT_PIXELS,failOn:"error",animated:false}).rotate().resize(96,96,{fit:"fill"}).toColourspace("srgb").ensureAlpha().raw().toBuffer();
  const a=await sample(source);signal?.throwIfAborted();const b=await sample(reference);signal?.throwIfAborted();
  let total=0,weight=0,alpha=0;
  for(let i=0;i<a.length;i+=4){
   const aa=a[i+3]/255,bb=b[i+3]/255,w=Math.min(aa,bb);
   total+=w*(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/(3*255);
   weight+=w;alpha+=Math.abs(aa-bb);
  }
  pixelDifference=weight?round(total/weight):null;
  alphaDifference=round(alpha/(96*96));
 }
 return {method:"local-image-comparison/1",reference:{width:second.width,height:second.height,palette:second.palette},sameAspect,pixelDifference,alphaDifference,
  delta:{brightness:diff(first.brightness,second.brightness),contrast:diff(first.contrast,second.contrast),transparency:diff(first.transparency,second.transparency),edgeDetail:diff(first.edgeDetail,second.edgeDetail)},
  limitations:"Aligned sampled pixel differences, not a semantic or identity match. Values are source minus reference; lower pixel difference means closer aligned colors. No pixel comparison for differing aspect ratios."};
}

/** CS05.9: join evidence already obtained for the same oriented still.
 * No extra inference, no aesthetic rating, no guessed object identity, no project mutation.
 * Grid-cell centers approximate relative inverse depth; boxes can include background. */
export function combineStudioComposition(
 composition:{center:{x:number;y:number};thirds:number[]}|null,
 objects:{detections:{label:string;score:number;box:number[]}[]}|undefined,
 depth:{width:number;height:number;grid:unknown}|undefined,
){
 const unit=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=1;
 const round=(v:number)=>Math.round(v*1000)/1000;
 const grid=depth?.grid;
 const validGrid=depth?.width===16&&depth.height===16&&Array.isArray(grid)&&grid.length===256&&grid.every(unit);
 const proposals=(objects?.detections??[]).slice(0,20).flatMap(d=>{
  if(typeof d.label!=="string"||!unit(d.score)||!Array.isArray(d.box)||d.box.length!==4||!d.box.every(unit))return [];
  const [x0,y0,x1,y1]=d.box;
  if(x1<=x0||y1<=y0)return [];
  const x=(x0+x1)/2,y=(y0+y1)/2;
  const samples:number[]=[];
  if(validGrid)for(let row=0;row<16;row++)for(let col=0;col<16;col++){
   const gx=(col+.5)/16,gy=(row+.5)/16;
   if(gx>=x0&&gx<=x1&&gy>=y0&&gy<=y1)samples.push(grid[row*16+col] as number);
  }
  samples.sort((a,b)=>a-b);
  const mid=Math.floor(samples.length/2);
  const median=samples.length>=4?round(samples.length%2?samples[mid]:(samples[mid-1]+samples[mid])/2):null;
  const edgeCenter=composition?.center;
  return [{label:d.label,score:d.score,center:{x:round(x),y:round(y)},area:round((x1-x0)*(y1-y0)),
   third:{column:Math.min(2,Math.floor(x*3)),row:Math.min(2,Math.floor(y*3))},
   touchesBorder:x0<=.01||y0<=.01||x1>=.99||y1>=.99,
   detailCenterDistance:edgeCenter&&unit(edgeCenter.x)&&unit(edgeCenter.y)?round(Math.hypot(x-edgeCenter.x,y-edgeCenter.y)):null,
   boxRelativeInverseDepth:median,depthSamples:samples.length}];
 });
 return {method:"local-composition-evidence/1",evidence:{pixelComposition:!!composition,objectProposals:objects!==undefined,relativeDepth:validGrid},
  proposals,limitations:"Unverified text-conditioned proposals; depth samples describe box contents, not segmented objects or meters. No aesthetic score or automatic edit."};
}
