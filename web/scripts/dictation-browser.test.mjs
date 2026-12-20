import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
let server,browser,base;
before(async()=>{server=await createServer({configFile:false,root:resolve(import.meta.dirname,'..'),plugins:[{name:'dictation-fixture',resolveId(id){if(id==='/__dictation-fixture')return id;},load(id){if(id==='/__dictation-fixture')return 'import React from "react"; import ReactDOM from "react-dom/client"; export {React}; export const createRoot=ReactDOM.createRoot;';}}],logLevel:'error',server:{port:0}});await server.listen();base=server.resolvedUrls.local[0];browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});});
after(async()=>{await browser?.close();await server?.close();});
test('real Chromium mic stops before final; navigating cannot receive the old transcript',async()=>{
const ctx=await browser.newContext({permissions:['microphone']});const page=await ctx.newPage();
let release;const result=new Promise(r=>release=r);let requested=false;
await page.route('**/api/bots/*/voice',r=>r.fulfill({json:{status:{mode:'server',dictation:true}}}));
await page.route('**/api/voice/transcribe*',async r=>{requested=true;await result;await r.fulfill({json:{text:'5000 personnes pour 850 euros.'}});});
await page.route(base,r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));await page.goto(base);
await page.evaluate(async()=>{
const {React,createRoot}=await import('/__dictation-fixture');const {useDictation}=await import('/src/lib/dictation.ts');
const streams=[];const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{const s=await gum(c);streams.push(s);return s;};
window.out=[];window.err=[];window.streams=streams;const root=createRoot(document.getElementById('root'));
function App({id}){const h=useDictation(id,'fr-FR',text=>window.out.push([id,text]),e=>window.err.push(e),()=>window.err.push('unavailable'));window.h=h;return React.createElement('span',null,h.state);}
window.render=id=>root.render(React.createElement(App,{id}));window.render('a');});
await page.waitForFunction(()=>window.h?.state==='idle');await page.waitForTimeout(100);
await page.evaluate(()=>window.h.start());await page.waitForFunction(()=>window.streams?.length===1);await page.waitForTimeout(300);
await page.evaluate(()=>window.h.stop());for(let i=0;i<100&&!requested;i++)await page.waitForTimeout(20);assert.equal(requested,true,'recording reaches the transcription endpoint');
assert.equal(await page.evaluate(()=>window.streams[0].getTracks().every(t=>t.readyState==='ended')),true);
await page.evaluate(()=>window.render('b'));await page.waitForTimeout(50);release();await page.waitForTimeout(200);
assert.deepEqual(await page.evaluate(()=>window.out),[]);assert.deepEqual(await page.evaluate(()=>window.err),[]);await ctx.close();});
