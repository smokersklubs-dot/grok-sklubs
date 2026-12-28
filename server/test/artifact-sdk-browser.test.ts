import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
        ? 'export const t=k=>k; export const useLocale=()=>"en"; export const intlLocale=()=>"en"; export const getLocale=()=>"en"'
        : `const state={user:{id:"owner"},locale:"en",threads:{b:{rows:[]}},addRows(_,rows){this.threads.b.rows=rows}};
           export const useStore=Object.assign(fn=>fn(state),{getState:()=>state});`}));
    }}]});
  const project=await compileReactArtifact(artifactTemplate("task-board"),"Tasks");
  const browser=await chromium.launch({executablePath,headless:true,args:["--disable-gpu"]});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},permissions:["clipboard-read","clipboard-write"]});
    page.setDefaultTimeout(7000);
    // ART-09: headless Chromium has no desktop notification centre; the parent's Notification constructor is recorded.
    // A string, not a function: the test compiler would add helpers that do not exist in the page.
    await page.addInitScript(`if(window.top===window){window.notes=[];window.Notification=function(title,o){window.notes.push([title,o&&o.body])};
      Notification.permission="granted";Notification.requestPermission=()=>Promise.resolve("granted");}`);
    const downloads:any[]=[];
    page.on("download",(d:any)=>downloads.push(d));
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
    // MessagePort delivers the denial asynchronously. The SDK rejects a concurrent request as busy.
    await page.frames()[1].waitForFunction(()=>(window as any).reply==="denied");
    assert.equal(calls.length,2,"declining does not send anything to the chat");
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

    // ART-09: each device capability is shown first, does nothing when declined and acts only after approval.
    const sys=(method:string,...args:unknown[])=>frame.locator("body").evaluate((_:unknown,[m,a]:any)=>{
      const w=window as any;w.reply=undefined;
      w.sklubot[m](...a).then((r:unknown)=>w.reply=r,(e:Error)=>w.reply=e.message);
    },[method,args]);
    const replied=(v:unknown)=>page.frames()[1].waitForFunction((v:string)=>JSON.stringify((window as any).reply)===v,JSON.stringify(v));
    const panel=page.getByRole("region",{name:"Preview request"});
    const notes=()=>page.evaluate(()=>(window as any).notes);
    const clipboard=()=>page.evaluate(()=>navigator.clipboard.readText());
    await sys("notify","Reminder","Coffee break");
    await panel.getByText("Coffee break").waitFor();
    await button("Decline").click();await replied("denied");
    assert.deepEqual(await notes(),[]);
    await sys("notify","Reminder","Coffee break");
    await button("Show the notification").click();await replied(true);
    assert.deepEqual(await notes(),[["Reminder","Coffee break"]]);
    await page.evaluate(()=>navigator.clipboard.writeText("before"));
    await sys("copy","List\tA");
    await panel.getByText("Copy to the clipboard").waitFor();
    await button("Decline").click();await replied("denied");
    assert.equal(await clipboard(),"before");
    await sys("copy","List\tA");
    await button("Copy this text").click();await replied(true);
    assert.equal(await clipboard(),"List\tA");
    await sys("saveFile","report.csv","a;b\n1;2");
    await panel.getByText(/report\.csv/).waitFor();
    await button("Decline").click();await replied("denied");
    assert.equal(downloads.length,0);
    await sys("saveFile","run.bat","echo");await replied("unavailable");
    assert.equal(await panel.count(),0);
    await sys("saveFile","report.csv","a;b\n1;2");
    const download=page.waitForEvent("download");
    await button("Download this file").click();
    const file=await download;await replied(true);
    assert.equal(file.suggestedFilename(),"report.csv");
    assert.equal(readFileSync(await file.path(),"utf8"),"a;b\n1;2");
    const choose=async (buffer:Buffer)=>{
      const chooser=page.waitForEvent("filechooser");
      await button("Choose the file").click();
      await (await chooser).setFiles({name:"notes.csv",mimeType:"text/csv",buffer});
    };
    await sys("openFile",".csv");
    await panel.getByText(".csv").waitFor();
    await choose(Buffer.from("x;y"));
    await panel.getByText(/notes\.csv/).waitFor();
    assert.equal(await frame.locator("body").evaluate(()=>(window as any).reply),undefined);
    await button("Share this file").click();await replied({name:"notes.csv",text:"x;y"});
    await sys("openFile","");
    await choose(Buffer.alloc(1048577,97));await replied("too_large");
    await page.getByRole("alert").getByText("File refused: over 1 MB or not text.").waitFor();
    assert.equal(downloads.length,1);
    assert.equal(calls.length,3);
    await page.goto("http://localhost:3001/?guest");
    await frame.getByText("Task board").waitFor();
    await ask("ask");
    await page.frames()[1].waitForFunction(()=>(window as any).reply==="unavailable");
    // A guest may not raise system notifications, but may copy after approval.
    await sys("notify","Guest","Hello");await replied("unavailable");
    assert.equal(await panel.count(),0);
    await sys("copy","guest text");
    await button("Copy this text").click();await replied(true);
    assert.equal(await clipboard(),"guest text");
    assert.deepEqual(await notes(),[]);
    assert.equal(calls.length,3);
    assert.deepEqual(failures,[]);
  }finally{await browser.close()}
});

