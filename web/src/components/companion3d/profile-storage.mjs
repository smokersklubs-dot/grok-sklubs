import {parseProfile,serializeProfile,MAX_PROFILE_BYTES} from '../../../../tools/character-lab/src/profiles.mjs';
export {MAX_PROFILE_BYTES};
export function profileKey(accountId,botId){
 if(typeof accountId!=='string'||!accountId||typeof botId!=='string'||!botId)throw Error('Missing account or bot');
 return 'sklubot.companion3d.profile.v2:'+JSON.stringify([accountId,botId]);
}
export function readCompanionProfile(storage,accountId,botId){
 const raw=storage.getItem(profileKey(accountId,botId));
 return raw===null?null:parseProfile(raw);
}
export function writeCompanionProfile(storage,accountId,botId,json){
 const profile=parseProfile(json);
 storage.setItem(profileKey(accountId,botId),serializeProfile(profile));
 return profile;
}
export function clearCompanionProfile(storage,accountId,botId){storage.removeItem(profileKey(accountId,botId));}
