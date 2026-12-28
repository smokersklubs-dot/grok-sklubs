import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRequire} from "node:module";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-game-chat-"));
process.env.SESSION_SECRET="synthetic-game-chat-test-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";
process.env.PUBLIC_URL="https://game-chat.example.test";process.env.DEMO_MODE="1";process.env.CREATIVE_GAME_PROJECTS_ENABLED="1";
delete process.env.HOSTED_MODE;delete process.env.DB_PATH;
const spec={version:1,revision:1,title:"Private 3D fixture",genre:"Puzzle",dimension:"3d",engine:"three-js",platform:"chat-web",loop:"Collect and exit",artDirection:"Original synthetic fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:spec.title,theme:"noir",levels:[{title:"One",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
test("stored private 3D project plays to victory in the signed artifact sandbox",{timeout:90000},async(t)=>{
 const {threeRuntime}=await import("../src/creative-three-view.js");
 if(!threeRuntime()){if(process.env.CM064_REQUIRE_RUNTIME==="1")assert.fail("Verified runtime unavailable");t.skip("Verified runtime not installed");return;}
 const {buildThreeGameView}=await import("../src/creative-three-game-view.js"),{gameProjectStore}=await import("../src/creative-game-project-store.js");
 const {api,site}=await import("../src/routes.js"),{users,bots,pages}=await import("../src/store.js");
 const {signPage,pageVersions}=await import("../src/pagefiles.js"),{publishPage,pathOf}=await import("../src/agent/pagetools.js");
 const signup=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"game-chat@example.test",password:"mot-de-passe-test",acceptTerms:true})});assert.equal(signup.status,200);
 const user=users.byId((await signup.json() as any).user.id)!,bot=bots.list(user.id).find(b=>b.kind==="agent")!;
 const scope={userId:user.id,botId:bot.id,generation:bot.generation,thread:0};
 const stored=gameProjectStore.create(scope,{version:2,revision:1,spec,game});assert.throws(()=>gameProjectStore.read({...scope,thread:1},stored.id));
 const generated=buildThreeGameView(gameProjectStore.read(scope,stored.id).state);assert.equal(generated.digest,stored.digest);assert.equal(generated.browserVerified,false);
 const name="artifact-game-3d-chat-test",target=pathOf(bot.id,name,true),saved=publishPage({name,title:game.title,html:generated.html,visibility:"private",files:[]},{user,bot},true);assert.equal(!!saved.isError,false);
 const record=pages.forPath(bot.id,target,process.env.PUBLIC_URL!)!;assert.equal(record.visibility,"private");
 const version=pageVersions.list(bot.id,target)[0].id,preview="/p/"+record.token+"/v/"+version+"/"+signPage("version:"+record.token+":"+version)+"/";
 const {chromium}=createRequire(import.meta.url)("playwright");const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const errors:string[]=[];let outside=0;
 try{const context=await browser.newContext({viewport:{width:1000,height:800}});
 await context.route("**/*",async(route:any)=>{const u=new URL(route.request().url());if(u.origin!==process.env.PUBLIC_URL){outside++;return route.abort();}if(u.pathname==="/test-host")return route.fulfill({contentType:"text/html",body:`<iframe style="width:100%;height:780px" sandbox="allow-scripts" src="${preview}"></iframe>`});const response=await site.request(u.pathname+u.search);return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});});
 const page=await context.newPage();page.on("pageerror",(e:Error)=>errors.push(e.message));await page.goto(process.env.PUBLIC_URL+"/test-host");
 const frame=page.frameLocator("iframe"),status=frame.locator("#status");await status.filter({hasText:"Crystals remaining: 1"}).waitFor({timeout:30000});
 const canvas=frame.locator("canvas"),before=await canvas.screenshot();for(const direction of ["right","right","down","down"])await frame.locator('[data-move="'+direction+'"]').click();await status.filter({hasText:"Victory!"}).waitFor();await page.waitForTimeout(100);assert.ok(!before.equals(await canvas.screenshot()));await frame.locator("#reset").click();await status.filter({hasText:"Crystals remaining: 1"}).waitFor();assert.deepEqual(errors,[]);assert.equal(outside,0);
 }finally{await browser.close();}
});
