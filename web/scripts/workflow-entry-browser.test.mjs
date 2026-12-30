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

test("Chromium: one editor, exact Apps copy, import, blank, concurrent entry, dirty exit and account switch", { timeout: 120000 }, async t => {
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
    if(url.pathname==="/api/workflow-drafts"&&method==="GET")return route.fulfill({json:{drafts:own}});
    if(url.pathname==="/api/workflow-draft-agents")return route.fulfill({json:{ids:[]}});
    if(url.pathname==="/api/workflow-credentials")return route.fulfill({json:{credentials:[]}});
    if(url.pathname==="/api/workflow-approvals")return route.fulfill({json:{approvals:[]}});
    const runtime=url.pathname.match(/^\/api\/workflow-drafts\/([^/]+)\/runtime$/);
    if(runtime)return route.fulfill({json:{workflowId:runtime[1],revision:1,observedAt:1,chantierId:null,chantierStatus:null,state:"unlinked",nodes:[],transfers:[]}});
    if(url.pathname.endsWith("/runs"))return route.fulfill({json:{runs:[]}});
    return route.fulfill({json:{}});
  });
  const selected=()=>page.locator(".wf-list-item.is-active strong");
  const editor=()=>page.locator(".wf-editor");
  const choose=()=>page.getByRole("button",{name:"New workflow",exact:true});
  await page.goto(vite.resolvedUrls.local[0]+"__workflow_entry");
  const copy=page.getByRole("button",{name:"Use this template — Model test"});
  await copy.waitFor();
  // Same tick, not two sequential UI events where React already disabled the button.
  await copy.evaluate(b=>{b.click();b.click();});
  await selected().filter({hasText:"Model copy 1"}).waitFor();
  assert.equal(posts.length,1);
  assert.equal(await selected().innerText(),"Model copy 1");
  assert.equal(await editor().locator(".wf-step input").first().inputValue(),"Model copy 1");
  // Blank and import use the same editor and server creation route; opening one chooser never creates anything.
  await choose().click();
  assert.equal(posts.length,1);
  const blank=page.getByRole("button",{name:"Manual start (draft)",exact:true});
  await blank.evaluate(b=>{b.click();b.click();});
  await selected().filter({hasText:"Manual start (draft)"}).waitFor();
  assert.equal(posts.length,2);
  assert.equal(posts[1].body.ownerId,"a");
  await choose().click();
  const imported={format:"sklubot-workflow",version:1,nodes:[{id:"start",kind:"trigger",label:"Imported proof"}],edges:[]};
  await page.locator('.wf-actions input[type=file]').setInputFiles({name:"workflow.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(imported))});
  await selected().filter({hasText:"Imported proof"}).waitFor();
  assert.equal(posts.length,3);
  assert.notEqual(posts[1].body.id,posts[2].body.id);
  // Current draft is not silently discarded and generic navigation reopens the same saved draft.
  await page.locator('.react-flow__node[data-id="start"]').click();
  const field=editor().locator(".wf-step input").first();
  await field.fill("Unsaved proof");
  assert.equal(await choose().isDisabled(),true);
  page.once("dialog", d=>d.dismiss());
  await page.locator("#go-apps").click();
  assert.equal(await field.inputValue(),"Unsaved proof");
  page.once("dialog", d=>d.accept());
  await page.locator("#go-apps").click();
  await copy.waitFor();
  await page.locator("#go-workflow").click();
  await selected().filter({hasText:"Imported proof"}).waitFor();
  assert.equal(await editor().locator(".wf-step input").first().inputValue(),"Imported proof");
  // The actual signedIn action resets selection when the account changes (unverified fixture keeps it isolated).
  await page.evaluate(()=>window.switchWorkflowAccount("b"));
  await page.getByRole("button",{name:/Other account/}).waitFor();
  assert.equal(await page.locator(".wf-list-item.is-active").count(),0);
  assert.equal(await page.getByText("Imported proof",{exact:true}).count(),0);
  // Delay account B creation then switch back to A; late B response cannot route or reveal B draft.
  await page.locator("#go-apps").click();
  await copy.waitFor();
  let release, reached;
  const waiting=new Promise(r=>{reached=r;});
  held=new Promise(r=>{release=r;});
  signalHeld=reached;
  await copy.click(); await waiting;
  await page.evaluate(()=>window.switchWorkflowAccount("a"));
  const lateResponse=page.waitForResponse(r=>r.url().endsWith("/api/workflow-templates/use")&&r.request().headers()["x-sklubot-account"]==="b");
  release(); held=null; await lateResponse;
  await page.locator("#go-workflow").click();
  await page.getByRole("button",{name:/First saved/}).waitFor();
  assert.equal(await page.getByText("Other account",{exact:true}).count(),0);
  assert.equal(await page.getByText("Model copy 2",{exact:true}).count(),0);
  assert.equal(await page.locator(".wf-list-item.is-active").count(),0);
  assert.equal(posts.length,4);
  assert.deepEqual(errors,[]);
});
