/** Native private library → bounded workflow data. No new file store, public URL, shell or network. */
import { createHash } from 'node:crypto';
import { closeSync, readSync } from 'node:fs';
import { listFiles, openLibraryFile } from './computer.js';
import { bots } from './store.js';
import { boundedJson, type Json } from './workflow-data.js';

export const FILE_IMPORT_LIMITS={bytes:1_048_576,rows:1000,columns:40,cell:8192,files:100,perRun:5};
export class WorkflowFileError extends Error {constructor(message:string,readonly status:400|404|409|413=400){super(message);}}
const bad=(message:string,status:400|404|409|413=400):never=>{throw new WorkflowFileError(message,status);};
const missing=():never=>bad('Fichier indisponible dans ta bibliothèque.',404);
const forbidden=new Set(['__proto__','prototype','constructor']);
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const SHA=/^[a-f0-9]{64}$/;
const asObject=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:bad('Référence de fichier invalide.');
export type FileImportSelection={botId:string;path:string;format:'csv'|'json';delimiter?:','|';'};
export type FileImportOp=FileImportSelection&{kind:'file_import';sha256:string};
function selection(raw:unknown):FileImportSelection {
 const o=asObject(raw);
 if(Object.keys(o).some(k=>!['botId','path','format','delimiter'].includes(k))||typeof o.botId!=='string'||!ID.test(o.botId)||typeof o.path!=='string'||o.path.length>300||! /^(uploads|exports)\/[^.\/\\\x00-\x1f][^\/\\\x00-\x1f]*\.(csv|json)$/i.test(o.path)||o.path.includes('{{')||!['csv','json'].includes(String(o.format))||!o.path.toLowerCase().endsWith('.'+o.format))return bad('Choisis un fichier CSV ou JSON dans les fichiers importés ou exportés du compagnon.');
 if(o.format==='json'&&o.delimiter!==undefined || o.format==='csv'&&o.delimiter!==undefined&&o.delimiter!==','&&o.delimiter!==';')return bad('Séparateur de fichier invalide.');
 return {botId:o.botId,path:o.path,format:o.format as 'csv'|'json',...(o.format==='csv'?{delimiter:o.delimiter as ','|';'??','}:{})};
}
export function parseFileImportOp(raw:unknown):FileImportOp{
 const o=asObject(raw);const {kind,sha256,...ref}=o;
 if(kind!=='file_import'||typeof sha256!=='string'||!SHA.test(sha256))return bad('Choisis et confirme la version exacte du fichier.');
 return {...selection(ref),kind:'file_import',sha256};
}
function eligible(ownerId:string,botId:string){const bot=bots.owned(ownerId,botId);if(!bot||bot.kind!=='agent'||bot.hidden||((bot.disabledTools??[]) as string[]).includes('files'))return missing();return bot;}
export function listWorkflowFileAgents(ownerId:string){return bots.list(ownerId).filter(b=>b.kind==='agent'&&!b.hidden&&!((b.disabledTools??[]) as string[]).includes('files')).map(b=>({id:b.id,name:b.name}));}
export function listWorkflowFiles(ownerId:string,botId:string){eligible(ownerId,botId);return (['uploads','exports'] as const).flatMap(folder=>listFiles(botId,folder).flatMap(f=>{
 if(f.dir||f.size<1||f.size>FILE_IMPORT_LIMITS.bytes)return [];
 const format=/\.csv$/i.test(f.name)?'csv':/\.json$/i.test(f.name)?'json':null;if(!format)return [];
 try{selection({botId,path:folder+'/'+f.name,format});return [{name:f.name,path:folder+'/'+f.name,format,bytes:f.size,modifiedAt:f.modifiedAt}];}catch{return [];}
 })).sort((a,b)=>b.modifiedAt-a.modifiedAt).slice(0,FILE_IMPORT_LIMITS.files);}
/** Use the existing descriptor-pinned, normalized library reader. Read with an explicit upper
 * bound even if a concurrent process grows the file after stat. No path disclosure in errors. */
