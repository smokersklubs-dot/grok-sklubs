import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.js";
import { createRequire } from "node:module";
const dir=mkdtempSync(tmpdir()+"/ollobu-market-");
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="fixture-market-secret-fixture-market1";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
process.env.OPEN_SIGNUP="1";process.env.EMAIL_VERIFICATION="0";process.env.PUBLIC_URL="https://bots.example.test";
for(const k of ["ALLOWED_EMAILS","SETUP_CODE","SKLUBOT_SETUP_CODE","HOSTED_MODE","MAX_BOTS"])delete process.env[k];
const {api}=await import("../src/routes.js");
const {db}=await import("../src/db.js");
const {accounts}=await import("../src/native/accounts.js");
const require=createRequire(import.meta.url);
let chromium:any;try{chromium=require("playwright").chromium}catch{}
const executablePath=process.env.SKLUBOT_CHROMIUM_EXECUTABLE||chromium?.executablePath();
after(()=>{db.close();rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100})});
test("Applications storefront: all 36 real catalog entries, existing account details, setup on one route and no mutation",{
 skip:mustRun("browser",!(chromium&&executablePath&&existsSync(executablePath))&&"Chromium not installed"),timeout:120_000
},async()=>{
 const root=fileURLToPath(new URL("../../web/",import.meta.url));
 const signup=await api.request("/auth/signup",{method:"POST",headers:{"content-type":"application/json",origin:process.env.PUBLIC_URL!,host:"bots.example.test"},body:JSON.stringify({name:"Owner",email:"market-owner@example.test",password:"password-1"})});
 assert.ok(signup.ok);const user=(await signup.json() as any).user;
 const cookie=signup.headers.get("set-cookie")!.split(";")[0];
 const pending=accounts.create(user.id,"gmail","work");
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
 function Root(){const modal=useStore(s=>s.modal);return React.createElement(React.Fragment,null,React.createElement(AppsView),modal?.kind==="connectors"?React.createElement(ConnectorsModal,{catalogId:modal.catalogId,onClose:()=>useStore.getState().openModal(null)}):null);}
 createRoot(document.getElementById("root")).render(React.createElement(Root));
 `;
 const vite=await createServer({root,logLevel:"error",server:{port:0},plugins:[{name:"market-fixture",resolveId(id){if(id==="/market-fixture.js")return root+"market-fixture.js"},load(id){if(id===root+"market-fixture.js")return fixture}}]});
 let browser:any;
 try{
  await vite.listen();browser=await chromium.launch({executablePath});const base=vite.resolvedUrls!.local[0]!;
  for(const width of [390,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:"en-US"});const writes:string[]=[];
   await page.route("**/*",async (r:any)=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==new URL(base).origin)return r.abort();
    if(url.pathname==="/__market")return r.fulfill({contentType:"text/html",body:'<div id="root"></div><script>window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/market-fixture.js"></script>'});
    if(!url.pathname.startsWith("/api/"))return r.continue();
    if(req.method()!=="GET"){writes.push(req.method()+" "+url.pathname);return r.fulfill({status:403,body:"no writes in fixture"});}
    const res=await api.request(url.pathname.slice(4)+url.search,{headers:{cookie,host:"bots.example.test",origin:process.env.PUBLIC_URL!,"x-sklubot-account":req.headers()["x-sklubot-account"]??user.id}});
    return r.fulfill({status:res.status,contentType:res.headers.get("content-type")??"application/json",body:await res.text()});
   });
   await page.goto(base+"__market");
   const cards=page.locator("[data-catalog-id]");
   await page.getByRole("heading",{name:"App marketplace"}).waitFor();
   await page.waitForFunction(()=>document.querySelectorAll("[data-catalog-id]").length===36);
   assert.equal(await cards.count(),36);
   const names=await cards.locator("h3").allTextContents();assert.ok(names.includes("Gmail")&&names.includes("Notion")&&names.includes("Google Sheets"));
   const gmail=page.locator('[data-catalog-id="native-gmail"]');
   assert.match(await gmail.innerText(),/0 ready \/ 1 accounts/,"pending account is not marked linked and verified");
   assert.equal(await gmail.locator(".is-ok").count(),0);
   await page.getByRole("button",{name:/^Productivity /}).click();
   assert.ok(await cards.count()>0&&await cards.count()<36);
   for(const c of await cards.allTextContents())assert.match(c,/Productivity/);
   await page.getByRole("button",{name:/^All /}).click();
   assert.equal(await cards.count(),36);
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
