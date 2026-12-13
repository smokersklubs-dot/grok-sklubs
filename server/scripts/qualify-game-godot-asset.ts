import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,mkdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {promisify} from "node:util";
import {execFile} from "node:child_process";
import {inspectCreativeGLB} from "../src/creative-glb-inspect.js";
import {buildGodot3DProject} from "../src/creative-godot3d-export.js";
import {projectDigest} from "../src/creative-game-project.js";
const binary=process.env.GODOT_BIN;if(!binary)throw Error("GODOT_BIN required");
const source=resolve(process.argv[2]??"qualification-download/cm064-artifacts/studio-asset.glb");
const bytes=await readFile(source),inspection=await inspectCreativeGLB(bytes);assert.ok(inspection.meshes>0);
const id="registered-avatar",title="Native avatar qualification";
const spec={version:1,revision:1,title,genre:"Puzzle",dimension:"3d",engine:"godot",platform:"desktop",loop:"Collect and exit",artDirection:"Synthetic",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[{id,kind:"mesh",description:"Original synthetic avatar",status:"approved",sha256:inspection.sha256,rights:"original"}],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title,theme:"noir",levels:[{title:"One",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
const raw={version:2,revision:1,spec,game},project=buildGodot3DProject(raw);
const dir=await mkdtemp(join(tmpdir(),"cm064-asset-native-")),run=promisify(execFile),opt={timeout:60000,maxBuffer:2000000};
try{
 for(const f of project.files)await writeFile(join(dir,f.path),f.content,{flag:"wx"});
 await mkdir(join(dir,"assets"));await writeFile(join(dir,"assets",id+".glb"),bytes);
 await writeFile(join(dir,"assets","manifest.json"),JSON.stringify({version:1,projectDigest:projectDigest(raw),avatarId:id,assets:[{id,path:"assets/"+id+".glb",sha256:inspection.sha256,bytes:bytes.length,rights:"original"}],autoInstantiated:true}));
 const check=(r:{stdout:string;stderr:string})=>assert.doesNotMatch(r.stdout+r.stderr,/SCRIPT ERROR|Parse Error|ERROR:/i);
 const withDisplay=process.env.CM064_GODOT_XVFB==="1";
 const displayArgs=["--path",dir,"--rendering-method","gl_compatibility","--audio-driver","Dummy"];
 // Import with a real OpenGL context rather than headless dummy texture storage.
 check(await (withDisplay?run("xvfb-run",["-a",binary,...displayArgs,"--editor","--import"],opt):run(binary,["--headless","--path",dir,"--editor","--import"],opt)));
 const start=await (withDisplay?run("xvfb-run",["-a",binary,...displayArgs,"--quit-after","5"],opt):run(binary,["--headless","--path",dir,"--quit-after","5"],opt));check(start);assert.match(start.stdout,/CM064_ASSET_INSTANTIATED=registered-avatar/);
 const replay=await run(binary,["--headless","--path",dir,"--script","replay.gd"],opt);check(replay);
 const line=replay.stdout.split(/\r?\n/).find(x=>x.startsWith("CM064_TRACE="));assert.ok(line);
 const expected=JSON.parse(project.files.find(f=>f.path==="replay.json")!.content).expected;assert.deepEqual(JSON.parse(line.slice("CM064_TRACE=".length)),expected);
 const report={assetSha256:inspection.sha256,instantiated:true,nativeReplayParity:true,softwareGLContextUsed:withDisplay,visualVerified:false};
 await writeFile(resolve(process.argv[3]??"godot-asset-proof.json"),JSON.stringify(report,null,2),{flag:"wx"});console.log(JSON.stringify(report));
}finally{await rm(dir,{recursive:true,force:true});}
