// Explicitly registered by a trusted, authenticated parent only. Not mounted in production yet.
import type { Context,Hono } from "hono";
import { ImmersiveLibrary,VisualLibraryError } from "./immersive-library.js";
import { IMAGE_LIMITS } from "./immersive-assets.js";
import type { UserRecord } from "./store.js";

type E={Variables:{user:UserRecord}};
async function boundedBody(c:Context<E>,limit:number):Promise<Buffer>{
  const raw=c.req.header("content-length");
  if(raw!==undefined&&(!/^\d+$/.test(raw)||Number(raw)>limit))throw new VisualLibraryError(413,"Request too large");
  const reader=c.req.raw.body?.getReader();
  if(!reader)throw new VisualLibraryError(400,"Missing request body");
  const chunks:Uint8Array[]=[];let total=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw new VisualLibraryError(413,"Request too large");}chunks.push(value);}
  } finally {reader.releaseLock();}
  return Buffer.concat(chunks,total);
}
export function registerImmersiveLibraryRoutes(api:Hono<E>,library:ImmersiveLibrary) {
  // Bound simultaneous uploads before reading request bodies, not only native jobs.
  const reading=new Set<string>();
  const ingest=async(owner:string,fn:()=>Promise<Response>):Promise<Response>=>{
    if(reading.has(owner)||reading.size>=2)throw new VisualLibraryError(429,"Image ingress busy");
    reading.add(owner);
    try{return await fn();}finally{reading.delete(owner);}
  };
  const withOwner=(fn:(c:Context<E>,owner:string)=>Promise<Response>|Response)=>async(c:Context<E>)=>{
    c.header("Cache-Control","private, no-store");
    c.header("X-Content-Type-Options","nosniff");
    const owner=c.get("user")?.id;
    if(!owner)return c.json({error:"Authentication required"},401);
    try{return await fn(c,owner);}
    catch(e){if(e instanceof VisualLibraryError)return c.json({error:e.message},e.status);return c.json({error:"Invalid image or options"},400);}
  };
  api.get("/immersive/assets",withOwner((c,u)=>c.json({assets:library.list(u)})));
  api.post("/immersive/assets",withOwner((c,u)=>ingest(u,async()=>{
    if(c.req.header("content-type")!=="application/octet-stream")return c.json({error:"Binary body required"},400);
    const format=c.req.query("format")??"webp";
    if(format!=="png"&&format!=="webp"&&format!=="avif")return c.json({error:"Invalid format"},400);
    const width=Number(c.req.query("width")??4096),height=Number(c.req.query("height")??4096);
    const data=await boundedBody(c,IMAGE_LIMITS.bytes);
    return c.json({asset:await library.upload(u,data,{format,width,height})},201);
  })));
  api.get("/immersive/assets/:id",withOwner((c,u)=>{
    const {meta,data}=library.read(u,c.req.param("id")!);
    c.header("Content-Type","image/"+meta.format);
    return c.body(new Uint8Array(data));
  }));
  api.post("/immersive/assets/:id/mask",withOwner((c,u)=>ingest(u,async()=>{
    if(c.req.header("content-type")!=="application/octet-stream")return c.json({error:"Binary mask required"},400);
    const {meta}=library.read(u,c.req.param("id")!);
    const size=meta.width*meta.height;
    if(size>IMAGE_LIMITS.maskPixels)return c.json({error:"Mask too large"},413);
    const mask=await boundedBody(c,size);
    if(mask.length!==size)return c.json({error:"Mask dimensions mismatch"},400);
    return c.json({asset:await library.mask(u,meta.id,mask,meta.width,meta.height)},201);
  })));
  api.delete("/immersive/assets/:id",withOwner((c,u)=>{library.remove(u,c.req.param("id")!);return c.json({ok:true});}));
  api.delete("/immersive/assets",withOwner((c,u)=>{if(reading.has(u))return c.json({error:"Image ingress busy"},429);library.clear(u);return c.json({ok:true});}));
}
