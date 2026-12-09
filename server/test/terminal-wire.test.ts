import test from "node:test";
import assert from "node:assert/strict";
import {parseTerminalFrame} from "../src/competitor/terminal-wire.js";
test("strict frame parsing accepts input and refresh only",()=>{
  assert.deepEqual(parseTerminalFrame('{"type":"input","id":1,"value":{"key":"Enter"}}'),{type:"input",id:1,value:{key:"Enter"}});
  assert.deepEqual(parseTerminalFrame('{"type":"refresh"}'),{type:"refresh"});
  for(const s of ['null','[]','{"type":"exec"}','{"type":"input","id":0,"value":{}}','{"type":"refresh","extra":1}','{"type":"input","id":1}'])assert.equal(parseTerminalFrame(s),null);
});
test("rejects oversized or malformed frames",()=>{
  assert.equal(parseTerminalFrame("x".repeat(8193)),null);
  assert.equal(parseTerminalFrame("{"),null);
});
