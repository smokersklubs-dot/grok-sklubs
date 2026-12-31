import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { createServer } from "vite";

const root=dirname(dirname(fileURLToPath(import.meta.url))), entry="/workflow-inspector-browser.mjs";
const now=Date.now();
const draft={id:"wf_inspect",ownerId:"a",version:1,status:"draft",nodes:[
  {id:"start",kind:"trigger",label:"Order input",config:{input:{customer:"Ada",count:2}},position:{x:24,y:24}},
  {id:"data",kind:"action",label:"Read customer",config:{operation:{kind:"select",path:"/count"}},position:{x:244,y:24}},
  {id:"http",kind:"action",label:"Read service",config:{operation:{kind:"http",method:"GET",url:"https://fixture.invalid/data",retries:0,timeoutMs:1000}},position:{x:464,y:24}},
  {id:"report",kind:"report",label:"Final output",position:{x:684,y:24}}
],edges:[{id:"e1",source:"start",target:"data"},{id:"e2",source:"data",target:"http"},{id:"e3",source:"http",target:"report"}]};
const stored={draft,revision:1,createdAt:1,updatedAt:1};
const agentDraft={id:"wf_agent",ownerId:"a",version:1,status:"draft",nodes:[{id:"start",kind:"trigger",label:"Agent workflow"},{id:"agent",kind:"agent",label:"Unassigned agent"}],edges:[{id:"e",source:"start",target:"agent"}]};
const receipts={
 id:"run_saved",draftId:draft.id,revision:1,source:"manual",status:"error",startedAt:now,endedAt:now+50,result:null,error:"Fixture failure",resultSha256:null,
 steps:[
 {nodeId:"start",label:"Order input",kind:"trigger",status:"ok",startedAt:now,ms:1,output:'{"customer":"Ada","count":2}',fields:[{path:"/customer",type:"texte",sample:"Ada"},{path:"/count",type:"nombre",sample:"2"}]},
 {nodeId:"data",label:"Read customer",kind:"action",status:"ok",startedAt:now,ms:2,input:'{"customer":"Ada","count":2}',output:'2',fields:[{path:"",type:"nombre",sample:"2"}]},
 {nodeId:"http",label:"Read service",kind:"action",status:"error",startedAt:now,ms:47,error:"Fixture timeout; outcome uncertain",uncertain:true,partial:true,output:'{"partial":"fixture"}',attempts:[{attempt:1,status:null,ms:47,error:"timeout"}]}
 ]};
