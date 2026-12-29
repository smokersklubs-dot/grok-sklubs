import { api } from "../api";
import { useStore } from "../store";
import {designIdFromAddress} from "./designRoute";
export interface VideoMediaSeed {ownerId:string;botId:string;path:string;title:string;mime:"image/png";bytes:number;sha256:string}
export function checkedVideoMedia(raw:unknown,ownerId:string,botId:string):VideoMediaSeed|null{
 if(!raw||typeof raw!=="object")return null;const m=raw as Record<string,unknown>;
 if(m.botId!==botId||typeof m.title!=="string"||m.title.length>120||m.mime!=="image/png"||typeof m.bytes!=="number"||!Number.isSafeInteger(m.bytes)||m.bytes<1||typeof m.sha256!=="string"||!/^[a-f0-9]{64}$/.test(m.sha256)||typeof m.path!=="string"||!/^uploads\/[a-z0-9-]+-v[1-9][0-9]*-p[1-9][0-9]*-[a-f0-9]{64}\.png$/.test(m.path)||!m.path.endsWith(`-${m.sha256}.png`))return null;
 return {ownerId,botId,path:m.path,title:m.title,mime:"image/png",bytes:m.bytes,sha256:m.sha256};
}
/** Prepared PNG receipt from the existing private library. No rendering, project creation or automatic sending. */
export async function openPreparedVideoMedia(path:string,body:unknown,botId:string,account:string,stillCurrent:()=>boolean,beforeOpen?:()=>void){
 const launch=useStore.getState();
 const current=()=>{const s=useStore.getState();return s.user?.id===account&&s.view===launch.view&&s.modal===launch.modal&&stillCurrent();};
 if(!current())return false;
 const {media}=await api<{media:unknown}>("POST",path,body,undefined,account);
 if(!current())return false;
 const seed=checkedVideoMedia(media,account,botId);if(!seed)return false;
 beforeOpen?.();const state=useStore.getState();if(state.user?.id!==account||state.view!==launch.view)return false;
 state.openModal({kind:"videoStudio",seed});return true;
}
export function openDesignVideoMedia(id:string,expected:number,page:number,scale:number,botId:string,account:string){
 return openPreparedVideoMedia(`/design/docs/${encodeURIComponent(id)}/video-media`,{expected,page,scale,botId},botId,account,()=>{const s=useStore.getState();return s.view==="design"&&s.modal===null&&designIdFromAddress(location.search)===id;});
}
