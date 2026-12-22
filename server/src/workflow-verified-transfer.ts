import { createHash } from "node:crypto";
import { libraryFileName } from "./filenames.js";

type Entry={name:string;size:number;dir:boolean};
export type TransferIO={
 list:(botId:string,path:string)=>Entry[];
 read:(botId:string,path:string)=>Buffer;
 write:(botId:string,folder:string,name:string,data:Buffer)=>{path:string};
};
export type TransferBudget={files:number;bytes:number;entries:number};
export type TransferReceipt={files:number;bytes:number;manifestHash:string};
export const newTransferBudget=():TransferBudget=>({files:0,bytes:0,entries:0});
const hash=(data:Buffer|string)=>createHash("sha256").update(data).digest("hex");
/** Only a name the library writes back as it is (computer.ts storeBytes): the copy must stand at the path announced. */
function segment(name:string){return !!name&&libraryFileName(name)===name&&!name.startsWith(".");}

/** Verified transfer of the regular, visible files enumerated by the existing library.
 * Caller owns authorization and supplies a fresh isolated destination for this batch.
 * A thrown error is never a successful receipt; the caller must not dispatch the consumer.
 */
export function verifiedInputCopy(io:TransferIO,sourceBot:string,sourceDir:string,targetBot:string,targetDir:string,budget:TransferBudget):TransferReceipt{
 const manifest:{path:string;bytes:number;sha256:string}[]=[];
 const walk=(relative:string,depth:number)=>{
  const entries=io.list(sourceBot,relative?sourceDir+"/"+relative:sourceDir);
  for(const entry of entries){
   if(++budget.entries>300||!segment(entry.name))throw Error("Transfer path or directory limit exceeded");
   const rel=relative?relative+"/"+entry.name:entry.name;
   if(entry.dir){if(depth>=2)throw Error("Transfer depth exceeded");walk(rel,depth+1);continue;}
   if(!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>5_000_000||budget.files>=60||budget.bytes+entry.size>20_000_000)throw Error("Transfer file limit exceeded");
   const data=io.read(sourceBot,sourceDir+"/"+rel);
   if(data.length!==entry.size)throw Error("Transfer source changed");
   const checksum=hash(data);
   const written=io.write(targetBot,relative?targetDir+"/"+relative:targetDir,entry.name,data);
   if(written.path!==targetDir+"/"+rel)throw Error("Transfer destination path changed");
   const received=io.read(targetBot,written.path);
   if(received.length!==data.length||hash(received)!==checksum)throw Error("Transfer verification failed");
   budget.files++;budget.bytes+=data.length;
   manifest.push({path:rel,bytes:data.length,sha256:checksum});
  }
 };
 walk("",0);
 if(!manifest.length)throw Error("Required upstream output missing");
 manifest.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return {files:manifest.length,bytes:manifest.reduce((sum,e)=>sum+e.bytes,0),manifestHash:hash(JSON.stringify(manifest))};
}
