import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync} from "node:fs";
import {createRequire} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {mustRun} from "./require-env.js";
import {buildSceneViewer} from "../src/creative-scene-view.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-scene-browser-"));
process.env.SESSION_SECRET="synthetic-scene-browser-test-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";
process.env.PUBLIC_URL="https://scene-browser.example.test";process.env.DEMO_MODE="1";
delete process.env.HOSTED_MODE;delete process.env.DB_PATH;
const require=createRequire(import.meta.url);
let chromium:any;try{chromium=require("playwright").chromium;}catch{}
const available=chromium&&existsSync(chromium.executablePath());
const scene={version:1,revision:1,title:"Synthetic scene browser",materials:[{id:"clay",color:"#bca48d",metallic:0,roughness:.65}],objects:["box","sphere","cylinder"].map((shape,j)=>({id:shape,name:shape,shape,material:"clay",position:[j*2,0,0],rotation:[0,0,0],scale:[1,1,1],locked:j===0})),animation:{name:"Slide",duration:2,tracks:[{object:"sphere",keys:[{time:0,position:[2,0,0]},{time:2,position:[2,1,0]}]}]}};
test("3D preview renders and responds inside signed private artifact sandbox",{skip:mustRun("browser",!available&&"Chromium and Playwright not installed")},async()=>{
 const {api,site}=await import("../src/routes.js");
 const {users,bots,pages}=await import("../src/store.js");
 const {signPage,pageVersions}=await import("../src/pagefiles.js");
 const {publishPage,pathOf}=await import("../src/agent/pagetools.js");
 const signup=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"scene@example.test",password:"mot-de-passe-test",acceptTerms:true})});
 assert.equal(signup.status,200);const user=users.byId((await signup.json() as any).user.id)!,bot=bots.list(user.id).find(b=>b.kind==="agent")!;
 const name="artifact-3d-synthetic-browser",target=pathOf(bot.id,name,true),generated=buildSceneViewer(scene);
 const saved=publishPage({name,title:scene.title,html:generated.html,visibility:"private",files:[]},{user,bot},true);assert.equal(!!saved.isError,false);
 const record=pages.forPath(bot.id,target,process.env.PUBLIC_URL!)!;assert.equal(record.visibility,"private");
 const version=pageVersions.list(bot.id,target)[0].id,preview="/p/"+record.token+"/v/"+version+"/"+signPage("version:"+record.token+":"+version)+"/";
 const browser=await chromium.launch({headless:true,args:["--disable-dev-shm-usage"]});
 let outside=0;const errors:string[]=[];
 try{
  const context=await browser.newContext({viewport:{width:1100,height:900}});
  await context.route("**/*",async(route:any)=>{const u=new URL(route.request().url());if(u.origin!==process.env.PUBLIC_URL){outside++;return route.abort();}if(u.pathname==="/test-host")return route.fulfill({contentType:"text/html",body:`<iframe style="width:100%;height:800px" sandbox="allow-scripts" src="${preview}"></iframe>`});const r=await site.request(u.pathname+u.search);await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});});
  const page=await context.newPage();page.on("pageerror",(e:Error)=>errors.push(e.message));await page.goto(process.env.PUBLIC_URL+"/test-host");
  const frame=page.frameLocator("iframe"),canvas=frame.locator("canvas"),status=frame.locator("#status");
  await status.waitFor({state:"visible"});
  assert.match(await status.innerText(),/geometry preview/);
  const a=await canvas.screenshot();await frame.locator("#az").evaluate((el:HTMLInputElement)=>{el.value="90";el.dispatchEvent(new Event("input"));});
  const b=await canvas.screenshot();assert.ok(!a.equals(b));
  await frame.locator("#play").click();await page.waitForTimeout(500);assert.ok(Number(await frame.locator("#time").inputValue())>0);
  await frame.locator("#reset").click();assert.equal(await frame.locator("#time").inputValue(),"0");
  assert.match(await status.innerText(),/geometry preview/);assert.equal(outside,0);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
