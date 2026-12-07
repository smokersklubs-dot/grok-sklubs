// Adapter contract for the existing nine CharacterState values in web/src/lib/characterState.ts.
// Visual celebrations are not a proof of task success. This module is not yet wired to production.
export const LEGACY_STATES=Object.freeze(['idle','thinking','working','waiting','speaking','happy','sleeping','listening','euphoric']);
const STATE_MAP=Object.freeze({idle:'idle',thinking:'thinking',working:'working',waiting:'waiting',speaking:'speaking',happy:'success',sleeping:'sleeping',listening:'listening',euphoric:'success'});
export function mapCharacterState(state){if(!Object.hasOwn(STATE_MAP,state))throw new Error('Unmapped SKLUBOT character state: '+state);return STATE_MAP[state];}
export function applyBotFrame(engine,{botId,state,voiceBotId,levelSource}){
 const mapped=mapCharacterState(state);engine.setState(mapped);
 // Existing voiceLevel is global: never read it for another bot or outside speaking.
 let level=0;
 if(mapped==='speaking'&&typeof botId==='string'&&botId.length>0&&botId===voiceBotId&&typeof levelSource==='function'){
  const n=levelSource();if(typeof n==='number'&&Number.isFinite(n))level=Math.max(0,Math.min(1,n));
 }
 engine.setAudio(level);return {state:mapped,level};
}
