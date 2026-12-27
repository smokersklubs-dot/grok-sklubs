/** FIN03 retains its canonical active native routes until each historical screen has been qualified. */
import { NOTHING_OPEN, searchFor, type View, type WorkOpen } from "./destinations.ts";
import type { NativeView } from "./nativeDestinations";

export function nativeForHistorical(view: View): NativeView {
  switch (view) {
    case "missions": return "tasks";
    case "creations": return "docs";
    case "workflows": return "workflow";
    default: return view;
  }
}
export function historicalForNative(view: NativeView): View | null {
  switch (view) {
    // The active native pages are a single Missions and Créations UI, not the historical list-only tabs.
    case "tasks": return "missions";
    case "docs": return "creations";
    case "workflow": return "workflows";
    case "design":
    case "developer": return null;
    default: return view;
  }
}


/** One canonical address for each active native page. Keep unrelated parameters; remove stale work route fields. */
export function nativeSearchFor(view:NativeView,search:string,botId:string|null,work:WorkOpen):string {
  const historical=historicalForNative(view);
  if(historical)return searchFor(historical,search,botId,work);
  // Design and Developer do not have historical tabs, but obey the same route-parameter cleanup.
  const parameters=new URLSearchParams(searchFor("home",search,null,NOTHING_OPEN));
  parameters.set("view",view);
  return "?"+parameters.toString();
}

/** One user navigation can update both stores synchronously. Coalesce them so Back never visits an intermediate empty page. */
export function routeWriteQueue(write:(push:boolean)=>void,schedule:(cb:()=>void)=>void=queueMicrotask) {
  let pending:{push:boolean}|null=null,disposed=false;
  return {
    enqueue(push:boolean) {
      if(disposed)return;
      if(pending){pending.push ||= push;return;}
      const next={push};pending=next;
      schedule(()=>{if(disposed||pending!==next)return;pending=null;write(next.push);});
    },
    clear(){pending=null;},
    dispose(){disposed=true;pending=null;},
  };
}
