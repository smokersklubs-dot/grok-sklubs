import { validateWorkflowDraft, type WorkflowDraft, type WorkflowPosition } from '../../../server/src/workflow-draft.ts';

/** Move nodes only. Preserve the graph, node configs, IDs and execution semantics; no provider call. */
export function arrangeWorkflowDraft(draft: WorkflowDraft): WorkflowDraft {
  const validated=validateWorkflowDraft(draft);
  if(!validated.ok)throw Error('Invalid workflow graph.');
  const rank=new Map<string,number>(), layers=new Map<number,string[]>();
  for(const id of validated.order){
    const level=Math.max(0,...draft.edges.filter(e=>e.target===id).map(e=>(rank.get(e.source)??0)+1));
    rank.set(id,level); layers.set(level,[...(layers.get(level)??[]),id]);
  }
  const maxLevel=Math.max(...layers.keys()), width=Math.max(...[...layers.values()].map(layer=>layer.length));
  const positions=new Map<string,WorkflowPosition>();
  if(maxLevel<=16&&width<=32){
    for(const [level,ids] of layers)ids.forEach((id,index)=>positions.set(id,{x:24+level*234,y:24+Math.round((width-ids.length)/2)*112+index*112}));
  }else{
    // Dense/long graphs remain within the server's 0..4000 coordinate contract; never stack nodes.
    validated.order.forEach((id,index)=>{const row=Math.floor(index/16),col=index%16;positions.set(id,{x:24+(row%2?15-col:col)*234,y:24+row*112});});
  }
  return {...draft,nodes:draft.nodes.map(node=>({...node,position:positions.get(node.id)!}))};
}
