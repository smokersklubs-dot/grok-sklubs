import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";
let chromium; try { ({chromium}=await import("playwright")); } catch {}
const root=join(dirname(fileURLToPath(import.meta.url)),".."),entry="/openapi-import-fixture.mjs";
test("OpenAPI marketplace browser: local preview, explicit write permission and pending-only proposal", {skip:mustRun("SKLUBOT_REQUIRE_BROWSER",browserWhy(chromium)),timeout:120_000},async t=>{
  const {createServer}=await import("vite"),cacheDir=await mkdtemp(join(tmpdir(),"ollobu-openapi-ui-"));
  let vite,browser;
  t.after(async()=>{await browser?.close();await vite?.close();await rm(cacheDir,{recursive:true,force:true,maxRetries:3});});
  vite=await createServer({root,cacheDir,logLevel:"error",server:{port:0},plugins:[{
    name:"openapi-import-fixture",enforce:"pre",resolveId(id){if(id===entry)return "\0"+entry;},load(id){if(id!=="\0"+entry)return;return `
      import React from "react";import {createRoot} from "react-dom/client";import {OpenApiImport} from "/src/components/OpenApiImport.tsx";
      import {useStore} from "/src/store.ts";import {localeReady,setLocale} from "/src/i18n/index.ts";
      const a={id:"a",name:"A",email:"a@example.test",locale:"fr"},b={id:"b",name:"B",email:"b@example.test",locale:"fr"};
      const botsA={"agent-a":{id:"agent-a",kind:"agent",name:"Compagnon A",disabledTools:[]}},botsB={"agent-b":{id:"agent-b",kind:"agent",name:"Compagnon B",disabledTools:[]}};
      useStore.setState({boot:"ready",user:a,bots:botsA});
      function Demo(){return React.createElement(React.Fragment,null,React.createElement("button",{id:"switch",onClick:()=>useStore.setState({user:b,bots:botsB})},"Switch"),React.createElement(OpenApiImport,{online:true}));}
      await localeReady;await setLocale("fr");createRoot(document.getElementById("root")).render(React.createElement(Demo));`;},
    configureServer(server){server.middlewares.use("/__openapi",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__openapi",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}
  }]});
  await vite.listen();browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
  const page=await browser.newPage({locale:"fr-FR",viewport:{width:390,height:844}}),requests=[],errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/api/**",async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.pathname==="/api/connectors/openapi"){requests.push({body:req.postDataJSON(),owner:req.headers()["x-sklubot-account"]});return route.fulfill({status:201,json:{id:"pending_fixture",status:"pending"}});}
    return route.fulfill({status:404,json:{error:"Unexpected fixture request"}});
  });
  await page.goto(vite.resolvedUrls.local[0]+"__openapi");
  await page.getByText("Importer une définition OpenAPI",{exact:true}).click();
  const file=page.locator('input[type="file"]');
  const spec={openapi:"3.0.3",info:{title:"Fixture API"},servers:[{url:"https://api.example.org"}],paths:{"/items":{get:{description:"private schema ignored"},delete:{description:"never sent automatically"}},"/external":{"$ref":"https://external.example.org/spec.json"}}};
  await file.setInputFiles({name:"fixture.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(spec))});
  await page.getByRole("checkbox",{name:"GET /items"}).waitFor();
  assert.equal(requests.length,0,"preview is local");
  await page.getByRole("combobox").selectOption("agent-a");
  await page.getByRole("checkbox",{name:"GET /items"}).check();
  await page.getByRole("checkbox",{name:"DELETE /items"}).check();
  const submit=page.getByRole("button",{name:"Créer le connecteur en attente"});
  assert.equal(await submit.isEnabled(),false);
  await page.getByRole("checkbox",{name:"J’autorise explicitement ces opérations d’écriture dans la proposition."}).check();
  assert.equal(await submit.isEnabled(),true);
  await page.getByRole("checkbox",{name:"GET /items"}).uncheck();
  await page.getByRole("checkbox",{name:"GET /items"}).check();
  assert.equal(await submit.isEnabled(),false,"changing the selected scope requires fresh permission");
  await page.getByRole("checkbox",{name:"J’autorise explicitement ces opérations d’écriture dans la proposition."}).check();
  await submit.click();
  await page.getByText("Proposition enregistrée. Aucune opération n’est activée.",{exact:false}).waitFor();
  assert.deepEqual(requests,[{owner:"a",body:{botId:"agent-a",name:"Fixture API",baseUrl:"https://api.example.org",endpoints:[{method:"GET",path:"/items"},{method:"DELETE",path:"/items"}],allowWrites:true}}]);
  await page.locator("#switch").click();
  await page.getByText("Importer une définition OpenAPI",{exact:true}).click();
  assert.equal(await page.getByText("Proposition enregistrée. Aucune opération n’est activée.",{exact:false}).count(),0);
  assert.equal(await page.locator('input[type="file"]').inputValue(),"");
  assert.deepEqual(errors,[]);
});
