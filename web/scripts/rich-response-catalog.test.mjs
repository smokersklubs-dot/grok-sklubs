import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,candidateComponentIds} from '../src/rich-response/catalog.ts';
import {parseRichResponse} from '../src/rich-response/contract.ts';
test('114 unique catalog IDs in eight families',()=>{
 assert.equal(catalog.length,114);
 assert.equal(new Set(catalog.map(x=>x.id)).size,114);
 const counts={};
 for(const entry of catalog) counts[entry.family]=(counts[entry.family]??0)+1;
 assert.deepEqual(counts,{layout:12,visualization:20,forms:15,navigation:10,indicators:12,controls:15,media:10,specialized:20});
});
test('only thirty-eight candidates are advertised',()=>{
 assert.deepEqual(catalog.filter(x=>x.status==='candidate').map(x=>x.id).sort(),candidateComponentIds().sort());
 assert.equal(candidateComponentIds().length,38);
 assert.equal(catalog.filter(x=>x.status==='planned').length,76);
});
test('planned components cannot enter the v1 contract',()=>{
 for(const entry of catalog.filter(x=>x.status==='planned')) assert.throws(()=>parseRichResponse({version:1,blocks:[{type:entry.id}]}));
});
