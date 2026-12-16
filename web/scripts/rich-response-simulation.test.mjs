import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculatorPreset} from '../src/rich-response/calculator-presets.ts';
import {monteCarlo,sensitivity,gridOptimize,compareNamedScenarios} from '../src/rich-response/simulation-engine.ts';
import {describeSample,linearRegression,histogramSample} from '../src/rich-response/simulation-statistics.ts';
import {bisectOutput,dot,transpose,multiplyMatrices,solveLinear} from '../src/rich-response/simulation-numerics.ts';
const spec=calculatorPreset('commercial-margin');
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol, a+' != '+b);
test('Monte Carlo reproducibility and domain accounting',()=>{
 const dist=[{id:'price',kind:'uniform',min:1,max:3}];
 const a=monteCarlo(spec,{},dist,'profit',1000,42);
 assert.deepEqual(a,monteCarlo(spec,{},dist,'profit',1000,42));assert.notDeepEqual(a.samples,monteCarlo(spec,{},dist,'profit',1000,43).samples);
 assert.equal(a.valid+a.invalid,1000);assert.equal(a.histogram.reduce((s,b)=>s+b.count,0),a.valid);
 assert.throws(()=>monteCarlo(spec,{},dist,'profit',5001,42));
 assert.throws(()=>monteCarlo(spec,{},[{...dist[0],max:101}],'profit'));
});
test('sensitivity and bounded optimization',()=>{
 const s=sensitivity(spec,{},'profit');assert.equal(s.baseline,900);
 const r=gridOptimize(spec,{qty:1000,price:2,fixed:100},['cost'],'profit','max',[{outputId:'profit',op:'gte',value:0}],3);
 assert.equal(r.evaluations,3);assert.equal(r.best.value,1900);assert.equal(r.best.inputs.cost,0);
 const no=gridOptimize(spec,{},['cost'],'profit','max',[{outputId:'profit',op:'gte',value:1e10}],3);assert.equal(no.best,null);
});
test('statistics and regression',()=>{const r=describeSample([1,2,3,4,5]);assert.equal(r.mean,3);assert.equal(r.median,3);close(r.variance,2.5);assert.deepEqual(linearRegression([1,2,3],[3,5,7]),{slope:2,intercept:1,rSquared:1,count:3});assert.equal(histogramSample([2,2]).length,1);});
test('equations and linear algebra',()=>{const r=bisectOutput(spec,{},'price','profit',0);assert.equal(r.converged,true);close(r.root,1.1);assert.equal(dot([1,2],[3,4]),11);assert.deepEqual(transpose([[1,2],[3,4]]),[[1,3],[2,4]]);assert.deepEqual(multiplyMatrices([[1,2]],[[3],[4]]),[[11]]);const s=solveLinear([[2,1],[1,-1]],[5,1]);close(s.solution[0],2);close(s.solution[1],1);assert.equal(solveLinear([[1,2],[2,4]],[1,2]),null);});
test('explicit scenario assumptions',()=>{const r=compareNamedScenarios(spec,[{name:'Low',inputs:{price:1}},{name:'Base',inputs:{price:2}},{name:'High',inputs:{price:3}}]);assert.deepEqual(r.map(x=>x.outputs.find(o=>o.id==='profit').value),[-100,900,1900]);});
