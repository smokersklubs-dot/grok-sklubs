import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import type { Turn } from "../src/agent/loop.js";
import type { ToolUseBlock, TurnRequest, TurnResult } from "../src/llm/types.js";

const dir = mkdtempSync(join(tmpdir(), "peer-proof-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, {
  DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-private-approval",
  DEFAULT_MODEL: "reviewfixture:lead", NO_SCHEDULER: "1", COMPUTER: "browser", HOSTED_MODE: "0",
  MAX_BOTS: "0", EMAIL_VERIFICATION: "0", OPEN_SIGNUP: "1",
});
for (const k of ["AUX_MODEL","FALLBACK_MODEL","ALLOWED_EMAILS","SETUP_CODE"]) delete process.env[k];
const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { bots, users, sections, history, rows } = await import("../src/store.js");
const { db, q } = await import("../src/db.js");
const { getLive } = await import("../src/bus.js");
const { bindReviewAnswer, peerReplyNote, recordPeerReview } = await import("../src/agent/reviewproof.js");
const { StreamingRow } = await import("../src/agent/streaming-row.js");
process.once("exit", () => { db.close(); rmSync(dir, {recursive:true,force:true}); });

const user = users.create("guard@example.test","Test","unused","fr");
const bot = bots.create(user.id, {name:"Leo"});
const other = bots.create(user.id, {name:"Nora"});
const turn = (more: Partial<Turn> = {}) => ({ bot, user, generation:bot.generation, thread:0, signal:new AbortController().signal, ...more } as Turn);
/** The bot wrote to a teammate in this turn: "the reviewer" or "my colleague" may then mean that teammate. */
const asked = () => turn({ askedPeer: true });
const caution = "À noter : la vérification par un autre compagnon n’a pas pu être confirmée.";
/** The reply is always kept whole; an unsupported claim only gets this line at the end. */
const flagged = (text: string) => text + "\n\n" + caution;
const checkedPeerReply = (t: Turn, text: string) => [text, peerReplyNote(t, text)].filter(Boolean).join("\n\n");
const invented = "The reviewer has verified the quote reference and quantity.";

test("FR/EN: saying a review took place needs evidence. Requests, questions, negation, code and future are not assertions", () => {
  const t = asked();
  for (const claim of [invented, "Le second compagnon a vérifié le devis.", "**Nora** l’a bien contrôlé.",
    "Ce montant a été validé par un autre agent.", "Vérification indépendante effectuée.", "Peer review complete.",
    "Nora confirms the price.", "Le relecteur valide ce devis.",
    "The reviewer verified the quote, no problems.", "Le second compagnon a contrôlé le devis sans erreur.",
    "The quote was independently checked by my teammate.", "Nora confirmed the price.", "Le relecteur a relu le document."]) {
    assert.equal(checkedPeerReply(t, claim),flagged(claim),claim);
  }
  // Naming another bot of the account is enough, whatever the turn did.
  for (const claim of ["**Nora** l’a bien contrôlé.", "Nora confirms the price.", "Texte corrigé :\n\nBonjour à tous.\n\nNora l’a relu."])
    assert.equal(checkedPeerReply(turn(), claim),flagged(claim),claim);
  for (const words of ["Le compagnon n’a pas encore contrôlé le devis.", "Si le compagnon a vérifié le devis, demande son avis.",
    "Le second compagnon vérifie le devis.", "Le contrôle est en attente.", "The reviewer has not verified it.",
    "Has it been reviewed by another agent?", "The reviewer will verify it later.", "Was it checked by the reviewer?",
    "I checked it myself and asked a reviewer to read it.", "I sent the draft to Nora.", "Vérifie avec un autre compagnon.",
    "The reviewer could have checked.", "Voici un exemple.\n```\nThe reviewer checked the quote.\n```"]) {
    assert.equal(checkedPeerReply(t,words),words,words);
  }
});

test("a colleague, an agent or a reviewer of the outside world is not a teammate when no teammate was asked anything", () => {
  for (const words of [invented, "Résumé : ton collègue a validé le devis de 300 €, la livraison est prévue jeudi.",
    "L’agent a confirmé le rendez-vous de mardi.", "Les extincteurs sont contrôlés par un agent agréé.",
    "Your teammate approved the PR.", "Peer review complete.", "Ton collègue a validé le devis, j’ai prévenu Nora."])
    assert.equal(checkedPeerReply(turn(),words),words,words);
});

