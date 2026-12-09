import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
const root=new URL('artifacts/horizon-export/',import.meta.url);
const types={html:'text/html',mjs:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const path=req.url==='/'?'index.html':req.url.slice(1);
  if(!/^(?:index\.html|style\.css|runtime\.mjs|scene\.mjs|timeline\.mjs|project\.json|assets\/(?:far|mid|near)\.svg)$/.test(path)){res.writeHead(404).end();return;}
  try{const data=await readFile(new URL(path,root));res.writeHead(200,{'Content-Type':types[path.split('.').at(-1)]});res.end(data);}catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch();
  await mkdir(new URL('artifacts/',import.meta.url),{recursive:true});
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport});const errors=[],external=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text);});
    page.on('request',r=>{if(!r.url().startsWith(url+'/'))external.push(r.url());});
    await page.goto(url);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('0.00 / 7.00'));
    await page.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth>0));
    const visible=page.locator('.clip:not([hidden])');
    assert.equal(await visible.count(),1);
    await page.evaluate(()=>scrollTo(0,(document.querySelector('#journey').offsetHeight-innerHeight)*.5));
    await page.waitForFunction(()=>document.querySelectorAll('.clip:not([hidden])').length===2);
    const op=await visible.last().evaluate(e=>Number(e.style.opacity));assert.ok(op>.4&&op<.6);
    await page.screenshot({path:new URL('artifacts/export-'+viewport.width+'.png',import.meta.url).pathname});
    await page.locator('#time').evaluate(el=>{el.value='1';el.dispatchEvent(new Event('input',{bubbles:true}));});
    assert.equal(await visible.count(),1);assert.equal(await page.locator('.clip').last().evaluate(e=>e.hidden),false);
    await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>!document.querySelector('.clip').hidden&&document.querySelectorAll('.clip:not([hidden])').length===1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await page.close();
  }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
