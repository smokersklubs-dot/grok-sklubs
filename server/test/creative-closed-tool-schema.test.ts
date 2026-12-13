import test from "node:test";
import assert from "node:assert/strict";
import { validateToolInput, type ToolSpec } from "../src/llm/types.js";
const spec: ToolSpec = {name:"test_game",description:"fixture",inputSchema:{type:"object",properties:{operation:{type:"string"}},required:["operation"],additionalProperties:false}};
test("closed tool schema rejects undeclared fields",()=>{assert.equal(validateToolInput(spec,{operation:"plan"}),null);assert.match(validateToolInput(spec,{operation:"plan",extra:1})??"",/unexpected field/);assert.match(validateToolInput(spec,JSON.parse('{"operation":"plan","__proto__":{}}'))??"",/unexpected field/);});
test("closed tool schema retains required and type checks",()=>{assert.match(validateToolInput(spec,{})??"",/missing required/);assert.match(validateToolInput(spec,{operation:1})??"",/should be string/);});
test("unspecified additionalProperties preserves backwards compatibility",()=>{const {additionalProperties,...inputSchema}=spec.inputSchema;assert.equal(validateToolInput({...spec,inputSchema},{operation:"plan",extra:1}),null);});