test("a teammate's real check of a text without any document number is accepted, an unanswered or partial one is only flagged", () => {
  const claim = "Voici le texte corrigé.\n\nBonjour à tous, nous ne livrons pas le lundi.\n\nNora l’a relu.";
  const relis = "Relis ce texte : « Bonjour à tous, nous ne livrons pas le lundi. »";
  for (const reply of ["C’est bon, j’ai relu le texte. Il n’y a pas de faute.", "J’ai tout relu, rien à changer.", "I reviewed the text, no mistakes."])
    assert.equal(checkedPeerReply(reviewed("",relis,reply),claim),claim,reply);
  for (const [request, reply] of [[relis,"Je n’ai pas encore relu le texte."],[relis,"Relis le texte toi-même."],[relis,"As-tu un délai ? Quand j’ai relu, je te dis."],
    ["Ne relis pas ce texte.","J’ai relu le texte."],["Traduis ce texte.","J’ai relu le texte."]])
    assert.equal(checkedPeerReply(reviewed("",request,reply),claim),flagged(claim),request+" / "+reply);
  const done = reviewed("",relis,"J’ai relu le texte.");
  for (const more of ["Nora a validé le texte.", "Nora a relu les 12 pages.", "Nora a relu le devis Q-772."])
    assert.equal(checkedPeerReply(done,more),flagged(more),more);
  const approved = reviewed("","Valide ce texte.","J’ai validé le texte.");
  assert.equal(checkedPeerReply(approved,"Nora a validé le texte."),"Nora a validé le texte.");
});

test("a teammate that was asked but did not answer, failed or could not be reached still counts as asked", () => {
  const claim = "Le relecteur a validé le devis.";
  for (const content of ["Nora ended its turn without an answer.", "Nora's turn failed.", "Stopped while waiting for the answer."]) {
    const t = turn();
    recordPeerReview(t, {type:"tool_use",id:"ask",name:"bot_message",input:{bot:"Nora",message:"Vérifie le devis",wait:true}}, {content,isError:true});
    assert.equal(checkedPeerReply(t, claim), flagged(claim), content);
  }
  const read = turn();
  recordPeerReview(read, {type:"tool_use",id:"read",name:"docs_search",input:{query:"devis"}}, {content:"no",isError:true});
  assert.equal(checkedPeerReply(read, claim), claim, "nobody was asked");
});

test("no receipt can be manufactured by dispatch, a bare answer, a matching string or a copied scope", () => {
  const t = turn();
  const askReceipt = { userId:user.id, askId:"no-such-request", askerId:bot.id, askerGeneration:bot.generation,
    responderId:other.id,responderGeneration:other.generation };
  for (const wait of [false,true]) {
    const call: ToolUseBlock = {type:"tool_use",id:"request",name:"bot_message",input:{bot:other.name,message:"Verify quote Q-123.",wait}};
    recordPeerReview(t, call, {content:"Nora answered:\nI verified quote Q-123.",askReceipt});
    assert.equal(checkedPeerReply(t,"Nora verified the quote Q-123."),flagged("Nora verified the quote Q-123."));
  }
});

// Synthetic receipt for focused field and verb checks. A separate integration
// below exercises the live receipt boundary and real tool calls.
function reviewed(source: string, request: string, reply: string, signal: AbortSignal | null = new AbortController().signal) {
  const asking = turn();
  const ask = { id:"native", fromId:bot.id, toId:other.id };
  const askReceipt = { userId:user.id, askId:ask.id, askerId:bot.id, askerGeneration:bot.generation,
    responderId:other.id, responderGeneration:other.generation };
  const reviewer = { ...turn(), signal:signal ?? undefined, bot:other, ask, builtin:new Map([["docs_search",{}]]) } as Turn;
  recordPeerReview(reviewer, {type:"tool_use",name:"docs_search",id:"read",input:{}},
    {content:"From « Tarif » · passage 1/1:\n"+source,summary:"1 passages"});
  bindReviewAnswer(ask,askReceipt,reply);
  recordPeerReview(asking, {type:"tool_use",id:"asked",name:"bot_message",input:{bot:other.name,message:request,wait:true}},
    {content:reply,askReceipt});
  return asking;
}

test("partial and aborted turns cannot establish proof or reuse a previous one",()=>{
  const text = "Nora verified quote Q-772.";
  const args = ["Quote Q-772.", "Check quote Q-772.", "I checked quote Q-772."] as const;
  const partial = { bot, user } as Turn;
  recordPeerReview(partial, {type:"tool_use", id:"p", name:"page_publish", input:{}}, {content:"Published"});
  assert.equal(checkedPeerReply(partial,text),flagged(text));
  for (const signal of [null, AbortSignal.abort()]) {
    assert.equal(checkedPeerReply(reviewed(...args,signal),text),flagged(text));
    const live = reviewed(...args);
    assert.equal(checkedPeerReply(live,text),text);
    Object.assign(live, {signal:signal ?? undefined});
    assert.equal(checkedPeerReply(live,text),flagged(text));
  }
});

