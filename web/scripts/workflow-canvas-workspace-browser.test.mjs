import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const entry = "/workflow-entry-browser.mjs";
const stored = (id, label, ownerId="a") => ({ draft: { id, ownerId, version: 1, status: "draft", nodes: [{ id: "start", kind: "trigger", label }], edges: [] }, revision: 1, createdAt: 1, updatedAt: 1 });
const template = { id:"copy", name:"Model test", description:"A fixture", category:"Test", needs:[], nodes:[{id:"start",kind:"trigger",label:"Model test"}] };

test("Chromium: canvas palette, native connected node, inspector, persistence and explicit unavailable media", { timeout: 120000 }, async t => {
  const cacheDir = await mkdtemp(join(tmpdir(),"ollobu-workflow-entry-"));
  let vite, browser;
  t.after(async()=>{ await browser?.close(); await vite?.close(); await rm(cacheDir,{recursive:true,force:true}); });
  vite = await createServer({ root, cacheDir, logLevel:"error", server:{port:0}, plugins:[{
    name:"workflow-entry-browser", enforce:"pre",
    resolveId(id){if(id===entry)return "\0"+entry;},
    load(id){if(id!=="\0"+entry)return;return `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {WorkflowStudio} from "/src/components/WorkflowStudio.tsx";
      import {AppsTemplates} from "/src/components/AppsTemplates.tsx";
      import {useStore} from "/src/store.ts";
      import {localeReady} from "/src/i18n/index.ts";
      import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/shell.css"; import "/src/styles/destinations.css";
      document.documentElement.dataset.theme="dark";
      const user=id=>({id,name:id,email:id+"@example.test",locale:"en",emailUnverified:true});
      useStore.setState({user:user("a"),view:"apps",bots:{},workflowSelection:null,workflowDirty:false});
      window.switchWorkflowAccount=id=>useStore.getState().signedIn(user(id));
      function Harness(){const view=useStore(s=>s.view);return React.createElement(React.Fragment,null,
        React.createElement("button",{id:"go-apps",onClick:()=>useStore.getState().setView("apps")},"Apps"),
        React.createElement("button",{id:"go-workflow",onClick:()=>useStore.getState().setView("workflow")},"Workflows"),
        view==="apps"?React.createElement(AppsTemplates):React.createElement(WorkflowStudio));}
      localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(Harness)));
    `;},
    configureServer(server){server.middlewares.use("/__workflow_entry",async(_req,res)=>{
      res.setHeader("content-type","text/html");
      res.end(await server.transformIndexHtml("/__workflow_entry",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}
  }]});
  await vite.listen();
  browser = await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE, args:["--no-sandbox"]});
  const page = await browser.newPage({locale:"en-US",viewport:{width:1440,height:1000}});
  const errors=[], posts=[];
  const data = {a:[stored("wf_first","First saved")],b:[stored("wf_other","Other account","b")]};
  let copyCount=0, held=null, signalHeld=null;
  page.on("pageerror", e=>errors.push(e.message));
  await page.route("**/*",route=>new URL(route.request().url()).origin===new URL(vite.resolvedUrls.local[0]).origin?route.continue():route.abort());
  await page.route("**/api/**",async route=>{
    const req=route.request(), url=new URL(req.url()), method=req.method();
    const account=req.headers()["x-sklubot-account"] || "a";
    const own=data[account] || [];
    if(url.pathname==="/api/workflow-templates"&&method==="GET")return route.fulfill({json:{templates:[template]}});
    if(url.pathname==="/api/workflow-templates/use"&&method==="POST"){
      posts.push({account,path:url.pathname,body:req.postDataJSON()});
      const item=stored("wf_copy_"+(++copyCount),"Model copy "+copyCount,account);
      own.push(item);
      if(held){signalHeld?.();await held;}
      return route.fulfill({json:{item,template:{id:"copy",name:"Model test"}},status:201});
    }
    if(url.pathname==="/api/workflow-drafts"&&method==="POST"){
      const draft=req.postDataJSON();
      posts.push({account,path:url.pathname,body:draft});
      const item={draft,revision:1,createdAt:2,updatedAt:2};own.push(item);
      return route.fulfill({json:{item},status:201});
    }
    if(url.pathname.startsWith("/api/workflow-drafts/")&&method==="PUT"){
      const body=req.postDataJSON(); const idx=own.findIndex(i=>i.draft.id===body.draft.id);
      assert.equal(body.expectedRevision,own[idx].revision);
      const item={...own[idx],draft:body.draft,revision:body.expectedRevision+1}; own[idx]=item;
      return route.fulfill({json:{item}});
    }
    if(url.pathname==="/api/workflow-drafts"&&method==="GET")return route.fulfill({json:{drafts:own}});
    if(url.pathname==="/api/workflow-draft-agents")return route.fulfill({json:{ids:[]}});
    if(url.pathname==="/api/workflow-credentials")return route.fulfill({json:{credentials:[]}});
    if(url.pathname==="/api/workflow-approvals")return route.fulfill({json:{approvals:[]}});
    const runtime=url.pathname.match(/^\/api\/workflow-drafts\/([^/]+)\/runtime$/);
    if(runtime)return route.fulfill({json:{workflowId:runtime[1],revision:1,observedAt:1,chantierId:null,chantierStatus:null,state:"unlinked",nodes:[],transfers:[]}});
    if(url.pathname.endsWith("/runs"))return route.fulfill({json:{runs:[]}});
    return route.fulfill({json:{}});
  });
  await page.goto(vite.resolvedUrls.local[0]+"__workflow_entry");
  await page.locator("#go-workflow").click();
  await page.getByRole("button",{name:/First saved/}).click();
  const canvas=page.locator(".wf-rf");
  await canvas.waitFor();
  const add=page.getByRole("button",{name:"Add node",exact:true});
  await add.click({timeout:3000});
  const search=page.getByRole("searchbox",{name:"Search nodes"});
  await search.fill("condition");
  await page.getByRole("button",{name:"Condition",exact:true}).click();
  await page.locator('.react-flow__node').nth(1).waitFor();
  assert.equal(await page.locator('.react-flow__edge').count(),1);
  assert.equal(await page.locator('.wf-node-inspector').isVisible(),true);
  const field=page.locator('.wf-step:not([hidden]) input').first();
  await field.fill("Check my result");
  const saved=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("workflow-drafts"));
  await page.getByRole("button",{name:"Save",exact:true}).click(); await saved;
  assert.equal(data.a[0].draft.nodes[1].label,"Check my result");
  assert.equal(data.a[0].draft.nodes[1].kind,"condition");
  assert.equal(data.a[0].draft.edges[0].target,data.a[0].draft.nodes[1].id);
  await page.getByRole("button",{name:"Close inspector",exact:true}).click();
  assert.equal(await page.locator('.wf-node-inspector').isVisible(),false);
  const initialZoom=await page.locator(".wf-zoom-dock span").innerText();
  await page.getByRole("button",{name:"Zoom in",exact:true}).click();
  await page.waitForFunction(old=>document.querySelector(".wf-zoom-dock span")?.textContent!==old,initialZoom);
  await page.getByRole("button",{name:"Fit",exact:true}).click();
  await add.click();
  if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"workspace-desktop.png"),fullPage:true});
  await search.fill("video");
  assert.equal(await page.getByRole("button",{name:/Video/}).isDisabled(),true);
  await search.press("Escape");
  assert.equal(await search.isVisible(),false);
  await page.setViewportSize({width:390,height:844});
  await add.click();
  if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"workspace-mobile.png"),fullPage:true});
  assert.ok(await canvas.evaluate(el=>el.getBoundingClientRect().width <= innerWidth));
  if(process.env.WORKFLOW_SCREENSHOT_DIR){
    await page.evaluate(async()=>{const {setLocale}=await import('/src/i18n/index.ts');await setLocale('fr');document.querySelector('#go-apps').style.display='none';document.querySelector('#go-workflow').style.display='none';});
    await page.getByRole('searchbox',{name:'Rechercher des nœuds'}).waitFor();
    await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,'studio-workflow-mobile-fr.png'),fullPage:true});
    await page.setViewportSize({width:1365,height:850});
    await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,'studio-workflow-bureau-fr.png'),fullPage:true});
  }
  assert.deepEqual(errors,[]);
});
