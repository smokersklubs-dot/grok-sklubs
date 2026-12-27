import { api } from "../api";
import { useStore } from "../store";
import { resolveDesignHandoff,type HandoffDesign } from "./designProjectHandoff";
import type { ProjectHandoff } from "../../../server/src/clientshared/projecthandoff";
export async function openDesignHandoff(project:ProjectHandoff){
 const owner=()=>useStore.getState().user?.id;
 const check=await resolveDesignHandoff(project,owner,(id,account)=>api<{design:HandoffDesign}>("GET","/designs/"+encodeURIComponent(id),undefined,undefined,account));
 if(check.kind!=="ready")return check.kind;
 const s=useStore.getState();
 if(owner()!==project.ownerId)return "obsolete";
 // Another modal or the standalone Design view may contain unsaved work. Never replace it.
 if(s.modal||s.view==="design")return "busy";
 s.openModal({kind:"designStudio",handoff:project});
 return "ready";
}
