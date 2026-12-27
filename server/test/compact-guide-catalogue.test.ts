import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatMessage } from "../src/llm/types.js";
import type { Locale } from "../src/shared.js";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"ollobu-guide-catalogue-"));
process.env.DB_PATH=":memory:";
process.env.SESSION_SECRET="fixture-compact-guides-test";
process.env.DEFAULT_MODEL="demo";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
delete process.env.CONTEXT_WINDOW_TOKENS;
const {users,bots,skills,memories,rows}=await import("../src/store.js");
const {skillMeta,skillsPromptBlock}=await import("../src/skillhealth.js");
const {rules}=await import("../src/rules.js");
const {apiProviders}=await import("../src/apimodels.js");
const {newTurn}=await import("../src/agent/loop.js");
const {guideIndex}=await import("../src/agent/guides.js");
const {libraryEntries}=await import("../src/skillslibrary.js");
const {OpenAiCompatProvider}=await import("../src/llm/openai-compat.js");
const {splitSystem}=await import("../src/llm/cachelayout.js");
const {CLOSING_RULES,METHOD_BLOCK}=await import("../src/agent/conversationrules.js");
const {modelLine}=await import("../src/agent/conversationrules.js");
const signal=new AbortController().signal;
const locales:Locale[]=["fr","en","es","de","it","pt","zh","ja","ar","hi"];
const cases=[{locale:"fr" as const,request:"Ouvre notre affiche originale, rectifie seulement le rendez-vous et garde les calques. Prépare une publication sans la diffuser."},{locale:"zh" as const,request:"我们已有的活动海报只改日期，保留其余图层和内容；准备通知文字，但请先保留为草稿。"}];
const fullGuide = (s:string) => /## Task guides\n[\s\S]*?(?=\n\n)/.exec(s)?.[0]??"";
let serial=0;
const setup=(locale:Locale)=>{
 const u=users.create(`owner-${locale}-${++serial}@example.invalid`,"Association","fixture",locale);
 const p=apiProviders.create(u.id,{name:"Offline metadata only",baseUrl:"https://fixture.invalid/v1",key:null,preset:"",images:false,models:["small","large","unknown"].map((id,i)=>({id,contextWindow:[16384,131072,null][i],input:null,output:null,cached:null}))});
 const bot=bots.create(u.id,{name:"Compagnon",model:p.id+":small",instructions:"Conserve les fichiers originaux."});
 const own=skills.create(bot.id,"Owner procedure","Existing poster","Keep the source and verify the date.",false,{}, { approvals:"Confirm the recipient before sending.",check:"Check every layer."});
 skillMeta.setFlag(own.id,"alwaysFull",true);
 const secret=skills.create(bot.id,"Only by request","explicit","NEVER_INLINE_FIXTURE",false);
 skillMeta.setFlag(secret.id,"onlyOnRequest",true);
 rules.create(u.id,"Never send without my explicit consent.",bot.id);
 memories.add(bot.id,"Our fictional association has three editable layers.");
 return {u,bot,small:p.id+":small",large:p.id+":large",unknown:p.id+":unknown"};
};

test("actual turn opts in only for known small-context API with discovery; nothing else in stable prompt or schemas changes",async()=>{
 for(const item of cases){
  const {u,bot,small,large}=setup(item.locale);
  const trigger={kind:"user" as const,text:item.request};
  rows.append(bot,{kind:"message",role:"user",text:item.request});
  const compact=await newTurn({...bot,model:small},u,0,signal,false,trigger);
  const normal=await newTurn({...bot,model:large},u,0,signal,false,trigger);
  const tiny=fullGuide(compact.system), full=fullGuide(normal.system);
  assert.match(tiny,/guide_read.*catalogue/);
  assert.match(tiny,/skill_read.*sklubot/);
  assert.ok(Buffer.byteLength(tiny)<Buffer.byteLength(full)-2000);
  assert.equal(splitSystem(compact.system).stable.replace(tiny,full),splitSystem(normal.system).stable,"only the shipped index is replaced");
  assert.deepEqual(compact.tools,normal.tools,"all mandatory and other tool schemas/permissions identical");
  assert.equal(compact.methodBrief,normal.methodBrief);
  assert.ok(compact.system.includes(skillsPromptBlock(bot.id)));
  for(const s of ["Never send without my explicit consent.","Conserve les fichiers originaux.","Confirm the recipient before sending.","Check every layer.",CLOSING_RULES,METHOD_BLOCK,"Our fictional association has three editable layers."]) assert.ok(compact.system.includes(s),s.slice(0,40));
  assert.doesNotMatch(compact.system,/NEVER_INLINE_FIXTURE/);
  assert.equal(splitSystem(compact.system).turn.replace(modelLine(small,u.id),modelLine(large,u.id)),splitSystem(normal.system).turn);
  // Capture real wire assembly. The fake fetch never opens a network connection or invokes a model.
  const messages:ChatMessage[]=[{role:"user",content:[{type:"text",text:item.request}]}];
  async function capture(t:typeof compact){
   let body:any;
   const fake=new OpenAiCompatProvider({id:"fixture",label:"Transport snapshot (not model)",baseUrl:"https://fixture.invalid/v1",apiKeyEnv:"",apiKey:()=>"test-only",models:["fixture"],fetch:async(_url,init)=>{body=JSON.parse(String(init.body));return new Response('data: {"choices":[{"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',{status:200,headers:{"content-type":"text/event-stream"}});}});
   await fake.runTurn({model:"fixture",system:t.system,methodBrief:t.methodBrief,messages,tools:t.tools,effort:"medium",signal});
   return body;
  }
  const compactWire=await capture(compact), normalWire=await capture(normal);
  assert.deepEqual(compactWire.tools,normalWire.tools);
  assert.ok(JSON.stringify(normalWire).length-JSON.stringify(compactWire).length>2000);
  console.log(`${item.locale}: stable ${Buffer.byteLength(splitSystem(normal.system).stable)} -> ${Buffer.byteLength(splitSystem(compact.system).stable)} B; OpenAI wire ${Buffer.byteLength(JSON.stringify(normalWire))} -> ${Buffer.byteLength(JSON.stringify(compactWire))} B (no network, no inference)`);
 }
});

