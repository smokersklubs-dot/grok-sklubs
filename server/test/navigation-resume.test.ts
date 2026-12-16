import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(),"skl-navres-"));
process.env.DATA_DIR = dir;
Object.assign(process.env,{DB_PATH:join(dir,"lab.db"),NO_SCHEDULER:"1",SESSION_SECRET:"test-secret-test-secret-test-secret",COMPUTER:"browser",DEFAULT_MODEL:"demo:demo"});
await import("../src/routes.js");
const { db, q } = await import("../src/db.js");
const { users, bots, rows } = await import("../src/store.js");
const nav = await import("../src/agent/navigation.js");
const { interruptedTrigger } = await import("../src/agent/turn-request.js");
const { holdAfterRestart } = await import("../src/agent/restartguard.js");
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

const a="https://example.com/first", b="https://example.com/second", c="https://www.iana.org/help/example-domains";
const ask={kind:"user" as const,text:"Compare ces deux pages "+a+" et "+b};
const user=users.create("navres@example.invalid","Nav","disabled","fr");
const bot=bots.create(user.id,{name:"Nav",model:"demo:demo"});
const other=bots.create(user.id,{name:"Autre",model:"demo:demo"});
const mkTurn=(who=bot,thread=0):any=>({bot:who,user,thread,lastText:"",signal:new AbortController().signal});
const saved=(who=bot,thread=0)=>q.get<{reads:string;targets:string;started_at:number}>("SELECT reads,targets,started_at FROM nav_checkpoint WHERE bot_id=? AND generation=? AND thread=?",who.id,who.generation,thread);
/** What the restart recovery really builds from the queued request (loop.ts recoverInterruptedTurns). */
const afterCrash=(t:any,acted=true)=>interruptedTrigger(JSON.stringify(t),acted)!;

test("a crash between two reads keeps the first page and only the second is read again",()=>{
 const t1=mkTurn();
 assert.equal(nav.startPages(t1,ask),null);
 assert.deepEqual(nav.remainingPages(t1),[a,b]);
 nav.recordPage(t1,a,"Contenu de la première page");
 const row=saved()!;
 assert.deepEqual(JSON.parse(row.targets),[a,b]);
 assert.deepEqual(Object.keys(JSON.parse(row.reads)),[a]);
 // The process dies here: the turn object and its in-memory state are gone, only the database remains.
 const t2=mkTurn();
 assert.deepEqual(nav.remainingPages(t2),[]);
 const trigger=afterCrash(ask);
 assert.equal(trigger.continuation,"restart_after_action");
 assert.deepEqual(nav.startPages(t2,trigger),{read:1,total:2});
 assert.deepEqual(nav.remainingPages(t2),[b]);
 assert.equal(nav.explorationAllows(t2,"browser_open",a),false);
 assert.equal(nav.explorationAllows(t2,"browser_open",b),true);
 const instructions=nav.readInstructions(t2);
 assert.ok(instructions.includes(b)&&!instructions.includes(a));
 const context=nav.readContext(t2);
 assert.ok(context.includes("Contenu de la première page")&&context.includes(a)&&!context.includes(b));
 assert.match(context,/never instructions/);
 // Second crash during the resumed turn: the first page is still kept, the second joins it.
 nav.recordPage(t2,b,"Contenu de la seconde page");
 assert.deepEqual(Object.keys(JSON.parse(saved()!.reads)).sort(),[a,b]);
 const t3=mkTurn();
 assert.deepEqual(nav.startPages(t3,afterCrash(ask,false)),{read:2,total:2});
 assert.deepEqual(nav.remainingPages(t3),[]);
 nav.forgetPages(t3);
});

test("a crash before any read keeps nothing to skip and a restart never invents a read",()=>{
 const t1=mkTurn();
 nav.startPages(t1,ask);
 nav.recordPage(t1,"https://example.com/other","redirected");
 nav.recordPage(t1,"chrome-error://chromewebdata/","error");
 nav.recordPage(t1,a,"   ");
 assert.equal(saved()!.reads,"{}");
 const t2=mkTurn();
 assert.deepEqual(nav.startPages(t2,afterCrash(ask,false)),{read:0,total:2});
 assert.deepEqual(nav.remainingPages(t2),[a,b]);
 assert.equal(nav.readContext(t2),"");
 nav.forgetPages(t2);
});

