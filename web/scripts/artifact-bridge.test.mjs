import {test} from "node:test";
import assert from "node:assert/strict";
import {atelierUrl, validHello, parseCall, replyChoices} from "../src/lib/artifactBridge.ts";
import {setPagesOrigin} from "../src/lib/pagesOrigin.ts";
import {withArtifactSDK} from "../../server/src/artifacts/sdk.ts";

const nonce="a".repeat(32);
test("capabilities are opt-in and limited to the expected page, version and host",()=>{
  const base="https://app.test";
  const path="/p/token/v/3/exp.mac/";
  assert.deepEqual(atelierUrl(path,"token",base,nonce),{href:base+path+"?atelier="+nonce,version:3});
  for(const src of ["/p/token/","//elsewhere.test"+path,path+"file.js",path.replace("token","other"),path.replace("3","0"),"https://a@app.test"+path])
    assert.equal(atelierUrl(src,"token",base,nonce),null);
  setPagesOrigin("https://pages.test");
  try {assert.equal(atelierUrl("https://pages.test"+path,"token",base,nonce).version,3)}
  finally {setPagesOrigin("")}
  const html="<!doctype html><html></html>";
  assert.equal(withArtifactSDK(html),html);
  assert.equal(withArtifactSDK(html,"no"),html);
  assert.match(withArtifactSDK(html,nonce),/^<!doctype html><script>.*\n/);
});
test("channel requires exactly the expected opaque frame and a fresh port",()=>{
  const source={};
  const e={source,origin:"null",data:{nonce,type:"sklubot.atelier.v1"},ports:[{}]};
  assert.equal(validHello(e,source,nonce),true);
  for(const change of [{source:{}},{origin:"https://pages.test"},{ports:[]},{data:{nonce}},{data:{...e.data,nonce:"b"}}])
    assert.equal(validHello({...e,...change},source,nonce),false);
});
test("bridge only passes bounded plain JSON and whitelisted operations",()=>{
  const valid={action:"save",scope:"personal",value:{demo:[1,"test",null]},revision:0,id:1};
  assert.deepEqual(parseCall(valid),valid);
  let large="ab";for(let i=0;i<14;i++)large=[large,large,large];
  const cycle={};cycle.self=cycle;
  for(const value of [NaN,undefined,new Date(),new Map(),cycle,large,"é".repeat(33000),JSON.parse('{"__proto__":{}}')])
    assert.equal(parseCall({...valid,value}),null);
  for(const change of [{scope:"private"},{revision:-1},{action:"eval"},{action:"connect",app:"a/b",text:"test"},{action:"ask",text:"x\u202eZ"},{id:0}])
    assert.equal(parseCall({...valid,...change}),null);
  assert.deepEqual(parseCall({action:"ask",id:2,text:"test",cookie:"x"}),{action:"ask",id:2,text:"test"});
});
test("reply choices stop at the next user message and exclude other threads, bots and drafts",()=>{
  const sent={seq:10,botId:"a",generation:1,body:{kind:"message",text:"request",role:"user"}};
  const r={...sent,seq:11,body:{kind:"message",text:"OK",role:"assistant"}};
  const rows=[sent,{...r,seq:9},{...r,botId:"b"},{...r,generation:2},{...r,thread:2},
    ...["streaming","deleted","editedTo","page"].map(k=>({...r,body:{...r.body,[k]:true}})),r,{...sent,seq:12},{...r,seq:13}];
  assert.deepEqual(replyChoices(rows,sent),[{seq:11,text:"OK"}]);
});
