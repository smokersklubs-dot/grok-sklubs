import { test } from "node:test";
import assert from "node:assert/strict";
import { mustRun } from "./require-env.mjs";
let chromium;try{({chromium}=await import("playwright"))}catch{}

test("Social Studio analytics keeps last figures on refresh failure and handles platform results independently",{skip:mustRun("SKLUBOT_REQUIRE_BROWSER",!chromium&&"Playwright missing"),timeout:120_000},async t=>{
 const {createServer}=await import("vite");
 const server=await createServer({root:new URL("../",import.meta.url).pathname,server:{port:0,strictPort:false},logLevel:"error"});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});t.after(()=>browser.close());
 const page=await browser.newPage({locale:"fr-FR",viewport:{width:1280,height:800}});const errors=[],requests=[];page.on("pageerror",e=>errors.push(e.message));
 const now=Date.now(),delivery=(accountId,network,metrics)=>({accountId,network,handle:accountId,variant:{},contentHash:"fixture",status:"published",externalId:accountId,externalUrl:null,remoteStatus:"published",attempts:1,nextTryAt:null,lastError:null,publishedAt:now,verifiedAt:null,approval:null,issues:[],metrics});
 const post=(id,title,deliveries)=>({id,title,text:title,campaignId:null,link:"",firstComment:"",media:[],scheduledAt:null,createdBy:"user",revision:1,createdAt:now,updatedAt:now,status:"published",deliveries});
 const posts=[post("p1","Deux réseaux",[delivery("a","x",{likes:3}),delivery("b","linkedin",{likes:7})]),post("p2","Autre publication",[delivery("c","x",null)])];
 const overview={remoteEnabled:true,agentToolsEnabled:false,stats:{scheduled:0,awaiting:0,accounts:3,needsReauth:0,publishedWeek:2,failed:0},networks:[{id:"x",label:"X",can:{metrics:true}},{id:"linkedin",label:"LinkedIn",can:{metrics:true}}],accounts:[{id:"a"},{id:"b"},{id:"c"}],telegramBots:[],sandbox:false,redirectUri:""};
 let first=0,releaseSecond;const secondGate=new Promise(resolve=>{releaseSecond=resolve});
 await page.route("**/api/**",async r=>{const path=new URL(r.request().url()).pathname;
  if(path==="/api/social/overview")return r.fulfill({json:overview});
  if(path==="/api/social/posts")return r.fulfill({json:{posts}});
  if(path==="/api/social/campaigns")return r.fulfill({json:{campaigns:[]}});
  if(path==="/api/social/posts/p1/metrics"){requests.push(path);return ++first===1?r.fulfill({json:{metrics:{a:{likes:11},b:"unavailable"}}}):r.fulfill({status:502,json:{error:"offline"}})}
  if(path==="/api/social/posts/p2/metrics"){requests.push(path);await secondGate;return r.fulfill({json:{metrics:{c:{likes:25}}}})}
  return r.fulfill({status:404,json:{error:"fixture"}});
 });
 const url=server.resolvedUrls.local[0]+"social-analytics-test.html?tab=analytics";
 const body=await server.transformIndexHtml("/social-analytics-test.html",`<!doctype html><html lang="fr"><body><div id="root"></div><script type="module">
 import React from "react";import {createRoot} from "react-dom/client";import {SocialStudio} from "/src/components/SocialStudio.tsx";import {setLocale} from "/src/i18n/index.ts";import {useStore} from "/src/store.ts";
 import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/shell.css";import "/src/styles/panels.css";
 await setLocale("fr");useStore.setState({user:{id:"fixture-owner"}});createRoot(document.getElementById("root")).render(React.createElement(SocialStudio));</script></body></html>`);
 await page.route(url,r=>r.fulfill({contentType:"text/html",body}));await page.goto(url);
 const p1=page.locator(".sx-an-post").filter({hasText:"Deux réseaux"}),p2=page.locator(".sx-an-post").filter({hasText:"Autre publication"});
 const a=p1.getByRole("button",{name:"Actualiser",exact:true}),b=p2.getByRole("button",{name:"Actualiser",exact:true});
 await p1.locator(".sx-an-rows strong").filter({hasText:"3"}).waitFor();await a.click();await p1.locator(".sx-an-rows strong").filter({hasText:"11"}).waitFor();await p1.getByText("Indisponible",{exact:true}).waitFor();
 await b.click();assert.equal(await b.isDisabled(),true);await a.click();await p1.getByRole("alert").filter({hasText:"Actualisation impossible"}).waitFor();assert.equal(await b.isDisabled(),true,"other post is still refreshing");
 assert.equal(await p1.locator(".sx-an-rows strong").filter({hasText:"11"}).count(),1);assert.equal(await p1.getByText("Indisponible",{exact:true}).count(),1);
 releaseSecond();await p2.locator(".sx-an-rows strong").filter({hasText:"25"}).waitFor();assert.equal(await b.isEnabled(),true);assert.deepEqual(requests,["/api/social/posts/p1/metrics","/api/social/posts/p2/metrics","/api/social/posts/p1/metrics"]);assert.deepEqual(errors,[]);
});
