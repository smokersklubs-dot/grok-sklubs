import { useState } from 'react';
import { DEFAULT_SELECTION, type PlushSelection } from './catalog.mjs';
import { readPlushSelection, writePlushSelection, clearPlushSelection } from './selection-storage.mjs';

type Notice='saved'|'storageError'|null;
function initial(accountId:string|null,botId:string):{active:PlushSelection|null;notice:Notice} {
  if(!accountId)return {active:null,notice:null};
  try{return {active:readPlushSelection(localStorage,accountId,botId),notice:null};}
  catch{return {active:null,notice:'storageError'};}
}
/** Parent is keyed by account AND bot, so pending previews never leak across identities. */
export function usePlushSelection(accountId:string|null,botId:string) {
  const [saved,setSaved]=useState(()=>initial(accountId,botId));
  const [draft,setDraft]=useState<PlushSelection>(()=>saved.active??DEFAULT_SELECTION);
  const [open,setOpen]=useState(false);
  const openPicker=()=>{setDraft(saved.active??draft);setOpen(true);};
  const apply=()=>{
    if(!accountId)return;
    try{
      const active=writePlushSelection(localStorage,accountId,botId,draft);
      setSaved({active,notice:'saved'});setOpen(false);
    }catch{setSaved(previous=>({...previous,notice:'storageError'}));}
  };
  const clear=()=>{
    if(!accountId)return;
    try{clearPlushSelection(localStorage,accountId,botId);setSaved({active:null,notice:null});}
    catch{setSaved(previous=>({...previous,notice:'storageError'}));}
  };
  return {...saved,draft,setDraft,open,setOpen,openPicker,apply,clear};
}
