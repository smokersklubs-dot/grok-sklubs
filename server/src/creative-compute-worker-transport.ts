import {createServer,createConnection,type Socket} from "node:net";
import {lstatSync,realpathSync,chmodSync,unlinkSync} from "node:fs";
import {dirname} from "node:path";
import type {CreativeWorkerRegistry} from "./creative-compute-worker-registry.js";

const MAX=2048, DEADLINE=2500, MAX_CONNECTIONS=16;
const ident=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const secret=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const fail=()=>Error("worker-transport-refused");
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const fields=(x:Record<string,unknown>,keys:string)=>Object.keys(x).sort().join(",")===keys;
function pathCheck(path:string){
 if(!/^\/[A-Za-z0-9_/-]+\.sock$/.test(path)||path.length>100)throw fail();
 const parent=dirname(path),st=lstatSync(parent);
 if(!st.isDirectory()||realpathSync(parent)!==parent||st.uid!==process.getuid?.()||(st.mode&0o077)!==0)throw fail();
}
function dispatch(registry:CreativeWorkerRegistry,raw:unknown){
 if(!record(raw)||!ident(raw.id)||!secret(raw.key))throw fail();
 if(raw.op==="connect"&&fields(raw,"id,key,op"))
  return {ok:true,session:registry.connect(raw.id,raw.key)};
 if(raw.op==="heartbeat"&&fields(raw,"id,key,op,ready,seq,session")&&secret(raw.session)&&
    typeof raw.seq==="number"&&Number.isSafeInteger(raw.seq)&&typeof raw.ready==="boolean"){
  registry.heartbeat(raw.id,raw.key,raw.session,raw.seq,raw.ready);
  return {ok:true};
 }
 throw fail();
}
/** Host-only private Unix endpoint. Can be reached via an explicitly provisioned
 * SSH stream-local tunnel. No TCP listener, enrollment, job data, shell, or
 * execution API. Operator controls socket directory and credential delivery.
 * This module does not configure or launch SSH or any worker process. */
export async function startCreativeWorkerTransport(registry:CreativeWorkerRegistry,path:string){
 pathCheck(path);
 // Refuse existing paths, including stale sockets; never delete one on startup.
 try{lstatSync(path);throw fail();}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
 const sockets=new Set<Socket>();
 const server=createServer({allowHalfOpen:true},socket=>{
  if(sockets.size>=MAX_CONNECTIONS){socket.destroy();return;}
  sockets.add(socket);
  const chunks:Buffer[]=[];let total=0,handled=false;
  const timer=setTimeout(()=>socket.destroy(),DEADLINE);
  socket.on("error",()=>socket.destroy());
  socket.on("close",()=>{clearTimeout(timer);sockets.delete(socket);});
  socket.on("data",b=>{if(!Buffer.isBuffer(b)){socket.destroy();return;}total+=b.length;if(total>MAX){socket.destroy();return;}chunks.push(b);});
  // Require EOF after one frame, so trailing requests cannot execute.
  socket.on("end",()=>{
   if(handled)return;handled=true;
   let response:unknown={ok:false};
   try{
    const raw=Buffer.concat(chunks).toString("utf8");
    if(!raw.endsWith("\n")||raw.slice(0,-1).includes("\n"))throw fail();
    response=dispatch(registry,JSON.parse(raw));
   }catch{/* no credentials or internal errors in replies */}
   if(!socket.destroyed)socket.end(JSON.stringify(response)+"\n");
  });
 });
 server.maxConnections=MAX_CONNECTIONS;
 await new Promise<void>((resolve,reject)=>{
  const error=(e:Error)=>reject(e);server.once("error",error);
  server.listen(path,()=>{server.removeListener("error",error);resolve();});
 });
 const identity=lstatSync(path);
 try{chmodSync(path,0o600);}catch(e){server.close();throw e;}
 server.on("error",()=>{for(const socket of sockets)socket.destroy();server.close();});
 let closing:Promise<void>|undefined;
 return {close(){
  if(!closing)closing=new Promise<void>((resolve,reject)=>{
   for(const socket of sockets)socket.destroy();
   server.close(err=>{
    if(err&&(err as NodeJS.ErrnoException).code!=="ERR_SERVER_NOT_RUNNING"){reject(err);return;}
    // Node normally unlinks its socket on close. Never delete a replacement.
    try{const current=lstatSync(path);if(current.dev===identity.dev&&current.ino===identity.ino&&current.isSocket())unlinkSync(path);}
    catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT"){reject(e);return;}}
    resolve();
   });
  });
  return closing;
 }};
}
export function createCreativeWorkerTransportClient(path:string,id:string,key:string){
 if(!/^\/[A-Za-z0-9_/-]+\.sock$/.test(path)||path.length>100||!ident(id)||!secret(key))throw fail();
 function request(body:Record<string,unknown>,parent:AbortSignal):Promise<unknown>{
  const signal=AbortSignal.any([parent,AbortSignal.timeout(DEADLINE)]);signal.throwIfAborted();
  const payload=JSON.stringify({...body,id,key})+"\n";
  if(Buffer.byteLength(payload)>MAX)throw fail();
  return new Promise((resolve,reject)=>{
   const conn=createConnection({path,allowHalfOpen:true});let done=false,total=0;const chunks:Buffer[]=[];
   const finish=(error?:Error,value?:unknown)=>{if(done)return;done=true;signal.removeEventListener("abort",abort);conn.destroy();if(error)reject(error);else resolve(value);};
   const abort=()=>finish(fail());
   conn.on("error",abort);conn.on("close",()=>{if(!done)abort();});
   signal.addEventListener("abort",abort,{once:true});if(signal.aborted){abort();return;}
   conn.on("connect",()=>{if(signal.aborted){abort();return;}conn.end(payload);});
   conn.on("data",b=>{if(!Buffer.isBuffer(b)){abort();return;}total+=b.length;if(total>MAX){abort();return;}chunks.push(b);});
   conn.on("end",()=>{try{const raw=Buffer.concat(chunks).toString("utf8");if(!raw.endsWith("\n")||raw.slice(0,-1).includes("\n"))throw fail();const x:unknown=JSON.parse(raw);if(!record(x)||x.ok!==true)throw fail();finish(undefined,x);}catch{abort();}});
  });
 }
 return {
  async connect(signal:AbortSignal){const x=await request({op:"connect"},signal);if(!record(x)||!fields(x,"ok,session")||!secret(x.session))throw fail();return x.session;},
  async heartbeat(session:string,seq:number,ready:boolean,signal:AbortSignal){
   if(!secret(session)||!Number.isSafeInteger(seq)||seq<1||typeof ready!=="boolean")throw fail();
   const x=await request({op:"heartbeat",session,seq,ready},signal);if(!record(x)||!fields(x,"ok"))throw fail();
  }
 };
}
