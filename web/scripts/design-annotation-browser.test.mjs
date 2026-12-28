import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mustRun } from './require-env.mjs';
const ROOT=join(dirname(fileURLToPath(import.meta.url)),'..');
let browser;let reason='';
try{const {chromium}=await import('playwright');browser=await chromium.launch({executablePath:process.env.SKLUBOT_CHROMIUM_EXECUTABLE});}catch(e){reason=String(e.message).split('\n')[0];}
const skip=browser?false:mustRun('SKLUBOT_REQUIRE_BROWSER',reason);
test('native annotation panel exports unchanged source and exact transparent mask without provider calls', {skip,timeout:90_000},async()=>{
 const {createServer}=await import('vite');const server=await createServer({root:ROOT,logLevel:'error',cacheDir:join(ROOT,'../tmp/vite-annotation'),server:{port:0}});await server.listen();
 const base=server.resolvedUrls.local[0], context=await browser.newContext({locale:'fr-FR',acceptDownloads:true,viewport:{width:390,height:700}});
 try{
 const page=await context.newPage();const errors=[];const calls=[];page.on('pageerror',e=>errors.push(e.message));
 // This is a local-only feature. Block, as well as record, any accidental API or external request.
 await context.route('**/*',r=>{const url=r.request().url();if(url.includes('/api/')||(!url.startsWith(base)&&!url.startsWith('data:')&&!url.startsWith('blob:'))){calls.push(url);return r.abort();}return r.continue();});
 const body=await server.transformIndexHtml('/annotation-fixture.html',`<!doctype html><html lang="fr"><body><div style="width:340px" id="root"></div><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';import {DesignImageAnnotation} from '/src/components/DesignImageAnnotation.tsx';import {setLocale,localeReady} from '/src/i18n/index.ts';
 await localeReady;await setLocale('fr');const c=document.createElement('canvas');c.width=80;c.height=40;const g=c.getContext('2d');g.fillStyle='blue';g.fillRect(0,0,80,40);g.fillStyle='red';g.fillRect(20,10,40,20);window.source=c.toDataURL();const root=createRoot(document.getElementById('root'));root.render(React.createElement(DesignImageAnnotation,{src:window.source}));window.replaceSource=()=>{g.fillStyle='green';g.fillRect(0,0,80,40);root.render(React.createElement(DesignImageAnnotation,{src:c.toDataURL()}));};
 </script></body></html>`);
 await page.route(`${base}annotation-fixture.html`,r=>r.fulfill({contentType:'text/html',body}));await page.goto(`${base}annotation-fixture.html`);await page.getByText('Annoter une zone',{exact:true}).click();
 const img=page.getByTestId('design-annotation-image');await page.getByRole('button',{name:'Choisir une zone'}).waitFor();
 assert.ok(await page.getByText('Il n’est ni anonymisé ni un PNG prêt à partager.',{exact:false}).isVisible());
 const b=await img.boundingBox();assert.ok(b.width>100&&b.height>30);await page.mouse.move(b.x+b.width*.125,b.y+b.height*.25);await page.mouse.down();await page.mouse.move(b.x+b.width*.65,b.y+b.height*.75,{steps:5});await page.mouse.up();await page.getByTestId('design-annotation-selection').waitFor();
 assert.equal(await page.getByRole('button',{name:'Préparer une retouche (image originale incluse)'}).isEnabled(),false);await page.getByText('Instruction',{exact:true}).locator('textarea').fill('Remplacer rouge par vert');
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Préparer une retouche (image originale incluse)'}).click();const file=await download;const doc=JSON.parse(await readFile(await file.path(),'utf8'));
 assert.equal(doc.status,'prepared-not-executed');assert.equal(doc.source.dataUrl,await page.evaluate(()=>window.source));assert.equal(doc.instruction,'Remplacer rouge par vert');assert.ok(doc.selection.x>=9&&doc.selection.x<=11&&doc.selection.width>30&&doc.selection.height>15);
 const sourceOutside=await page.evaluate(async src=>{const i=new Image();i.src=src;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext('2d');g.drawImage(i,0,0);return {w:c.width,h:c.height,out:[...g.getImageData(79,39,1,1).data]};},doc.source.dataUrl);assert.deepEqual(sourceOutside,{w:80,h:40,out:[0,0,255,255]});
 const pixels=await page.evaluate(async ({mask,selection})=>{const i=new Image();i.src=mask.dataUrl;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext('2d');g.drawImage(i,0,0);const rgba=(x,y)=>Array.from(g.getImageData(x,y,1,1).data);let wrong=0;for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const inside=x>=selection.x&&x<selection.x+selection.width&&y>=selection.y&&y<selection.y+selection.height;const expected=inside?0:255;if(rgba(x,y).some(channel=>channel!==expected))wrong++;}return {w:c.width,h:c.height,in:rgba(selection.x,selection.y),out:rgba(selection.x-1,selection.y),wrong};},doc);
 assert.deepEqual(pixels,{w:80,h:40,in:[0,0,0,0],out:[255,255,255,255],wrong:0});
 await page.evaluate(()=>window.replaceSource());await page.waitForFunction(()=>document.querySelector('textarea').value==='');assert.equal(await page.getByRole('button',{name:'Préparer une retouche (image originale incluse)'}).isEnabled(),false);
 assert.deepEqual(calls,[]);assert.deepEqual(errors,[]);
 }finally{await context.close();await server.close();await browser.close();}
});
