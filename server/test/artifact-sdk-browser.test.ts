import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { mustRun } from "./require-env.js";
import { compileReactArtifact } from "../src/reactartifact-compiler.js";
import { withArtifactSDK } from "../src/artifacts/sdk.js";
import { artifactTemplate, artifactTemplateIds } from "../../web/src/lib/artifactTemplates.ts";

const require = createRequire(import.meta.url);
let chromium:any;
try { chromium=require("playwright").chromium; } catch { /* guarded below */ }
const executablePath=process.env.ARTIFACT_TEST_CHROMIUM || chromium?.executablePath();
const available=chromium && executablePath && existsSync(executablePath);
const dir=fileURLToPath(new URL("../../web/src/",import.meta.url));

test("each workshop starter compiles with the shipping isolated React compiler",async()=>{
  for(const id of artifactTemplateIds){
    const result=await compileReactArtifact(artifactTemplate(id),id);
    assert.ok(result.html.includes('<div id="root">'),id);
    assert.ok(result.files.find(f=>f.path==="artifact-project.json"),id);
  }
});

// Real parent, HTTP client, iframe, MessageChannel, template, CSP sandbox and SDK.
// Only the account, HTTP responses and translation lookup are test fixtures.
test("owner reviews data, chat requests and replies, guest cannot spend bot resources",{
  skip:mustRun("browser",!available && "Chromium not installed"),
},async()=>{
  const bundle=await build({bundle:true,write:false,tsconfigRaw:{},jsx:"automatic",format:"iife",
    stdin:{resolveDir:dir,loader:"tsx",contents:`
      import {createRoot} from "react-dom/client";
      import {ArtifactFrame} from "./components/ArtifactFrame";
      createRoot(document.getElementById("root")).render(
        <ArtifactFrame token="test" botId="b" guest={location.search==="?guest"}
          title="Preview" src="/p/test/v/3/exp.mac/" style={{width:"100%",height:440}}/>);`},
    plugins:[{name:"account-fixture",setup(ctx){
      ctx.onResolve({filter:/^(\.\.\/store|\.\.?\/i18n)$/},a=>({path:a.path,namespace:"fixture"}));
      ctx.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:a.path.includes("i18n")
        ? 'export const t=k=>k; export const useLocale=()=>"en"'
        : `const state={user:{id:"owner"},locale:"en",threads:{b:{rows:[]}},addRows(_,rows){this.threads.b.rows=rows}};
           export const useStore=Object.assign(fn=>fn(state),{getState:()=>state});`}));
    }}]});
  const project=await compileReactArtifact(artifactTemplate("task-board"),"Tasks");
  const browser=await chromium.launch({executablePath,headless:true,args:["--disable-gpu"]});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(7000);
    const calls:any[]=[];
    const failures:string[]=[];
    page.on("pageerror",(e:Error)=>failures.push(e.message));
    let record={revision:0,value:null};
    await page.route("**/*",async (route:any)=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!=="http://localhost:3001")return route.abort();
      if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script src="/app.js"></script>'});
      if(url.pathname==="/app.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
      if(url.pathname.endsWith(".css"))return route.fulfill({contentType:"text/css",body:""});
      if(url.pathname==="/p/test/v/3/exp.mac/")return route.fulfill({contentType:"text/html",
        headers:{"Content-Security-Policy":"sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src http://localhost:3001"},
        body:withArtifactSDK(project.html,url.searchParams.get("atelier")??undefined)});
      const method=req.method(),body=req.postDataJSON();
      calls.push({path:url.pathname+url.search,method,body,account:req.headers()["x-sklubot-account"]});
      if(url.pathname==="/api/bots/b/messages")return route.fulfill({json:{row:{seq:12,generation:1,botId:"b",body:{kind:"message",role:"user",text:body.text}}}});
      if(method==="PUT")record={revision:record.revision+1,value:body.value};
      return route.fulfill({json:record});
    });
    const button=(name:string)=>page.getByRole("button",{name,exact:true});
    const frame=page.frameLocator("iframe");
    const save=()=>frame.getByRole("button",{name:"Save",exact:true}).click();
    await page.goto("http://localhost:3001/");
    await frame.getByLabel("Task",{exact:true}).fill("paper");
    await frame.getByRole("button",{name:"Add",exact:true}).click();
    await save();await button("Decline").click();
    await frame.getByText("Request declined or unavailable.").waitFor();
    assert.equal(calls.length,0);
    await save();await button("Save these data").click();
    await frame.getByText("Saved · personal · 1").waitFor();
    assert.deepEqual(calls[0],{path:"/api/pages/test/data/personal?version=3",method:"PUT",
      body:{revision:0,value:[{id:1,label:"paper",done:false}]},account:"owner"});
    await page.reload();
    await frame.getByRole("button",{name:"Load & replace"}).click();
    await button("Review data before sharing").click();
    await button("Share these data").waitFor();
    assert.equal(await frame.getByText("paper").count(),0);
    await button("Share these data").click();await frame.getByText("paper").waitFor();
    const ask=async (action:string)=>frame.locator("body").evaluate((_:unknown,a:string)=>{
      const w=window as any;
      w.reply=null;
      (a==="ask"?w.sklubot.ask("Summarize"):w.sklubot.connect("Demo","List items")).then((r:string)=>w.reply=r,(e:Error)=>w.reply=e.message);
    },action);
    const reply=()=>frame.locator("body").evaluate(()=>(window as any).reply);
    await ask("ask");await button("Decline").click();
    await ask("connect");await button("Send to chat").click();
    const answer=page.getByRole("textbox");
    await answer.fill("Reviewed text");
    assert.equal(await reply(),null);
    assert.equal(calls[2].body.artifactAction,"connect");
    assert.equal(calls[2].body.artifactApp,"Demo");
    assert.equal(calls[2].body.text,"[Atelier] @Demo List items");
    assert.equal(calls[2].body.artifactVersion,3);
    await button("Share this text").click();
    await page.frames()[1].waitForFunction(()=>(window as any).reply==="Reviewed text");
    await page.goto("http://localhost:3001/?guest");
    await frame.getByText("Task board").waitFor();
    await ask("ask");
    await page.frames()[1].waitForFunction(()=>(window as any).reply==="unavailable");
    assert.equal(calls.length,3);
    assert.deepEqual(failures,[]);
  }finally{await browser.close()}
});
