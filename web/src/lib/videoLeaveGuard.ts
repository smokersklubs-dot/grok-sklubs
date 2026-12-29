/** A confirmed discard applies to the exact visible Video editor state, not edits made during an asynchronous handoff. */
type State={story:unknown;dirty:boolean;busy:boolean;recording:boolean};
export function createVideoLeaveGuard(read:()=>State,question:()=>string){
 let released:State|null=null, asked:State|null=null;
 return {
  ask(){
   const current=read(),old=released;released=null;
   if(old&&old.story===current.story&&old.dirty===current.dirty&&old.busy===current.busy&&old.recording===current.recording)return null;
   asked=current.dirty||current.busy||current.recording?{...current}:null;
   return asked?question():null;
  },
  release(){released=asked;asked=null;}
 };
}

// Handoffs must not interrupt a capture/upload/action. Background exports already accepted by the server
// are independent of this editor and continue with their own pinned version and job receipt.
const activity=new Map<string,()=>State>();
export function registerVideoActivity(token:string,read:()=>State):()=>void{
 activity.set(token,read);return ()=>{if(activity.get(token)===read)activity.delete(token)};
}
export function activeVideoWork(token?:string):boolean{
 const reads=token?[activity.get(token)].filter((x):x is ()=>State=>!!x):[...activity.values()];
 return reads.some(read=>{const s=read();return s.busy||s.recording});
}
