import {test} from "node:test";
import assert from "node:assert/strict";
import {atelierUrl, validHello, parseCall, replyChoices, fileName, fileMime, recordsPath} from "../src/lib/artifactBridge.ts";
import {setPagesOrigin} from "../src/lib/pagesOrigin.ts";
import {withArtifactSDK} from "../../server/src/artifacts/sdk.ts";
import {artifactNotice, frameChange, handleArtifactDataEvent, onArtifactData} from "../src/lib/artifactLive.ts";
import vm from "node:vm";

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
test("ART-09: system requests are bounded, typed and limited to text files",()=>{
  assert.deepEqual(parseCall({id:1,action:"notify",title:"Rappel",body:"Pause",x:1}),{id:1,action:"notify",title:"Rappel",body:"Pause"});
  assert.deepEqual(parseCall({id:1,action:"notify",title:"Rappel"}),{id:1,action:"notify",title:"Rappel",body:""});
  for(const change of [{title:""},{title:" "},{title:"a".repeat(121)},{title:"a\nb"},{title:"x\u202eZ"},{body:"b".repeat(501)},{body:"\u0007"},{body:3},{title:{}}])
    assert.equal(parseCall({id:1,action:"notify",title:"T",body:"B",...change}),null);
  assert.deepEqual(parseCall({id:2,action:"copy",text:"a\tb\r\nc"}),{id:2,action:"copy",text:"a\tb\r\nc"});
  for(const text of ["","  ","\u0000","x\u2066y","é".repeat(32769),42])
    assert.equal(parseCall({id:2,action:"copy",text}),null);
  const file={id:3,action:"saveFile",name:"Rapport 2026 (v2).csv",text:"a;b\r\n1;2"};
  assert.deepEqual(parseCall(file),{...file,mime:"text/csv"});
  assert.deepEqual(parseCall({...file,text:""}),{...file,text:"",mime:"text/csv"});
  assert.deepEqual(parseCall({...file,mime:"text/plain"}),{...file,mime:"text/plain"});
  for(const name of ["../x.txt","a/b.txt","a\\b.txt",".env.txt","x.exe","run.bat","x.ps1","x.js","x.txt.lnk","x","x.txt ","a..txt","a\u202etxt.exe","x".repeat(118)+".txt",""])
    assert.equal(fileName(name),false,name);
  for(const change of [{mime:"application/x-msdownload"},{mime:"text/javascript"},{mime:1},{text:"x".repeat(1048577)},{text:"é".repeat(524289)},{text:"\u0000"},{name:"setup.sh"}])
    assert.equal(parseCall({...file,...change}),null);
  assert.equal(parseCall({...file,text:"x".repeat(1048576)}).text.length,1048576);
  assert.equal(fileMime("NOTES.MD"),"text/markdown");
  assert.deepEqual(parseCall({id:4,action:"openFile",accept:".csv, text/plain ,application/json"}),{id:4,action:"openFile",accept:".csv,text/plain,application/json"});
  assert.deepEqual(parseCall({id:4,action:"openFile"}),{id:4,action:"openFile",accept:""});
  for(const accept of ["image/*","*/*",".csv;.txt","application/octet-stream","x".repeat(201),3])
    assert.equal(parseCall({id:4,action:"openFile",accept}),null);
});
test("reply choices stop at the next user message and exclude other threads, bots and drafts",()=>{
  const sent={seq:10,botId:"a",generation:1,body:{kind:"message",text:"request",role:"user"}};
  const r={...sent,seq:11,body:{kind:"message",text:"OK",role:"assistant"}};
  const rows=[sent,{...r,seq:9},{...r,botId:"b"},{...r,generation:2},{...r,thread:2},
    ...["streaming","deleted","editedTo","page"].map(k=>({...r,body:{...r.body,[k]:true}})),r,{...sent,seq:12},{...r,seq:13}];
  assert.deepEqual(replyChoices(rows,sent),[{seq:11,text:"OK"}]);
});