test("reference, quantity and currency remain associated across French and English",()=>{
  const item="Devis Q-772 de 6 389 unités, prix unitaire 1 €, total 6389 €.";
  const doc=item+" Devis Q-773 de 1 unité, prix unitaire 2 €.";
  const request="Peux-tu vérifier le devis Q-772 ?";
  const reply="I verified quote Q-772 for 6389 units, price 1 EUR, total 6389 EUR.";
  const t=reviewed(doc, request, reply);
  const claim="Nora a vérifié le devis Q-772, quantité 6389, prix 1 €.";
  assert.equal(checkedPeerReply(t,claim),claim);
  const continuation="Nora verified quote Q-772. Quantity: 6389.";
  assert.equal(checkedPeerReply(t,continuation),continuation);
  for (const bad of [claim.replace("6389","1"), continuation.replace("6389","1"),
    claim.replace("1 €","6389 €"), claim.replace("1 €","-1 €"), "Nora verified quote Q-772. Total: 1 EUR.", claim.replace("1 €","1 $"), claim.replace("1 €","2 €"),
    claim.replace("Q-772","Q-773"), "Nora verified the quote Q-773."]) {
    assert.equal(checkedPeerReply(t,bad),flagged(bad),bad);
  }
  // Nora did check a quote in this turn: saying so without any number is true.
  assert.equal(checkedPeerReply(t,"The reviewer checked the quote."),"The reviewer checked the quote.");
  const shortClaim="Nora verified quote Q-772.";
  for(const bad of [reply.replace("6389","1"), reply.replace("1 EUR","2 EUR"), reply.replace("1 EUR","6389 EUR"), reply.replace("Q-772","Q-773")]) {
    assert.equal(checkedPeerReply(reviewed(doc,request,bad),shortClaim),flagged(shortClaim),bad);
  }
  assert.equal(checkedPeerReply(reviewed(doc,"Check quote Q-773.",reply),shortClaim),flagged(shortClaim));
  const conflict=item+" Devis Q-772 de 12 unités.";
  assert.equal(checkedPeerReply(reviewed(conflict,request,reply),shortClaim),flagged(shortClaim));
});

test("checking is not approval. Both the actual delegation and the completed answer must support it",()=>{
  const source="Devis Q-772 de 6389 unités.";
  const check="Check quote Q-772.";
  const approve="Approuve le devis Q-772.";
  const checked="I checked quote Q-772.";
  const approved="J’ai approuvé le devis Q-772.";
  for(const verdict of ["Nora approved quote Q-772.","Le relecteur a validé le devis Q-772.",
    "Nora checked and approved quote Q-772."]) {
    for(const [request,reply] of [[check,checked],[approve,checked],[check,approved],["Check approval of quote Q-772.",approved]]) {
      assert.equal(checkedPeerReply(reviewed(source,request,reply),verdict),flagged(verdict),verdict);
    }
    assert.equal(checkedPeerReply(reviewed(source,approve,approved),verdict),verdict);
  }
});

test("stream, rollback, continuation and history keep the reply and end an unsupported one with the caution", () => {
  const stream = new StreamingRow(asked());
  const last = () => rows.all(bot.id, bot.generation).at(-1)?.body;
  stream.push(invented);
  // While it is being written the text only grows (a voice call reads it as it comes): the caution closes it.
  assert.deepEqual(last(), {kind:"message",role:"assistant",text:invented,streaming:true});
  stream.hold();
  stream.push(" More.");
  stream.rollback("ignored");
  assert.deepEqual(last(), {kind:"message",role:"assistant",text:invented,streaming:true});
  assert.equal(stream.finish(),flagged(invented));
  assert.deepEqual(last(), {kind:"message",role:"assistant",text:flagged(invented)});
  const next = new StreamingRow(asked());
  next.push("The reviewer has ");
  next.hold();
  next.push("verified the quote.");
  const call: ToolUseBlock = {type:"tool_use",id:"check",name:"docs_search",input:{query:"quote"}};
  assert.deepEqual(next.checkedHistory([{type:"text",text:"verified "},{type:"text",text:"the quote."},call]),
    [{type:"text",text:"verified "},{type:"text",text:flagged("the quote.")},call]);
  assert.equal(next.finish(),flagged("The reviewer has verified the quote."));
});

