import { useEffect, useRef, useState } from 'react';
import { api, enc, errText } from '../../api';
import { useStore } from '../../store';
import { DEFAULT_SELECTION, validateSelection, type PlushSelection } from './catalog.mjs';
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
  const [syncBusy,setSyncBusy]=useState(false);
  const [syncNotice,setSyncNotice]=useState<'saved'|'restored'|'empty'|null>(null);
  const [syncError,setSyncError]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const sync=async(direction:'save'|'restore')=>{
    if(!accountId||pending.current)return;
    const ctl=new AbortController();pending.current=ctl;setSyncBusy(true);setSyncNotice(null);setSyncError('');
    const path='/bots/'+enc(botId)+'/plush-preference';
    try{
      const result=await api<{configured:boolean;selection:unknown;updatedAt:number|null}>(direction==='save'?'PUT':'GET',path,direction==='save'?{selection:saved.active}:undefined,ctl.signal,accountId);
      if(ctl.signal.aborted||useStore.getState().user?.id!==accountId)return;
      if(direction==='save'){if(!result.configured)throw Error('Preference not saved.');setSyncNotice('saved');return;}
      if(!result.configured){setSyncNotice('empty');return;}
      const active=result.selection===null?null:validateSelection(result.selection);
      if(active)writePlushSelection(localStorage,accountId,botId,active);else clearPlushSelection(localStorage,accountId,botId);
      setSaved({active,notice:null});setDraft(active??DEFAULT_SELECTION);setOpen(false);setSyncNotice('restored');
    }catch(e){if(!ctl.signal.aborted&&useStore.getState().user?.id===accountId)setSyncError(errText(e));}
    finally{if(pending.current===ctl){pending.current=null;if(!ctl.signal.aborted)setSyncBusy(false);}}
  };
  const openPicker=()=>{if(pending.current)return;setDraft(saved.active??draft);setOpen(true);};
  const apply=()=>{
    if(!accountId||pending.current)return;
    try{
      const active=writePlushSelection(localStorage,accountId,botId,draft);
      setSaved({active,notice:'saved'});setOpen(false);
    }catch{setSaved(previous=>({...previous,notice:'storageError'}));}
  };
  const clear=()=>{
    if(!accountId||pending.current)return;
    try{clearPlushSelection(localStorage,accountId,botId);setSaved({active:null,notice:null});}
    catch{setSaved(previous=>({...previous,notice:'storageError'}));}
  };
  return {...saved,draft,setDraft,open,setOpen,openPicker,apply,clear,sync,syncBusy,syncNotice,syncError};
}
