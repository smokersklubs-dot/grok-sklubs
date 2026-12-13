import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutSankey,recommendChart,normalizeViewport} from '../src/rich-response/professional-math.ts';
import {parseRichResponse} from '../src/rich-response/contract.ts';
test('weighted links and layered nodes',()=>{const edges=[{from:'a',to:'b',weight:2},{from:'a',to:'c',weight:4}];const r=layoutSankey(['a','b','c'],edges);assert.equal(r.links[1].w/r.links[0].w,2);assert.ok(r.nodes.find(n=>n.id==='a').x<r.nodes.find(n=>n.id==='b').x);assert.doesNotThrow(()=>parseRichResponse({version:1,blocks:[{type:'sankey',title:'Flow',data:['a','b','c'].map(label=>({label,values:[]})),edges}]}));});
test('dense layouts stay positive',()=>{const ids=Array.from({length:200},(_,i)=>String(i));const r=layoutSankey(ids,[]);assert.ok(r.nodes.every(n=>n.h>0&&n.y+n.h<=220));});
test('cycle rejected',()=>assert.throws(()=>layoutSankey(['a','b'],[{from:'a',to:'b',weight:1},{from:'b',to:'a',weight:1}])));
test('viewport and recommendations',()=>{assert.deepEqual(normalizeViewport(10,-2,2),{zoom:8,x:-1,y:1});assert.equal(recommendChart('flow'),'sankey');});
