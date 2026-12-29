import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join,dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy,mustRun } from "./require-env.mjs";
let chromium;try{({chromium}=await import("playwright"));}catch{}
const root=join(dirname(fileURLToPath(import.meta.url)),".."),entry="/inbox-account-fixture.mjs";
test("Inbox real browser: switching accounts never shows previous decisions or applies their late requests",{skip:mustRun("SKLUBOT_REQUIRE_BROWSER",browserWhy(chromium)),timeout:90000},async t=>{
 const {createServer}=await import("vite"),cacheDir=await mkdtemp(join(tmpdir(),"ollobu-inbox-account-ui-"));let vite,browser;
 t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true,maxRetries:3});});
 vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{name:"inbox-owner-fixture",enforce:"pre",resolveId(id){if(id===entry)return "\0"+entry;},load(id){if(id!=="\0"+entry)return;return `import React from "react";import {createRoot} from "react-dom/client";import {InboxView} from "/src/components/InboxView.tsx";import {useStore} from "/src/store.ts";import {setUnauthorizedHandler} from "/src/api.ts";import {localeReady} from "/src/i18n/index.ts";
 const accounts={a:{id:"a",name:"A",email:"a@example.test",locale:"en"},b:{id:"b",name:"B",email:"b@example.test",locale:"en"}};
 window.requests=[];window.unauthorized=0;setUnauthorizedHandler(()=>window.unauthorized++);
 window.fetch=(url,init)=>new Promise(resolve=>window.requests.push({url,init,resolve}));
 window.respond=(i,title,status=200)=>window.requests[i].resolve(Response.json(status===200?{items:[{botId:"bot-"+title,botName:title,seq:1,thread:0,createdAt:Date.now(),kind:"approval",card:{type:"approval",approvalId:"approval-"+title,title,detail:"",source:"Fixture",tool:"mail_send",status:"pending"}}]}:{error:"old private error"},{status}));
 useStore.setState({boot:"ready",user:accounts.a,view:"inbox"});
 function Demo(){const who=useStore(s=>s.user?.id);return React.createElement(React.Fragment,null,React.createElement("output",{id:"owner"},who),React.createElement("button",{id:"switch",onClick:()=>useStore.setState({user:accounts.b})},"Switch"),React.createElement(InboxView))}
 localeReady.then(()=>{createRoot(document.getElementById("root")).render(React.createElement(Demo));const observer=new MutationObserver(()=>{if(document.querySelector("#owner")?.textContent==="b"&&document.querySelector(".inbox-list")?.textContent.includes("A private"))window.leaked=true;});observer.observe(document.body,{childList:true,subtree:true,characterData:true});});`;},configureServer(server){server.middlewares.use("/__inbox_owner",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__inbox_owner",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}}]});await vite.listen();
 browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});const page=await browser.newPage({locale:"en-US"});
 await page.goto(vite.resolvedUrls.local[0]+"__inbox_owner");await page.waitForFunction(()=>window.requests?.length===1);
 await page.evaluate(()=>window.respond(0,"A private"));await page.locator(".inbox-item-title").getByText("A private",{exact:true}).waitFor();
 // One deliberate synthetic action, its response stays pending, then the owner changes.
 await page.locator(".inbox-item .btn-primary").click();await page.waitForFunction(()=>window.requests.length===2);
 await page.locator("#switch").click();await page.waitForFunction(()=>window.requests.length===3&&document.querySelector("#owner")?.textContent==="b");
 assert.equal(await page.locator(".inbox-list").getByText("A private",{exact:true}).count(),0);
 const calls=await page.evaluate(()=>window.requests.map(r=>({url:r.url,method:r.init.method,owner:r.init.headers["X-Sklubot-Account"],aborted:r.init.signal?.aborted})));
 assert.deepEqual(calls.map(x=>[x.url,x.method,x.owner]),[["/api/inbox","GET","a"],["/api/approvals/approval-A%20private","POST","a"],["/api/inbox","GET","b"]]);assert.equal(calls[1].aborted,true);
 await page.evaluate(()=>{window.respond(1,"ignored",401);window.respond(2,"B own");});await page.locator(".inbox-item-title").getByText("B own",{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>[window.requests.length,window.unauthorized,!!window.leaked]),[3,0,false]);
 assert.equal(await page.locator(".inbox-list").getByText("A private",{exact:true}).count(),0);
});
