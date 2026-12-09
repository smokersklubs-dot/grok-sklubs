import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeMask,paintMask,previewPixels} from './mask.mjs';
test('mask defaults to retained pixels',()=>assert.deepEqual([...makeMask(2,2)],[255,255,255,255]));
test('continuous strokes erase and restore with clipped bounds',()=>{const m=makeMask(9,5);paintMask(m,9,5,{x:0,y:2},{x:8,y:2},1,false);for(let x=0;x<9;x++)assert.equal(m[18+x],0);assert.equal(m[0],255);paintMask(m,9,5,{x:4,y:2},{x:4,y:2},1,true);assert.equal(m[22],255);assert.equal(m[18],0);});
test('preview multiplies existing alpha and leaves original intact',()=>{const p=new Uint8ClampedArray([10,20,30,128,40,50,60,255]);assert.deepEqual([...previewPixels(p,new Uint8Array([128,0]))],[10,20,30,64,40,50,60,0]);assert.equal(p[3],128);});
test('rejects invalid brush and geometry',()=>{assert.throws(()=>makeMask(8192,8192));const m=makeMask(2,2);assert.throws(()=>paintMask(m,2,2,{x:-1,y:0},{x:1,y:1},1,false));assert.throws(()=>paintMask(m,2,2,{x:0,y:0},{x:1,y:1},129,false));assert.throws(()=>previewPixels(new Uint8ClampedArray(4),m));});
