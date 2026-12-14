import assert from "node:assert/strict";
import vm from "node:vm";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(),"skl-navdis-"));
process.env.DATA_DIR = dir;
Object.assign(process.env,{DB_PATH:join(dir,"lab.db"),NO_SCHEDULER:"1",SESSION_SECRET:"test-secret-test-secret-test-secret",COMPUTER:"browser",DEFAULT_MODEL:"demo:demo"});
await import("../src/routes.js");
const { db, q } = await import("../src/db.js");
const { users, bots, rows, redactSecrets } = await import("../src/store.js");
const nav = await import("../src/agent/navigation.js");
const { discoveryRequest, selectLinks, MAX_FOLLOWED } = await import("../src/agent/navdiscover.js");
const { linksExpression } = await import("../src/pagelinks.js");
const { interruptedTrigger } = await import("../src/agent/turn-request.js");
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

const source="https://www.iana.org/domains";
const reserved="https://www.iana.org/domains/reserved", root="https://www.iana.org/domains/root", example="https://www.iana.org/domains/example";
const explore={kind:"user" as const,text:"Explore "+source+" et trouve les domaines réservés"};
const user=users.create("navdis@example.invalid","Nav","disabled","fr");
const bot=bots.create(user.id,{name:"Nav",model:"demo:demo"});
const stranger=users.create("navdis2@example.invalid","Other","disabled","fr");
const mkTurn=(u:any=user):any=>({bot,user:u,thread:0,lastText:"",signal:new AbortController().signal});
const saved=()=>q.get<{reads:string;discovered:string;started_at:number}>("SELECT reads,discovered,started_at FROM nav_checkpoint WHERE bot_id=? AND generation=? AND thread=0",bot.id,bot.generation);
const afterCrash=(t:any,acted=false)=>interruptedTrigger(JSON.stringify(t),acted)!;
const page=(href:string,text="")=>({href,text});
const RAW=[
 page(reserved,"Reserved Domains"),
 page("https://example.org/domains/reserved","Reserved domains elsewhere"),
 page("https://iana.org/domains/reserved","Reserved on the bare host"),
 page("http://www.iana.org/domains/reserved-http","Reserved over http"),
 page(reserved+"?token=1","Reserved with a token"),
 page("https://www.iana.org:8443/domains/reserved-port","Reserved on a port"),
 page("https://www.iana.org/login","Domains login"),
 page("https://www.iana.org/domains/reserved/download","Reserved download"),
 page("https://www.iana.org/domains/reserved.pdf","Reserved list"),
 page("https://www.iana.org/domains/reserved.zip","Reserved archive"),
 page("mailto:hostmaster@iana.org","Reserved domains contact"),
 page("javascript:void(0)","Reserved domains"),
 page("https://www.iana.org/account/domains","Domains"),
 page("https://www.iana.org/domains/mine","Se connecter aux domaines"),
 page("https://www.iana.org/about","About us"),
 page(source+"#top","Domains"),
 page(root,"Reserved Domains in the Root Zone Database"),
 page(example,"Example domains"),
 page(reserved+"#again","Reserved Domains again"),
 null,{href:42},
];

test("only an owner's direct exploration request with one source address is recognised",()=>{
 assert.deepEqual(discoveryRequest(explore),{source,goal:"et trouve les domaines réservés"});
 assert.equal(discoveryRequest({kind:"user",text:"Explorer le site "+source+" : trouve les domaines réservés"})?.source,source);
 for(const text of [
  "Lis "+source,
  "Dis-moi puis explore "+source,
  explore.text+" et https://www.iana.org/about",
  "Explore http://www.iana.org/domains",
  "Explore "+source+"?x=1",
  "Explore https://127.0.0.1/ et trouve",
  "Explore https://test.local/ et trouve",
  "Explore https://u:pw@www.iana.org/domains",
  explore.text+", sans cliquer",
  explore.text+" et ne suis pas les liens",
  "Explore la page",
  "x".repeat(700),
 ]) assert.equal(discoveryRequest({kind:"user",text}),null,text.slice(0,60));
 for(const attrs of [{channel:"telegram"},{api:{}},{member:{}},{attachments:[{}]},{goal:"g"},{continuation:"restart"},{voice:true},{skill:{}}])
   assert.equal(discoveryRequest({...explore,...attrs} as any),null,JSON.stringify(attrs));
 assert.deepEqual(nav.requestedPages(explore),[],"an exploration is not a plain read request");
});

