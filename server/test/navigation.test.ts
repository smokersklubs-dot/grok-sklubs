import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(),"skl-read-"));
process.env.DATA_DIR = dir;
Object.assign(process.env,{DB_PATH:join(dir,"lab.db"),NO_SCHEDULER:"1",SESSION_SECRET:"test-secret-test-secret-test-secret",COMPUTER:"browser",DEFAULT_MODEL:"demo:demo"});
await import("../src/routes.js");
const { db } = await import("../src/db.js");
const { users, bots, rows } = await import("../src/store.js");
const { requestedPages, trackPages, recordPage, remainingPages, checkReadReport, readInstructions } = await import("../src/agent/navigation.js");
const { cpuPageBatch } = await import("../src/agent/cpucommand.js");
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const a="https://example.com/first", b="https://example.com/second";
const ask={kind:"user" as const,text:"Compare ces deux pages "+a+" et "+b};
test("French refusals and requests for permission are not invitations to keep working",async()=>{
 const { waitingOrBlocked }=await import("../src/agent/followthrough.js");
 for(const phrase of ["Accès refusé.","Je suis bloqué ici.","Action refusée","Besoin de ton accord","Continue ?"])
   assert.ok(waitingOrBlocked(phrase),phrase);
 assert.ok(!waitingOrBlocked("J’ai lu le site."));
});
test("read receipts are bound to an exact path and turn, not the domain, a quote or a link",()=>{
 const turn={},other={};
 assert.deepEqual(requestedPages({kind:"user",text:"Lis https://example.com"}),["https://example.com/"]);
 assert.deepEqual(requestedPages(ask),[a,b]);
 for(const t of [turn,other])trackPages(t,requestedPages(ask));
 recordPage(turn,a," ");
 recordPage(turn,b+"?other=1","Read");
 recordPage(turn,"chrome-error://chromewebdata/","error");
 assert.deepEqual(remainingPages(turn),[a,b]);
 recordPage(turn,a+"#top","read");
 recordPage(turn,a,"twice");
 assert.deepEqual(remainingPages(turn),[b]);
 assert.ok(!readInstructions(turn).includes(a));
 assert.ok(readInstructions(turn).includes(b));
 recordPage(turn,b,"second");
 assert.deepEqual(remainingPages(turn),[]);
 assert.deepEqual(remainingPages(other),[a,b]);
});
test("CPU uses separate web_fetch calls only for explicit owner requests",()=>{
 const calls=cpuPageBatch(ask);
 assert.deepEqual(calls.map(c=>c.input.url),[a,b]);
 assert.equal(new Set(calls.map(c=>c.id)).size,2);
 assert.ok(calls.every(c=>c.name==="web_fetch"));
 assert.equal(cpuPageBatch({...ask,text:"Read "+a+", "+b+" and https://www.iana.org/"}).length,3);
 for(const text of ["cite "+a+" et "+b,"compare "+a+" sauf "+b,ask.text+" puis envoie",ask.text+"?key=t",ask.text+" et https://x.org/ et https://y.org/",ask.text+" et http://x.org/",ask.text.replace(b,a),ask.text.replace(b,"https://127.0.0.1/"),ask.text.replace(b,"https://test.local/"),ask.text.replace(b,"https://u:pw@example.com/")])
   assert.equal(cpuPageBatch({...ask,text}).length,0,text);
 for(const attrs of [{channel:"telegram"},{api:{}},{member:{}},{attachments:[{}]},{goal:"goal"},{continuation:"restart"},{continuation:"quota"},{voice:true},{skill:{}}])
   assert.deepEqual(cpuPageBatch({...ask,...attrs} as any),[]);
});
test("delivery checks use only the bot's own files folder and distinguish missing files from valid ones",{ skip: process.platform === "win32" ? "Windows host: symbolic links need Developer Mode" : false }, async()=>{
 const { missingDeliveries, deliveryProofs }=await import("../src/agent/receipt.js");
 const { saveFile, workspaceOf }=await import("../src/computer.js");
 const user=users.create("files@example.invalid","Files","disabled","fr");
 const bot=bots.create(user.id,{name:"Test",model:"demo:demo"});
 const other=bots.create(user.id,{name:"Other",model:"demo:demo"});
 saveFile(bot.id,"real.txt","real fixture");
 saveFile(other.id,"private.txt","other bot fixture");
 symlinkSync(join(workspaceOf(other.id),"private.txt"),join(workspaceOf(bot.id),"linked.txt"));
 assert.deepEqual(await missingDeliveries(bot,"[ok](~/files/real.txt) [absent](/root/files/missing.pdf) [outside](/etc/passwd) [traversal](files/../../other)"),["/root/files/missing.pdf"]);
 const proof=await deliveryProofs(bot,"[real](files/real.txt) [other](files/private.txt) [link](files/linked.txt) [outside](/etc/passwd)");
 assert.deepEqual(proof.present,["files/real.txt"]);
 assert.deepEqual(proof.missing,["files/private.txt"]);
 assert.deepEqual(proof.unverified,["files/linked.txt"]);
 assert.deepEqual(await missingDeliveries(bot,"[page](https://example.com/)"),[]);
});
test("incomplete coverage marks work unconfirmed without disclosing addresses or interfering with approval",()=>{
 const user=users.create("lab@example.invalid","Test","disabled","fr");
 const bot=bots.create(user.id,{name:"Test",model:"demo:demo"});
 const turn:any={bot,user,thread:0,lastText:"done",signal:new AbortController().signal};
 trackPages(turn,[a,b]);
 recordPage(turn,a,"first");
 turn.waitsUser=true;
 checkReadReport(turn);
 assert.ok(!turn.missingReport);
 turn.waitsUser=false;
 checkReadReport(turn);
 checkReadReport(turn);
 assert.ok(turn.missingReport);
 assert.equal(turn.lastText,"");
 const notices=rows.list(bot.id,bot.generation).filter(r=>r.body.kind==="notice");
 assert.equal(notices.length,1);
 assert.match(JSON.stringify(notices[0].body),/n° 2/);
 assert.ok(!JSON.stringify(notices[0].body).includes("example.com"));
});
