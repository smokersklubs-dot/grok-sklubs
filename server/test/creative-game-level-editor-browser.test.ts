import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {createRequire} from "node:module";
import {mustRun} from "./require-env.js";
import {buildGameLevelEditor} from "../src/creative-game-level-editor.js";
import {editGameLevels} from "../src/creative-game-project.js";
const require=createRequire(import.meta.url);
let chromium:any;try{chromium=require("playwright").chromium;}catch{}
const available=chromium&&existsSync(chromium.executablePath());
const spec={version:1,revision:1,title:"Synthetic",genre:"Puzzle",dimension:"2d",engine:"godot",platform:"desktop",loop:"Collect and exit",artDirection:"Original technical fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:"Synthetic",theme:"noir",levels:[{title:"One",map:["#####","#S.C#","#.#.#","#..E#","#####"]},{title:"Two",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
test("local editor rejects invalid draft and emits a valid revision-bound batch",{skip:mustRun("browser",!available&&"Chromium and Playwright required")},async()=>{
 const p={version:1,revision:1,spec,game},browser=await chromium.launch({headless:true,args:["--disable-dev-shm-usage"]});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors:string[]=[],requests:string[]=[];
  page.on("pageerror",(e:Error)=>errors.push(e.message));page.on("request",(r:any)=>requests.push(r.url()));
  await page.setContent(buildGameLevelEditor(p).html);
  await page.locator('[data-paint="."]').click();await page.locator(".cell").nth(6).click();
  assert.match(await page.locator("#status").innerText(),/invalid draft/);assert.equal(await page.locator("#draft").inputValue(),"");
  await page.locator('[data-paint="S"]').click();await page.locator(".cell").nth(7).click();
  const draft=JSON.parse(await page.locator("#draft").inputValue()),r=editGameLevels(p,draft.expectedRevision,draft.expectedDigest,draft.edits);
  assert.equal(r.revision,2);assert.equal(r.game.levels[0].map[1],"#.SC#");
  await page.selectOption("#level","1");assert.equal(await page.locator(".cell").count(),25);
  await page.selectOption("#level","0");await page.click("#reset");assert.equal(await page.locator("#draft").inputValue(),"");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.ok(!requests.some(r=>/^https?:/.test(r)));
 }finally{await browser.close();}
});
