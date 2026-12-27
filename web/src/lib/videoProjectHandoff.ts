import { api } from "../api";
import { useStore } from "../store";
import { activeVideoWork } from "./videoLeaveGuard";
import { mayLeaveArtifact } from "./reactArtifact";
import { resolveVideoHandoff,type VideoProjectPointer } from "./projectHandoff";
import type { ProjectHandoff } from "../../../server/src/clientshared/projecthandoff";
let handoffSequence=0;
const owner=()=>useStore.getState().user?.id;
export async function openVideoHandoff(project:ProjectHandoff):Promise<"ready"|"changed"|"obsolete"|"unavailable"|"busy">{
 const checked=await resolveVideoHandoff(project,owner,(id,account)=>api<VideoProjectPointer>("GET","/pages/"+encodeURIComponent(id)+"/versions",undefined,undefined,account));
 if(checked.kind!=="ready")return checked.kind;
 const s=useStore.getState(),bot=checked.saved.botId;
 if(!s.bots[bot]||s.bots[bot].access||owner()!==project.ownerId)return "obsolete";
 if(activeVideoWork(s.selectedId!==bot?undefined:project.projectId))return "busy";
 // If permission is needed to discard an open dirty editor, the accepted retry re-reads this exact version.
 const retry=()=>void openVideoHandoff(project);
 // selectBot already owns the all-tab guard for cross-bot navigation. A deferred selection cannot open this card.
 if(s.selectedId===bot&&!mayLeaveArtifact(project.projectId,retry))return "obsolete";
 s.selectBot(bot);
 if(owner()!==project.ownerId||useStore.getState().selectedId!==bot)return "obsolete";
 useStore.getState().showArtifact({token:project.projectId,title:checked.saved.title,botId:bot,handoff:checked.project,handoffRequest:++handoffSequence});
 return "ready";
}
