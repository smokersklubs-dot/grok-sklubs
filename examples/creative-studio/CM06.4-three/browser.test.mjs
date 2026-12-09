import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
const cwd=fileURLToPath(new URL('.',import.meta.url));
test('production build: actual WebGL game, input, checkpoint, trace, editor', {timeout:90000}, async()=>{
 const port=4177,base='http://127.0.0.1:'+port;
 const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd,stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<80;i++){if(server.exitCode!==null)throw Error('Preview exited');try{if((await fetch(base)).ok){ready=true;break;}}catch{}await delay(250);}assert.ok(ready,'Preview unavailable');
  browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.locator('#status').filter({hasText:'Inventaire'}).waitFor({timeout:30000});
  assert.equal(await page.locator('#view canvas').count(),1);
  assert.ok(await page.locator('#world-stats').textContent());
  await page.keyboard.down('ArrowRight');await delay(1000);await page.keyboard.up('ArrowRight');await delay(300);
  await page.locator('summary').click();await page.locator('#save').click();await page.locator('#notice').filter({hasText:'sauvegardée'}).waitFor();
  await page.locator('#load').click();await page.locator('#notice').filter({hasText:'restaurée'}).waitFor();
  await delay(400);const pending=page.waitForEvent('download');await page.locator('#export-trace').click();const d=await pending,trace=JSON.parse(await readFile(await d.path(),'utf8'));assert.ok(trace.trace.frames.length>0);assert.equal(trace.trace.hz,60);
  await page.locator('#quality').selectOption('low');
  if(process.env.CM064_ARTIFACTS){await mkdir(process.env.CM064_ARTIFACTS,{recursive:true});await page.screenshot({path:process.env.CM064_ARTIFACTS+'/game.png'});}
  await page.getByText('Éditeur de monde',{exact:true}).click();await page.locator('#generate').click();await page.locator('#status').filter({hasText:'Monde réalisable'}).waitFor();
  await page.locator('#apply').click();await page.locator('#status').filter({hasText:'Inventaire'}).waitFor({timeout:30000});
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();server.kill();}
});
