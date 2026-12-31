import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { qualifyLocal } from './local-qualification.mjs';
const model='local:test',digest='a'.repeat(64);
async function withServer(handler,fn){
  const server=createServer((req,res)=>{res.setHeader('content-type','application/json');handler(req,res);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{await fn(server.address().port);}finally{await new Promise(resolve=>server.close(resolve));}
}
const tags={models:[{name:model,digest,size:123}]};
test('real loopback HTTP observation remains distinct from attested inference',async()=>{
  let body='',requests=0;
  await withServer((req,res)=>{
    if(req.url==='/api/tags')return res.end(JSON.stringify(tags));
    requests++;req.on('data',d=>body+=d);req.on('end',()=>res.end(JSON.stringify({model,done:true,message:{content:'15'}})));
  },async port=>{
    const report=await qualifyLocal({model,port,limit:1});
    assert.equal(report.passed,1);assert.equal(report.success,true);assert.equal(report.fullCampaign,false);
    assert.equal(report.liveEvidenceVerified,false);assert.equal(report.modelDigest,digest);
  });
  assert.equal(requests,1);assert.equal(JSON.parse(body).model,model);
});
test('unavailable model never triggers inference or download',async()=>{
  await withServer((req,res)=>{assert.equal(req.url,'/api/tags');res.end(JSON.stringify({models:[]}));},async port=>{
    await assert.rejects(qualifyLocal({model,port,limit:1}),/no pull attempted/);
  });
});
test('reject cloud names before any request',async()=>{
  await assert.rejects(qualifyLocal({model:'qwen:cloud'}),/non-cloud/);
});
test('refuse remote registry record',async()=>{
  await withServer((req,res)=>{assert.equal(req.url,'/api/tags');res.end(JSON.stringify({models:[{...tags.models[0],remote_host:'cloud'}]}));},async port=>{
    await assert.rejects(qualifyLocal({model,port,limit:1}),/identity/);
  });
});
test('malformed response stops campaign and is never successful',async()=>{
  let calls=0;
  await withServer((req,res)=>{
    if(req.url==='/api/tags')return res.end(JSON.stringify(tags));
    calls++;res.end(JSON.stringify({model,done:false,message:{content:'15'}}));
  },async port=>{
    const r=await qualifyLocal({model,port,limit:3});
    assert.equal(r.success,false);assert.equal(r.attempted,1);assert.equal(r.passed,0);
  });assert.equal(calls,1);
});
test('changed local model invalidates the run',async()=>{
  let reads=0;
  await withServer((req,res)=>{
    if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{...tags.models[0],digest:reads++?'b'.repeat(64):digest}]}));
    res.end(JSON.stringify({model,done:true,message:{content:'15'}}));
  },async port=>await assert.rejects(qualifyLocal({model,port,limit:1}),/changed/));
});
