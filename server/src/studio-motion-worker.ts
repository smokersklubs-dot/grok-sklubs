import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {buildSync} from "esbuild";
import {motionRenderPlan} from "./studio-motion-production.js";
import type {StudioStory} from "./videostudio.js";
import {platformSpecs} from "./studioplatforms.js";
let cached:Record<string,string>|undefined;
function sources(){
 if(cached)return cached;
 const bundle=(url:URL,platform:"browser"|"node")=>buildSync({entryPoints:[fileURLToPath(url)],bundle:true,write:false,platform,format:"esm",target:"es2022"}).outputFiles[0].text;
 const template=(name:string)=>readFileSync(new URL("../templates/motion-canvas/"+name,import.meta.url),"utf8");
 return cached={
 "index.html":template("index.html"),
 "worker.mjs":template("worker.mjs").replace("../../src/studio-motion-pack.ts","./pack.mjs"),
 "runtime.ts":template("runtime.ts").replace("../../../web/src/lib/studioLayers.ts","./graphics.mjs").replace(/import type .*?from "\.\.\/\.\.\/src\/studiolayers\.ts";/,"type StudioBrand=any;type StudioLayer=any;"),
 "pack.mjs":bundle(new URL("../src/studio-motion-pack.ts",import.meta.url),"node"),
 "graphics.mjs":bundle(new URL("../../web/src/lib/studioLayers.ts",import.meta.url),"browser")
 };
}
export function motionWorkerPayload(story:StudioStory,seconds:number,enabled=process.env.STUDIO_MOTION_CANVAS==="1"){
 const target=story.platform?platformSpecs[story.platform]:story.aspect==="vertical"?{width:720,height:1280,fps:25}:story.aspect==="wide"?{width:1280,height:720,fps:25}:{width:1280,height:1280,fps:25};
 const pack=motionRenderPlan(story,seconds,target.width,target.height,target.fps,enabled);
 if(!pack)return undefined;
 try{return {pack,sources:sources()};}catch(e){console.warn("[studio-motion] worker preparation unavailable");return undefined;}
}
