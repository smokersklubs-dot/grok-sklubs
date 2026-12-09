import test from "node:test";
import assert from "node:assert/strict";
import {splitRichMessage,richPreviewText,RICH_MESSAGE_MAX} from "../src/lib/rich-message.ts";
const fence="```",json='{"version":1,"blocks":[{"type":"text","text":"https://example.test/~/files/private"}]}';
const block=fence+"rich-response\n"+json+"\n"+fence;
test("only explicit complete blocks are eligible and prose remains in order",()=>{
 const parts=splitRichMessage("Before\n"+block+"\nAfter",true);
 assert.deepEqual(parts,[{kind:"md",text:"Before"},{kind:"rich",text:block,source:json,ready:true},{kind:"md",text:"After"}]);
 assert.equal(richPreviewText("Before\n"+block+"\nAfter"),"Before\nAfter");
});
test("streaming and unfinished blocks remain raw, payload is excluded from automatic previews",()=>{
 const incomplete=fence+"rich-response\n"+json;
 assert.equal(splitRichMessage(block,false)[0].ready,false);
 assert.equal(splitRichMessage(incomplete,true)[0].ready,false);
 assert.equal(splitRichMessage(incomplete,true)[0].text,incomplete);
 assert.equal(richPreviewText(incomplete),"");
});
test("nested examples, quoted or indented code do not become interactive",()=>{
 for(const value of [fence+"\x60markdown\n"+block+"\n"+fence+"\x60","> "+block.replaceAll("\n","\n> "),"    "+block.replaceAll("\n","\n    ")])assert.deepEqual(splitRichMessage(value,true),[{kind:"md",text:value}]);
});
test("CRLF, longer closing fence, size and per-message limits",()=>{
 const crlf="~~~rich-response\r\n"+json+"\r\n~~~~\r";
 assert.equal(splitRichMessage(crlf,true)[0].ready,true);
 const huge=fence+"rich-response\n"+"x".repeat(RICH_MESSAGE_MAX+1)+"\n"+fence;
 assert.equal(splitRichMessage(huge,true)[0].ready,false);
 const many=splitRichMessage([block,block,block,block].join("\n"),true).filter(p=>p.kind==="rich");
 assert.deepEqual(many.map(p=>p.ready),[true,true,true,false]);
});
test("legacy chart fences and ordinary Markdown remain untouched",()=>{
 const old="Hello\n"+fence+"chart\n{}\n"+fence;
 assert.deepEqual(splitRichMessage(old,true),[{kind:"md",text:old}]);
});
