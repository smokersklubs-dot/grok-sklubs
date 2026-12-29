/**
 * Shared, non-effecting workflow reference syntax. Legacy relative and @label expressions remain supported.
 * #nodeId references are stable across renames and do not resolve by label, position or another account.
 */
export const WORKFLOW_REF = /\{\{\s*((?:@[^{}/]+|#[A-Za-z0-9_-]{1,80})?(?:\/[^{}\s]*)?)\s*\}\}/g;
export const WORKFLOW_WHOLE_REF = /^\{\{\s*((?:@[^{}/]+|#[A-Za-z0-9_-]{1,80})?(?:\/[^{}\s]*)?)\s*\}\}$/;
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const FORBIDDEN=new Set(["__proto__","prototype","constructor"]);
export type StableWorkflowPointer={nodeId:string;path:string};
export function stableWorkflowPointer(pointer:string):StableWorkflowPointer|null {
  if(!pointer.startsWith("#"))return null;
  const slash=pointer.indexOf("/");
  const nodeId=slash<0?pointer.slice(1):pointer.slice(1,slash),path=slash<0?"":pointer.slice(slash);
  if(!ID.test(nodeId)||path.length>500||/[{}\\#?&\s\u0000-\u001f\u007f]/u.test(path)||path.split("/").some(part=>/~(?![01])/u.test(part)||FORBIDDEN.has(part.replace(/~1/g,"/").replace(/~0/g,"~"))))return null;
  return {nodeId,path};
}
export function stableWorkflowReference(nodeId:string,path:string):string|null {
  const pointer="#"+nodeId+path;
  const parsed=stableWorkflowPointer(pointer);
  return parsed&&parsed.nodeId===nodeId&&parsed.path===path?"{{"+pointer+"}}":null;
}
/** Collect syntactically complete stable pointers from actual string values, not JSON escape sequences. */
export function stableReferencesIn(value:unknown):StableWorkflowPointer[] {
  const refs:StableWorkflowPointer[]=[];
  const walk=(item:unknown):void=>{
    if(typeof item==="string"){
      const rest=item.replace(/\{\{\s*(#[^{}]*)\}\}/gu,(_all,pointer:string)=>{
        const parsed=stableWorkflowPointer(pointer.trim());
        if(!parsed)throw Error("Invalid stable workflow reference.");
        refs.push(parsed);return "";
      });
      if(/\{\{\s*#/u.test(rest))throw Error("Invalid stable workflow reference.");
    } else if(Array.isArray(item))item.forEach(walk);
    else if(item&&typeof item==="object")Object.values(item).forEach(walk);
  };
  walk(value);return refs;
}
type Edge={source:string;target:string};
export function workflowAncestorIds(edges:readonly Edge[],targetId:string):Set<string>{
  const seen=new Set<string>(),pending=[targetId];
  while(pending.length){
    const target=pending.pop()!;
    for(const edge of edges)if(edge.target===target&&edge.source!==targetId&&!seen.has(edge.source)){seen.add(edge.source);pending.push(edge.source);}
  }
  return seen;
}
/** Only values on active, successful predecessor paths can be used by a stable mapping. A sibling branch, skipped/error/uncertain result is not a source. */
export function workflowActiveSources<T>(edges:readonly Edge[],targetId:string,results:ReadonlyMap<string,T>,steps:readonly {nodeId:string;status:string;uncertain?:boolean}[],choices:ReadonlyMap<string,string>):Record<string,T>{
  const seen=new Set<string>(),pending=[targetId],out:Record<string,T>=Object.create(null);
  const counts=new Map<string,number>();
  for(const step of steps)counts.set(step.nodeId,(counts.get(step.nodeId)??0)+1);
  const successful=new Set(steps.filter(s=>counts.get(s.nodeId)===1&&s.status==="ok"&&!s.uncertain&&results.has(s.nodeId)).map(s=>s.nodeId));
  // Establish forward reachability from the successful root(s) first, so an inconsistent
  // restored snapshot cannot claim a value on a branch the workflow never chose.
  const inbound=new Set(edges.map(e=>e.target));
  const reachable=new Set([...successful].filter(id=>!inbound.has(id)));
  for(let grown=true;grown;){grown=false;for(const e of edges)if(reachable.has(e.source)&&successful.has(e.target)&&!reachable.has(e.target)&&(!choices.has(e.source)||choices.get(e.source)===e.target)){reachable.add(e.target);grown=true;}}
  while(pending.length){
    const target=pending.pop()!;
    for(const e of edges)if(e.target===target&&e.source!==targetId&&!seen.has(e.source)&&reachable.has(e.source)&&results.has(e.source)&&(!choices.has(e.source)||choices.get(e.source)===target)){
      seen.add(e.source);pending.push(e.source);
      out[e.source]=results.get(e.source)!;
    }
  }
  return out;
}
/** Only positions the existing runner actually resolves. Notes and other literal configuration are not templates. */
export function workflowOperationReferences(node:{kind:string;config?:Record<string,unknown>}):StableWorkflowPointer[]{
  if(node.kind!=="action")return [];
  const op=node.config?.operation as Record<string,unknown>|undefined;
  if(op?.kind==="http"){
    const body=op.body as Record<string,unknown>|undefined;
    const refs=[...stableReferencesIn(op.url),...stableReferencesIn(body?.mode==="json"?body.value:undefined)];
    if(refs.length&&(typeof op.url!=="string"||!staticWorkflowHttpsAddress(op.url)))throw Error("Stable mappings require a fixed HTTPS address.");
    return refs;
  }
  return op?.kind==="connector_read"||op?.kind==="connector_write"?stableReferencesIn(op.input):[];
}
export function workflowHasStableMappings(nodes:readonly {kind:string;config?:Record<string,unknown>}[]):boolean{
  return nodes.some(n=>{try{return workflowOperationReferences(n).length>0;}catch{return true;}});
}
export function invalidStableWorkflowMappings(draft:{nodes:readonly {id:string;kind:string;config?:Record<string,unknown>}[];edges:readonly Edge[]}):string[]{
  const ids=new Set(draft.nodes.map(n=>n.id));
  return draft.nodes.filter(node=>{
    try {
      const refs=workflowOperationReferences(node),ancestors=workflowAncestorIds(draft.edges,node.id);
      return refs.some(ref=>!ids.has(ref.nodeId)||!ancestors.has(ref.nodeId));
    }catch{return true;}
  }).map(n=>n.id);
}
/** A stable mapping may never supply scheme, authority, userinfo, port or fragment. */
export function staticWorkflowHttpsAddress(raw:string):boolean {
  const url=raw.trim();
  if(url.length>2000||/[\u0000-\u001f\u007f\\#]/u.test(url.replace(WORKFLOW_REF,"x")))return false;
  const authority=/^https:\/\/([^/?]+)(?:[/?]|$)/iu.exec(url)?.[1];
  if(!authority||/[{}@%\s\\#]/u.test(authority))return false;
  const masked=url.replace(WORKFLOW_REF,"x");
  if(/[{}\s]/u.test(masked))return false;
  try{const parsed=new URL("https://"+authority);return !!parsed.hostname&&!parsed.username&&!parsed.password&&parsed.protocol==="https:";}catch{return false;}
}
