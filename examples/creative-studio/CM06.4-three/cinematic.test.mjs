import test from 'node:test';import assert from 'node:assert/strict';import {sampleTimeline,validateTimeline} from './cinematic.mjs';
const k=[{time:0,position:[0,1,2],target:[0,0,0],fov:40},{time:2,position:[4,3,2],target:[2,0,0],fov:60}];
test('interpolates three camera channels',()=>{assert.deepEqual(sampleTimeline(k,1),{time:1,position:[2,2,2],target:[1,0,0],fov:50});assert.deepEqual(sampleTimeline(k,9),k[1]);});
test('rejects invalid keyframes',()=>{assert.throws(()=>validateTimeline([k[0],k[0]]));assert.throws(()=>validateTimeline([k[0],{...k[1],fov:200}]));});
