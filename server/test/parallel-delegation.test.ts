import test from "node:test";
import assert from "node:assert/strict";
import {parseParallelDelegations as parse} from "../src/agent/parallel-delegation.js";
const list=[{bot:" Alpha ",message:" research "},{bot:"Beta",message:"reply"}];
test("batch trims and preserves each distinct task",()=>assert.deepEqual(parse({delegations:list}),[{bot:"Alpha",message:"research"},{bot:"Beta",message:"reply"}]));
test("invalid batch never dispatches",()=>{for(const args of [{delegations:list,wait:true},{delegations:[list[0],{bot:"alpha",message:"other"}]},{delegations:[list[0]]},{delegations:Array(9).fill(list[0])},{delegations:[list[0],{bot:"B",message:" "}]},{delegations:[list[0],{bot:"B",message:"x",extra:true}]}])assert.throws(()=>parse(args));});