function bytesOf(ownerId:string,ref:FileImportSelection):Buffer{
 eligible(ownerId,ref.botId);
 let opened:ReturnType<typeof openLibraryFile>;
 try{opened=openLibraryFile(ref.botId,ref.path);}catch{return missing();}
 try{
  const {fd,size}=opened;if(!Number.isSafeInteger(size)||size<1||size>FILE_IMPORT_LIMITS.bytes)return bad('Le fichier est vide ou dépasse 1 Mio.',413);
  const buf=Buffer.alloc(size+1);let n=0;
  while(n<buf.length){const got=readSync(fd,buf,n,buf.length-n,null);if(!got)break;n+=got;}
  if(n!==size)return bad('Le fichier a été modifié pendant la lecture. Sélectionne à nouveau sa version.',409);
  return buf.subarray(0,n);
 }catch(e){if(e instanceof WorkflowFileError)throw e;return missing();}finally{closeSync(opened.fd);}
}
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
/** CSV strict quote handling incl. doubled quotes, embedded line breaks, BOM, CRLF and explicit separator.
 * Every cell is a string (IDs with leading zero and formula-looking data remain inert). */
function csv(text:string,sep:','|';'):Json{
 const records:string[][]=[];let row:string[]=[],field='',state:'start'|'plain'|'quoted'|'closed'='start';
 const cell=()=>{if(field.length>FILE_IMPORT_LIMITS.cell||row.length>=FILE_IMPORT_LIMITS.columns)bad('Le CSV dépasse la limite de colonnes ou de taille d’une cellule.',413);row.push(field);field='';state='start';};
 const record=()=>{cell();if(records.length>=FILE_IMPORT_LIMITS.rows+1)bad('Le CSV dépasse 1000 lignes de données.',413);records.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i]!;
  if(state==='quoted'){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else state='closed';}else field+=c;}
  else if(c===sep)cell();
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;record();}
  else if(state==='closed')bad('CSV invalide : caractère après les guillemets.');
  else if(c==='"'){if(state!=='start')bad('CSV invalide : guillemets inattendus.');state='quoted';}
  else{field+=c;state='plain';}
  if(field.length>FILE_IMPORT_LIMITS.cell)bad('Le CSV dépasse la taille maximale d’une cellule.',413);
 }
 if(state==='quoted')bad('CSV invalide : guillemets non fermés.');
 if(row.length||field.length||state!=='start')record();
 const headers=records.shift()?.map(h=>h.trim());if(!headers?.length||headers.some(h=>!h||h.length>80||forbidden.has(h))||new Set(headers).size!==headers.length)return bad('CSV invalide : les noms de colonnes doivent être uniques et non vides.');
 if(records.some(r=>r.length!==headers.length))return bad('CSV invalide : chaque ligne doit avoir le même nombre de colonnes.');
 return boundedJson(records.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]!]))));
}
function extract(bytes:Buffer,ref:FileImportSelection):Json{
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if(text.includes('\0'))return bad('Le fichier doit contenir du texte UTF-8.');
  if(ref.format==='csv')return csv(text,ref.delimiter??',');
  const parsed:unknown=JSON.parse(text);if(!parsed||typeof parsed!=='object')return bad('Le JSON doit contenir un objet ou une liste.');
  return boundedJson(parsed);
 }catch(e){if(e instanceof WorkflowFileError)throw e;return bad('Le fichier est invalide, non UTF-8 ou dépasse la limite de données du workflow.');}
}
/** Pin a version selected by its owner. No content returned in the reference response. */
export function pinFileImport(ownerId:string,raw:unknown):FileImportOp{
 const ref=selection(raw);const bytes=bytesOf(ownerId,ref);extract(bytes,ref);return {...ref,kind:'file_import',sha256:digest(bytes)};
}
/** Recheck current owner & hash at preflight and each execution, never read an unpinned replacement. */
export function readFileImport(ownerId:string,raw:unknown):Json{
 const op=parseFileImportOp(raw);const bytes=bytesOf(ownerId,op);if(digest(bytes)!==op.sha256)return bad('Le fichier a été modifié. Confirme à nouveau sa version.',409);return extract(bytes,op);
}
