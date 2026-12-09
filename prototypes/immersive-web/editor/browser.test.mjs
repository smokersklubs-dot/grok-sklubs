import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
const root=new URL('dist/',import.meta.url),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const path=req.url==='/'?'index.html':req.url.slice(1);
  if(!/^(?:index\.html|editor\.js|style\.css|assets\/(?:far|mid|near)\.svg)$/.test(path)){res.writeHead(404).end();return;}
  try{const data=await readFile(new URL(path,root));res.writeHead(200,{'Content-Type':types[path.slice(path.lastIndexOf('.'))]});res.end(data);}catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch();
  await mkdir(new URL('artifacts/',import.meta.url),{recursive:true});
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport,acceptDownloads:true});const errors=[],external=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text);});
    page.on('request',r=>{if(!r.url().startsWith(url+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
    await page.goto(url);await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Prêt'));
    assert.equal(await page.locator('#canvas canvas').count()>0,true);
    await page.locator('#opacity').fill('0.4');await page.locator('#opacity').press('Tab');
    assert.equal(await page.locator('#opacity').inputValue(),'0.4');
    await page.locator('#undo').click();assert.equal(await page.locator('#opacity').inputValue(),'1');
    await page.locator('#redo').click();assert.equal(await page.locator('#opacity').inputValue(),'0.4');
    await page.locator('#down').click();assert.deepEqual(await page.locator('#layers button').allTextContents(),['mid','near','far']);
    await page.locator('#end').click();assert.equal(await page.locator('#progress').inputValue(),'1');
    await page.locator('#play').click();await page.waitForFunction(()=>+document.querySelector('#progress').value>.05);
    await page.locator('#stop').click();
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#export').click()]);
    const json=JSON.parse(await readFile(await download.path(),'utf8'));assert.equal(json.layers.find(l=>l.id==='near').opacity,.4);
    await page.locator('#import').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('invalid scene'));
    await page.locator('#import').setInputFiles({name:'valid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Projet modifié'));
    await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#end').click();await page.locator('#play').click();
    assert.equal(await page.locator('#progress').inputValue(),'1');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
    await page.screenshot({path:new URL('artifacts/editor-'+viewport.width+'.png',import.meta.url).pathname,fullPage:true});
    // Real graphical keyframe editing, playback and serialization.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#cinematic').check();
    assert.equal(await page.locator('#opacity').isDisabled(),true);
    await page.locator('#key-property').selectOption('rotation');
    const seek=async v=>page.locator('#progress').evaluate((el,n)=>{el.value=String(n);el.dispatchEvent(new Event('input',{bubbles:true}));},v);
    await seek(0);await page.locator('#key-value').fill('0');await page.locator('#key-add').click();
    await seek(1);await page.locator('#key-value').fill('30');await page.locator('#key-ease').selectOption('inOut');await page.locator('#key-add').click();
    assert.equal(await page.locator('#tracks button').count(),2);
    await seek(0);await page.waitForTimeout(100);const frame0=await page.locator('#canvas canvas').first().evaluate(c=>c.toDataURL());
    await seek(.5);await page.waitForTimeout(100);const frame1=await page.locator('#canvas canvas').first().evaluate(c=>c.toDataURL());
    assert.notEqual(frame1,frame0);
    await page.locator('#tracks button').last().click();assert.equal(await page.locator('#key-value').inputValue(),'30');
    const [animated]=await Promise.all([page.waitForEvent('download'),page.locator('#timeline-export').click()]);
    const project=JSON.parse(await readFile(await animated.path(),'utf8'));assert.deepEqual(project.timeline.tracks[0].keys,[{time:0,value:0,ease:'linear'},{time:4,value:30,ease:'inOut'}]);
    await page.locator('#key-remove').click();assert.equal(await page.locator('#tracks button').count(),1);
    await page.locator('#timeline-import').setInputFiles({name:'animation.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Projet animé importé.');
    assert.equal(await page.locator('#tracks button').count(),2);
    await seek(.5);await page.screenshot({path:new URL('artifacts/timeline-'+viewport.width+'.png',import.meta.url).pathname,fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await page.close();
  }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