// Script model decisions only. The queue, the second companion, document access,
// ask receipt, history, streaming rows and isolated SQLite are the application code.
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
let scenario = "", calls = 0, target = "Clara";
const verdict = "Clara a vérifié le devis Q-772 de 6389 unités.";
const review = "J’ai vérifié le devis Q-772 de 6389 unités.";
const query = "Tarif Mylar spécial Grenoble";
const trace: string[] = [];
/** What the lead says in the end: always kept, whatever the evidence. */
const said = () => (scenario==="no-source" ? verdict.replace("Clara","Le second compagnon") : scenario==="wrong-source" ? verdict.replace(" de 6389 unités","") : scenario==="different" ? verdict.replace("6389","1") : verdict).replace("Clara",target);
function modelRun(req: TurnRequest): TurnResult {
  const {model,messages}=req;
  const text = (value:string):TurnResult => {
    req.onText?.(value);
    return {model,usage,stopReason:"end",content:[{type:"text",text:value}]};
  };
  if (!req.tools.length) return text("{}");
  const tool = (name:string,input:Record<string,unknown>):TurnResult => {
    trace.push(name);
    return {model,usage,stopReason:"tool_use",content:[{type:"tool_use",id:"fixture_"+(++calls),name,input}]};
  };
  const last = messages.at(-1)!.content.find(b=>b.type==="tool_result");
  if(model==="checker"){
    if (!last && scenario !== "no-source") return tool("docs_search",{query,market:"FR"});
    if (scenario==="imperative") return text("Vérifie le devis Q-772 de 6389 unités.");
    if (scenario==="wrong-source") return text(review.replace("6389","1"));
    return text(scenario==="pending"?"Je n’ai pas vérifié le devis Q-772 de 6389 unités.":review);
  }
  if(!last && scenario!=="stale") return tool("bot_message",{bot:target,message:"Vérifie le devis Q-772.",wait:true,wait_seconds:20});
  return text(said());
}
registerProvider({id:"reviewfixture",label:"Test",models:["lead","checker"],available:()=>true,async runTurn(req){return modelRun(req)}});
let jar="";
async function post(path:string,body:unknown) {
  const r=await api.request(path,{method:"POST",headers:{cookie:jar,"content-type":"application/json"},body:JSON.stringify(body)});
  const cookie=r.headers.get("set-cookie");
  if(cookie) jar=cookie.split(";")[0];
  const result=await r.json() as any;
  assert.ok(r.ok,path+" "+r.status+" "+JSON.stringify(result));
  return result;
}

test("actual wait plus matching reviewer source is admitted once. No recycling on a new turn or changed quantity", async()=>{
  const email="qualified@example.com";
  await post("/auth/signup",{name:"Test",email,password:"example-only-Pass123",locale:"fr"});
  const owner=users.byEmail(email)!;
  const sectionId=sections.create(owner.id,"Fournitures").id;
  const create=async(name:string,model:string)=>{
    const {bot}=await post("/bots",{name,model:"reviewfixture:"+model});
    bots.patch(bot.id,{sectionId});
    return bots.byId(bot.id)!;
  };
  const lead=await create("Robin","lead");
  await post("/docbase",{kind:"section",id:sectionId,name:"Tarif",market:"FR",text:query+". Devis Q-772 de 6389 unités, prix unitaire 1 €."});
  const answers=()=>rows.all(lead.id,lead.generation).filter(r=>r.body.kind==="message"&&r.body.role==="assistant");
  for (const name of ["valid","stale","no-source","pending","different","wrong-source","imperative"]) {
    target = "Clara-"+name;
    const checker=await create(target,"checker");
    const n=answers().length;
    scenario=name;
    trace.length=0;
    await post("/bots/"+lead.id+"/messages",{text:"Demande un contrôle du devis Q-772. Cas "+name});
    const deadline=Date.now()+30_000;
    while(getLive(lead.id)?.running||getLive(checker.id)?.running||answers().length===n){
      if(Date.now()>deadline)assert.fail(name+" timed out "+trace);
      await sleep(20);
    }
    const expected=name==="valid"?said():flagged(said());
    const result=answers().at(-1)!.body;
    assert.equal(result.kind==="message"&&result.text,expected,name+" "+trace);
    const reply=history.load(lead.id,lead.generation).filter(m=>m.role==="assistant").at(-1)?.content;
    assert.deepEqual(reply,[{type:"text",text:expected}],name);
    assert.deepEqual(trace,name==="stale"?[]:name==="no-source"?["bot_message"]:["bot_message","docs_search"],name);
    if(name==="valid"){
      assert.ok(q.get("SELECT 1 FROM agent_ask_receipts WHERE asker_id=? AND responder_id=? AND history_stored_at IS NOT NULL",lead.id,checker.id));
    }
  }
});
