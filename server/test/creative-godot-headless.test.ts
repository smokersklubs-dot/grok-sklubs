import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,isAbsolute} from "node:path";
import {buildGodotProject} from "../src/creative-godot-export.js";
import {compareExplorationReplay} from "../src/creative-game-replay.js";
const binary=process.env.GODOT_BIN;
const spec={version:1,revision:1,title:"Synthetic",genre:"Puzzle",dimension:"2d",engine:"godot",platform:"desktop",loop:"Collect and exit",artDirection:"Original technical fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:"Synthetic",theme:"noir",levels:[{title:"One",map:["#####","#SEC#","#...#","#...#","#####"]},{title:"Two",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
const inputs=["next","up","right","down","right","right","up","left","left","next","right","restart","right","right","down","down","next"];
test("real Godot 4 compiler and headless rules must agree with native reference",{skip:!binary&&"Set GODOT_BIN to a reviewed local Godot 4 executable"},()=>{
 assert.ok(isAbsolute(binary!),"Use an explicit absolute executable path");
 const dir=mkdtempSync(join(tmpdir(),"sklubot-godot-"));
 try{
  const p=buildGodotProject({version:1,revision:1,spec,game},inputs);
  for(const f of p.files)writeFileSync(join(dir,f.path),f.content,{flag:"wx"});
  function run(args:string[]){
   const r=spawnSync(binary!,args,{cwd:dir,encoding:"utf8",timeout:30000,maxBuffer:2_000_000,windowsHide:true});
   assert.ifError(r.error);assert.equal(r.status,0,r.stdout+"\n"+r.stderr);assert.doesNotMatch(r.stderr??"",/SCRIPT ERROR|Parse Error/i);return r.stdout;
  }
  assert.match(run(["--version"]),/^4\./);
  run(["--headless","--path",dir,"--script","res://main.gd","--check-only"]);
  const out=run(["--headless","--path",dir,"--script","res://replay.gd","--",join(dir,"case.json")]);
  const lines=out.split(/\r?\n/).filter(l=>l.startsWith("SKLUBOT_REPLAY:"));assert.equal(lines.length,1);
  const candidate=JSON.parse(lines[0].slice("SKLUBOT_REPLAY:".length));
  const result=compareExplorationReplay(game,inputs,candidate);assert.equal(result.matched,true,JSON.stringify(result));assert.equal(result.states,18);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
