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
