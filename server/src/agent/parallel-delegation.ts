export type ParallelDelegation={bot:string;message:string};
// Keep the existing bot_message policy and reject mixed single/batch input.
export function parseParallelDelegations(args:Record<string,unknown>):ParallelDelegation[]{
 if(["bot","message","wait","wait_seconds"].some(k=>Object.hasOwn(args,k)))throw Error("Mixed delegation mode");
 const raw=args.delegations;
 if(!Array.isArray(raw)||raw.length<2||raw.length>8)throw Error("Invalid delegation count");
 const seen=new Set<string>();
 return raw.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item)||Object.keys(item).sort().join(",")!=="bot,message"||typeof item.bot!=="string"||typeof item.message!=="string")throw Error("Invalid delegation");
  const bot=item.bot.trim(),message=item.message.trim(),key=bot.toLowerCase();
  if(!bot||bot.length>160||!message||message.length>8000||seen.has(key))throw Error("Invalid or duplicate delegation");
  seen.add(key);return {bot,message};
 });
}
