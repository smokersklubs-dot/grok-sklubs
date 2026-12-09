import assert from "node:assert/strict";
import {test} from "node:test";
import {exportMotionDocument,readMotionDocument,decodeMotionImport,MAX_MOTION_DOCUMENT_BYTES} from "../src/studio-motion-document.js";
import {validateMotionPack} from "../src/studio-motion-pack.js";
const pack=validateMotionPack({format:"sklubot-motion-pack/1",duration:2,layers:[{id:"s",kind:"shape",shape:"rect",start:0,length:2,fill:"@1",keys:[{p:"x",t:0,v:.2},{p:"x",t:1,v:.8,e:"ease"}]}]});
test("Markdown extension round trips canonical native motion data without loss",()=>{
 const doc=exportMotionDocument(pack);
 assert.deepEqual(readMotionDocument(doc),pack);
 assert.deepEqual(decodeMotionImport("MOTION_DESIGN.md",Buffer.from(doc.replace(/\n/g,"\r\n"))),pack);
 assert.deepEqual(decodeMotionImport("x.motion.json",Buffer.from(JSON.stringify(pack))),pack);
});
test("foreign prose and executable payloads cannot masquerade as native data",()=>{
 assert.throws(()=>readMotionDocument("# Motion Design\n## Motion\nMove left to right"));
 const doc=exportMotionDocument(pack);
 assert.throws(()=>readMotionDocument(doc+"\n"+doc),/Multiple/);
 assert.throws(()=>readMotionDocument(doc.replace(/"format":/,'"script":"run","format":')));
 assert.throws(()=>readMotionDocument("~".repeat(MAX_MOTION_DOCUMENT_BYTES+1)));
 assert.throws(()=>decodeMotionImport("MOTION.md",Buffer.from([0xff])));
});
test("ignores extension examples in other fences; rejects incomplete extension",()=>{
 const doc=exportMotionDocument(pack);
 assert.throws(()=>readMotionDocument("~~~md\n"+doc+"~~~\n"));
 assert.throws(()=>readMotionDocument(doc.slice(0,doc.lastIndexOf("```"))),/Unclosed/);
});
