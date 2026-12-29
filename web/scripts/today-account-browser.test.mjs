import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join,dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy,mustRun } from "./require-env.mjs";
let chromium;try{({chromium}=await import("playwright"));}catch{}
const root=join(dirname(fileURLToPath(import.meta.url)),".."),entry="/today-account-fixture.mjs";
test("Today real browser: a delayed previous-day report cannot appear after sign-in to another account",{skip:mustRun("SKLUBOT_REQUIRE_BROWSER",browserWhy(chromium)),timeout:90000},async t=>{
 const {createServer}=await import("vite"),cacheDir=await mkdtemp(join(tmpdir(),"ollobu-today-account-ui-"));let vite,browser;
 t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true,maxRetries:3});});
 vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{name:"today-owner-fixture",enforce:"pre",resolveId(id){if(id===entry)return "\0"+entry;},load(id){if(id!=="\0"+entry)return;return `import React from "react";import {createRoot} from "react-dom/client";import {TodayView} from "/src/components/TodayView.tsx";import {useStore} from "/src/store.ts";import {setUnauthorizedHandler} from "/src/api.ts";import {localeReady,setLocale} from "/src/i18n/index.ts";import {installFakeApi} from "/src/dev/fakeApi.ts";import {todayReport} from "/src/dev/fixtures.ts";
 const accounts={a:{id:"a",name:"A",email:"a@example.test",locale:"en"},b:{id:"b",name:"B",email:"b@example.test",locale:"en"}}, opt={lang:"en",long:false,empty:true,fail:false};
 installFakeApi(()=>opt);const fallback=window.fetch;window.requests=[];window.unauthorized=0;setUnauthorizedHandler(()=>window.unauthorized++);
 window.fetch=(url,init)=>String(url).startsWith("/api/today")?new Promise(resolve=>window.requests.push({url,init,resolve})):fallback(url,init);
 window.respond=(i,title,status=200)=>{const r=todayReport(opt,true);r.date="2026-12-28";r.needs=[{kind:"connector",botId:null,botName:"",title,detail:"",at:Date.now(),link:{kind:"settings",section:"connectors"}}];window.requests[i].resolve(Response.json(status===200?r:{error:"old private error"},{status}));};
 useStore.setState({boot:"ready",user:accounts.a,view:"today",loadBots:()=>new Promise(()=>{})});
 function Demo(){const who=useStore(s=>s.user?.id);return React.createElement(React.Fragment,null,React.createElement("output",{id:"owner"},who),React.createElement("button",{id:"switch",onClick:()=>void useStore.getState().signedIn(accounts.b)},"Switch"),React.createElement(TodayView))}
 localeReady.then(()=>setLocale("en")).then(()=>{createRoot(document.getElementById("root")).render(React.createElement(Demo));const observer=new MutationObserver(()=>{if(document.querySelector("#owner")?.textContent==="b"&&document.querySelector(".today-grid")?.textContent.includes("A private"))window.leaked=true;});observer.observe(document.body,{childList:true,subtree:true,characterData:true});});`;},configureServer(server){server.middlewares.use("/__today_owner",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__today_owner",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}}]});await vite.listen();
 browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});const page=await browser.newPage({locale:"en-US"});
 await page.goto(vite.resolvedUrls.local[0]+"__today_owner");await page.waitForFunction(()=>window.requests?.length===1);
 await page.evaluate(()=>window.respond(0,"A private current"));await page.getByText("A private current",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Yesterday",exact:true}).click();await page.waitForFunction(()=>window.requests.length===2);
 await page.locator("#switch").click();await page.waitForFunction(()=>window.requests.length===3&&document.querySelector("#owner")?.textContent==="b");
 assert.equal(await page.getByText("A private current",{exact:true}).count(),0);
 const calls=await page.evaluate(()=>window.requests.map(r=>({url:r.url,method:r.init.method,owner:r.init.headers["X-Sklubot-Account"],aborted:r.init.signal?.aborted})));
 assert.deepEqual(calls.map(x=>[x.url,x.method,x.owner]),[["/api/today","GET","a"],["/api/today?date=2026-12-27","GET","a"],["/api/today","GET","b"]]);assert.equal(calls[1].aborted,true);
 await page.evaluate(()=>{window.respond(1,"A private yesterday",401);window.respond(2,"B own current");});await page.getByText("B own current",{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>[window.requests.length,window.unauthorized,!!window.leaked]),[3,0,false]);
 await page.getByRole("button",{name:"Refresh",exact:true}).click();await page.waitForFunction(()=>window.requests.length===4);
 assert.equal(await page.evaluate(()=>window.requests[3].init.headers["X-Sklubot-Account"]),"b");
 await page.evaluate(()=>window.respond(3,"B new current"));await page.getByText("B new current",{exact:true}).waitFor();
 assert.equal(await page.getByText(/A private/).count(),0);
});
