import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { mustRun } from "./require-env.mjs";

const root=join(dirname(fileURLToPath(import.meta.url)),".."),entry="/workflow-debug-test.mjs";
let chromium;
try { ({chromium}=await import("playwright")); } catch {}
test("browser: safe test has its own request and ephemeral inputs/outputs, French and English", {
  skip:mustRun("SKLUBOT_REQUIRE_BROWSER",!chromium && "Playwright is not installed"), timeout:120_000
},async(t)=>{
  const {createServer}=await import("vite");
  const cacheDir=await mkdtemp(join(tmpdir(),"ollobu-workflow-debug-"));
  let vite,browser;
  t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true,maxRetries:3});});
  vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
    name:"workflow-test-panel",enforce:"pre",
    resolveId(id){if(id===entry)return "\0"+entry;},load(id){if(id!=="\0"+entry)return;return `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {WorkflowRunPanel} from "/src/components/WorkflowRunPanel.tsx";
      import {localeReady} from "/src/i18n/index.ts";
      localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(WorkflowRunPanel,{accountId:"owner",draftId:"demo",revision:3,dirty:false,disabled:false,blocks:[{id:"start",label:"Input"},{id:"out",label:"Output"}],onRun:()=>{}})));
    `;},
    configureServer(server){server.middlewares.use("/__test_workflow_debug",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__test_workflow_debug",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}
  }]});
  await vite.listen();browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
  for(const [locale,button,label,inputLabel,close] of [["fr-FR","Tester sans envoi","Test d'atelier","Entrée du bloc","Fermer le test"],["en-GB","Test without sending","Studio test","Block input","Close test"]]){
    const page=await browser.newPage({locale,viewport:{width:850,height:800}}),requests=[],errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/api/**",route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(path.endsWith("/runs"))return route.fulfill({json:{runs:[]}});
      requests.push({path,body:req.postDataJSON()});
      if(!path.endsWith("/test"))return route.fulfill({status:400,json:{error:"unexpected real run"}});
      return route.fulfill({json:{run:{id:"ephemeral",draftId:"demo",revision:3,source:"test",status:"ok",startedAt:1,endedAt:2,error:"",result:'{"n":7}',resultSha256:"fixture",steps:[{nodeId:"out",label:"Output",kind:"report",status:"ok",startedAt:1,ms:1,input:'{"n":7}',output:'{"n":7}'}]}}});
    });
    try {
      await page.goto(vite.resolvedUrls.local[0]+"__test_workflow_debug");
      await page.locator(".wf-run-until select").selectOption("out");
      await page.locator(".wf-run-input summary").click();
      await page.locator(".wf-run-input textarea").fill('{"n":7}');
      await page.getByRole("button",{name:button,exact:true}).click();
      const pane=page.getByRole("region",{name:label});await pane.waitFor();
      await pane.getByText(inputLabel,{exact:true}).click();
      assert.equal(await pane.locator("pre:visible").first().innerText(),'{"n":7}');
      assert.deepEqual(requests,[{path:"/api/workflow-drafts/demo/test",body:{expectedRevision:3,until:"out",input:{n:7}}}]);
      assert.equal(await page.locator(".wf-run-list li").count(),0);
      await pane.getByRole("button",{name:close,exact:true}).click();
      assert.equal(await pane.count(),0);assert.deepEqual(errors,[]);
    }finally{await page.close();}
  }
});
