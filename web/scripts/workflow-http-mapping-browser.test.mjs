import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";
const root=dirname(dirname(fileURLToPath(import.meta.url))),entry="/__mapping-test.mjs";
test("Chromium: actual HTTP editor maps a scoped observed typed result, and refuses stale samples",{timeout:120000},async t=>{
  const cacheDir=await mkdtemp(join(tmpdir(),"ollobu-http-mapping-"));
  let vite,browser;
  t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true})});
  vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
    name:"http-mapping-test",enforce:"pre",
    resolveId(id){if(id===entry)return "\0"+id},
    load(id){if(id!=="\0"+entry)return;return `
      import React,{useState} from "react";
      import {createRoot} from "react-dom/client";
      import {WorkflowHttpEditor} from "/src/components/WorkflowHttpEditor.tsx";
      import {workflowUpstream} from "/src/components/workflowUpstream.ts";
      import {localeReady} from "/src/i18n/index.ts";
      const draft={id:"wf_a",ownerId:"a",nodes:[{id:"start",kind:"trigger",label:"Previous block"},{id:"out",kind:"action",label:"Send result",config:{operation:{kind:"http",method:"POST",url:"https://api.example.test/v1"}}}],edges:[{id:"e",source:"start",target:"out"}]};
      const run={draftId:"wf_a",revision:1,steps:[{nodeId:"start",label:"Previous block",status:"ok",fields:[{path:"/quantity",type:"nombre",sample:"12345"}],output:'{"quantity":12345}'}]};
      window.applied=[];
      function Harness(){const [sample,setSample]=useState(run);window.invalidate=()=>setSample({...run,revision:0});
      return React.createElement(WorkflowHttpEditor,{config:draft.nodes[1].config,keys:[],disabled:false,upstream:workflowUpstream(draft,draft,1,"out",sample),onApply:c=>window.applied.push(c)});}
      localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(Harness)));
    `;},
    configureServer(server){server.middlewares.use("/__mapping_test",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__mapping_test",`<div id="root"></div><script type="module" src="${entry}"></script>`))})}
  }]});
  await vite.listen();
  browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
  const page=await browser.newPage({locale:"en-US"}),errors=[],network=[];
  page.on("pageerror",e=>errors.push(e.message));
  const origin=new URL(vite.resolvedUrls.local[0]).origin;
  await page.route("**/*",route=>{if(new URL(route.request().url()).origin===origin)return route.continue();network.push(route.request().url());return route.abort()});
  await page.goto(vite.resolvedUrls.local[0]+"__mapping_test");
  const map=page.locator("section.wf-http-mapping"),ref="{{#start/quantity}}";
  await map.locator("select").first().selectOption(ref);
  assert.match(await map.innerText(),/12345/);
  const parameterName=map.getByRole("textbox",{name:"Parameter or key name",exact:true});
  await parameterName.fill("quantity");
  await map.getByRole("button").click();
  assert.equal(await page.locator(".wf-http-url input").inputValue(),"https://api.example.test/v1?quantity="+ref);
  await map.locator("select").nth(1).selectOption("json");
  assert.equal(await map.getByRole("checkbox",{name:"Validate the observed type before sending",exact:true}).isChecked(),true);
  await parameterName.fill("count");
  await map.getByRole("button").click();
  await page.locator(".wf-http > button").last().click();
  const [applied]=await page.evaluate(()=>window.applied);
  assert.equal(applied.operation.url,"https://api.example.test/v1?quantity="+ref);
  assert.deepEqual(applied.operation.body,{mode:"json",value:{count:ref}});
  assert.deepEqual(applied.operation.requiredFields,[{path:"/count",type:"number"}]);
  assert.doesNotMatch(JSON.stringify(applied),/12345/);
  await page.evaluate(()=>window.invalidate());
  await map.locator("select").first().waitFor({state:"detached"});
  await page.locator(".wf-http > button").last().click();
  assert.equal(await page.evaluate(()=>window.applied.length),1);
  assert.equal(await page.locator(".wf-http p[role=alert]").isVisible(),true);
  await page.reload();
  await page.locator(".wf-http .wf-connection-controls select").first().selectOption("GET");
  const advanced=page.locator("details.wf-http-mapping");
  await advanced.locator("summary").click();
  await advanced.getByLabel("Read multiple pages (GET)").check();
  await advanced.getByLabel("Cursor parameter").fill("page_cursor");
  await advanced.getByLabel("Next cursor path").fill("/next");
  await advanced.getByLabel("Result list path").fill("/records");
  await advanced.getByLabel("Maximum pages").fill("3");
  await page.locator(".wf-http > button").last().click();
  const [paged]=await page.evaluate(()=>window.applied);
  assert.deepEqual(paged.operation.pagination,{cursorParam:"page_cursor",nextCursorPath:"/next",itemsPath:"/records",maxPages:3});
  assert.equal(paged.operation.method,"GET");
  assert.deepEqual(errors,[]);
  assert.deepEqual(network,[]);
});