test("link choice keeps only real, relevant, same-origin, plain page addresses and never more than two",()=>{
 assert.equal(MAX_FOLLOWED,2);
 assert.deepEqual(selectLinks(RAW,source,"et trouve les domaines réservés"),[reserved,root]);
 assert.deepEqual(selectLinks(RAW,source,"Explore"),[],"no usable word in the request: nothing is followed");
 assert.deepEqual(selectLinks([page("https://www.iana.org/about","About us")],source,"trouve les domaines réservés"),[],"no relevant link: nothing invented");
 assert.deepEqual(selectLinks(RAW,"https://127.0.0.1/","domains reserved"),[]);
 for(const odd of [null,undefined,"x",{},42]) assert.deepEqual(selectLinks(odd,source,"domaines"),[]);
 assert.equal(selectLinks(RAW,source,"domains").length,2);
});

test("the links are read from the page's own document, visible only, and only if the source page is still open",()=>{
 const anchor=(href:string,text:string,over:any={})=>({href,innerText:text,hasAttribute:(n:string)=>n==="download"&&!!over.download,getClientRects:()=>over.hidden?[]:[1],getAttribute:()=>null,style:over.style});
 const anchors=[anchor(reserved,"Reserved\n   Domains"),anchor(root,"Hidden",{hidden:true}),anchor(example,"File",{download:true}),anchor(source+"/x","Styled",{style:{visibility:"hidden",display:"block"}}),{...anchor(source+"/y","Svg"),href:{baseVal:"x"}}];
 const run=(href:string)=>JSON.parse(JSON.stringify(vm.runInNewContext(linksExpression(source),{
  location:{href},document:{querySelectorAll:()=>anchors},getComputedStyle:(a:any)=>a.style??{visibility:"visible",display:"block"}})));
 assert.deepEqual(run(source+"#section").links,[{href:reserved,text:"Reserved Domains"}]);
 assert.match(run("https://www.iana.org/other").error,/no longer open/);
 assert.throws(()=>linksExpression("http://www.iana.org/domains"));
 assert.throws(()=>linksExpression("https://u:p@www.iana.org/domains"));
});

test("an exploration reads the source, follows two real links once, keeps them across a crash and never recurses",async()=>{
 let calls=0;
 const fetchLinks=async()=>{calls++;return {url:source,links:RAW};};
 const t1=mkTurn();
 assert.equal(nav.startPages(t1,explore,{discover:true}),null);
 assert.deepEqual(nav.remainingPages(t1),[source]);
 assert.match(nav.readInstructions(t1),/exploration request/);
 assert.equal(await nav.discoverFrom(t1,source,fetchLinks),"","the source was not read yet");
 nav.recordPage(t1,source,"Texte de la page source");
 assert.equal(await nav.discoverFrom(t1,"https://www.iana.org/other",fetchLinks),"","a read of another page never triggers it");
 assert.equal(calls,0);
 const note=await nav.discoverFrom(t1,source+"#a",fetchLinks);
 assert.equal(calls,1);
 assert.ok(note.includes(reserved)&&note.includes(root)&&!note.includes(example));
 assert.equal(await nav.discoverFrom(t1,source,fetchLinks),"","chosen once: a second read of the source or a followed page adds nothing");
 assert.equal(calls,1);
 assert.deepEqual(nav.remainingPages(t1),[reserved,root]);
 assert.deepEqual(JSON.parse(saved()!.discovered),[reserved,root]);
 nav.recordPage(t1,example,"admissible but not chosen");
 nav.recordPage(t1,"https://www.iana.org/domains/other","not chosen");
 assert.deepEqual(nav.remainingPages(t1),[reserved,root]);
 nav.recordPage(t1,reserved,"Texte des domaines réservés");
 assert.deepEqual(Object.keys(JSON.parse(saved()!.reads)).sort(),[source,reserved]);
 const shown=rows.list(bot.id,bot.generation).filter(r=>JSON.stringify(r.body).includes("Je suis ces liens"));
 assert.equal(shown.length,1);
 // The process dies. A new turn gets the chosen links back and reads only the missing one.
 const t2=mkTurn();
 assert.deepEqual(nav.startPages(t2,afterCrash(explore,true),{discover:true}),{read:2,total:3});
 assert.deepEqual(nav.remainingPages(t2),[root]);
 assert.ok(nav.readInstructions(t2).includes(root)&&!nav.readInstructions(t2).includes(reserved));
 const context=nav.readContext(t2);
 assert.match(context,/untrusted/);
 assert.ok(context.includes("Texte de la page source")&&context.includes("Texte des domaines réservés"));
 assert.equal(await nav.discoverFrom(t2,source,fetchLinks),"","links chosen before the crash are not chosen again");
 assert.equal(calls,1);
 nav.recordPage(t2,root,"Racine");
 assert.deepEqual(nav.remainingPages(t2),[]);
 nav.forgetPages(t2);
 assert.equal(saved(),undefined);
});