// Exercise the real catalogue, paginated loader and link to the Atelier together.
// The surrounding destinations and current account are fixtures, as in the preview test above.
test("ART-02: clearing an empty group or a paginated search reopens chat artifacts in their own bot", {
  skip: mustRun("browser", !available && "Chromium not installed"),
}, async () => {
  const fixtures: Record<string, string> = {
    "../store": `const state={user:{id:"owner"},online:true,bots:{a:{id:"a"},b:{id:"b"}},selectedId:"a",
      selectBot(id){state.selectedId=id}, showArtifact(item){window.opened={...item,selected:state.selectedId}}};
      export const primaryBot=()=>state.bots.a,useStore=Object.assign(fn=>fn(state),{getState:()=>state});`,
    "../i18n": "export const t=k=>k,tn=k=>k,useT=()=>t,useLocale=()=>\"en\",intlLocale=()=>\"en\",getLocale=()=>\"en\";",
    "./i18n": "export const t=k=>k,getLocale=()=>\"en\";",
    "../lib/workRoute": "export const useWorkRoute=fn=>fn({}), openCreation=()=>{}, openMission=()=>{};",
    "./workEvents": "export const onWorkEvent=()=>()=>{};",
    "./useWorkRevision": "export const useWorkRevision=()=>0;",
    "../lib/format": "export const relTime=()=>'',money=()=>'',shortDate=()=>'';",
    "./WorkParts": `export const BotName=()=>null, CreationStatusChip=BotName, FilterSelect=BotName, KindLabel=BotName, MissionStateChip=BotName;
      export const SearchField=({value,onChange,label})=><input aria-label={label} value={value} onChange={e=>onChange(e.target.value)}/>;`,
    "./ui": "export const Empty=()=>null, Loading=Empty, ErrorNote=Empty, IconButton=Empty, Menu=Empty, MenuItem=Empty, useTick=()=>0;",
  };
  for (const [file, name] of Object.entries({ArtifactStart:"ArtifactStart", SharedArtifacts:"SharedArtifacts",
    CreationPage:"CreationPage", DestinationNav:"DestinationHeader", LiveDocs:"LiveDocsView", OwnerOverview:"OwnerKpis", Icon:"Icon"}))
    fixtures["./"+file]="export const "+name+"=()=>null;";
  const bundle = await build({bundle:true,write:false,tsconfigRaw:{},jsx:"automatic",format:"iife",
    stdin:{resolveDir:dir,loader:"tsx",contents:`import {createRoot} from "react-dom/client";
      import {CreationsView} from "./components/CreationsView";
      createRoot(document.getElementById("root")).render(<CreationsView/>);`},
    plugins:[{name:"catalogue-fixtures",setup(ctx){
      ctx.onResolve({filter:/\.css$/},a=>({path:a.path,namespace:"empty-style"}));
      ctx.onLoad({filter:/.*/,namespace:"empty-style"},()=>({contents:""}));
      ctx.onResolve({filter:/^\./},a=>Object.hasOwn(fixtures,a.path)?{path:a.path,namespace:"catalogue"}:undefined);
      ctx.onLoad({filter:/.*/,namespace:"catalogue"},a=>({contents:fixtures[a.path],loader:"tsx",resolveDir:dir}));
    }}]});
  const browser=await chromium.launch({executablePath,headless:true,args:["--disable-gpu"]});
  try {
    for(const width of [390,1440]){
      const page=await browser.newPage({viewport:{width,height:844}});
      page.setDefaultTimeout(10000);
      const requests:URLSearchParams[]=[];
      await page.route("**/*",async (route:any)=>{
        const url=new URL(route.request().url());
        if(url.origin!=="http://localhost:3001")return route.abort();
        if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8"><div id="root"></div><script src="/app.js"></script>'});
        if(url.pathname==="/app.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
        if(url.pathname==="/api/missions")return route.fulfill({json:{missions:[]}});
        if(url.pathname!=="/api/creations")return route.abort();
        const f=url.searchParams;
        requests.push(f);
        const offset=Number(f.get("offset")),empty=f.get("group")==="visuals";
        const title=f.get("q")?"Found "+offset:"Chat "+offset;
        const item={id:"page-1",title,kind:"artifact",botId:"b",status:"draft",versionCount:1,workshopToken:"test"};
        return route.fulfill({json:{creations:empty?[]:[item],offset,limit:100,matches:empty?0:101,
          stats:{total:101,groups:{all:101,pages:101,documents:0,visuals:0}}}});
      });
      await page.goto("http://localhost:3001/");
      const group=(key:string)=>page.getByRole("button",{name:"creations.group."+key});
      const clear=(selector:string)=>page.locator(selector).getByRole("button",{name:"work.filter.clear"});
      await page.getByText("Chat 0").waitFor();
      await group("visuals").click();
      await clear(".work-empty").click();
      await page.getByText("Chat 0").waitFor();
      assert.equal(await group("all").getAttribute("aria-pressed"),"true");
      await group("pages").click();
      await clear(".work-filters").waitFor();
      await page.getByLabel("creations.search").fill("demo");
      await page.getByText("Found 0").waitFor();
      await page.getByRole("button",{name:"find.next"}).click();
      await page.getByText("Found 100").waitFor();
      await clear(".work-filters").click();
      await page.getByText("Chat 0").click();
      const last=requests.at(-1)!;
      assert.deepEqual([last.get("group"),last.get("q")||"",Number(last.get("offset"))],["all","",0]);
      assert.deepEqual(await page.evaluate(()=>(window as any).opened),
        {token:"test",botId:"b",title:"Chat 0",selected:"b"});
      await page.close();
    }
  } finally {await browser.close()}
});
