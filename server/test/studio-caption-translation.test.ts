import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"studio-captranslate-"));
Object.assign(process.env,{DB_PATH:":memory:",SESSION_SECRET:"caption-translation-local-only",NO_SCHEDULER:"1",COMPUTER:"browser",OPEN_SIGNUP:"1",EMAIL_VERIFICATION:"0",PUBLIC_URL:"https://bots.example.test",HOSTED_MODE:"0"});
const { translateCaptionCues } = await import("../src/studiocaptiontranslate.js");

const cues = [{start:0.21,end:1.55,text:"Bonjour"},{start:1.6,end:3,text:"Merci"}];
const turn = (content:string) => ({stopReason:"end",content:[{type:"text",text:content}]});
test("translation receives text only, keeps exact timing and source intact", async () => {
  const source = structuredClone(cues);
  const actual = await translateCaptionCues(source,3,"fr","zh",async (system,prompt)=>{
    assert.match(system,/French to Simplified Chinese/);
    assert.deepEqual(JSON.parse(prompt),["Bonjour","Merci"]);
    return turn('["你好","谢谢"]');
  });
  assert.deepEqual(actual,[{start:.21,end:1.55,text:"你好"},{start:1.6,end:3,text:"谢谢"}]);
  assert.deepEqual(source,cues);
});
test("malformed, incomplete or manipulated provider output does not replace subtitles", async ()=>{
  for(const result of [turn('["Hello"]'),turn('["Hello", "Thanks", "Extra"]'),turn('[{"text":"hello","start":0},"thanks"]'),turn('["","Thanks"]'),turn(JSON.stringify(["x".repeat(181),"Thanks"])),turn(JSON.stringify(["Hello\u0000","Thanks"])),turn('```json\n["Hello","Thanks"]\n```'),{stopReason:"max_tokens",content:[{type:"text",text:'["Hello","Thanks"]'}]}, {stopReason:"end",content:[{type:"tool_use"}]}]) {
    assert.equal(await translateCaptionCues(cues,3,"fr","en",async()=>result),null);
  }
  assert.equal(await translateCaptionCues(cues,3,"fr","en",async()=>{throw Error("secret");}),null);
});
test("invalid same-language, out-of-bounds, and aborted work never reach the provider",async()=>{
  const ask=async()=>{assert.fail("provider must not be called")};
  const abort=new AbortController(); abort.abort();
  assert.equal(await translateCaptionCues(cues,3,"fr","fr",ask),null);
  assert.equal(await translateCaptionCues(cues,2,"fr","en",ask),null);
  assert.equal(await translateCaptionCues(cues,3,"fr","en",ask,abort.signal),null);
  const many=Array.from({length:100},(_,i)=>({start:i,end:i+1,text:"x".repeat(120)}));
  assert.equal(await translateCaptionCues(many,100,"fr","en",ask),null);
  const a=new AbortController();
  assert.equal(await translateCaptionCues(cues,3,"fr","en",async()=>{a.abort();return turn('["Hi","Thanks"]')},a.signal),null);
});

const {api}=await import("../src/routes.js");
const {bots}=await import("../src/store.js");
const {storedStory}=await import("../src/videostudio.js");
const {pageVersions}=await import("../src/pagefiles.js");
function client(){let cookie="";return async(method:string,path:string,body?:unknown)=>{
  const response=await api.request(path,{method,headers:{"content-type":"application/json",origin:process.env.PUBLIC_URL!,host:"bots.example.test",...(cookie?{cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const set=response.headers.get("set-cookie");if(set?.startsWith("sklubot_session="))cookie=set.split(";")[0];return response;
}}
test("real project route fails closed without consent or provider and never leaks another account's captions",async()=>{
 const owner=client(),other=client();
 const signup=(name:string)=>({email:`${name}@example.com`,name,password:"password-123",locale:"fr",acceptTerms:true});
 const own=await owner("POST","/auth/signup",signup("caption-owner")); assert.equal(own.status,200);const uid=(await own.json() as any).user.id;
 assert.equal((await other("POST","/auth/signup",signup("caption-other"))).status,200);
 const bot=bots.list(uid).find(x=>x.kind==="agent")!;
 const key="11111111-1111-4111-8111-111111111111", path=`artifacts/artifact-video-${key}.html`,base=`/bots/${bot.id}/video-studio`;
 const save=await owner("POST",base,{key,story:{title:"Caption Demo",aspect:"vertical",audio:"",offset:0,muted:false,scenes:[{style:"draw",text:"bonjour",seconds:3,media:""}],captions:cues}});
 assert.equal(save.status,200,await save.clone().text());
 const version=pageVersions.list(bot.id,path)[0]!.id;
 const req={key,version,model:bot.model,source:"fr",target:"en",consent:true};
 assert.equal((await client()("POST",base+"/translate-captions",req)).status,401);
 assert.equal((await other("POST",base+"/translate-captions",req)).status,404);
 assert.equal((await owner("POST",base+"/translate-captions",{...req,consent:false})).status,400);
 assert.equal((await owner("POST",base+"/translate-captions",{...req,version:version-1})).status,409);
 const unavailable=await owner("POST",base+"/translate-captions",req); assert.equal(unavailable.status,409);assert.equal((await unavailable.json() as any).code,"provider");
 assert.deepEqual(storedStory(bot.id,path)?.captions,cues); assert.equal(pageVersions.list(bot.id,path)[0]!.id,version);
 const original={...storedStory(bot.id,path)!,title:"Caption Demo edited"};
 const draft=await owner("POST",base,{key,version,story:original,draft:true});assert.equal(draft.status,200);
 const sourceVersion=(await draft.json() as any).version;
 assert.equal((await other("POST",base+"/preserve-caption-source",{key,version:sourceVersion})).status,404);
 assert.equal((await owner("POST",base+"/preserve-caption-source",{key,version})).status,409);
 assert.equal((await owner("POST",base+"/preserve-caption-source",{key,version:sourceVersion})).status,200);
 const translated=await translateCaptionCues(cues,3,"fr","en",async()=>turn('["Hello","Thank you"]'));
 assert.equal((await owner("POST",base,{key,version:sourceVersion,story:{...original,captions:translated},draft:true})).status,200);
 assert.deepEqual(storedStory(bot.id,path)?.captions,translated);
 const kept=pageVersions.get(bot.id,path,sourceVersion);assert.ok(kept);
 assert.deepEqual(JSON.parse(kept.files.find(f=>f.file==="studio.json")!.content).captions,cues);
});
