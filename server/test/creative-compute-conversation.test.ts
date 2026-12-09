import test from "node:test";
import assert from "node:assert/strict";
import {computePlanHtml,prepareConversationCompute} from "../src/creative-compute-conversation.js";
const p={operation:"nedo-cloth",shape:"sphere",color:"#AABBCC",size:128,frames:12,format:"glb"};
test("NeDO plan names candidates without execution or queue claims",()=>{const r=prepareConversationCompute(p);assert.deepEqual(r.candidates,["nedo-webgpu","nedo-cuda"]);assert.equal(r.executed,false);assert.equal(r.queued,false);assert.equal(r.productionQualified,false);assert.equal(r.requiresHostAdmission,true);});
test("canonical digest and color",()=>{assert.equal(prepareConversationCompute(p).digest,prepareConversationCompute({...p,color:"#aabbcc"}).digest);assert.notEqual(prepareConversationCompute(p).digest,prepareConversationCompute({...p,frames:13}).digest);});
test("reject injected fields and invalid values",()=>{for(const patch of [{tenantId:"bob"},{operation:"shell"},{shape:"<script>"},{color:"</script>"},{size:129},{size:9999},{frames:0},{format:"js"},{worker:"gpu"}])assert.throws(()=>prepareConversationCompute({...p,...patch}));});
test("private artifact template is local and labels plan accurately",()=>{const html=computePlanHtml(p);assert.match(html,/aucun rendu/);assert.match(html,/Solveur non qualifié/);assert.doesNotMatch(html,/https?:\/\/|fetch\(/);assert.match(html,/navigator\.gpu/);});
test("Blender CPU is separate from NeDO",()=>{assert.deepEqual(prepareConversationCompute({...p,operation:"blender-cloth"}).candidates,["blender-cpu"]);});
