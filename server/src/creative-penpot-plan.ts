import {parseDesignDocument,id,exact} from "./creative-design-document.js";
import {designDigest} from "./creative-design-edit.js";
const core=["high_level_overview","penpot_api_info","execute_code","export_shape"] as const;
type Snapshot={name:string;status:string;tools:{name:string;readOnly:boolean}[]};
export function penpotCapabilities(snapshots:Snapshot[]){
 return snapshots.filter(s=>/penpot/i.test(s.name)).slice(0,20).map(s=>({name:s.name,status:s.status,available:core.filter(k=>s.tools.some(t=>t.name===k)),missing:core.filter(k=>!s.tools.some(t=>t.name===k)),qualified:false,executionAuthorized:false}));
}
export function preparePenpotHandoff(raw:unknown,target:unknown){
 const d=parseDesignDocument(raw),t=exact(target,["sessionId","fileId","pageId"]);
 const sessionId=id(t.sessionId),fileId=id(t.fileId),pageId=id(t.pageId);
 const screens=d.screens.map(s=>({id:s.id,title:s.title,frames:[{device:"mobile",width:390},{device:"tablet",width:768},{device:"desktop",width:1200}].map((f,i)=>({...f,layers:s.layers.filter(l=>l.visible).map(l=>({id:l.id,component:l.component,variant:l.variant,columns:l.span[i],locked:l.locked,text:l.text,detail:l.detail,target:l.target}))}))}));
 return {version:1,documentDigest:designDigest(d),target:{sessionId,fileId,pageId},tokens:d.system,components:d.components,screens,referenceDescriptors:d.brief.references.map(r=>({id:r.id,sha256:r.sha256})),sequence:["Discover the exact live MCP schemas and call high_level_overview.","Check the selected session's current file/page identity before EACH operation; the session can navigate.","Read the Plugin API documentation for required methods; prepare an explicit change preview.","With separate approval, create new editable frames/layers and component variants, never overwrite existing design by default.","Export selected shapes for visual comparison and verify actual layer structure and responsive frames."],executed:false,connected:false,assetsTransferred:false,notes:"Handoff data only; no executable code, URL, credentials or automatic MCP invocation. Actual Penpot schema, target identity, permission, and design fidelity must be verified."};
}
