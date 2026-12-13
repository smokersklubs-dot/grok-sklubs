import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRichResponse } from '../src/rich-response/contract.ts';
const wrap = (...blocks) => ({version:1,blocks});
test('accepts nested declarative blocks',()=>{
 const input=wrap({type:'group',children:[{type:'metric',label:'Total',value:'42'},{type:'table',columns:['A'],rows:[['B']]}]});
 assert.deepEqual(parseRichResponse(input),input);
});
test('rejects unknown types and properties',()=>{
 for(const b of [{type:'script',code:'alert(1)'},{type:'text',text:'hello',onClick:'evil'},{type:'table',columns:['A'],rows:[['B','C']]}]) assert.throws(()=>parseRichResponse(wrap(b)));
});
test('rejects unsupported version and oversized content',()=>{
 assert.throws(()=>parseRichResponse({version:2,blocks:[]}));
 assert.throws(()=>parseRichResponse(wrap({type:'text',text:'a'.repeat(4001)})));
 assert.throws(()=>parseRichResponse(wrap(...Array.from({length:51},()=>({type:'text',text:'a'})))));
});
test('rejects excessive nesting and total text budget',()=>{
 let b={type:'text',text:'a'};
 for(let i=0;i<6;i++) b={type:'group',children:[b]};
 assert.throws(()=>parseRichResponse(wrap(b)));
 assert.throws(()=>parseRichResponse(wrap(...Array.from({length:26},()=>({type:'text',text:'a'.repeat(4000)})))));
});
