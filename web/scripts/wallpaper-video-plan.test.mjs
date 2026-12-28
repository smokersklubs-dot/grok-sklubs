import {test} from "node:test";
import assert from "node:assert/strict";
import {canKeepVideo} from "../src/lib/wallpaperVideoPlan.ts";
const mb=1024*1024;
test("only a positively measured, short, light and correctly sized video can be retained",()=>{
 assert.equal(canKeepVideo(10,6*mb,1280,720),true);
 assert.equal(canKeepVideo(10.01,6*mb,1280,720),false);
 assert.equal(canKeepVideo(10,6*mb+1,1280,720),false);
 assert.equal(canKeepVideo(9,2*mb,1920,1080),false);
 assert.equal(canKeepVideo(9,2*mb,720,1920),false);
});
test("unknown WebM duration is not proof of a clip under ten seconds",()=>{
 for(const duration of [Infinity,NaN,0,-1])assert.equal(canKeepVideo(duration,4*mb,1280,720),false);
 assert.equal(canKeepVideo(14,4*mb,1920,1080),false);
 assert.equal(canKeepVideo(5,4*mb,0,720),false);
});

test("transcode bitrate scales down for a low-bitrate source rather than inflating it",async()=>{
 const {videoBitrateForBudget}=await import("../src/lib/wallpaperVideoPlan.ts");
 const rate=videoBitrateForBudget(901846,10);
 assert.ok(rate<=Math.floor(901846*8*0.75/10),`source budget: ${rate}`);
 assert.equal(videoBitrateForBudget(10*mb,10),2_500_000);
 assert.ok(videoBitrateForBudget(100*1024,10)>0);
});
