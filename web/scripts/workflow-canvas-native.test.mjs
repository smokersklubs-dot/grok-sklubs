import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspaceText } from '../src/lib/workflowCanvasText.ts';
import { evaluateWorkflowData } from '../../server/src/workflow-data.ts';
import { validateWorkflowDraft } from '../../server/src/workflow-draft.ts';
test('canvas text is localized, prompt is a native text operation, not an LLM call',()=>{
 for(const locale of ['fr','en','de','es','it','pt','zh','ja','ar','hi'])assert.ok(Object.values(workspaceText(locale)).every(Boolean));
 assert.equal(workspaceText('fr-FR').add,'Ajouter un nœud');
 const op={kind:'format',mode:'text',template:'Question: {{/subject}}'};
 assert.equal(evaluateWorkflowData({subject:'catalogue'},op),'Question: catalogue');
 const draft={id:'wf',ownerId:'owner',version:1,status:'draft',nodes:[{id:'start',kind:'trigger',label:'Start'},{id:'prompt',kind:'action',label:'Prompt',config:{operation:op}}],edges:[{id:'e',source:'start',target:'prompt'}]};
 assert.equal(validateWorkflowDraft(draft).ok,true);
 assert.equal(validateWorkflowDraft({...draft,edges:[]}).ok,false);
});

import { arrangeWorkflowDraft } from '../src/lib/workflowCanvasLayout.ts';
test('automatic arrangement preserves all execution data, topology and coordinate bounds',()=>{
 const fixture={id:'wf',ownerId:'owner',version:1,status:'draft',nodes:[{id:'start',kind:'trigger',label:'Start'},{id:'a',kind:'action',label:'A',config:{operation:{kind:'select',path:''}}},{id:'b',kind:'report',label:'B'}],edges:[{id:'e1',source:'start',target:'a'},{id:'e2',source:'start',target:'b'}]};
 const result=arrangeWorkflowDraft(fixture);
 assert.equal(validateWorkflowDraft(result).ok,true);assert.deepEqual(result.edges,fixture.edges);
 assert.deepEqual(result.nodes.map(({position,...node})=>node),fixture.nodes);
 assert.ok(result.nodes[1].position.x>result.nodes[0].position.x);assert.notEqual(result.nodes[1].position.y,result.nodes[2].position.y);
 assert.deepEqual(arrangeWorkflowDraft(result),result);
 const chain={...fixture,nodes:Array.from({length:100},(_,i)=>({id:'n'+i,kind:i?'report':'trigger',label:'Node '+i})),edges:Array.from({length:99},(_,i)=>({id:'e'+i,source:'n'+i,target:'n'+(i+1)}))};
 const dense=arrangeWorkflowDraft(chain);assert.equal(validateWorkflowDraft(dense).ok,true);assert.equal(new Set(dense.nodes.map(n=>JSON.stringify(n.position))).size,100);
});