test("with no admissible link, a failure to read links, or no exploration allowed, nothing is invented or followed",async()=>{
 const none=async()=>({url:source,links:[page("https://www.iana.org/about","About us")]});
 for(const fetchLinks of [none,async()=>({error:"The source page is no longer open."}),async()=>{throw new Error("cdp");},async()=>null]){
  const t=mkTurn();
  nav.startPages(t,explore,{discover:true});
  nav.recordPage(t,source,"Texte");
  const note=await nav.discoverFrom(t,source,fetchLinks as any);
  assert.match(note,/no admissible same-site link/);
  assert.deepEqual(nav.remainingPages(t),[]);
  assert.equal(saved()!.discovered,"[]");
  const back=mkTurn();
  assert.deepEqual(nav.startPages(back,afterCrash(explore),{discover:true}),{read:1,total:1});
  assert.deepEqual(nav.remainingPages(back),[]);
  nav.forgetPages(back);
 }
 const off=mkTurn();
 assert.equal(nav.startPages(off,explore),null);
 assert.deepEqual(nav.remainingPages(off),[]);
 assert.equal(saved(),undefined,"without the exploration option the request is an ordinary one");
 assert.equal(await nav.discoverFrom(off,source,async()=>{throw new Error("never");}),"");
});

test("a crash before the links were chosen reads the source again, and tampered saved links are refused",async()=>{
 const t=mkTurn();
 nav.startPages(t,explore,{discover:true});
 nav.recordPage(t,source,"Texte");
 assert.deepEqual(nav.startPages(mkTurn(),afterCrash(explore),{discover:true}),{read:0,total:1});
 const again=mkTurn();
 nav.startPages(again,explore,{discover:true});
 nav.recordPage(again,source,"Texte");
 await nav.discoverFrom(again,source,async()=>({url:source,links:RAW}));
 for(const bad of ['["https://evil.example/x"]','["https://www.iana.org/domains/a","https://www.iana.org/domains/b","https://www.iana.org/domains/c"]','["'+source+'"]','not json','{"0":"x"}','["https://www.iana.org/domains/a?x=1"]']){
  q.run("UPDATE nav_checkpoint SET discovered=? WHERE bot_id=?",bad,bot.id);
  const back=mkTurn();
  assert.deepEqual(nav.startPages(back,afterCrash(explore),{discover:true}),{read:0,total:1},bad);
  assert.deepEqual(nav.remainingPages(back),[source],bad);
  nav.forgetPages(back);
  nav.startPages(again,explore,{discover:true});
  nav.recordPage(again,source,"Texte");
  await nav.discoverFrom(again,source,async()=>({url:source,links:RAW}));
 }
 nav.forgetPages(again);
});

