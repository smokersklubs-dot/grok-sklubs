import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
test('Chromium PCM to authenticated Hono to fake Whisper to editable draft', {skip:process.env.DICTATION_BROWSER_TEST!=='1',timeout:45000}, async()=>{
 process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),'dictation-browser-'));process.env.SESSION_SECRET='test-secret-test-secret-test-secret';process.env.NO_SCHEDULER='1';process.env.COMPUTER='browser';process.env.SKLUBOT_DICTATION_WINDOWED='1';process.env.SKLUBOT_DICTATION_LANGUAGES='fr,en,zh,auto';
 for(const k of ['OPENAI_API_KEY','HOSTED_MODE','VOICE_STT_PROVIDER','VOICE_LOCAL'])delete process.env[k];
 let inference=0, delay=false; const fake=createServer(async(req,res)=>{for await(const _ of req){}if(req.url==='/inference'&&req.method==='POST')inference++;if(delay)await new Promise(r=>setTimeout(r,500));res.setHeader('content-type','application/json');res.end(JSON.stringify({text:'Rendez-vous à 18 h 30.'}));});
 await new Promise<void>(r=>fake.listen(0,'127.0.0.1',r));process.env.VOICE_STT_URL=`http://127.0.0.1:${(fake.address() as any).port}`;
 const {api}=await import('../src/routes.js');const {users,bots}=await import('../src/store.js');const {hashPassword,createSession,SESSION_COOKIE}=await import('../src/auth.js');const {serve}=await import('@hono/node-server');const {Hono}=await import('hono');const {createServer:createVite}=await import('vite');const {chromium}=await import('playwright');
 const user=users.create('dictation@example.com','Test',hashPassword('password123'),'fr');const bot=bots.create(user.id,{name:'Test'} as any);const token=createSession(user.id).token;
 const app=new Hono();app.route('/api',api);const http=serve({fetch:app.fetch,port:0,hostname:'127.0.0.1'});await new Promise<void>(r=>http.listening?r():http.once('listening',r));
 const vite=await createVite({configFile:false,root:path.resolve('../web'),plugins:[{name:'fixture',resolveId(id){if(id==='/__fixture')return id;},load(id){if(id==='/__fixture')return 'import React from "react";import ReactDOM from "react-dom/client";export {React};export const createRoot=ReactDOM.createRoot;';}}],logLevel:'error',server:{port:0,proxy:{'/api':{target:`http://127.0.0.1:${(http.address() as any).port}`,changeOrigin:false}}}});await vite.listen();
 const base=vite.resolvedUrls!.local[0];let browser;
 try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});const context=await browser.newContext({permissions:['microphone']});await context.addCookies([{name:SESSION_COOKIE,value:token,url:base}]);const page=await context.newPage();const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST')writes.push(r.url());});await page.addInitScript('window.__name = (fn) => fn;');
 await page.route(base,r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));await page.goto(base);
 await page.evaluate(async({bot})=>{const {React,createRoot}=await import('/__fixture');const {useWindowDictation}=await import('/src/lib/useWindowDictation.ts');const streams:MediaStream[]=[];const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{const s=await gum(c);streams.push(s);return s;};Object.assign(window,{streams,finals:0,errors:[]});function App(){const [draft,setDraft]=React.useState('Note: ');const h=useWindowDictation(bot,'fr-FR',(s:string)=>{(window as any).finals++;setDraft((v:string)=>v+s);},(e:string)=>(window as any).errors.push(e),()=>(window as any).errors.push('unavailable'));(window as any).h=h;return React.createElement('div',null,React.createElement('textarea',{id:'draft',value:draft,onChange:(e:any)=>setDraft(e.target.value)}),React.createElement('div',{id:'preview'},h.preview),React.createElement('button',{id:'mic',onClick:h.start},'Mic'),React.createElement('button',{id:'stop',onClick:h.stop},'Stop'));}createRoot(document.getElementById('root')).render(React.createElement(App));},{bot:bot.id});
 await page.waitForFunction(()=>(window as any).h?.windowed);await page.locator('#mic').click();await page.waitForFunction(()=>!!document.querySelector('#preview')?.textContent || (window as any).errors.length,{},{timeout:20000});assert.deepEqual(await page.evaluate(()=>(window as any).errors),[]);
 assert.equal(await page.locator('#draft').inputValue(),'Note: ');assert.ok(inference>0);
 await page.locator('#stop').click();await page.waitForFunction(()=>(window as any).finals===1,{},{timeout:15000});assert.equal(await page.locator('#draft').inputValue(),'Note: Rendez-vous à 18 h 30.');
 assert.equal(await page.evaluate(()=>(window as any).streams.every((s:MediaStream)=>s.getTracks().every(t=>t.readyState==='ended'))),true);
 await page.locator('#draft').fill('Corrigé à 19 h.');assert.equal(await page.locator('#draft').inputValue(),'Corrigé à 19 h.');assert.deepEqual(await page.evaluate(()=>(window as any).errors),[]);
 // Cancellation invalidates an in-flight final, with no automatic fallback or chat submission.
 await page.locator('#mic').click();await page.waitForFunction(()=>!!document.querySelector('#preview')?.textContent,{},{timeout:20000});
 const before=inference;delay=true;await page.locator('#stop').click();for(let i=0;i<100&&inference===before;i++)await page.waitForTimeout(10);assert.ok(inference>before);
 await page.evaluate(()=>(window as any).h.cancel());await page.waitForTimeout(600);
 assert.equal(await page.evaluate(()=>(window as any).finals),1);assert.equal(await page.locator('#draft').inputValue(),'Corrigé à 19 h.');
 assert.ok(writes.length>=4);assert.ok(writes.every(url=>url.includes('/api/voice/dictation?')),'no chat or fallback POST');
 assert.equal(await page.evaluate(()=>(window as any).streams.every((s:MediaStream)=>s.getTracks().every(t=>t.readyState==='ended'))),true);
 }finally{await browser?.close();await vite.close();http.closeAllConnections();await new Promise<void>(r=>http.close(()=>r()));fake.closeAllConnections();await new Promise<void>(r=>fake.close(()=>r()));}
});
