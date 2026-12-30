import assert from "node:assert/strict";
import { test } from "node:test";
import { stateOf } from "../../mobile/src/components/character/model.js";
import { resolveCharacterState } from "../../web/src/lib/characterState.js";
import type { ActivityKind, Live } from "../src/shared.js";
const idle={running:false,awaiting:null,activity:null};
const task=(thread:number,kind:ActivityKind="searching",awaiting:Live["awaiting"]=null):NonNullable<Live["tasks"]>[number]=>({thread,running:true,activity:{kind,since:1},awaiting,startedAt:1});
const needsOwner={reason:"approval",since:1};
test("an inactive main chat presents actual parallel work and the pending owner request",()=>{
  assert.equal(stateOf({...idle,tasks:[task(7)]}),"working");
  assert.equal(stateOf({...idle,tasks:[task(7,"thinking")]}),"thinking");
  assert.equal(stateOf({...idle,running:true,activity:{kind:"thinking",since:1},tasks:[task(7)]}),"working");
  assert.equal(stateOf({...idle,tasks:[task(7,"waiting",needsOwner)]}),"waiting");
  assert.equal(stateOf({...idle,running:true,tasks:[task(7,"waiting",needsOwner),task(8)]}),"waiting");
  assert.equal(stateOf({...idle,tasks:[{...task(7),running:false,awaiting:null}]}),"idle");
});
test("a pending lane also wins over a speaking avatar, and only real active work suppresses celebrations",()=>{
  const call={status:"live",speaking:true,muted:false};
  assert.equal(stateOf({...idle,tasks:[task(7,"waiting",needsOwner)]},call),"waiting");
  assert.equal(stateOf(idle,call),"speaking");
  for(const state of ["working","thinking","speaking","waiting"] as const)assert.equal(resolveCharacterState(state,true,true),state);
  assert.equal(resolveCharacterState("idle",false,true),"euphoric");
});
