import {test} from "node:test";
import assert from "node:assert/strict";
import {sampleCameraTimeline,cameraFrameTable} from "../src/creative-camera-timeline.js";
const shots=[{id:"wide",label:"Wide",start:0,end:24,lens:35,camera:[{frame:0,position:[0,1,4],target:[0,0,0]},{frame:24,position:[2,1,4],target:[0,0,0]}]},{id:"detail",label:"Detail",start:24,end:48,lens:85,camera:[{frame:24,position:[1,1,2],target:[0,0,0]},{frame:48,position:[1,2,2],target:[0,1,0]}]}];
test("linear interpolation",()=>assert.deepEqual(sampleCameraTimeline(shots,12).position,[1,1,4]));
test("cut and focal length",()=>{assert.equal(sampleCameraTimeline(shots,23).lens,35);assert.equal(sampleCameraTimeline(shots,24).lens,85);assert.deepEqual(sampleCameraTimeline(shots,24).position,[1,1,2]);});
test("bounded timeline endpoints",()=>{assert.equal(cameraFrameTable(shots).length,49);assert.equal(sampleCameraTimeline(shots,99).frame,48);assert.equal(sampleCameraTimeline(shots,-1).frame,0);});
test("reject invalid frame or oversized table",()=>{assert.throws(()=>sampleCameraTimeline(shots,NaN));assert.throws(()=>cameraFrameTable([{...shots[0],end:1801}]));});
