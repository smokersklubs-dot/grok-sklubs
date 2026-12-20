import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canOpenCreationVisual } from "../src/lib/creationVisualGate.ts";
test("only owner of the saved, selected and current version can open a visual",()=>{
 const valid={owner:true,dirty:false,state:"saved",base:"v2",selected:"v2",latest:"v2"};
 assert.equal(canOpenCreationVisual(valid),true);
 for(const patch of [{owner:false},{dirty:true},{base:null},{selected:"v1"},{latest:"v3"},{state:"readonly"},{state:"saving"}]){
  assert.equal(canOpenCreationVisual({...valid,...patch}),false);
 }
});
test("the artifact preview reuses Canvix and ignores late saves outside the captured scope",()=>{
 const preview=readFileSync(new URL("../src/components/AtelierPreview.tsx",import.meta.url),"utf8");
 const a=readFileSync(new URL("../src/components/Atelier.tsx",import.meta.url),"utf8");
 assert.match(a,/<AtelierPreview cr=\{cr\} a=\{a\} onChange=\{onChange\}/);
 assert.match(preview,/fileShape\(f\)==="image"/);
 assert.match(preview,/visualScope\.current\.creationId===editor\.creationId/);
 assert.match(preview,/!same\(\)\|\|updated\.id!==editor\.creationId/);
 assert.match(preview,/<CanvixEditor/);
 assert.doesNotMatch(preview,/submitUserMessage|publishArtifact|\/publish/);
});
