import assert from "node:assert/strict";
import { test } from "node:test";
import { platformSpecs, framingFor, validPlatform, validStudioAspect } from "../../server/src/studioplatforms.ts";
import { timelineComposition } from "../../server/src/studiomotion.ts";
test("4:5 is a supported picture format and actual platform export preset", () => {
  assert.ok(validStudioAspect("portrait")); assert.ok(validPlatform("portrait"));
  assert.deepEqual([platformSpecs.portrait.width, platformSpecs.portrait.height, platformSpecs.portrait.fps], [1080,1350,30]);
  assert.equal(platformSpecs.portrait.aspect,"portrait");
  assert.equal(framingFor("portrait","portrait"),"same");
  assert.equal(framingFor("portrait","reels"),"reframe");
  assert.equal(framingFor("portrait","youtube"),"strong");
  assert.equal(validStudioAspect("4:5"),false);
});
test("HyperFrames target dimensions follow portrait and platform render sizes without changing old defaults", () => {
  const motion={type:"timeline",start:0,end:1,title:"A",steps:["B","C"]};
  assert.match(timelineComposition(motion,"portrait"), /data-width="1080" data-height="1350" data-fps="30"/);
  assert.match(timelineComposition(motion,"vertical",platformSpecs.reels), /data-width="1080" data-height="1920" data-fps="30"/);
  assert.match(timelineComposition(motion,"vertical"), /data-width="720" data-height="1280" data-fps="25"/);
});
