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

test("Chromium: companion proposes, previews, rejects, applies and saves only explicitly", { timeout: 120000 }, async t => {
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
      import "/src/styles/fonts.css"; import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/shell.css";
      import "/src/styles/chat.css"; import "/src/styles/panels.css"; import "/src/styles/today.css"; import "/src/styles/signature.css";
      import "/src/styles/xfield-unified.css"; import "/src/styles/adaptive.css"; import "/src/components/SimpleMode.css"; import "/src/styles/phone-bar.css";
      import "/src/styles/destinations.css"; import "/src/styles/premium.css"; import "/src/styles/atelier.css"; import "/src/styles/rtl.css";
      document.documentElement.dataset.theme="dark";
      const user=id=>({id,name:id,email:id+"@example.test",locale:"en",emailUnverified:true});
      useStore.setState({user:user("a"),view:"apps",bots:{bot:{id:"bot",kind:"agent",name:"Jiren",shape:"circle",color:"indigo",primary:true,access:null,model:"trial",character:{companion:"boule-violet"},generation:1}},workflowSelection:null,workflowDirty:false});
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
  const errors=[], posts=[];let proposals=0,saves=0,stops=0;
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
      saves++;const body=req.postDataJSON(); const idx=own.findIndex(i=>i.draft.id===body.draft.id);
      assert.equal(body.expectedRevision,own[idx].revision);
      const item={...own[idx],draft:body.draft,revision:body.expectedRevision+1}; own[idx]=item;
      return route.fulfill({json:{item}});
    }
    if(url.pathname==="/api/workflow-drafts"&&method==="GET")return route.fulfill({json:{drafts:own}});
    if(url.pathname==="/api/workflow-draft-agents")return route.fulfill({json:{ids:["bot"]}});
    if(url.pathname.endsWith("/companion-proposal")&&method==="POST"){proposals++;const b=req.postDataJSON();assert.equal(b.botId,"bot");assert.equal(b.consent,true);assert.equal(b.expectedRevision,own[0].revision);return route.fulfill({json:{requestId:b.requestId,draftId:own[0].draft.id,revision:b.expectedRevision,botId:b.botId,externalExecution:false,persisted:false,proposal:{message:"Review the approval",operations:[{op:"add",id:"approval",kind:"approval",label:"Owner approval"},{op:"link",id:"edge",source:"start",target:"approval"}]}}});}
    if(url.pathname.includes("/companion-proposal/")&&method==="DELETE"){stops++;return route.fulfill({json:{cancelRequested:true}});}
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

  await page.getByRole("button",{name:"Companion",exact:true}).click();
  const panel=page.getByRole("complementary",{name:"Workflow companion"});
  await panel.waitFor();
  await panel.getByRole("checkbox").check();
  await panel.getByRole("textbox").fill("Add an approval");
  await panel.getByRole("button",{name:"Propose",exact:true}).click();
  await page.getByText("Review the approval").waitFor();
  await page.locator(".react-flow__node").nth(1).waitFor();
  assert.equal(data.a[0].draft.nodes.length,1);assert.equal(saves,0);
  assert.equal(await page.locator(".react-flow__edge").count(),1);
  await panel.getByRole("button",{name:"Reject",exact:true}).click();
  await page.locator(".react-flow__node").nth(1).waitFor({state:"detached"});
  await panel.getByRole("textbox").fill("Add an approval again");
  await panel.getByRole("button",{name:"Propose",exact:true}).click();
  await panel.getByRole("button",{name:"Apply to draft",exact:true}).waitFor();
  if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"workflow-companion-preview.png"),fullPage:true});
  await panel.getByRole("button",{name:"Apply to draft",exact:true}).click();
  assert.equal(data.a[0].draft.nodes.length,1);assert.equal(saves,0);
  await page.getByRole("button",{name:"Save",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector(".wf-compact-state")?.textContent?.includes("2"));
  assert.equal(saves,1);assert.equal(data.a[0].draft.nodes.length,2);assert.equal(proposals,2);
  assert.equal(data.a[0].draft.nodes[1].kind,"approval");
  assert.equal(data.a[0].draft.edges[0].target,"approval");
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Fit",exact:true}).click();
  await page.waitForTimeout(300);
  assert.equal(await panel.isVisible(),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.WORKFLOW_SCREENSHOT_DIR,"workflow-companion-mobile.png"),fullPage:true});
  // Integrated inspector and companion share a single context area, no overlapping hidden controls.
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole("button",{name:"Fit",exact:true}).click();
  await page.locator('.react-flow__node').filter({hasText:"Owner approval"}).click();
  await page.getByTestId("wf-rich-inspector").waitFor();
  assert.equal(await panel.isVisible(),false);
  assert.equal(await page.getByRole("tab",{name:"Configuration",exact:true}).isVisible(),true);
  assert.equal(saves,1);
  await page.getByRole("button",{name:"Companion",exact:true}).click();
  await panel.waitFor();assert.equal(await page.getByTestId("wf-rich-inspector").isVisible(),false);
  assert.deepEqual(errors.filter(x=>!x.includes("ResizeObserver")),[]);
});
