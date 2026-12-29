import {useEffect,useRef,useState} from 'react';
import {api} from '../api';
import {useT} from '../i18n';
type Agent={id:string;name:string};
type FileMeta={name:string;path:string;format:'csv'|'json';bytes:number;modifiedAt:number};
type Props={config?:Record<string,unknown>;accountId?:string;disabled:boolean;onApply:(op:Record<string,unknown>)=>void;onReset:()=>void};
/** The owner chooses an existing private library file and explicitly pins its exact version. */
export function WorkflowFileImportEditor({config,accountId,disabled,onApply,onReset}:Props){
 const t=useT(), saved=config?.operation as Record<string,unknown>|undefined;
 const [agents,setAgents]=useState<Agent[]|null>(null),[files,setFiles]=useState<FileMeta[]|null>(null);
 const [botId,setBotId]=useState(String(saved?.botId??'')),[filePath,setFilePath]=useState(String(saved?.path??'')),[delimiter,setDelimiter]=useState(saved?.delimiter===';'?';':',');
 const [error,setError]=useState(''),[pinning,setPinning]=useState(false),[notice,setNotice]=useState('');
 const pinCtl=useRef<AbortController|null>(null),scope=useRef(accountId);scope.current=accountId;
 useEffect(()=>{setPinning(false);return ()=>pinCtl.current?.abort();},[accountId]);
 useEffect(()=>{const ctl=new AbortController();setAgents(null);api<{agents:Agent[]}>('GET','/workflow-files',undefined,ctl.signal,accountId).then(r=>{if(!ctl.signal.aborted)setAgents(r.agents);}).catch(()=>{if(!ctl.signal.aborted){setAgents([]);setError(t('workflow.files.unavailable'));}});return ()=>ctl.abort();},[accountId]);
 useEffect(()=>{const ctl=new AbortController();setFiles(null);if(!botId){setFiles([]);return ()=>ctl.abort();}api<{files:FileMeta[]}>('GET','/workflow-files?botId='+encodeURIComponent(botId),undefined,ctl.signal,accountId).then(r=>{if(!ctl.signal.aborted)setFiles(r.files);}).catch(()=>{if(!ctl.signal.aborted){setFiles([]);setError(t('workflow.files.unavailable'));}});return ()=>ctl.abort();},[accountId,botId]);
 const file=files?.find(f=>f.path===filePath), confirmed=!!file&&typeof saved?.sha256==='string'&&saved.botId===botId&&saved.path===filePath&&(file?.format!=='csv'||(saved.delimiter??',')===delimiter);
 const clear=()=>{setNotice('');setError('');};
 async function pin(){if(!file||!botId||pinning)return;const ctl=new AbortController();pinCtl.current=ctl;setPinning(true);clear();try{const result=await api<{operation:Record<string,unknown>}>('POST','/workflow-files/reference',{botId,path:file.path,format:file.format,...(file.format==='csv'?{delimiter}:{})},ctl.signal,accountId);if(!ctl.signal.aborted&&scope.current===accountId){onApply(result.operation);setNotice(t('workflow.files.confirmed'));}}catch{if(!ctl.signal.aborted)setError(t('workflow.files.invalid'));}finally{if(!ctl.signal.aborted)setPinning(false);}}
 return <fieldset className="wf-ndv-simple" disabled={disabled||pinning}><legend>{t('workflow.files.title')}</legend>
  <p className="wf-ndv-hint">{t('workflow.files.hint')}</p>
  <label className="wf-ndv-field">{t('workflow.files.agent')}<select className="input" value={botId} onChange={e=>{setBotId(e.target.value);setFilePath('');clear();}}><option value="">{t('workflow.files.choose')}</option>{agents?.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
  <label className="wf-ndv-field">{t('workflow.files.file')}<select className="input" value={filePath} disabled={!botId||files===null} onChange={e=>{setFilePath(e.target.value);clear();}}><option value="">{t('workflow.files.choose')}</option>{files?.map(f=><option key={f.path} value={f.path}>{f.name} ({Math.ceil(f.bytes/1024)} KB)</option>)}</select></label>
  {file?.format==='csv'&&<label className="wf-ndv-field">{t('workflow.files.separator')}<select className="input" value={delimiter} onChange={e=>{setDelimiter(e.target.value===';'?';':',');clear();}}><option value=",">,</option><option value=";">;</option></select></label>}
  {botId&&files?.length===0&&<p role="status">{t('workflow.files.empty')}</p>}
  {confirmed&&<p role="status">{t('workflow.files.confirmed')}</p>}
  <div className="wf-ndv-foot"><button type="button" className="btn btn-small" disabled={!file||!agents?.some(a=>a.id===botId)} onClick={()=>void pin()}>{pinning?t('workflow.data.previewWait'):t('workflow.files.pin')}</button><button type="button" className="btn btn-small" onClick={onReset}>{t('workflow.files.remove')}</button></div>
  {notice&&!confirmed&&<p role="status">{notice}</p>}{error&&<p role="alert" className="wf-ndv-warn">{error}</p>}
 </fieldset>;
}
