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
 const histogram=Array(8).fill(0) as number[];
 const buckets=new Map<number,{weight:number;r:number;g:number;b:number}>();
 const ys=new Float32Array(n);
 for(let i=0;i<n;i++){
  const p=i*4,r=data[p],g=data[p+1],b=data[p+2],a=data[p+3]/255;
  if(a<.99)transparent++;
  const l=(.2126*r+.7152*g+.0722*b)/255;ys[i]=l;
  if(a<.05)continue;
  weight+=a;light+=a*l;square+=a*l*l;if(l<.08)dark+=a;if(l>.95)bright+=a;
  histogram[Math.min(7,Math.floor(l*8))]+=a;
  const key=(r>>5)*64+(g>>5)*8+(b>>5),v=buckets.get(key)??{weight:0,r:0,g:0,b:0};
  v.weight+=a;v.r+=r*a;v.g+=g*a;v.b+=b*a;buckets.set(key,v);
 }
 let edges=0,edgeWeight=0;
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=y*w+x;
  if([i,i-1,i+1,i-w,i+w].some(k=>data[k*4+3]<250))continue;
  edges+=Math.abs(4*ys[i]-ys[i-1]-ys[i+1]-ys[i-w]-ys[i+w]);edgeWeight++;
 }
 const mean=weight?light/weight:0;
 const swap=[5,6,7,8].includes(meta.orientation??1),width=swap?meta.height:meta.width,height=swap?meta.width:meta.height;
 return {method:"local-pixel-measurements/1",format:meta.format,width,height,aspect:round(width/height),sample:{width:w,height:h},transparency:round(transparent/n),brightness:weight?round(mean):null,contrast:weight?round(Math.sqrt(Math.max(0,square/weight-mean*mean))):null,shadows:weight?round(dark/weight):null,highlights:weight?round(bright/weight):null,edgeDetail:edgeWeight?round(edges/edgeWeight):null,histogram:histogram.map(v=>weight?round(v/weight):0),palette:[...buckets.values()].sort((a,b)=>b.weight-a.weight).slice(0,5).map(v=>({color:"#"+hex(v.r/v.weight)+hex(v.g/v.weight)+hex(v.b/v.weight),share:round(v.weight/weight)})),limitations:"Sampled pixel statistics, not object recognition, identity, OCR, or a calibrated sharpness score."};
}
