import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRequire} from "node:module";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-rapier-chat-"));
process.env.SESSION_SECRET="synthetic-rapier-chat-test-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";
process.env.PUBLIC_URL="https://rapier-chat.example.test";process.env.DEMO_MODE="1";process.env.CREATIVE_GAME_PROJECTS_ENABLED="1";
delete process.env.HOSTED_MODE;delete process.env.DB_PATH;
const spec={version:1,revision:1,title:"Private 3D fixture",genre:"Puzzle",dimension:"3d",engine:"three-js",platform:"chat-web",loop:"Collect and exit",artDirection:"Original synthetic fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:spec.title,theme:"noir",levels:[{title:"One",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
for(const profile of ["flat","relief-v1"] as const)test("stored private Rapier studio moves and saves inside signed sandbox: "+profile,{timeout:120000},async(t)=>{
 const {rapierStudioRuntime}=await import("../src/creative-rapier-studio.js");
 if(!rapierStudioRuntime()){if(process.env.CM064_REQUIRE_RUNTIME==="1")assert.fail("Verified runtime unavailable");t.skip("Verified runtime not installed");return;}
 const {buildRapierStudio}=await import("../src/creative-rapier-studio.js"),{gameProjectStore}=await import("../src/creative-game-project-store.js");
 const {api,site}=await import("../src/routes.js"),{users,bots,pages}=await import("../src/store.js");
 const {signPage,pageVersions}=await import("../src/pagefiles.js"),{publishPage,pathOf}=await import("../src/agent/pagetools.js");
 const signup=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"rapier-chat-"+profile+"@example.test",password:"mot-de-passe-test",acceptTerms:true})});assert.equal(signup.status,200);
 const user=users.byId((await signup.json() as any).user.id)!,bot=bots.list(user.id).find(b=>b.kind==="agent")!;
 const scope={userId:user.id,botId:bot.id,generation:bot.generation,thread:0};
 const stored=gameProjectStore.create(scope,{version:2,revision:1,spec,game,...(profile==='relief-v1'?{profile}:{})});assert.throws(()=>gameProjectStore.read({...scope,thread:1},stored.id));
 let selected=stored,avatar:undefined|{id:string;bytes:Buffer};
 if(process.env.CM064_AVATAR_FIXTURE){const bytes=readFileSync(process.env.CM064_AVATAR_FIXTURE),{inspectCreativeGLB}=await import("../src/creative-glb-inspect.js");const report=await inspectCreativeGLB(bytes);selected=gameProjectStore.registerAsset(scope,stored.id,stored.state.revision,stored.digest,{id:"fixture-avatar",description:"Original synthetic avatar",sha256:report.sha256,rights:"original"},bytes);const a=gameProjectStore.readAsset(scope,selected.id,selected.state.revision,selected.digest,"fixture-avatar");avatar={id:a.asset.id,bytes:a.bytes};}
 const generated=buildRapierStudio(gameProjectStore.read(scope,selected.id).state,avatar);assert.equal(generated.digest,selected.digest);assert.equal(generated.browserVerified,false);
 const name="artifact-game-3d-chat-test",target=pathOf(bot.id,name,true),saved=publishPage({name,title:game.title,html:generated.html,visibility:"private",files:[]},{user,bot},true);assert.equal(!!saved.isError,false);
 const record=pages.forPath(bot.id,target,process.env.PUBLIC_URL!)!;assert.equal(record.visibility,"private");
 const version=pageVersions.list(bot.id,target)[0].id;let preview="/p/"+record.token+"/v/"+version+"/"+signPage("version:"+record.token+":"+version)+"/";
 const policy=(await site.request(preview)).headers.get("content-security-policy")??"";assert.match(policy,/script-src[^;]*\x27wasm-unsafe-eval\x27/);assert.doesNotMatch(policy,/\x27unsafe-eval\x27/);assert.match(policy,/sandbox allow-scripts allow-forms/);assert.doesNotMatch(policy,/allow-same-origin/);
 const tamperedName="artifact-game-3d-tampered-test",tamperedPath=pathOf(bot.id,tamperedName,true),tamperedSave=publishPage({name:tamperedName,title:game.title,html:generated.html.replace("SKLUBOT / 3D STUDIO","Tampered"),visibility:"private",files:[]},{user,bot},true);assert.equal(!!tamperedSave.isError,false);
 const tampered=pages.forPath(bot.id,tamperedPath,process.env.PUBLIC_URL!)!,tamperedVersion=pageVersions.list(bot.id,tamperedPath)[0].id,tamperedPreview="/p/"+tampered.token+"/v/"+tamperedVersion+"/"+signPage("version:"+tampered.token+":"+tamperedVersion)+"/";
 const tamperedPolicy=(await site.request(tamperedPreview)).headers.get("content-security-policy")??"";assert.doesNotMatch(tamperedPolicy,/wasm-unsafe-eval/);
 const {chromium}=createRequire(import.meta.url)("playwright");const browser=await chromium.launch({headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const errors:string[]=[],consoleErrors:string[]=[];let outside=0;
 try{const context=await browser.newContext({viewport:{width:1000,height:800}});
 await context.route("**/*",async(route:any)=>{const u=new URL(route.request().url());if(u.origin!==process.env.PUBLIC_URL){outside++;return route.abort();}if(u.pathname==="/test-host")return route.fulfill({contentType:"text/html",body:`<iframe style="width:100%;height:780px" sandbox="allow-scripts" src="${preview}"></iframe>`});const response=await site.request(u.pathname+u.search);return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});});
 const page=await context.newPage();page.on("pageerror",(e:Error)=>errors.push(e.message));page.on("console",(m:any)=>{if(m.type()==="error")consoleErrors.push(m.text().slice(0,500));});await page.goto(process.env.PUBLIC_URL+"/test-host");
 const frame=page.frameLocator("iframe"),status=frame.locator("#status");try{await status.filter({hasText:"Inventaire : 0/1"}).waitFor({timeout:30000});}catch(e){throw Error("Rapier startup: "+await status.textContent()+"; console: "+JSON.stringify(consoleErrors)+"; errors: "+JSON.stringify(errors),{cause:e});}
 if(avatar)await frame.locator("#notice").filter({hasText:"Personnage chargé"}).waitFor({timeout:15000});
 const canvas=frame.locator("canvas");assert.equal(await canvas.count(),1);
 await canvas.click({position:{x:500,y:400}});await page.keyboard.down("ArrowRight");
 try{await status.filter({hasText:"Inventaire : 1/1"}).waitFor({timeout:20000});}finally{await page.keyboard.up("ArrowRight");}
 await page.keyboard.down("ArrowDown");try{await status.filter({hasText:"Victoire"}).waitFor({timeout:20000});}finally{await page.keyboard.up("ArrowDown");}
 await frame.getByText("Projet et personnage",{exact:true}).click();
 await frame.locator("#save").click();await frame.locator("#notice").filter({hasText:"sauvegardée pour cette session"}).waitFor();
 await frame.locator("#load").click();await frame.locator("#notice").filter({hasText:"restaurée"}).waitFor();
 assert.equal(await frame.locator("#export-trace").isDisabled(),true);
 const raw=JSON.parse(await frame.locator("#checkpoint-text").inputValue());assert.equal(raw.base.game.state.won,true);assert.equal(raw.base.game.profile??"flat",profile);
 assert.equal(gameProjectStore.saveCheckpoint(scope,selected.id,selected.state.revision,selected.digest,raw).stored,true);
 const restored=gameProjectStore.readCheckpoint(scope,selected.id,selected.state.revision,selected.digest),resumed=buildRapierStudio(selected.state,avatar,restored);
 const resumedName="artifact-game-3d-resume-test",resumedPath=pathOf(bot.id,resumedName,true),resumedSave=publishPage({name:resumedName,title:game.title,html:resumed.html,visibility:"private",files:[]},{user,bot},true);assert.equal(!!resumedSave.isError,false);
 const resumedPage=pages.forPath(bot.id,resumedPath,process.env.PUBLIC_URL!)!,resumedVersion=pageVersions.list(bot.id,resumedPath)[0].id;
 preview="/p/"+resumedPage.token+"/v/"+resumedVersion+"/"+signPage("version:"+resumedPage.token+":"+resumedVersion)+"/";
 await page.goto(process.env.PUBLIC_URL+"/test-host");await page.frameLocator("iframe").locator("#status").filter({hasText:"Victoire"}).waitFor({timeout:30000});
 assert.deepEqual(errors,[]);assert.equal(outside,0);
 }finally{await browser.close();}
});