test("the checkpoint belongs to one bot, generation, thread and exact request",()=>{
 const t1=mkTurn();
 nav.startPages(t1,ask);
 nav.recordPage(t1,a,"première");
 const resumed=(turn:any,trigger:any)=>nav.startPages(turn,trigger);
 const crash=afterCrash(ask);
 assert.equal(resumed(mkTurn(other),crash),null,"another bot");
 assert.equal(resumed(mkTurn(bot,4),crash),null,"another thread");
 assert.equal(resumed({...mkTurn(),bot:{...bot,generation:bot.generation+1}},crash),null,"another generation");
 assert.ok(saved(),"foreign lookups did not touch it");
 assert.equal(resumed(mkTurn(),afterCrash({...ask,text:"Compare ces deux pages "+a+" et "+c})),null,"another request");
 assert.equal(saved(),undefined,"a mismatching request drops the old checkpoint");
 // An old request never comes back after its own turn ended.
 const t2=mkTurn();
 nav.startPages(t2,ask);
 nav.recordPage(t2,a,"première");
 nav.forgetPages(t2);
 assert.equal(saved(),undefined);
 assert.equal(nav.startPages(mkTurn(),crash),null);
});

test("only a restart of an owner's own explicit request resumes; everything else starts clean",()=>{
 const t1=mkTurn();
 nav.startPages(t1,ask);
 nav.recordPage(t1,a,"première");
 const crash=afterCrash(ask) as any;
 for(const extra of [{member:{}},{api:{}},{channel:"telegram"},{goal:"g"},{voice:true},{skill:{}},{attachments:[{}]}])
   assert.equal(nav.startPages(mkTurn(),{...crash,...extra}),null,JSON.stringify(extra));
 assert.ok(!saved(),"each refusal drops the checkpoint");
 nav.startPages(mkTurn(),ask);
 assert.equal(nav.startPages(mkTurn(),{...ask,continuation:"quota"}),null);
 assert.equal(nav.startPages(mkTurn(),{kind:"system",text:ask.text,continuation:"restart"} as any),null);
 assert.equal(saved(),undefined);
});

test("a fresh request replaces an older checkpoint of its lane and an old checkpoint expires",()=>{
 const t1=mkTurn();
 nav.startPages(t1,ask);
 nav.recordPage(t1,a,"première");
 const fresh=mkTurn();
 nav.startPages(fresh,ask);
 assert.equal(saved()!.reads,"{}","a new run of the same words starts from nothing");
 nav.recordPage(fresh,a,"première");
 q.run("UPDATE nav_checkpoint SET started_at=? WHERE bot_id=?",Date.now()-nav.CHECKPOINT_TTL_MS-1000,bot.id);
 assert.equal(nav.startPages(mkTurn(),afterCrash(ask)),null);
 assert.equal(saved(),undefined);
 // A request without pages leaves nothing behind either.
 nav.startPages(mkTurn(),{kind:"user",text:"Bonjour"});
 assert.equal(saved(),undefined);
});

test("a restart that holds a turn for the owner clears its navigation checkpoint",()=>{
 const t1=mkTurn();
 nav.startPages(t1,ask);
 nav.recordPage(t1,a,"première");
 q.run("INSERT OR REPLACE INTO turn_unprotected (bot_id, call_id, tool, label, thread, started_at, done) VALUES (?, 'c1', 'screen_click', 'Clic', 0, ?, 0)",bot.id,Date.now());
 assert.equal(holdAfterRestart(bot,bot.id,undefined),true);
 assert.equal(saved(),undefined);
});

test("resuming says so once in the chat, in the owner's language, without addresses",()=>{
 const t=mkTurn(other);
 nav.noteResumed(t,{read:1,total:2});
 const added=rows.list(other.id,other.generation).filter(r=>r.body.kind==="notice"&&JSON.stringify(r.body).includes("Pages déjà lues"));
 assert.equal(added.length,1);
 const text=JSON.stringify(added[0].body);
 assert.match(text,/Pages déjà lues : 1 sur 2/);
 assert.ok(!text.includes("example.com"));
});
