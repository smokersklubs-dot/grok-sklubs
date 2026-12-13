import assert from "node:assert/strict";
import { test } from "node:test";
import { studioAgents, studioAgent, studioTarget } from "../src/lib/studioNavigation.ts";

const owned={id:"owned",kind:"agent"};
const chief={id:"chief",kind:"agent",primary:true};
const shared={id:"shared",kind:"agent",access:{role:"viewer"}};
const room={id:"room",kind:"room"};
const bots={owned,chief,shared,room};
test("studio roster excludes shared agents and rooms",()=>{
 assert.deepEqual(studioAgents(bots).map(b=>b.id),["owned","chief"]);
});
test("studio chooses explicit owned agent, selected owned agent, then primary",()=>{
 assert.equal(studioAgent(bots,"owned","chief"),owned);
 assert.equal(studioAgent(bots,"shared","owned"),owned);
 assert.equal(studioAgent(bots,"room","shared"),chief);
 assert.equal(studioAgent({shared,room},null,null),undefined);
});
test("action target is revalidated against account and current roster",()=>{
 assert.equal(studioTarget(bots,"owned","a","a"),owned);
 for(const id of ["shared","room","deleted","__proto__",null])assert.equal(studioTarget(bots,id,"a","a"),null);
 assert.equal(studioTarget(bots,"owned","a","b"),null);
 assert.equal(studioTarget(bots,"owned","a",null),null);
 assert.equal(studioTarget({owned:{...owned,access:{role:"member"}}},"owned","a","a"),null);
});
