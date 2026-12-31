import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {test} from "node:test";
import {mustRun} from "./require-env.mjs";
const root=join(dirname(fileURLToPath(import.meta.url)),".."),entry="/workflow-connector-form-test.mjs";
let chromium;try{({chromium}=await import("playwright"));}catch{}
test("browser: real inspector guides typed read binding, does not trust a stale preflight, writes stay unavailable",{skip:mustRun("SKLUBOT_REQUIRE_BROWSER",!chromium&&"Playwright is not installed"),timeout:120_000},async(t)=>{
 const {createServer}=await import("vite"),cacheDir=await mkdtemp(join(tmpdir(),"ollobu-connector-browser-"));
 let vite,browser;
 t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true,maxRetries:3});});
 vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
  name:"workflow-connector-form-test",enforce:"pre",resolveId(id){if(id===entry)return "\0"+entry;},load(id){if(id!=="\0"+entry)return;return `
  import React,{useState} from "react";import {createRoot} from "react-dom/client";
  import {WorkflowConnectorInspector} from "/src/components/WorkflowConnectorInspector.tsx";import {localeReady} from "/src/i18n/index.ts";
  function Demo(){const [acct,setAcct]=useState("a"),[bound,setBound]=useState(null),[fixed,setFixed]=useState(false);return React.createElement(React.Fragment,null,
  React.createElement("button",{onClick:()=>setAcct(x=>x==="a"?"b":"a")},"Switch account"),
  React.createElement("button",{onClick:()=>setFixed(true)},"Fixed action"),
  React.createElement(WorkflowConnectorInspector,{accountId:acct,agents:[{id:"bot",name:"Agent"}],disabled:false,actions:[{id:"step",label:"Step"}],preferredTarget:fixed?"step":"",onBind:(id,config)=>setBound({account:acct,id,config})}),
  React.createElement("pre",{id:"bound"},bound?JSON.stringify(bound):""));}
  localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(Demo)));
  `;},configureServer(server){server.middlewares.use("/__test_connector_form",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__test_connector_form",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}
 }]});
 await vite.listen();browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
 const page=await browser.newPage({locale:"fr-FR",viewport:{width:950,height:900}}),errors=[],requests=[];
 page.setDefaultTimeout(12000);
 page.on("pageerror",e=>errors.push(e.message));
 const read={id:"read",connectionId:"fixture-connection",connectionName:"Fixture",connectionState:"configured",adapter:"native",operation:"read",schemaHash:"hash",effect:"read-declared",executionAuthorized:false};
 const write={...read,id:"write",operation:"write",effect:"write-declared"};
 const pilot={...write,id:"pilot",operation:"mail_label",workflowWrite:{kind:"connector_write",state:"pilot-unverified",requiresApproval:true,executionAuthorized:false,fields:[{name:"id",type:"string",required:true},{name:"add",type:"array",required:true}],restriction:"gmail-user-label-add-only"}};
 const mcp={...read,id:"mcp",connectionId:"mcp-fixture",connectionName:"Équipe MCP",adapter:"mcp-remote",operation:"read_records",connectionState:"disconnected"};
 const catalogueReads=[];
 let release;let hold=false;
 await page.route("**/api/**",async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname,account=req.headers()["x-sklubot-account"];
  if(path.endsWith("/workflow-capabilities")){catalogueReads.push(account);return route.fulfill({json:{operations:[read,write,pilot,mcp],executionAuthorized:false,truncated:false}});}
  if(path.endsWith("/contract"))return route.fulfill({json:{capability:path.includes("/write/")?write:path.includes("/pilot/")?pilot:path.includes("/mcp/")?mcp:read,fields:[{name:"limit",type:"integer",required:true},{name:"enabled",type:"boolean",required:false}],executionAuthorized:false}});
  if(path.endsWith("/preflight")){
   requests.push({account,body:req.postDataJSON()});if(hold)await new Promise(r=>{release=r;});
   try{return await route.fulfill({json:{capabilityId:"read",schemaHash:"hash",valid:true,executionAuthorized:false}});}catch{return;}
  }
  return route.fulfill({status:400,json:{error:"unexpected API"}});
 });
 try{
  await page.goto(vite.resolvedUrls.local[0]+"__test_connector_form");
  const agent=page.getByLabel("Agent",{exact:true}),cap=page.getByLabel("Capacité",{exact:true});
  await agent.selectOption("bot");
  const search=page.getByLabel("Rechercher une application ou une opération");
  await search.fill("equipe mcp");await cap.locator("option[value=mcp]").waitFor({state:"attached"});
  assert.equal(await cap.locator("option[value=read]").count(),0);
  await search.fill("");await page.getByLabel("Afficher",{exact:true}).selectOption("reads");
  assert.equal(await cap.locator("option[value=write]").count(),0);
  await cap.selectOption("read");
  await page.getByText("Paramètres obligatoires manquants :", {exact:false}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Vérifier le contrat"}).isDisabled(),true);
  assert.equal(requests.length,0);
  await page.getByLabel(/limit/).fill("3");await page.getByLabel(/enabled/).selectOption("true");
  await page.getByRole("button",{name:"Vérifier le contrat"}).click();
  await page.getByLabel("Étape Action").selectOption("step");
  const pin=page.getByRole("button",{name:"Épingler dans l’étape"});
  await pin.click();
  const bound=JSON.parse(await page.locator("#bound").innerText());
  assert.deepEqual(bound,{account:"a",id:"step",config:{operation:{kind:"connector_read",bot_id:"bot",capability_id:"read",schema_hash:"hash",input:{limit:3,enabled:true}}}});
  assert.equal(requests.length,1);assert.deepEqual(requests[0].body.args,{limit:3,enabled:true});
  await page.getByLabel("Afficher",{exact:true}).selectOption("all");
  await cap.selectOption("write");await page.getByText("Cette opération ne peut pas être exécutée dans Workflow Studio.",{exact:false}).waitFor();assert.equal(await pin.count(),0);
  await cap.selectOption("pilot");
  await page.getByText("Gmail : ajout d’un libellé utilisateur uniquement.").waitFor();
  assert.equal(await pin.count(),0);
  assert.equal(await page.getByRole("button",{name:"Vérifier le contrat"}).isDisabled(),true);
  await cap.selectOption("mcp");
  await page.getByText("Déconnectée",{exact:false}).waitFor();
  assert.equal(await pin.count(),0);
  await cap.selectOption("read");await page.getByLabel(/limit/).fill("4");hold=true;
  await page.getByRole("button",{name:"Vérifier le contrat"}).click();
  for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,20));
  assert.ok(release,"delayed preflight started");
  await page.getByRole("button",{name:"Switch account"}).click();release();hold=false;
  await cap.selectOption("read");await page.getByLabel("Étape Action").selectOption("step");
  assert.equal(await pin.isDisabled(),true,"old account's preflight cannot bind the same operation ID");
  await page.getByRole("button",{name:"Fixed action"}).click();
  await cap.selectOption("read");
  await page.getByLabel(/limit/).fill("7");
  await page.getByRole("button",{name:"Vérifier le contrat"}).click();
  assert.equal(await page.getByLabel("Étape Action").count(),0,"fixed action does not ask to choose again");
  await pin.click();
  const fixedBound=JSON.parse(await page.locator("#bound").innerText());
  assert.equal(fixedBound.account,"b");assert.equal(fixedBound.id,"step");
  assert.deepEqual(fixedBound.config.operation.input,{limit:7});
  assert.deepEqual(errors,[]);
  assert.ok(catalogueReads.includes("a")&&catalogueReads.includes("b"));
  // The actual inspector stays usable on an ordinary mobile viewport.
  await page.setViewportSize({width:390,height:844});
  const noOverflow=await page.locator(".wf-connector-inspector").evaluate(el=>el.scrollWidth<=el.clientWidth+1);
  assert.equal(noOverflow,true);
 }catch(error){console.error("Inspector failure:",String(error),"page errors:",errors);throw error;}finally{await page.close();}
});
