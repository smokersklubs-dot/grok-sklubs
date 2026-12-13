import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpResult, httpStructuredResult, boundedResponseText } from "../src/connector-structured-result.js";
test("UC04: MCP preserves explicit structured content without parsing ordinary text",()=>{
 const r=mcpResult({content:[{type:"text",text:"summary"}],structuredContent:{count:2}});
 assert.equal(r.text,"summary");assert.equal(r.structured?.trust,"external-untrusted");
 assert.deepEqual(JSON.parse(JSON.stringify(r.structured?.value)),{count:2});
 assert.equal(mcpResult({content:[{type:"text",text:'{"count":2}'}]}).structured,undefined);
 assert.equal(mcpResult({isError:true,structuredContent:{count:2}}).structured,undefined);
 assert.equal(mcpResult({structuredContent:{x:"x".repeat(256001)}}).structured,undefined);
});
test("UC04: HTTP structured results require full successful JSON without known secret",()=>{
 const scrub=(s:string)=>s.replaceAll("secret-token","[hidden]");
 assert.deepEqual(JSON.parse(JSON.stringify(httpStructuredResult('{"n":1}',"application/json; charset=utf-8",200,false,scrub)?.value)),{n:1});
 assert.equal(httpStructuredResult('{"n":1}',"application/json",302,false,scrub),undefined);
 assert.equal(httpStructuredResult('{"n":1}',"application/json",200,true,scrub),undefined);
 assert.equal(httpStructuredResult('{"token":"secret-token"}',"application/json",200,false,scrub),undefined);
 assert.equal(httpStructuredResult('{"n":1}',"text/plain",200,false,scrub),undefined);
});
test("UC04: streamed HTTP results are bounded and truncated data is explicit",async()=>{
 const full=await boundedResponseText(new Response("hello"),5);
 assert.deepEqual(full,{text:"hello",truncated:false});
 const long=await boundedResponseText(new Response("abcdef"),5);
 assert.deepEqual(long,{text:"abcde",truncated:true});
});


test("UC04: unknown SDK envelopes fail closed instead of reporting an empty success",()=>{
 for(const value of [null,undefined,[],42,{toolResult:{count:2}},{}]){
  const r=mcpResult(value);assert.equal(r.isError,true);assert.equal(r.structured,undefined);
 }
 assert.equal(mcpResult({content:[]}).isError,false);
});
