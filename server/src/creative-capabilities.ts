import {creativePurposes,type CreativePurpose} from "./creative-direction.js";
export type CreativeConnectorSnapshot={name:string;status:"ready"|"connecting"|"needs_auth"|"error"|"not_checked";tools:{name:string;readOnly:boolean}[]};
export type CreativeCandidate={name:string;status:CreativeConnectorSnapshot["status"];tools:string[];qualification:"unverified";executionAuthorized:false};
const patterns:Record<CreativePurpose,RegExp>={photography:/image|photo|inpaint|comfy|diffusion/,illustration:/image|illustrat|comfy|draw/,branding:/design|penpot|figma|vector|image/, "graphic-design":/design|penpot|figma|vector|image/, "ui-ux":/figma|penpot|design|prototype/, "3d-render":/blender|mesh|scene|3d|render/,video:/video|timeline|montage|clip|animation|comfy/,diagram:/diagram|draw|vector|design/};
export function discoverCreativeCapabilities(purpose:CreativePurpose,snapshot:CreativeConnectorSnapshot[]){
 if(!creativePurposes.includes(purpose))throw new Error("Invalid creative purpose");
 const regex=patterns[purpose],matches:CreativeCandidate[]=[];
 for(const connector of snapshot.slice(0,100)){
  const tools=connector.tools.filter(t=>regex.test(t.name.toLowerCase())&&/^[a-zA-Z0-9_.-]{1,100}$/.test(t.name)).map(t=>t.name).slice(0,30);
  if(!tools.length&&!regex.test(connector.name.toLowerCase()))continue;
  matches.push({name:connector.name.slice(0,60),status:connector.status,tools,qualification:"unverified",executionAuthorized:false});
 }
 return {purpose,candidates:matches,readyCandidates:matches.filter(x=>x.status==="ready"&&x.tools.length>0).length,executed:false,notes:"Name-based discovery only; a matching tool is not proof of capability, quality, cost, or authorization. Use the existing tool approval flow. Do not send project data during discovery."};
}
