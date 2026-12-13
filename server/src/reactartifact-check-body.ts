import {ReactArtifactError} from "./reactartifact-compiler.js";
// 500k source bytes can expand to ~3 MB when JSON escapes control characters.
export const DRAFT_CHECK_BODY_BYTES=3_200_000;
export async function readDraftCheckBody(request:Request):Promise<unknown>{
 const length=request.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>DRAFT_CHECK_BODY_BYTES))throw new ReactArtifactError("Draft request exceeds its size limit.",413);
 const reader=request.body?.getReader();if(!reader)throw new ReactArtifactError("Provide valid JSON.");
 const decoder=new TextDecoder("utf-8",{fatal:true}),chunks:string[]=[];let bytes=0;
 try{
  while(true){
   if(request.signal.aborted)throw new ReactArtifactError("Draft check cancelled.",422);
   const item=await reader.read();if(item.done)break;
   bytes+=item.value.byteLength;if(bytes>DRAFT_CHECK_BODY_BYTES||chunks.length>=16384)throw new ReactArtifactError("Draft request exceeds its size limit.",413);
   chunks.push(decoder.decode(item.value,{stream:true}));
  }
  chunks.push(decoder.decode());
  return JSON.parse(chunks.join(""));
 }catch(error){
  void reader.cancel().catch(()=>{});
  if(error instanceof ReactArtifactError)throw error;
  throw new ReactArtifactError("Provide valid JSON.");
 }finally{reader.releaseLock();}
}
