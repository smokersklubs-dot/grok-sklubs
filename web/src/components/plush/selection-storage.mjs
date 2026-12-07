import {validateSelection} from './catalog.mjs';
export const MAX_SELECTION_BYTES=512;
export function selectionKey(accountId,botId) {
  if([accountId,botId].some(id => typeof id!=='string' || !id.trim() || id.length>256)) throw new TypeError('Missing account or bot');
  return 'sklubot.plush.selection.v1:'+JSON.stringify([accountId,botId]);
}
export function readPlushSelection(storage,accountId,botId) {
  const raw=storage.getItem(selectionKey(accountId,botId));
  if(raw===null)return null;
  if(typeof raw!=='string'||raw.length>MAX_SELECTION_BYTES)throw new TypeError('Invalid plush selection size');
  const data=JSON.parse(raw);
  if(!data || typeof data!=='object' || Array.isArray(data) || data.schemaVersion!==1 || Object.keys(data).length!==3 ||
    !Object.hasOwn(data,'schemaVersion') || !Object.hasOwn(data,'shapeId') || !Object.hasOwn(data,'colorId')) throw new TypeError('Invalid plush selection schema');
  return validateSelection({shapeId:data.shapeId,colorId:data.colorId});
}
export function writePlushSelection(storage,accountId,botId,value) {
  const key=selectionKey(accountId,botId),selection=validateSelection(value);
  storage.setItem(key,JSON.stringify({schemaVersion:1,...selection}));
  return selection;
}
export function clearPlushSelection(storage,accountId,botId) {
  storage.removeItem(selectionKey(accountId,botId));
}
