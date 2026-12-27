import { access, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { PortraitError, runLocalCutout } from "./portrait-matting.js";

export const OBJECT_MODEL="sam2.1-hiera-tiny-point-box-v1";
const ENCODER=[109473919,"4fda6e68561e27808cedffa8689749a622bba5f11ba66f4ca4e3a8a9f6360db5"] as const;
const DECODER=[20655795,"0ae944e08e55814c19afa4d143ef07b1a3dbad2decd77c15ec3ab220b9f57247"] as const;
export type ObjectPrompt = { box?:[number,number,number,number];points?:{x:number;y:number;positive:boolean}[] };
const coordinate=(x:unknown): x is number => typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1;
export function parseObjectPrompt(value:unknown):ObjectPrompt {
  const fail=()=>new PortraitError(400,"object.invalid");
  if (!value||typeof value!=="object"||Array.isArray(value))throw fail();
  const o=value as Record<string,unknown>,p:ObjectPrompt={};
  if(Object.keys(o).some(k=>k!=="box"&&k!=="points"))throw fail();
  if("box" in o){
    const b=o.box;
    if(!Array.isArray(b)||b.length!==4||!b.every(coordinate)||!(b[0]<b[2]&&b[1]<b[3]))throw fail();
    p.box=[b[0],b[1],b[2],b[3]];
  }
  if("points" in o){
    if(!Array.isArray(o.points)||o.points.length>8)throw fail();
    p.points=o.points.map(raw=>{
      if(!raw||typeof raw!=="object"||Object.keys(raw).length!==3||
        !coordinate(raw.x)||!coordinate(raw.y)||typeof raw.positive!=="boolean")throw fail();
      return {x:raw.x,y:raw.y,positive:raw.positive};
    });
  }
  if(!p.box&&!p.points?.some(x=>x.positive))throw fail();
  return p;
}
type Cfg={python:string;script:string;encoder:string;decoder:string};
function settings(env:NodeJS.ProcessEnv):Cfg|null {
  if(process.platform!=="linux"||env.OLLOBU_LOCAL_OBJECT_CUTOUT!=="1")return null;
  const python=env.OLLOBU_OBJECT_PYTHON??"",script=env.OLLOBU_OBJECT_SCRIPT??"",
    encoder=env.OLLOBU_OBJECT_ENCODER??"",decoder=env.OLLOBU_OBJECT_DECODER??"";
  return [python,script,encoder,decoder].every(isAbsolute)?{python,script,encoder,decoder}:null;
}
async function exists(cfg:Cfg|null):Promise<boolean>{
  if(!cfg)return false;
  try{
    await access(cfg.python);
    const [script,encoder,decoder]=await Promise.all([stat(cfg.script),stat(cfg.encoder),stat(cfg.decoder)]);
    return script.isFile()&&encoder.isFile()&&decoder.isFile()&&encoder.size===ENCODER[0]&&decoder.size===DECODER[0];
  }catch{return false;}
}
export type ObjectRunner={
  configured():Promise<boolean>;
  cutout(account:string,input:Buffer,maxBytes:number,prompt:ObjectPrompt,signal?:AbortSignal):Promise<Buffer>;
};
export function createObjectRunner(env:NodeJS.ProcessEnv=process.env):ObjectRunner{
  return{
    configured:()=>exists(settings(env)),
    async cutout(account,input,maxBytes,prompt,signal){
      const validated=parseObjectPrompt(prompt);
      const cfg=settings(env);
      if(!cfg||!(await exists(cfg)))throw new PortraitError(503,"object.unavailable");
      // The worker verifies both exact byte buffers before parsing ONNX. The server status checks presence/size only.
      // Avoid hashing 130 MB for every status request; no parsing or outbound request occurs before runtime verification.
      return runLocalCutout({...cfg,args:["--encoder",cfg.encoder,"--decoder",cfg.decoder,"--prompt-json",JSON.stringify(validated)],
        workerEnv:{OLLOBU_LOCAL_OBJECT_CUTOUT:"1",OLLOBU_OBJECT_RESOURCE_LIMITS:"1"},timeoutMs:45_000,mode:"object"},
      account,input,maxBytes,signal);
    }
  };
}
export const localObjectRunner=createObjectRunner();
