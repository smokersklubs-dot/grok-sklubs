import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRichResponse} from '../src/rich-response/contract.ts';
import {chartTypes} from '../src/rich-response/chart-contract.ts';
const wrap=b=>({version:1,blocks:[b]});
const chart=(type,points)=>({type,title:'Test',points});
test('all six chart types parse',()=>{
 for(const type of chartTypes){
  const b=chart(type,[{label:'A',value:1,...(type==='scatter-chart'?{x:2}:{})}]);
  assert.deepEqual(parseRichResponse(wrap(b)),wrap(b));
 }
});
test('rejects invalid numbers, missing x, empty or oversized data and pie negatives',()=>{
 for(const b of [
 chart('line-chart',[{label:'A',value:NaN}]),chart('bar-chart',[{label:'A',value:Infinity}]),
 chart('area-chart',[{label:'A',value:1e13}]),chart('scatter-chart',[{label:'A',value:1}]),
 chart('pie-chart',[{label:'A',value:-1}]),chart('pie-chart',[{label:'A',value:0}]),
 chart('sparkline',[]),chart('line-chart',Array.from({length:201},()=>({label:'A',value:1}))),
 chart('line-chart',[{label:'A',value:1,html:'bad'}])]) assert.throws(()=>parseRichResponse(wrap(b)));
});
test('signed series are accepted',()=>assert.doesNotThrow(()=>parseRichResponse(wrap(chart('bar-chart',[{label:'A',value:-7},{label:'B',value:2}])))));
