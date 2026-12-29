import { api } from "../api";
import { useStore } from "../store";
import { createSocialHandoffInbox, resolveSocialHandoff } from "./projectHandoff";
import type { ProjectHandoff } from "../../../server/src/clientshared/projecthandoff";
import type { Post, PostMedia, MediaRow } from "../components/social/socialApi";

const inbox = createSocialHandoffInbox();
type MediaSeed = {ownerId:string; media:PostMedia; title:string};
let mediaSeed:MediaSeed|null=null;
const owner = () => useStore.getState().user?.id;
useStore.subscribe((next, prev) => {
  if (next.user?.id !== prev.user?.id || (prev.view === "social" && next.view !== "social")) {inbox.clear();mediaSeed=null;}
});
export const pendingSocialHandoff = () => inbox.peek(owner());
export const consumeSocialHandoff = (result: NonNullable<ReturnType<typeof pendingSocialHandoff>>) => inbox.consume(result, owner());

export async function openSocialHandoff(project: ProjectHandoff) {
  const checked = await resolveSocialHandoff(project, owner, (id, account) => api<{post:Post}>("GET", "/social/posts/" + encodeURIComponent(id), undefined, undefined, account));
  if (checked.kind !== "ready") return checked.kind;
  if (!inbox.put(checked, owner())) return "obsolete";
  mediaSeed=null;
  useStore.getState().setView("social");
  if(useStore.getState().view!=="social"){inbox.clear();return "obsolete";}
  return "ready";
}

export function pendingSocialMedia(){return mediaSeed?.ownerId===owner()?mediaSeed:null;}
export function consumeSocialMedia(seed:MediaSeed){if(mediaSeed!==seed||seed.ownerId!==owner())return null;mediaSeed=null;return seed;}
/** Resolve a real owner-scoped library media receipt before opening the unsaved composer. Saving remains explicit. */
export async function openSocialMedia(path:string,body:unknown,title:string,account:string,stillCurrent:()=>boolean=()=>true){
 const launch=useStore.getState();
 if(owner()!==account||!stillCurrent())return "obsolete";
 const {media}=await api<{media:MediaRow}>("POST",path,body,undefined,account);
 const latest=useStore.getState();if(owner()!==account||latest.view!==launch.view||latest.modal!==launch.modal||latest.artifact?.token!==launch.artifact?.token||!stillCurrent())return "obsolete";
 if(!media||media.source!=="library"||!media.id||!media.url||!(media.kind==="image"||media.kind==="video")||!media.bytes||media.bytes<1)return "unavailable";
 inbox.clear();mediaSeed={ownerId:account,media:{...media,alt:""},title};
 useStore.getState().setView("social");
 if(useStore.getState().view!=="social"){mediaSeed=null;return "obsolete";}
 return "ready";
}