test("ART-10: records requests are bounded, named and addressed only under the page's own records",()=>{
  const ok=(x)=>parseCall({id:1,action:"records",scope:"personal",...x});
  assert.deepEqual(ok({op:"list",collection:"quotes",query:{q:"alpha",limit:50,offset:100,where:{client:"alpha",vip:true,total:3}}}),
    {id:1,action:"records",scope:"personal",op:"list",collection:"quotes",query:{q:"alpha",limit:50,offset:100,where:{client:"alpha",vip:true,total:3}}});
  assert.deepEqual(ok({op:"create",collection:"quotes",value:{total:1}}),{id:1,action:"records",scope:"personal",op:"create",collection:"quotes",value:{total:1}});
  assert.equal(ok({op:"update",collection:"quotes",recordId:"q1",revision:2,value:{}}).revision,2);
  assert.equal(ok({op:"delete",collection:"quotes",recordId:"q1",revision:1}).op,"delete");
  for(const bad of [
    {op:"list",collection:"9x"},{op:"list",collection:"../x"},{op:"list",collection:"q",query:{limit:501}},{op:"list",collection:"q",query:{where:{"a b":1}}},
    {op:"list",collection:"q",query:{where:{a:{nested:1}}}},{op:"get",collection:"q"},{op:"get",collection:"q",recordId:"../x"},
    {op:"update",collection:"q",recordId:"a",revision:0,value:1},{op:"delete",collection:"q",recordId:"a"},{op:"create",collection:"q"},
    {op:"create",collection:"q",value:"x".repeat(70000)},{op:"drop",collection:"q"},{op:"list",collection:"q",scope:"everyone"},
  ]) assert.equal(parseCall({id:1,action:"records",scope:"personal",...bad}),null,JSON.stringify(bad).slice(0,80));
  assert.equal(recordsPath("tok",3,ok({op:"list",collection:"quotes",query:{q:"a b",where:{client:"x&y=z"}}})),"/pages/tok/records/personal/quotes?version=3&q=a+b&where.client=x%26y%3Dz");
  assert.equal(recordsPath("tok",3,ok({op:"delete",collection:"quotes",recordId:"q1",revision:4})),"/pages/tok/records/personal/quotes/q1?version=3&revision=4");
  assert.match(withArtifactSDK("<!doctype html><p>x</p>",nonce),/records:\(collection,scope="personal"\)/);
});

test("ART-13: a data-change event reaches open frames as a notice with no data, and never as a call",()=>{
  const got=[];
  const off=onArtifactData(n=>got.push(n));
  assert.equal(handleArtifactDataEvent({type:"rows"}),false);
  assert.equal(handleArtifactDataEvent({type:"artifactData",token:"tok",scope:"shared",collection:"rdv",revision:3,value:{secret:1}}),true);
  assert.equal(handleArtifactDataEvent({type:"artifactData",token:"tok",scope:"everyone"}),true,"consumed but dropped");
  assert.equal(handleArtifactDataEvent({type:"artifactData",token:"tok",scope:"shared",collection:"../x"}),true);
  off();
  handleArtifactDataEvent({type:"artifactData",token:"tok",scope:"personal"});
  assert.deepEqual(got,[{token:"tok",scope:"shared",collection:"rdv",revision:3}]);
  assert.deepEqual(frameChange(got[0]),{type:"change",scope:"shared",collection:"rdv"});
  assert.deepEqual(frameChange(artifactNotice({token:"t",scope:"personal"})),{type:"change",scope:"personal"});
  assert.equal(parseCall({...frameChange(got[0]),id:1}),null,"a notice is a message TO the app, never a call from it");
});

test("ART-13: the SDK's window.sklubot.onChange receives only well-formed notices from its own port",async()=>{
  const html=withArtifactSDK("<!doctype html><p>x</p>",nonce);
  const code=/<script>([\s\S]*)<\/script>/.exec(html)[1];
  let port;
  const win={location:{href:"https://pages.test/p/t/v/1/x/?atelier="+nonce},addEventListener(){},MessageChannel,setTimeout,clearTimeout,URL,Object,Promise,Error,TypeError,Set};
  win.window=win;
  win.parent={postMessage(_m,_o,ports){port=ports[0];}};
  vm.runInNewContext(code,win);
  assert.ok(port,"the SDK transferred its port to the parent");
  const seen=[];
  const off=win.sklubot.onChange(n=>seen.push(n));
  assert.throws(()=>win.sklubot.onChange("not a function"));
  for(const m of [{type:"change",scope:"shared",collection:"rdv",value:{secret:1}},{type:"change",scope:"personal"},
    {type:"change",scope:"everyone"},{type:"change",scope:"shared",collection:"../x"},{type:"change",scope:"shared",id:4}])port.postMessage(m);
  await new Promise(r=>setTimeout(r,50));
  off();
  port.postMessage({type:"change",scope:"shared"});
  await new Promise(r=>setTimeout(r,50));
  // The data is dropped, a bad scope or a message with an id (a reply) is ignored, a bad collection name is dropped
  // (the notice stays "shared data changed"), and nothing arrives after unsubscribing.
  assert.deepEqual(seen.map(n=>({...n})),[{scope:"shared",collection:"rdv"},{scope:"personal"},{scope:"shared"}]);
  assert.ok(seen.every(n=>Object.isFrozen(n)));
  port.close();
});
