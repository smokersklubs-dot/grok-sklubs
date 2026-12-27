// Run with node --import tsx scripts/market-public-smoke.mjs on an isolated runner.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'market-smoke-'));
process.env.NO_SCHEDULER='1';
process.env.SESSION_SECRET=crypto.randomUUID()+crypto.randomUUID();
delete process.env.ALLOW_PRIVATE_FETCH;
const {api}=await import('../server/src/routes.ts');
const {previewSpec}=await import('../server/src/clientshared/openapi.ts');
let cookie='';
const request=(path,body)=>api.request('http://localhost'+path,{
  method:body?'POST':'GET',headers:{cookie,'content-type':'application/json'},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
assert.equal((await request('/connectors/openapi',{})).status,401);
const s=await request('/auth/signup',{email:'market@example.test',name:'Demo',password:crypto.randomUUID(),locale:'fr'});
assert.equal(s.status,200);
cookie=s.headers.get('set-cookie').split(';')[0];
const botId=(await (await request('/bots')).json()).bots[0].id;
const run=async(name,fn)=>{
  try {await fn();console.log(name,'OK');}
  catch(e){console.error(name,'failed',e.message.slice(0,120));process.exitCode=1;}
};
await run('MCP registry',async()=>{
  const r=await request('/connectors/registry/search',{query:'github'});
  assert.equal(r.status,200);
  const page=await r.json();
  console.log('first page HTTPS endpoints',page.items.length);
  assert(page.items.length>0);
  if(page.cursor){
    await new Promise(resolve=>setTimeout(resolve,3300));
    const next=await request('/connectors/registry/search',{query:'github',cursor:page.cursor});
    assert.equal(next.status,200);
    assert.notEqual((await next.json()).cursor,page.cursor);
    console.log('pagination OK');
  }
});
await run('Petstore',async()=>{
  const r=await fetch('https://petstore3.swagger.io/api/v3/openapi.json',{redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200);
  const doc=previewSpec(await r.text());
  const endpoints=doc.endpoints.filter(e=>e.method==='GET').slice(0,40);
  const result=await request('/connectors/openapi',{name:'Petstore',baseUrl:'https://petstore3.swagger.io/api/v3',botId,endpoints});
  assert.equal(result.status,201);
  const item=(await (await request('/api-connectors')).json()).connectors[0];
  assert.equal(item.status,'pending');
  assert.equal(item.endpoints.length,endpoints.length);
  console.log('saved GET operations',item.endpoints.length);
});
await run('Microsoft Learn public MCP',async()=>{
  const apps=(await (await request('/connectors/catalog')).json()).apps;
  const entry=apps.find(x=>x.id==='microsoft-learn');
  assert.equal(entry.url,'https://learn.microsoft.com/api/mcp');
  const r=await request('/connectors',{name:entry.name,url:entry.url,catalogId:entry.id});
  assert(r.ok);
  const {connector}=await r.json();
  console.log('connection',connector.status,'tools',connector.tools.length);
  assert.equal(connector.status,'ready');
  const saved=(await (await request('/connectors')).json()).connectors;
  assert(saved.some(x=>x.id===connector.id && x.url===entry.url));
  assert(connector.tools.some(t=>t.name.includes('microsoft_docs_search')));
});
process.exit(process.exitCode||0);
