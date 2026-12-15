import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root=mkdtempSync(join(tmpdir(),"sklubot-active-account-"));
process.env.DATA_DIR=root;
process.env.BOT_LINK="socket";
process.env.SESSION_SECRET="fixture-secret-not-a-real-key";
const { verifyPersonalAccount }=await import("../src/personalplan.js");
const { personalAccountIdentity }=await import("../src/subscriptionaccounts.js");
const dir=join(root,"personal-chatgpt"), registration=join(dir,"registration.json");
mkdirSync(dir);
writeFileSync(join(dir,"owner"),"owner");
const save=(sub:string,access:string,refresh="fixture-refresh")=>writeFileSync(registration,JSON.stringify({owner:"owner",client:"fixture-client",sub,access,refresh,expires:Date.now()+3600_000,models:["fixture"]}));
const original=globalThis.fetch;
after(()=>{globalThis.fetch=original;rmSync(root,{recursive:true,force:true});});

test("active account comes from the exact grant checked at the official catalog; not a quota",async()=>{
  save("subject-one","fixture-access");
  let calls=0;
  globalThis.fetch=async (url, init)=>{
    calls++;
    assert.equal(String(url),"https://api.openai.com/v1/models");
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer fixture-access");
    return Response.json({models:[]});
  };
  const expected=personalAccountIdentity("owner",process.env.SESSION_SECRET!,"subject-one")!;
  const verified=await verifyPersonalAccount("owner");
  assert.equal(verified.signedIn,true);
  assert.equal(verified.activeAccount?.accountId,expected.accountId);
  assert.equal(verified.activeAccount?.source,"codex-personal");
  assert.equal(verified.activeAccount?.plan,null);
  assert.ok(verified.activeAccount!.checkedAt>0);
  assert.deepEqual(await verifyPersonalAccount("foreign"),{signedIn:false,activeAccount:null});
  assert.equal(calls,1);
});

test("revoked, replaced or rejected grants cannot be presented as the active account",async()=>{
  save("subject-one","fixture-access");
  globalThis.fetch=async()=>{save("subject-two","other-access");return Response.json({models:[]});};
  assert.deepEqual(await verifyPersonalAccount("owner"),{signedIn:false,activeAccount:null});
  globalThis.fetch=async()=>new Response(null,{status:401});
  assert.deepEqual(await verifyPersonalAccount("owner"),{signedIn:false,activeAccount:null});
  save("subject-two","","");
  globalThis.fetch=async()=>{throw Error("must not call after sign-out");};
  assert.deepEqual(await verifyPersonalAccount("owner"),{signedIn:false,activeAccount:null});
});
