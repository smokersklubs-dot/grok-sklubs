/** Internal CLI; only accepts a validated native motion pack. No imported scripts. */
import {readFile,mkdir,writeFile,rename,rm,lstat,realpath} from "node:fs/promises";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {createServer} from "vite";
import {chromium} from "playwright";
import {MAX_PACK_BYTES,validateMotionPack} from "../../src/studio-motion-pack.ts";
const [input,destination,w,h,f]=process.argv.slice(2);
const width=Number(w),height=Number(h),fps=Number(f);
if(!input||!destination||![width,height,fps].every(Number.isInteger)||width<16||height<16||width>3840||height>3840||fps<1||fps>60)throw Error("Invalid worker arguments");
const stat=await lstat(input);if(!stat.isFile()||stat.size>MAX_PACK_BYTES)throw Error("Invalid pack file");
const bytes=await readFile(input);if(bytes.length>MAX_PACK_BYTES)throw Error("Pack too large");
const pack=validateMotionPack(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
const frames=Math.ceil(pack.duration*fps);
if(frames>1800||frames*width*height>400_000_000)throw Error("Render exceeds worker budget");
const target=resolve(destination),tmp=target+".partial-"+randomUUID();
try{await lstat(target);throw Error("Output already exists");}catch(e){if(e.code!=="ENOENT")throw e;}
await mkdir(tmp,{recursive:false,mode:0o700});
let server,browser,completed=false,expected=0;
let stopping=false;
const stop=async()=>{if(stopping)return;stopping=true;try{await browser?.close();}finally{try{await server?.close();}finally{await rm(tmp,{recursive:true,force:true});process.exit(143);}}};
process.once("SIGTERM",()=>{void stop();});process.once("SIGINT",()=>{void stop();});
try{
 const root=dirname(fileURLToPath(import.meta.url));
 server=await createServer({root,cacheDir:join(root,".vite-cache"),configFile:false,server:{host:"127.0.0.1",port:0,fs:{allow:[process.env.SKLUBOT_MOTION_STAGED==="1"?root:resolve(root,"../../.."),await realpath(join(root,"node_modules"))]}},optimizeDeps:{include:["@motion-canvas/core","@motion-canvas/2d"]}});
 await server.listen();
 const addr=server.httpServer.address(),origin="http://127.0.0.1:"+addr.port;
 browser=await chromium.launch({headless:true,...(process.env.SKLUBOT_MOTION_CHROMIUM?{executablePath:process.env.SKLUBOT_MOTION_CHROMIUM}:{}),args:["--disable-dev-shm-usage"]});
 const page=await browser.newPage({viewport:{width,height}});
 page.setDefaultTimeout(30_000);
 await page.route("**/*",route=>{const url=new URL(route.request().url());return url.origin===origin||url.protocol==="data:"||url.protocol==="blob:"?route.continue():route.abort();});
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 await page.exposeBinding("writeMotionFrame",async(_source,index,png)=>{
  if(index!==expected||index>=frames||typeof png!=="string"||!png.startsWith("data:image/png;base64,")||png.length>width*height*6+10000)throw Error("Invalid frame stream");
  const buffer=Buffer.from(png.slice(22),"base64");
  if(buffer.length<24||buffer.readUInt32BE(0)!==0x89504e47||buffer.readUInt32BE(16)!==width||buffer.readUInt32BE(20)!==height)throw Error("Invalid PNG output");
  await writeFile(join(tmp,String(index).padStart(6,"0")+".png"),buffer,{flag:"wx",mode:0o600});expected++;
 });
 await page.goto(origin,{waitUntil:"load"});
 await page.waitForFunction(()=>typeof window.renderMotion==="function");
 const count=await Promise.race([page.evaluate(job=>window.renderMotion(job),{...pack,width,height,fps}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error("Render timeout")),120_000);t.unref();})]);
 if(count!==frames||expected!==frames||errors.length)throw Error("Incomplete render: "+errors.join("; "));
 await writeFile(join(tmp,"manifest.json"),JSON.stringify({engine:"motion-canvas/3.17.2",width,height,fps,frames,duration:pack.duration}),{flag:"wx"});
 await rename(tmp,target);completed=true;
 console.log(JSON.stringify({frames,width,height,fps,output:target}));
}finally{try{await browser?.close();}finally{try{await server?.close();}finally{if(!completed)await rm(tmp,{recursive:true,force:true});}}}
