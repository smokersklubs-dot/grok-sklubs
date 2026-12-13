import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {createRequire} from "node:module";
import {mustRun} from "./require-env.js";
import {buildExplorationGame} from "../src/creative-game-exploration.js";
import {explorationDigest,compareExplorationReplay,type GameState} from "../src/creative-game-replay.js";
const require=createRequire(import.meta.url);
let chromium:any;try{chromium=require("playwright").chromium;}catch{}
const available=chromium&&existsSync(chromium.executablePath());
const game={version:1,title:"Synthetic",theme:"noir",levels:[{title:"First",map:["#####","#SEC#","#...#","#...#","#####"]},{title:"Second",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
const inputs=["next","up","right","down","right","right","up","left","left","next","right","restart","right","right","down","down","next"];
test("browser DOM observations match deterministic server replay",{skip:mustRun("browser",!available&&"Chromium and Playwright required")},async()=>{
 const browser=await chromium.launch({headless:true,args:["--disable-dev-shm-usage"]});
 const trace:GameState[]=[],errors:string[]=[],requests:string[]=[];
 let completed=0,lastLevel=0,lastTotal=0;
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.on("pageerror",(e:Error)=>errors.push(e.message));page.on("request",(r:any)=>requests.push(r.url()));
  await page.setContent(buildExplorationGame(game).html);
  async function capture(){
   const d=await page.evaluate(()=>({level:Number(document.querySelector("#level")!.textContent!.split(" · ").at(-1)!.split("/")[0])-1,total:Number(document.querySelector("#moves")!.textContent),classes:Array.from(document.querySelectorAll(".tile"),e=>e.className),won:!(document.querySelector("#next") as HTMLButtonElement).hidden}));
   if(d.level!==lastLevel)completed=d.level===0?0:lastTotal;
   lastLevel=d.level;lastTotal=d.total;
   const classes=d.classes.map((x:string)=>new Set(x.split(" ")));
   trace.push({level:d.level,player:classes.findIndex((c:Set<string>)=>c.has("player")),tiles:classes.map((c:Set<string>)=>c.has("wall")?"#":c.has("crystal")?"C":c.has("exit")?"E":".").join(""),steps:d.total-completed,completedSteps:completed,won:d.won});
  }
  await capture();
  for(const cmd of inputs){
   if(cmd==="next")await page.locator("#next").evaluate((e:HTMLButtonElement)=>e.click());
   else if(cmd==="restart")await page.locator("#restart").click();
   else await page.locator('[data-dir="Arrow'+cmd[0].toUpperCase()+cmd.slice(1)+'"]').click();
   await capture();
  }
  assert.equal(trace.length,18);
  const r=compareExplorationReplay(game,inputs,{gameDigest:explorationDigest(game),tapeUsed:0,trace});
  assert.equal(r.matched,true,JSON.stringify(r));assert.equal(r.states,18);
  assert.deepEqual(errors,[]);assert.ok(!requests.some(r=>/^https?:/.test(r)));
 }finally{await browser.close();}
});
