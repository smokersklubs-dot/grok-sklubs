import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy,mustRun } from "./require-env.mjs";
let chromium;try{({chromium}=await import("playwright"));}catch{}
const skip=mustRun("SKLUBOT_REQUIRE_BROWSER",browserWhy(chromium));
const html=`<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module">
import React from "react";import {createRoot} from "react-dom/client";import {useStore} from "/src/store.ts";
import {setLocale} from "/src/i18n/index.ts";import {ProjectHandoffCardView} from "/src/components/ProjectHandoffCard.tsx";import {ArtifactPanel} from "/src/components/ArtifactPanel.tsx";
import "/src/styles/tokens.css";import "/src/styles/base.css";import "/src/styles/panels.css";
await setLocale("fr");useStore.setState({user:{id:"owner",locale:"fr",name:"Fixture"},locale:"fr",selectedId:"bot",bots:{bot:{id:"bot",kind:"agent",name:"Fixture",unread:0}},artifact:null,artifactTabs:[],loadRows:async()=>{},loadBundle:async()=>{}});
window.__store=useStore;
const card={type:"project_handoff",project:{studio:"video",ownerId:"owner",projectId:"video-token",version:{kind:"revision",value:7}}};
function Test(){const artifact=useStore(s=>s.artifact);return React.createElement(React.Fragment,null,React.createElement(ProjectHandoffCardView,{card}),artifact&&React.createElement(ArtifactPanel,{...artifact}));}
createRoot(document.getElementById("root")).render(React.createElement(Test));</script>`;
const root=join(dirname(fileURLToPath(import.meta.url)),"..");
const story={title:"Same montage",scenes:[{text:"A",seconds:3,style:"type",media:""}],aspect:"portrait",audio:"",offset:0,muted:false};
test("video card opens the exact saved editor; if a second version check changes, no editor opens",{skip,timeout:120_000},async t=>{
 const {createServer}=await import("vite");const server=await createServer({root,logLevel:"error",server:{port:0,strictPort:false}});t.after(()=>server.close());await server.listen();
 const browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});t.after(()=>browser.close());
 const url=server.resolvedUrls.local[0]+"__video-handoff-test.html";
 const body=await server.transformIndexHtml("/__video-handoff-test.html",html);
 for(const changed of [false,true]){
  const page=await browser.newPage({locale:"fr-FR",viewport:{width:1280,height:800}});let reads=0,previews=0;const writes=[],errors=[],accounts=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route(url,r=>r.fulfill({contentType:"text/html",body}));
  await page.route("**/api/**",async r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   if(req.method()!=="GET")writes.push([req.method(),path]);
   if(path==="/api/pages/video-token/versions"){
    assert.equal(req.method(),"GET");accounts.push(await req.headerValue("x-sklubot-account"));reads++;
    return r.fulfill({json:{artifact:true,token:"video-token",title:"Same montage",botId:"bot",name:"artifact-video-12345678-1234-1234-1234-123456789012",studioMp4:false,versions:[{id:changed&&reads>1?8:7,n:1,preview:"/fixture-preview/"}],files:["studio.json"]}});
   }
   return r.fulfill({json:{files:[],bots:[],items:[]}});
  });
  await page.route("**/fixture-preview/studio.json",r=>{previews++;return r.fulfill({json:story});});
  try{
   await page.goto(url);const open=page.getByRole("button",{name:"Ouvrir dans Studio Vidéo",exact:true});await open.waitFor();await open.click();
   if(changed){await page.getByText(/Ce brouillon a changé/).waitFor();assert.equal(previews,0);assert.equal(await page.locator(".studio-room").count(),0);}
   else{await page.locator(".studio-room").waitFor();assert.equal(previews,1);const tab=await page.evaluate(()=>window.__store.getState().artifactTabs);assert.equal(tab.length,1);assert.equal(tab[0].token,"video-token");assert.deepEqual(tab[0].handoff.version,{kind:"revision",value:7});}
   // PageSafety also performs a generic read of the already-open project metadata. The two handoff reads must both bind the account.
   assert.equal(reads,changed?2:3);assert.deepEqual(accounts.slice(0,2),["owner","owner"]);if(!changed)assert.equal(accounts[2],null);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
});
