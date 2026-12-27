'use strict';
// A real Chromium renderer with a deliberately fake local bridge. Native PTY is tested separately on Windows.
const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
test('owner terminal loads only local assets and forwards keyboard to the scoped bridge',{timeout:45000},async t=>{
  const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1000,height:670}});
  const errors=[];const network=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  await page.addInitScript(()=>{
    const c={};let generation=0;window.__writes=[];
    window.ownerTerminal={
      onState:f=>c.state=f,onData:f=>c.data=f,onError:f=>c.error=f,
      start:async()=>{generation++;c.state({generation,state:'starting'});c.state({generation,state:'running'});c.data({generation,seq:1,data:'OLLOBU_BROWSER_OK'});return {ok:true};},
      write:(g,s)=>window.__writes.push([g,s]),resize:()=>{},acknowledge:()=>{},stop:g=>c.state({generation:g,state:'ended',reason:'closed'})
    };
  });
  await page.goto(pathToFileURL(path.join(__dirname,'..','src','renderer','owner-terminal.html')).href);
  await page.locator('.xterm').waitFor();
  await page.locator('#start').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('ConPTY active'));
  await page.locator('.xterm-helper-textarea').focus();await page.keyboard.type('echo QA');await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>window.__writes.map(w=>w[1]).join('')),'echo QA\r');
  await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Session terminée'));
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
});
