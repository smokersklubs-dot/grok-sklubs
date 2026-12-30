import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.js";
import { createRequire } from "node:module";
const dir=mkdtempSync(tmpdir()+"/ollobu-market-");
delete process.env.OLLOBU_COMPOSIO_CATALOG_ENABLED;delete process.env.OLLOBU_COMPOSIO_CATALOG_PROJECT_API_KEY;
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="fixture-market-secret-fixture-market1";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";process.env.PUBLIC_URL="https://bots.example.test";
for(const k of ["ALLOWED_EMAILS","SETUP_CODE","SKLUBOT_SETUP_CODE","HOSTED_MODE","MAX_BOTS"])delete process.env[k];
const {api}=await import("../src/routes.js");
const {db}=await import("../src/db.js");
const {catalogFor}=await import("../src/catalog.js");
const catalog = catalogFor("en");
const {accounts}=await import("../src/native/accounts.js");
const require=createRequire(import.meta.url);
let chromium:any;try{chromium=require("playwright").chromium}catch{}
const executablePath=process.env.SKLUBOT_CHROMIUM_EXECUTABLE||chromium?.executablePath();
after(()=>{db.close();rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100})});
test("Applications storefront: all native and connector cards, existing account details, setup on one route and no mutation",{
 skip:mustRun("browser",!(chromium&&executablePath&&existsSync(executablePath))&&"Chromium not installed"),timeout:120_000
},async()=>{
 const root=fileURLToPath(new URL("../../web/",import.meta.url));
 const signup=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json",origin:process.env.PUBLIC_URL!,host:"bots.example.test"},body:JSON.stringify({name:"Owner",email:"market-owner@example.test",password:"password-123"})});
 assert.ok(signup.ok);const user=(await signup.json() as any).user;
 const cookie=signup.headers.get("set-cookie")!.split(";")[0];
 const pending=accounts.create(user.id,"gmail","work");
 const signup2=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json",origin:process.env.PUBLIC_URL!,host:"bots.example.test"},body:JSON.stringify({name:"Other",email:"market-other@example.test",password:"password-234"})});
 assert.ok(signup2.ok);const other=(await signup2.json() as any).user;const cookie2=signup2.headers.get("set-cookie")!.split(";")[0];
 const {createServer}=await import("vite");
 const fixture=`
 import React from "react";
 import {createRoot} from "react-dom/client";
 import {useStore} from "/src/store.ts";
 import {setLocale} from "/src/i18n/index.ts";
 import {AppsView} from "/src/components/AppsView.tsx";
 import {ConnectorsModal} from "/src/components/Modals.tsx";
 import "/src/styles/tokens.css";
 useStore.setState({user:${JSON.stringify(user)},view:"apps",boot:"ready",online:true});
 await setLocale("en");
 window.switchFixtureAccount=()=>useStore.setState({user:${JSON.stringify(other)}});
 window.restoreFixtureAccount=()=>useStore.setState({user:${JSON.stringify(user)}});
 function Root(){const modal=useStore(s=>s.modal);return React.createElement(React.Fragment,null,React.createElement(AppsView),modal?.kind==="connectors"?React.createElement(ConnectorsModal,{catalogId:modal.catalogId,onClose:()=>useStore.getState().openModal(null)}):null);}
 createRoot(document.getElementById("root")).render(React.createElement(Root));
 `;
 const vite=await createServer({root,logLevel:"error",server:{port:0},plugins:[{name:"market-fixture",resolveId(id){if(id==="/market-fixture.js")return root+"market-fixture.js"},load(id){if(id===root+"market-fixture.js")return fixture}}]});
 let browser:any;
 try{
  await vite.listen();browser=await chromium.launch({executablePath});const base=vite.resolvedUrls!.local[0]!;
  for(const width of [390,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:"en-US"});const writes:string[]=[];const registryRequests:string[]=[];const composioRequests:string[]=[];let releaseComposio:()=>void=()=>{};let releaseComposioSwitch:()=>void=()=>{};const waitComposio=new Promise<void>(r=>{releaseComposio=r});const waitComposioSwitch=new Promise<void>(r=>{releaseComposioSwitch=r});let releaseSlow:()=>void=()=>{};let releaseSwitch:()=>void=()=>{};const waitSlow=new Promise<void>(r=>{releaseSlow=r});const waitSwitch=new Promise<void>(r=>{releaseSwitch=r});
   await page.route("**/*",async (r:any)=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==new URL(base).origin)return r.abort();
    if(url.pathname==="/__market")return r.fulfill({contentType:"text/html",body:'<div id="root"></div><script>window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/market-fixture.js"></script>'});
    if(!url.pathname.startsWith("/api/"))return r.continue();
    if(req.method()!=="GET"){writes.push(req.method()+" "+url.pathname);return r.fulfill({status:403,body:"no writes in fixture"});}
    if(url.pathname==="/api/connectors/composio/catalog"){
      composioRequests.push(url.search);const q=url.searchParams.get("q"),cursor=url.searchParams.get("cursor");
      if(q!==""){
       if(q==="slow")await waitComposio;if(q==="switch")await waitComposioSwitch;
       const item={slug:"notion",name:q==="switch"?"Account old toolkit":q==="slow"?"Cancelled toolkit":cursor?"Second toolkit":"Notion toolkit",description:"<img src=https://external.example/pixel> metadata only",version:"1.2.3",toolsCount:42,triggersCount:2,authSchemes:["OAUTH2"],managedAuthSchemes:null,noAuth:false,categories:[{id:"productivity",name:"Productivity"}],verification:"unverified",connectable:q==="invalid",connectionState:"not_connected_via_catalog"};
       try{return await r.fulfill({contentType:"application/json",body:JSON.stringify({source:"composio_native_catalog",enabled:true,connectionState:"not_connected_via_catalog",results:[item],nextCursor:cursor?null:"12345678-1234-1234-1234-123456789abc",skipped:0,providerTotal:100,fetchedAt:123})});}catch{return;}
      }
      // Empty explicit query reaches the real OFF-by-default server route.
    }
    if(url.pathname==="/api/connectors/mcp/discover"){
      registryRequests.push(url.search);const q=url.searchParams.get("q"),cursor=url.searchParams.get("cursor");
      if(q==="slow")await waitSlow;if(q==="switch")await waitSwitch;
      const title=q==="slow"?"Cancelled result":q==="switch"?"Old account result":cursor?"Second result":"Registry reference";
      const item={name:`io.example/${q}`,title,description:"<img src=https://external.example/pixel> metadata only",version:"1.2.3",updatedAt:null,remotes:[{type:"streamable-http",url:"https://provider.example.com/mcp",requiresSetup:true}],verification:"unverified",connectable:q==="invalid"};
      try{return await r.fulfill({contentType:"application/json",body:JSON.stringify({source:"official_mcp_registry",preview:true,results:[item],nextCursor:cursor?null:"12345678-1234-1234-1234-123456789abc",skipped:1,fetchedAt:123})});}catch{return;}
    }
    const res=await api.request(url.pathname.slice(4)+url.search,{headers:{cookie:req.headers()["x-sklubot-account"]===other.id?cookie2:cookie,host:"bots.example.test",origin:process.env.PUBLIC_URL!,"x-sklubot-account":req.headers()["x-sklubot-account"]??user.id}});
    return r.fulfill({status:res.status,contentType:res.headers.get("content-type")??"application/json",body:await res.text()});
   });
   await page.goto(base+"__market");
   const cards=page.locator("[data-catalog-id]");
   await page.getByRole("heading",{name:"App marketplace"}).waitFor();
   const visibleIds = () => cards.evaluateAll((rows: Element[]) => rows.map(row => row.getAttribute("data-catalog-id")).sort());
   const expectedIds = catalog.map(app => app.id).sort();
   assert.equal(expectedIds.length, 50);
   assert.equal(new Set(expectedIds).size, expectedIds.length);
   assert.deepEqual(await visibleIds(), expectedIds);
   assert.deepEqual(registryRequests,[],"opening marketplace must not contact registry");
   assert.deepEqual(composioRequests,[],"opening marketplace must not contact Composio");
   const cp=page.locator('[aria-labelledby="apps-composio-title"]'),csearch=cp.getByRole("searchbox",{name:"Search Composio apps"}),cbutton=cp.getByRole("button",{name:"Search Composio"}),cresults=cp.locator("[data-composio-slug]");
   await cbutton.click();await cp.getByText(/Catalogue disabled:/).waitFor();assert.equal(await cresults.count(),0);
   await csearch.fill("Notion");assert.equal(composioRequests.length,1);await cbutton.click();await cresults.first().waitFor();assert.equal(await cresults.count(),1);assert.match(await cresults.innerText(),/Connection not qualified/);
   await cresults.locator("summary").click();assert.match(await cresults.innerText(),/Reported actions: 42/);assert.match(await cresults.innerText(),/Reported triggers: 2/);assert.equal(await cresults.locator("a,img,button").count(),0);
   await cp.getByRole("combobox",{name:"Filter by"}).selectOption("productivity");assert.equal(await cresults.count(),0);await cbutton.click();await cresults.first().waitFor();assert.match(composioRequests.at(-1)!,/category=productivity/);
   await cp.getByRole("button",{name:"Next page"}).click();await cp.getByText("Second toolkit",{exact:true}).waitFor();assert.match(composioRequests.at(-1)!,/category=productivity.*cursor=/);
   await csearch.fill("invalid");await cbutton.click();await cp.getByText("Search unavailable. Try again.").waitFor();assert.equal(await cresults.count(),0);
   await csearch.fill("slow");const cslow=page.waitForRequest((req:any)=>req.url().includes("/composio/catalog?")&&req.url().includes("q=slow"));await cbutton.click();await cslow;await cp.getByRole("button",{name:"Cancel",exact:true}).click();releaseComposio();assert.equal(await cresults.count(),0);
   await csearch.fill("switch");const cswitch=page.waitForRequest((req:any)=>req.url().includes("/composio/catalog?")&&req.url().includes("q=switch"));await cbutton.click();await cswitch;await page.evaluate(()=> (window as any).switchFixtureAccount());releaseComposioSwitch();await page.waitForFunction(()=> (document.getElementById("apps-composio-query") as HTMLInputElement)?.value==="");assert.equal(await cresults.count(),0);
   await page.evaluate(()=> (window as any).restoreFixtureAccount());await page.waitForFunction(()=>document.querySelector('[data-catalog-id="native-gmail"]')?.textContent?.includes("0 ready / 1 accounts"));
   await cp.getByRole("button",{name:"Open Composio Connect setup"}).click();await page.locator("form.catalog-form").getByRole("button",{name:"Sign in with Composio Connect"}).waitFor();assert.deepEqual(writes,[]);await page.keyboard.press("Escape");await page.locator("form.catalog-form").waitFor({state:"detached"});
   const search=page.getByRole("searchbox",{name:"Search by server name"});
   await search.fill("ab");assert.equal(await page.getByRole("button",{name:"Search registry"}).isEnabled(),false);
   await search.fill("example");assert.deepEqual(registryRequests,[],"typing must not contact registry");
   await page.getByRole("button",{name:"Search registry"}).click();
   const results=page.locator("[data-discovery-name]");await results.first().waitFor();
   assert.equal(await results.count(),1);assert.match(await results.innerText(),/Not verified/);
   await results.locator("summary").click();assert.match(await results.innerText(),/Version: 1.2.3/);assert.match(await results.innerText(),/https:\/\/provider.example.com\/mcp/);assert.equal(await results.locator("a, img,button").count(),0,"untrusted metadata never becomes executable or connectable");
   await page.getByRole("button",{name:"Next page"}).click();await page.getByText("Second result",{exact:true}).waitFor();assert.match(registryRequests.at(-1)!,/cursor=12345678/);
   await search.fill("invalid");await page.getByRole("button",{name:"Search registry"}).click();await page.getByText("Search unavailable. Try again.").waitFor();assert.equal(await results.count(),0);
   await search.fill("slow");const slowRequest=page.waitForRequest((req:any)=>req.url().includes("q=slow"));await page.getByRole("button",{name:"Search registry"}).click();await page.waitForFunction(()=>document.querySelector('[aria-labelledby="apps-discovery-title"]')?.textContent?.includes("Searching the registry"));
   await slowRequest;await page.getByRole("button",{name:"Cancel",exact:true}).click();releaseSlow();assert.equal(await results.count(),0);
   await search.fill("switch");const switchRequest=page.waitForRequest((req:any)=>req.url().includes("q=switch"));await page.getByRole("button",{name:"Search registry"}).click();await page.waitForFunction(()=>document.querySelector('[aria-labelledby="apps-discovery-title"]')?.textContent?.includes("Searching the registry"));
   await switchRequest;await page.evaluate(()=> (window as any).switchFixtureAccount());releaseSwitch();await page.waitForFunction(()=> (document.getElementById("apps-discovery-query") as HTMLInputElement)?.value==="");assert.equal(await results.count(),0);
   await page.evaluate(()=> (window as any).restoreFixtureAccount());await page.waitForFunction(()=>document.querySelector('[data-catalog-id="native-gmail"]')?.textContent?.includes("0 ready / 1 accounts"));assert.equal(await results.count(),0);
   const names=await cards.locator("h3").allTextContents();assert.ok(names.includes("Gmail")&&names.includes("Notion")&&names.includes("Google Sheets"));
   const gmail=page.locator('[data-catalog-id="native-gmail"]');
   assert.match(await gmail.innerText(),/0 ready \/ 1 accounts/,"pending account is not marked linked and verified");
   assert.equal(await gmail.locator(".is-ok").count(),0);
   await page.getByRole("button",{name:/^Productivity /}).click();
   const productivity = catalog.filter(app => app.category === "Productivity").map(app => app.id).sort();
   assert.ok(productivity.length > 0 && productivity.length < expectedIds.length);
   assert.deepEqual(await visibleIds(), productivity);
   for(const c of await cards.allTextContents())assert.match(c,/Productivity/);
   await page.getByRole("button",{name:/^All /}).click();
   assert.deepEqual(await visibleIds(), expectedIds);
   await page.getByRole("searchbox",{name:"Search apps"}).fill("Notion");
   assert.equal(await cards.count(),1);
   await page.getByRole("button",{name:"Set up — Notion"}).click();
   await page.locator("form.catalog-form").getByRole("button",{name:"Sign in with Notion"}).waitFor();
   assert.deepEqual(writes,[],"opening an actual setup form must not connect or spend");
   await page.keyboard.press("Escape");
   await page.locator("form.catalog-form").waitFor({state:"detached"});
   await page.getByRole("searchbox",{name:"Search apps"}).fill("");
   await page.getByRole("button",{name:"My apps",exact:false}).first().click();
   await page.getByRole("heading",{name:"My apps"}).waitFor();
   await page.getByRole("button",{name:"Open — Gmail"}).click();
   await page.getByText("work",{exact:true}).waitFor();
   assert.deepEqual(writes,[],"browsing retained accounts is read-only");
   assert.equal(accounts.owned(user.id,pending.id)?.status,"needs_auth");
   await page.close();
  }
 }finally{await browser?.close();await vite.close();}
});
