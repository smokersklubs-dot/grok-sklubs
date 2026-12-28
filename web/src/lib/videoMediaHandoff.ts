import { api } from "../api";
import { useStore } from "../store";
import {designIdFromAddress} from "./designRoute";
export interface VideoMediaSeed {ownerId:string;botId:string;path:string;title:string;mime:"image/png";bytes:number;sha256:string}
export function checkedVideoMedia(raw:unknown,ownerId:string,botId:string):VideoMediaSeed|null{
 if(!raw||typeof raw!=="object")return null;const m=raw as Record<string,unknown>;
 if(m.botId!==botId||typeof m.title!=="string"||m.title.length>120||m.mime!=="image/png"||typeof m.bytes!=="number"||!Number.isSafeInteger(m.bytes)||m.bytes<1||typeof m.sha256!=="string"||!/^[a-f0-9]{64}$/.test(m.sha256)||typeof m.path!=="string"||!/^uploads\/[a-z0-9-]+-v[1-9][0-9]*-p[1-9][0-9]*-[a-f0-9]{64}\.png$/.test(m.path)||!m.path.endsWith(`-${m.sha256}.png`))return null;
 return {ownerId,botId,path:m.path,title:m.title,mime:"image/png",bytes:m.bytes,sha256:m.sha256};
}
/** An immutable snapshot in the owned bot's uploads; open an unsaved existing Video Studio form, not a render. */
export async function openDesignVideoMedia(id:string,expected:number,page:number,scale:number,botId:string,account:string){
 const current=()=>{const s=useStore.getState();return s.user?.id===account&&s.view==="design"&&s.modal===null&&designIdFromAddress(location.search)===id;};
 if(!current())return false;
 const {media}=await api<{media:unknown}>("POST",`/design/docs/${encodeURIComponent(id)}/video-media`,{expected,page,scale,botId},undefined,account);
 if(!current())return false;
 const seed=checkedVideoMedia(media,account,botId);if(!seed)return false;
 useStore.getState().openModal({kind:"videoStudio",seed});return true;
}
