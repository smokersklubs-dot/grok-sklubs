import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {buildPhaserProject} from "../src/creative-phaser-export.js";
import {compareExplorationReplay} from "../src/creative-game-replay.js";
const spec={version:1,revision:1,title:"Synthetic",genre:"Puzzle",dimension:"2d",engine:"phaser",platform:"chat-web",loop:"Collect and exit",artDirection:"Original technical fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:"Synthetic",theme:"noir",levels:[{title:"One",map:["#####","#SEC#","#...#","#...#","#####"]},{title:"Two",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
const inputs=["next","up","right","down","right","right","up","left","left","next","right","restart","right","right","down","down","next"];
test("generated Phaser source shares actual independent JS rule runner",()=>{
 const dir=mkdtempSync(join(tmpdir(),"sklubot-phaser-"));
 try{
  const p=buildPhaserProject({version:1,revision:1,spec,game},inputs);
  assert.equal(p.engineVerified,false);
  for(const f of p.files)writeFileSync(join(dir,f.path),f.content,{flag:"wx"});
  const run=(args:string[])=>{const r=spawnSync(process.execPath,args,{cwd:dir,encoding:"utf8",timeout:10000,maxBuffer:2_000_000});assert.ifError(r.error);assert.equal(r.status,0,r.stderr);return r.stdout;};
  run(["--check","game.mjs"]);
  const r=compareExplorationReplay(game,inputs,JSON.parse(run(["replay.mjs"])));
  assert.equal(r.matched,true,JSON.stringify(r));assert.equal(r.states,18);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
