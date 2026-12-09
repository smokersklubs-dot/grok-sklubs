import {lazy,Suspense,useMemo} from "react";
import {useStore} from "../store";
import {ErrorBoundary} from "./ErrorBoundary";
import {RICH_MESSAGE_MAX} from "../lib/rich-message";

const Renderer=lazy(()=>import("../rich-response/Renderer").then(m=>({default:m.RichResponseRenderer})));
export function RichMessage({source,raw,ready}:{source:string;raw:string;ready:boolean}){
 const account=useStore(s=>s.user?.id);
 const parsed=useMemo(()=>{
  if(!ready||source.length>RICH_MESSAGE_MAX)return null;
  try{return {value:JSON.parse(source) as unknown};}catch{return null;}
 },[source,ready]);
 const fallback=<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxWidth:"100%",overflow:"auto"}}>{raw}</pre>;
 if(!account||!parsed)return fallback;
 return <div key={account+":"+source} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}} data-rich-response>
  <ErrorBoundary area="rich-response" compact resetKey={source}><Suspense fallback={fallback}><Renderer payload={parsed.value} fallback={fallback}/></Suspense></ErrorBoundary>
 </div>;
}