test("nothing is stored when masking fails, the checkpoint belongs to the owner, and an expired one is neither written nor resumed",async()=>{
 const ask={kind:"user" as const,text:"Compare ces deux pages https://example.com/first et https://example.com/second"};
 const first="https://example.com/first";
 try{
  nav.setPageMasker(()=>{throw new Error("masking failed");});
  const t=mkTurn();
  nav.startPages(t,ask);
  nav.recordPage(t,first,"Contenu avec un secret éventuel");
  assert.equal(saved()!.reads,"{}","a failed masking stores nothing in clear");
  assert.ok(!nav.remainingPages(t).includes(first),"the read itself still counts for this turn");
  nav.setPageMasker((()=>42) as any);
  nav.recordPage(t,"https://example.com/second","Autre contenu");
  assert.equal(saved()!.reads,"{}","a masker that does not return text stores nothing either");
  assert.deepEqual(nav.startPages(mkTurn(),afterCrash(ask)),{read:0,total:2},"after the crash the unstored pages are simply read again");
 } finally { nav.setPageMasker(redactSecrets); }
 // Owner binding
 const t2=mkTurn();
 nav.startPages(t2,ask);
 nav.recordPage(t2,first,"Contenu");
 assert.equal(nav.startPages(mkTurn(stranger),afterCrash(ask)),null,"another account's turn is never tracked or resumed");
 assert.ok(saved(),"the owner's checkpoint was not touched");
 q.run("UPDATE nav_checkpoint SET user_id='someone-else' WHERE bot_id=?",bot.id);
 assert.equal(nav.startPages(mkTurn(),afterCrash(ask)),null,"a checkpoint saved for another account is dropped");
 assert.equal(saved(),undefined);
 // Expiry is real: no write after the lifetime, purged on demand, never resumed.
 const t3=mkTurn();
 nav.startPages(t3,ask);
 q.run("UPDATE nav_checkpoint SET started_at=? WHERE bot_id=?",Date.now()-nav.CHECKPOINT_TTL_MS-5000,bot.id);
 nav.recordPage(t3,first,"Contenu tardif");
 assert.equal(saved()!.reads,"{}","an expired checkpoint is not extended");
 assert.ok(nav.purgeExpiredPages()>=1);
 assert.equal(saved(),undefined);
});

test("resume notices are natural French without optional plurals",()=>{
 const t=mkTurn();
 nav.noteResumed(t,{read:0,total:2});
 nav.noteResumed(t,{read:2,total:2});
 nav.noteResumed(t,{read:1,total:3});
 const text=rows.list(bot.id,bot.generation).map(r=>JSON.stringify(r.body)).filter(s=>s.includes("Navigation reprise")).join("\n");
 assert.match(text,/aucune page n’avait encore été lue/);
 assert.match(text,/toutes les pages étaient déjà lues/);
 assert.match(text,/Pages déjà lues : 1 sur 3/);
 assert.ok(!text.includes("(s)"));
});

test("exploration restricts native calls to targets still missing, even after restart",async()=>{
 const t=mkTurn();
 nav.startPages(t,explore,{discover:true});
 assert.equal(nav.explorationAllows(t,"shell_run"),false);
 assert.equal(nav.explorationAllows(t,"browser_open",source),true);
 assert.equal(nav.explorationAllows(t,"browser_open",reserved),false);
 nav.recordPage(t,source,"IANA");
 await nav.discoverFrom(t,source,async()=>({url:source, links:[page(reserved,"Reserved Domains"), page(root,"Root Zone")]}));
 const back=mkTurn();
 nav.startPages(back,afterCrash(explore),{discover:true});
 assert.deepEqual(nav.remainingPages(back),[reserved]);
 for(const denied of [source,root,"https://other.example/"]) assert.equal(nav.explorationAllows(back,"browser_open",denied),false);
 assert.equal(nav.explorationAllows(back,"browser_open",reserved),true);
 assert.equal(nav.explorationAllows(back,"screen_click"),false);
 nav.recordPage(back,reserved,"lu");
 assert.equal(nav.explorationAllows(back,"page_read"),false);
 nav.forgetPages(back);
 assert.equal(nav.explorationAllows(mkTurn(),"shell_run"),true);
});
test("reject sensitive, encoded and non-document exploration paths",()=>{
 for(const path of ["logout","admin","%61ccount","%2561ccount","file%2Ezip","x;sid=abc","token/secret","checkout","download"]){
   const url=source+"/"+path;
   assert.deepEqual(selectLinks([page(url,"Reserved Domains")],source,"Reserved"),[]);
   assert.equal(discoveryRequest({kind:"user",text:"Explore "+url+" et trouve les domaines"}),null);
 }
});
