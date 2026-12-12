import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRichResponse} from '../src/rich-response/contract.ts';
import {parseForm,visibleFields,validateAnswers} from '../src/rich-response/form-contract.ts';
import {aggregateChoices} from '../src/rich-response/form-analysis.ts';
const field=(id,kind,extra={})=>({id,kind,label:id,required:true,options:[],min:null,max:null,when:null,...extra});
const form={type:'form',title:'Questionnaire',description:'Synthetic',steps:[{title:'First',fields:[field('choice','radio',{options:['A','B']}),field('amount','number-input',{min:1,max:10,when:{fieldId:'choice',equals:'A'}})]},{title:'Second',fields:[field('email','email-input',{required:false})]}]};
const str=v=>{if(typeof v!=='string')throw new Error('Invalid text');return v;};
test('form enters structured response registry',()=>assert.deepEqual(parseRichResponse({version:1,blocks:[form]}).blocks[0],form));
test('conditional fields excluded and validated',()=>{
 assert.deepEqual([...visibleFields(form,{choice:'B',amount:3})],['choice','email']);
 const r=validateAnswers(form,{choice:'B',amount:3});
 assert.equal(Object.keys(r.errors).length,0);assert.equal(Object.hasOwn(r.values,'amount'),false);
 assert.equal(validateAnswers(form,{choice:'A'}).errors.amount,'Required');
 assert.equal(validateAnswers(form,{choice:'A',amount:11}).errors.amount,'Invalid value');
 assert.equal(validateAnswers(form,{choice:'A',amount:1,email:'bad'}).errors.email,'Invalid value');
});
test('reject unsupported fields and invalid forward conditions',()=>{
 for(const bad of [field('x','password-input'),field('x','text-input',{when:{fieldId:'later',equals:'x'}}),field('x','select',{options:['A','A']})])assert.throws(()=>parseForm({...form,steps:[{title:'Bad',fields:[bad]}]},str));
});
test('choice aggregation ignores hidden and absent answers',()=>{
 const r=aggregateChoices(form,'choice',[{choice:'A',amount:4},{choice:'B'},{choice:'B'}]);
 assert.equal(r.respondents,3);assert.deepEqual(r.chart.points,[{label:'A',value:1},{label:'B',value:2}]);assert.equal(r.table.rows.length,2);
 assert.throws(()=>aggregateChoices(form,'choice',[{choice:'A'}]));
});
test('calendar, color and range validations',()=>{
 const f={...form,steps:[{title:'Test',fields:[field('date','date-input'),field('color','color-input'),field('score','range-input',{min:0,max:10})]}]};
 assert.equal(validateAnswers(f,{date:'2026-02-30',color:'#112233',score:4}).errors.date,'Invalid value');
 assert.equal(Object.keys(validateAnswers(f,{date:'2026-02-28',color:'#112233',score:4}).errors).length,0);
});
