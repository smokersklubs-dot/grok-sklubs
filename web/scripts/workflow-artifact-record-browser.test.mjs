import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join,dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy,mustRun } from "./require-env.mjs";
let chromium;try{({chromium}=await import("playwright"));}catch{}
const root=join(dirname(fileURLToPath(import.meta.url)),".."),entry="/wf-record.test.mjs";
test("real record editor offers only private creations and drafts get/upsert without writing",{skip:mustRun("SKLUBOT_REQUIRE_BROWSER",browserWhy(chromium)),timeout:90000},async t=>{
 const {createServer}=await import("vite"),cacheDir=await mkdtemp(join(tmpdir(),"ollobu-wf-record-ui-"));let vite,browser;
 t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true,maxRetries:3});});
 vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{name:"record-fixture",enforce:"pre",resolveId(id){if(id===entry)return "\0"+entry;},load(id){if(id!=="\0"+entry)return;return `import React,{useState} from "react";import {createRoot} from "react-dom/client";import {WorkflowArtifactRecordEditor,NEW_ARTIFACT_RECORD} from "/src/components/WorkflowArtifactRecordEditor.tsx";import {localeReady} from "/src/i18n/index.ts";function Demo(){const [op,setOp]=useState(NEW_ARTIFACT_RECORD),[id,setId]=useState("a");return React.createElement(React.Fragment,null,React.createElement("button",{onClick:()=>setId("b")},"Switch"),React.createElement(WorkflowArtifactRecordEditor,{accountId:id,operation:op,active:true,disabled:false,onApply:setOp,onRemove:()=>{}}),React.createElement("pre",{id:"op"},JSON.stringify(op)))}localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(Demo)));`;},configureServer(server){server.middlewares.use("/__wf_record",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__wf_record",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}}]});await vite.listen();browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});const page=await browser.newPage({locale:"fr-FR"});const seen=[];
 await page.route("**/api/**",async r=>{const req=r.request(),account=req.headers()["x-sklubot-account"];seen.push({account,method:req.method(),path:new URL(req.url()).pathname});if(new URL(req.url()).pathname!=="/api/pages")return r.fulfill({status:404,json:{error:"fixture"}});return r.fulfill({json:{pages:[{token:account+"-private",title:account+" private",artifact:true,visibility:"private"},{token:"public",title:"Public",artifact:true,visibility:"link"},{token:"site",title:"Site",artifact:false,visibility:"private"}]}});});
 await page.goto(vite.resolvedUrls.local[0]+"__wf_record");await page.getByRole("option",{name:"a private"}).waitFor({state:"attached"});
 assert.equal(await page.getByRole("option",{name:"Public"}).count(),0);assert.equal(await page.getByRole("option",{name:"Site"}).count(),0);
 const selects=page.locator("fieldset select");await selects.nth(0).selectOption("a-private");await selects.nth(1).selectOption("upsert");const fields=page.locator("fieldset input");await fields.nth(0).fill("contacts");await fields.nth(1).fill("/id");await fields.nth(2).fill("/contact");await fields.nth(3).fill("/revision");
 assert.deepEqual(JSON.parse(await page.locator("#op").innerText()),{kind:"artifact_record",mode:"upsert",pageToken:"a-private",collection:"contacts",keyPath:"/id",valuePath:"/contact",expectedRevisionPath:"/revision"});
 await page.getByRole("button",{name:"Switch"}).click();await page.getByRole("option",{name:"b private"}).waitFor({state:"attached"});assert.equal(await page.getByRole("option",{name:"a private"}).count(),0);assert.equal(await selects.nth(0).inputValue(),"");
 assert.ok(seen.some(x=>x.account==="a")&&seen.some(x=>x.account==="b"));assert.ok(seen.every(x=>x.method==="GET"&&x.path==="/api/pages"));
});
