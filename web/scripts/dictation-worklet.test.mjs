import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
test('capture flush delivers the partial final PCM frame once and stops processing',()=>{
 let C;const out=[];class Base{port={postMessage:m=>out.push(m),onmessage:null};}
 vm.runInNewContext(readFileSync(new URL('../public/voice-worklet.js',import.meta.url),'utf8'),{AudioWorkletProcessor:Base,sampleRate:48000,Int16Array,Math,registerProcessor:(_n,c)=>C=c});
 const c=new C();c.process([[new Float32Array(128).fill(.1)]]);c.port.onmessage({data:{type:'flush'}});
 assert.ok(out[0].pcm.byteLength>0&&out[0].pcm.byteLength<640);assert.equal(out[1].type,'flushed');
 const n=out.length;c.process([[new Float32Array(128).fill(.1)]]);c.port.onmessage({data:{type:'flush'}});assert.equal(out.length,n);
});
