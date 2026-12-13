/** Pure native studio agent selection; never a source of authorization. */
type Agent={id:string;kind:string;access?:unknown;primary?:boolean};
export function studioAgents<T extends Agent>(bots:Record<string,T>):T[]{
 return Object.values(bots).filter(b=>b.kind==="agent"&&!b.access);
}
export function studioAgent<T extends Agent>(bots:Record<string,T>,chosen:string|null,selected:string|null):T|undefined{
 const own=studioAgents(bots);
 return own.find(b=>b.id===chosen)??own.find(b=>b.id===selected)??own.find(b=>b.primary)??own[0];
}
/** The selected agent must still belong to this session when an action is pressed. */
export function studioTarget<T extends Agent>(bots:Record<string,T>,id:string|null,expectedAccount:string,currentAccount:string|null):T|null{
 if(!id||!expectedAccount||expectedAccount!==currentAccount||!Object.hasOwn(bots,id))return null;
 const bot=bots[id];return bot.id===id&&bot.kind==="agent"&&!bot.access?bot:null;
}
