import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
const cwd=fileURLToPath(new URL('.',import.meta.url));
test('production build: actual WebGL game, input, checkpoint, trace, editor', {timeout:120000}, async()=>{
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
  await page.getByText('Projet et personnage',{exact:true}).click();await page.locator('#save').click();await page.locator('#notice').filter({hasText:'sauvegardée'}).waitFor();
  await page.locator('#load').click();await page.locator('#notice').filter({hasText:'restaurée'}).waitFor();
  await delay(400);const pending=page.waitForEvent('download');await page.locator('#export-trace').click();const d=await pending,trace=JSON.parse(await readFile(await d.path(),'utf8'));assert.ok(trace.trace.frames.length>0);assert.equal(trace.trace.hz,60);
  await page.locator('#quality').selectOption('low');
  if(process.env.CM064_ARTIFACTS){await mkdir(process.env.CM064_ARTIFACTS,{recursive:true});await page.screenshot({path:process.env.CM064_ARTIFACTS+'/game.png'});}
  await page.getByText('Éditeur de monde',{exact:true}).click();await page.locator('#generate').click();await page.locator('#status').filter({hasText:'Monde réalisable'}).waitFor();
  await page.locator('#apply').click();await page.locator('#status').filter({hasText:'Inventaire'}).waitFor({timeout:30000});
  await page.getByText('Studio cinématique et ressources',{exact:true}).click();
  const glbPending=page.waitForEvent('download');await page.locator('#export-glb').click();const glb=await glbPending,bytes=await readFile(await glb.path());assert.equal(bytes.readUInt32LE(0),0x46546c67);assert.equal(bytes.readUInt32LE(4),2);
  const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());assert.ok(json.animations?.length);assert.ok(json.meshes?.length);
  const exports=[];const capture=d=>exports.push(d);page.on('download',capture);await page.locator('#export-blender').click();
  for(let i=0;i<100&&exports.length<2;i++)await delay(100);page.off('download',capture);assert.equal(exports.length,2,'GLB + Blender plan download');
  const modelDownload=exports.find(d=>d.suggestedFilename().endsWith('.glb')),planDownload=exports.find(d=>d.suggestedFilename()==='blender-plan.json');assert.ok(modelDownload&&planDownload);
  const model=await readFile(await modelDownload.path()),plan=JSON.parse(await readFile(await planDownload.path(),'utf8'));assert.equal(createHash('sha256').update(model).digest('hex'),plan.assetSha256);
  if(process.env.CM064_ARTIFACTS){await mkdir(process.env.CM064_ARTIFACTS,{recursive:true});await writeFile(process.env.CM064_ARTIFACTS+'/studio-asset.glb',model);await writeFile(process.env.CM064_ARTIFACTS+'/blender-plan.json',JSON.stringify(plan,null,2));}
  await page.locator('#play-cinema').click();await delay(400);await page.locator('#stop-cinema').click();
  await page.getByText('Projet et personnage',{exact:true}).click();await page.locator('#combat').click();await page.locator('#combat-status').filter({hasText:'PV'}).waitFor();assert.equal(await page.locator('#save').isDisabled(),false);await page.locator('#save').click();await page.locator('#notice').filter({hasText:'sauvegardée'}).waitFor();await page.locator('#load').click();await page.locator('#notice').filter({hasText:'restaurée'}).waitFor();assert.equal(await page.locator('#export-trace').isDisabled(),false);await delay(400);const combatPending=page.waitForEvent('download');await page.locator('#export-trace').click();const combatDownload=await combatPending,combatTrace=JSON.parse(await readFile(await combatDownload.path(),'utf8'));assert.equal(combatTrace.kind,'combat-physics');assert.ok(combatTrace.frames.length>0);if(process.env.CM064_ARTIFACTS)await writeFile(process.env.CM064_ARTIFACTS+'/combat-trace.json',JSON.stringify(combatTrace));
  await page.goto(base+'/terrain.html');await page.locator('#status').filter({hasText:'Position'}).waitFor({timeout:30000});assert.equal(await page.locator('canvas').count(),1);
  await page.goto(base+'/?relief=1');await page.locator('#status').filter({hasText:'Inventaire'}).waitFor({timeout:30000});await page.locator('#world-stats').filter({hasText:'Relief physique'}).waitFor();
  await page.getByText('Projet et personnage',{exact:true}).click();await page.locator('#combat').click();await page.locator('#combat-status').filter({hasText:'PV'}).waitFor();
  await page.locator('#save').click();await page.locator('#notice').filter({hasText:'sauvegardée'}).waitFor();await page.locator('#load').click();await page.locator('#notice').filter({hasText:'restaurée'}).waitFor();await delay(400);
  const reliefPending=page.waitForEvent('download');await page.locator('#export-trace').click();const reliefDownload=await reliefPending,reliefTrace=JSON.parse(await readFile(await reliefDownload.path(),'utf8'));assert.equal(reliefTrace.start.base.game.profile,'relief-v1');assert.ok(reliefTrace.frames.length>0);
  if(process.env.CM064_ARTIFACTS)await writeFile(process.env.CM064_ARTIFACTS+'/relief-combat-trace.json',JSON.stringify(reliefTrace));
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();server.kill();}
});