test("unknown/large model, mode without either tool, subscription or workshop retain original guide index",async()=>{
 const {u,bot,small,large,unknown}=setup("en");
 const trigger={kind:"user" as const,text:"Draft a quote"};
 for(const [b,engine,t] of [
  [{...bot,model:large},false,trigger],
  [{...bot,model:unknown},false,trigger],
  [{...bot,model:small,disabledTools:["memory"]},false,trigger],
  [{...bot,model:small},true,trigger],
  [{...bot,model:"codex:default"},false,trigger],
  [{...bot,model:small},false,{...trigger,workshop:{version:1,connectorId:null}}],
 ] as const){
  const turn=await newTurn(b,u,0,signal,engine,t);
  assert.match(fullGuide(turn.system),/Rédiger un devis/);
  assert.doesNotMatch(fullGuide(turn.system),/guide_read.*catalogue/);
 }
});

test("compact discovery retrieves every exact guide and relevant built-in skill in each supported locale",async()=>{
 for(const locale of locales){
  const {u,bot}=setup(locale);
  const turn=await newTurn(bot,u,0,signal,false,{kind:"user",text:"methodes"});
  const guide=turn.builtin.get("guide_read")!, skill=turn.builtin.get("skill_read")!;
  assert.ok(guide && skill);
  const ctx={bot,user:u,depth:0,signal};
  const index=await guide.run({name:"catalogue"},ctx);
  assert.ok(!index.isError);
  for(const g of guideIndex()){
   assert.ok(index.content.includes(g.id)&&index.content.includes(g.name)&&index.content.includes(g.description),g.id);
   const full=await guide.run({name:g.id},ctx);
   assert.ok(!full.isError&&full.content.includes("not a permission"),g.id);
  }
  const entry=libraryEntries().find(x=>x.id==="monter-un-devis")!;
  const found=await skill.run({name:"sklubot",query:entry.title[locale]??entry.title.en},ctx);
  assert.match(found.content,/sklubot\/monter-un-devis/);
  assert.ok(!(await skill.run({name:"sklubot/monter-un-devis"},ctx)).isError);
  assert.ok(!(await skill.run({name:"Owner procedure"},ctx)).isError);
  assert.ok((await skill.run({name:"Only by request"},ctx)).isError);
  assert.ok((await guide.run({name:"../../outside-file"},ctx)).isError);
 }
});

test("primary companion recruitment capability and full library roster are unchanged",async()=>{
 const {u,bot,small,large}=setup("fr"); bots.makePrimary(u.id,bot.id);
 const primary=bots.byId(bot.id)!; const trigger={kind:"user" as const,text:"Create a permanent accountant for recurring work"};
 const compact=await newTurn({...primary,model:small},u,0,signal,false,trigger);
 const normal=await newTurn({...primary,model:large},u,0,signal,false,trigger);
 assert.ok(compact.builtin.has("bot_propose"));
 assert.deepEqual(compact.tools,normal.tools);
 assert.equal(splitSystem(compact.system).stable.replace(fullGuide(compact.system),fullGuide(normal.system)),splitSystem(normal.system).stable);
 assert.match(compact.system,/at most one proposal per conversation per day/);
 for(const entry of libraryEntries()) assert.ok(compact.system.includes(entry.id),entry.id);
});
