import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { browserWhy, mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "/studio-subtitle-fixture.mjs";
let chromium; try { ({ chromium } = await import("playwright")); } catch {}
test("browser: empty montage accepts first subtitle and imports timed SRT without touching the story's media", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)), timeout: 120_000 }, async t => {
  const { createServer } = await import("vite");
  const cacheDir = await mkdtemp(join(tmpdir(), "ollobu-caption-browser-"));
  let vite, browser;
  t.after(async () => { await browser?.close(); await vite?.close(); await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 }); });
  vite = await createServer({ root, cacheDir, logLevel:"error", server:{port:0}, plugins:[{
    name:"subtitle-fixture", enforce:"pre", resolveId(id){if(id===entry)return "\0"+entry;},
    load(id){if(id!=="\0"+entry)return;return `
      import React, {useState} from "react"; import {createRoot} from "react-dom/client";
      import {StudioSubtitles} from "/src/components/StudioSubtitles.tsx";
      import {StudioWordCaptions} from "/src/components/StudioWordCaptions.tsx";
      import {localeReady} from "/src/i18n/index.ts";
      function Fixture(){
        const [story,setStory]=useState({title:"Fixture", scenes:[{text:"",seconds:8,style:"capture",media:"uploads/rush.mp4"}],aspect:"wide",audio:"",offset:0,muted:false});
        return React.createElement(React.Fragment,null,
          React.createElement(StudioSubtitles,{story,onSeek:()=>{},onEdit:captions=>setStory({...story,captions})}),
          React.createElement(StudioWordCaptions,{story,time:1,editable:true,onChange:setStory,onSeek:()=>{}}),
          React.createElement("pre",{id:"result"},JSON.stringify(story)));
      }
      localeReady.then(()=>createRoot(document.getElementById("root")).render(React.createElement(Fixture)));
    `;},
    configureServer(server){server.middlewares.use("/__test_subtitles",async(_req,res)=>{res.setHeader("content-type","text/html");res.end(await server.transformIndexHtml("/__test_subtitles",`<div id="root"></div><script type="module" src="${entry}"></script>`));});}
  }]});
  await vite.listen();
  browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});
  const page=await browser.newPage({locale:"fr-FR"});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(vite.resolvedUrls.local[0]+"__test_subtitles?lang=fr");
  await page.locator(".studio-subtitle-editor summary").click();
  await page.getByRole("button",{name:"Ajouter un sous-titre"}).click();
  await page.locator(".studio-subtitle-editor textarea").fill("Bonjour");
  const result=async()=>JSON.parse(await page.locator("#result").innerText());
  assert.deepEqual((await result()).captions,[{start:0,end:2,text:"Bonjour"}]);
  const srt="1\n00:00:01,000 --> 00:00:03,000\n你好世界\n";
  await page.locator('.studio-subtitle-editor input[type=file]').setInputFiles({name:"fixture.srt",mimeType:"text/plain",buffer:Buffer.from(srt)});
  await page.waitForFunction(()=>JSON.parse(document.querySelector("#result").textContent).captions[0].text==="你好世界");
  assert.deepEqual((await result()).captions,[{start:1,end:3,text:"你好世界"}]);
  assert.equal((await result()).scenes[0].media,"uploads/rush.mp4");
  await page.getByText(/moment de chaque mot sera estimé/).waitFor();
  assert.deepEqual(errors,[]);
});
