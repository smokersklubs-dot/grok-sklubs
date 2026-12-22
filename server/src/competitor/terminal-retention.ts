/**
 * One bounded reservation per personal computer, regardless of terminal count.
 * This holds an existing allocation, never starts a computer, extends a shell
 * timeout, stores terminal contents or replays work. Explicit Stop wins.
 */
export function terminalRetention(now:()=>number=Date.now) {
  const holds=new Map<string,{release:()=>void;timer:ReturnType<typeof setTimeout>;until:number}>();
  function release(key:string) {
    const held=holds.get(key);
    if(!held)return;
    holds.delete(key);
    clearTimeout(held.timer);
    held.release();
  }
  function sync(key:string,until:number,acquire:()=>()=>void) {
    if(!Number.isFinite(until)||until<=now()){release(key);return;}
    // The policy has a maximum of 24 hours. Never pin indefinitely on bad metadata.
    const expiry=Math.min(until,now()+86400000);
    const previous=holds.get(key);
    if(previous?.until===expiry)return;
    const free=previous?.release??acquire();
    if(previous)clearTimeout(previous.timer);
    const timer=setTimeout(()=>release(key),Math.max(1,expiry-now()));
    timer.unref();
    holds.set(key,{release:free,timer,until:expiry});
  }
  return {sync,release};
}