const testRun=revision=>({id:"run_test",draftId:draft.id,revision,source:"test",status:"ok",startedAt:now,endedAt:now+3,result:'"Ada"',error:"",resultSha256:null,steps:[{...receipts.steps[0]},{...receipts.steps[1],output:'"Ada"',fields:[{path:"",type:"texte",sample:"Ada"}]}]});
test("Chromium: native inspector receipt and mapping, retained form, revision scope, explicit targeted test and mobile", {timeout:120000}, async t=>{
 const cacheDir=await mkdtemp(join(tmpdir(),"ollobu-inspector-"));let vite,browser;
 t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true});});
 vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
  name:"inspector-fixture",enforce:"pre",
  resolveId(id){if(id===entry)return "\0"+entry;},
  load(id){if(id!=="\0"+entry)return;return `
    import React from "react";import {createRoot} from "react-dom/client";
    import {WorkflowStudio} from "/src/components/WorkflowStudio.tsx";
    import {useStore} from "/src/store.ts";import {localeReady} from "/src/i18n/index.ts";
    import "/src/styles/fonts.css";import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/shell.css";import "/src/styles/chat.css";import "/src/styles/panels.css";import "/src/styles/today.css";import "/src/styles/signature.css";import "/src/styles/xfield-unified.css";import "/src/styles/adaptive.css";import "/src/components/SimpleMode.css";import "/src/styles/phone-bar.css";import "/src/styles/destinations.css";import "/src/styles/premium.css";import "/src/styles/atelier.css";import "/src/styles/rtl.css";
    document.documentElement.dataset.theme="dark";
    const user=id=>({id,name:id,email:id+"@example.test",locale:"en",emailUnverified:true});
    useStore.setState({user:user("a"),view:"workflow",bots:{},workflowSelection:null,workflowDirty:false});
    window.switchInspectorAccount=id=>useStore.getState().signedIn(user(id));
    localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(WorkflowStudio)));
  `;},
  configureServer(server){server.middlewares.use("/__inspector",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__inspector",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}
 }]});
 await vite.listen();browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const page=await browser.newPage({locale:"en-US",viewport:{width:1440,height:1000}});
 const base=vite.resolvedUrls.local[0],origin=new URL(base).origin,errors=[],writes=[],unexpected=[];
 let own=[structuredClone(stored),{draft:agentDraft,revision:1,createdAt:1,updatedAt:1}];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await page.route("**/api/**",async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method(),account=req.headers()["x-sklubot-account"]||"a";
  const path=url.pathname;
  if(path==="/api/workflow-drafts"&&method==="GET")return route.fulfill({json:{drafts:account==="a"?own:[]}});
  if(path==="/api/workflow-draft-agents")return route.fulfill({json:{ids:[]}});
  if(path==="/api/workflow-credentials")return route.fulfill({json:{credentials:[]}});
  if(path==="/api/workflow-templates")return route.fulfill({json:{templates:[]}});
  if(path==="/api/workflow-approvals")return route.fulfill({json:{approvals:[]}});
  const runtime=path.match(/^\/api\/workflow-drafts\/([^/]+)\/runtime$/);
  if(runtime)return route.fulfill({json:{workflowId:runtime[1],revision:own.find(i=>i.draft.id===runtime[1])?.revision??1,observedAt:1,chantierId:null,chantierStatus:null,state:"unlinked",nodes:[],transfers:[]}});
  if(path.endsWith("/runs"))return route.fulfill({json:{runs:path.includes(draft.id)&&account==="a"?[receipts]:[]}});
  if(path==="/api/workflow-ops/preview"&&method==="POST")return route.fulfill({json:{ok:true,value:"Fixture preview"}});
  if(path===`/api/workflow-drafts/${draft.id}`&&method==="PUT"){
   const body=req.postDataJSON();writes.push({path,body});assert.equal(body.expectedRevision,own[0].revision);
   const item={...own[0],draft:body.draft,revision:body.expectedRevision+1};own[0]=item;return route.fulfill({json:{item}});
  }
  if(path===`/api/workflow-drafts/${draft.id}/test`&&method==="POST"){
   const body=req.postDataJSON();writes.push({path,body});return route.fulfill({json:{run:testRun(body.expectedRevision)}});
  }
  if(method!=="GET")unexpected.push({path,method});
  return route.fulfill({json:{}});
 });
 await page.goto(base+"__inspector");
 await page.locator(".wf-list-item").filter({hasText:"Order input"}).click();
 const pane=page.getByTestId("wf-rich-inspector"), tabs=pane.locator(".wf-inspector-tabs");
 const choose=async(id)=>{await page.locator(`.react-flow__node[data-id="${id}"]`).click();await pane.waitFor();};
 const isTab=async(name)=>assert.equal(await tabs.getByRole("tab",{name,exact:true}).getAttribute("aria-selected"),"true");
 const current=()=>pane.locator(".wf-step:not([hidden])");
 await choose("data");await isTab("Configuration");
 const field=current().getByLabel("Field",{exact:true});
 await field.fill("/unapplied");await tabs.getByRole("tab",{name:"Inputs"}).click();
 const inputs=pane.getByRole("tabpanel",{name:"Inputs"});await inputs.getByText("Recorded execution",{exact:false}).first().waitFor();
 assert.match(await inputs.innerText(),/\/customer/);assert.match(await inputs.innerText(),/"customer":"Ada"/);
 await tabs.getByRole("tab",{name:"Inputs"}).press("ArrowRight");await isTab("Output");
 const output=pane.getByRole("tabpanel",{name:"Output"});assert.equal((await output.locator("pre").first().innerText()).trim(),"2");
 if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"inspector-desktop-output.png")});
 await tabs.getByRole("tab",{name:"Output"}).press("Home");await isTab("Configuration");
 assert.equal(await field.inputValue(),"/unapplied");
 assert.equal(writes.length,0);
 // Recorded failure is explicit; no stale success inferred.
 await choose("http");await tabs.getByRole("tab",{name:"Output"}).click();
 assert.match(await output.innerText(),/Fixture timeout/);assert.match(await output.innerText(),/Uncertain result/);assert.match(await output.innerText(),/Partial preview/);
 await choose("report");await tabs.getByRole("tab",{name:"Output"}).click();
 assert.match(await output.innerText(),/No receipt/);
 // Choose an observed field through the existing native editor and keep revision contract.
 await choose("data");await tabs.getByRole("tab",{name:"Inputs"}).click();
 await inputs.getByRole("button",{name:"Choose fields in configuration"}).click();
 await field.focus();await current().locator(".wf-field").filter({hasText:"/customer"}).click();assert.equal(await field.inputValue(),"/customer");
 await current().getByRole("button",{name:"Apply the settings"}).click();
 assert.equal(await pane.getByRole("button",{name:"Prepare a test up to this block"}).isDisabled(),true);
 await page.getByRole("button",{name:"Save",exact:true}).click();
 await page.waitForFunction(()=>document.querySelector(".wf-editor-head")!==null); // wait for actual save below
 await pane.getByRole("button",{name:"Prepare a test up to this block"}).waitFor();
 for(let i=0;i<50&&own[0].revision!==2;i++)await page.waitForTimeout(100);
 assert.equal(own[0].draft.nodes[1].config.operation.path,"/customer");assert.equal(own[0].revision,2);assert.equal(writes.length,1);
 // Old receipt unavailable on changed revision; prepared test is just navigation.
 await tabs.getByRole("tab",{name:"Output"}).click();assert.match(await output.innerText(),/No receipt/);
 await pane.getByRole("button",{name:"Prepare a test up to this block"}).click();
 assert.equal(writes.length,1);
 const until=page.getByLabel("How far to run");await until.waitFor();assert.equal(await until.inputValue(),"data");
 await page.getByRole("button",{name:"Test without sending",exact:true}).click();
 await page.getByText("Studio test",{exact:true}).first().waitFor();
 assert.equal(writes.length,2);assert.match(writes[1].path,/\/test$/);assert.equal(writes[1].body.until,"data");assert.equal(writes[1].body.expectedRevision,2);
 await page.getByRole("button",{name:"Editor",exact:true}).click();
 await tabs.getByRole("tab",{name:"Output"}).click();
 assert.match(await output.innerText(),/Studio test, not a live execution/);assert.equal((await output.locator("pre").first().innerText()).trim(),'"Ada"');
 // Basic keyboard navigation and native role, actual mobile layout.
 await page.setViewportSize({width:390,height:844});await pane.scrollIntoViewIfNeeded();
 const metrics=await page.evaluate(()=>{const p=document.querySelector(".wf-rich-inspector"),r=p.getBoundingClientRect();return {w:r.width,view:innerWidth,scroll:p.scrollWidth,client:p.clientWidth};});
 assert(metrics.w<=metrics.view&&metrics.scroll<=metrics.client+1,JSON.stringify(metrics));
 assert.equal(await tabs.getByRole("tab",{name:"Output"}).isVisible(),true);
 if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"inspector-mobile-test.png")});
 await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>document.documentElement.removeAttribute("data-theme"));
 if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"inspector-light-output.png")});
 // A native agent graph cannot use direct test; no action launched.
 await page.getByRole("button",{name:/^All workflows\s+2$/i}).click();
 await page.locator(".wf-list-item").filter({hasText:"Agent workflow"}).click();await choose("agent");
 assert.equal(await pane.getByRole("button",{name:"Prepare a test up to this block"}).isDisabled(),true);
 assert.match(await pane.innerText(),/Direct testing is unavailable/);
 assert.equal(writes.length,2);assert.deepEqual(unexpected,[]);
 assert.deepEqual(errors.filter(e=>!e.includes("ResizeObserver")),[]);
});
