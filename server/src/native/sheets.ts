import { ConnectorOutcomeUnknown, structuredResult } from "../connector-structured-result.js";
import { callApi, nativeGrantedScopes, type AccountRecord, type NativeWorkflowRequestGuard } from "./accounts.js";
import { vendorUrl } from "./vendors.js";
import type { NativeToolDef } from "./tools.js";
// Google's documented values.get and values.append REST endpoints. No arbitrary URL or formulas.
export const SHEETS_READ="https://www.googleapis.com/auth/spreadsheets.readonly";
export const SHEETS_WRITE="https://www.googleapis.com/auth/spreadsheets";
export const sheetsWriteEnabled=()=>process.env.WORKFLOW_NATIVE_WRITE_ENABLED==="1"&&process.env.WORKFLOW_SHEETS_APPEND_ENABLED==="1";
export const sheetsReadGranted=(a:AccountRecord)=>nativeGrantedScopes(a).some(s=>s===SHEETS_READ||s===SHEETS_WRITE);
export const sheetsWriteGranted=(a:AccountRecord)=>sheetsWriteEnabled()&&nativeGrantedScopes(a).includes(SHEETS_WRITE);
import { bad,plain,rangeParts,sheetArgs,executeSheetAppend,readSchema,appendSchema,type Base } from "../workflow-sheets-contract.js";
const valuesUrl=(a:Base,suffix="",query="")=>vendorUrl("google","https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(a.spreadsheet_id)+"/values/"+encodeURIComponent(a.range.replace(/^[^!]+!/,m=>"'"+rangeParts(a.range).sheet+"'!"))+suffix+query);
export async function pinnedSheetAppend(acc:AccountRecord,raw:unknown,guard:NativeWorkflowRequestGuard){
 if(!sheetsWriteGranted(acc)||!guard.current())return bad();
 const args=sheetArgs(raw,true);
 try{
  const verified=await executeSheetAppend(args,async()=>{
   const r=await callApi(acc,"POST",valuesUrl(args,":append","?valueInputOption=RAW&insertDataOption=INSERT_ROWS&includeValuesInResponse=true&responseValueRenderOption=UNFORMATTED_VALUE"),{workflowGuard:guard,json:{majorDimension:"ROWS",values:args.values}});
   if(r.status!==200)return bad();return r.json;
  });
  const result=structuredResult("http-json",verified);
  if(!result||!guard.current())return bad();
  return {text:"Verified appended rows.",summary:"rows appended",structured:result};
 }catch(e){throw new ConnectorOutcomeUnknown("Google Sheets append outcome unknown; do not retry.",e);}
}
export const SHEETS_TOOLS:NativeToolDef[]=[
 {action:"sheet_values",risk:"read",label:"Read Google Sheets values",description:"Read a bounded rectangular A1 range with explicitly named sheet; returns typed rows.",schema:readSchema,async run(acc,raw){
  if(!sheetsReadGranted(acc))return bad();
  const a=sheetArgs(raw,false),p=rangeParts(a.range);
  const r=await callApi(acc,"GET",valuesUrl(a,"","?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE"),{boundedRead:true});
  if(r.status!==200||!plain(r.json)||r.json.majorDimension!=="ROWS")return bad();
  const actual=typeof r.json.range==="string"?r.json.range.replace(/^'([^']+)'!/,"$1!"):"";
  const returned=rangeParts(actual);
  if(JSON.stringify(returned)!==JSON.stringify(p))return bad();
  const values=r.json.values??[];
  if(!Array.isArray(values)||values.length>p.end-p.start+1||!values.every(row=>Array.isArray(row)&&row.length<=p.right-p.left+1&&row.every(v=>typeof v==="string"||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v))))return bad();
  const structured=structuredResult("http-json",{spreadsheetId:a.spreadsheet_id,range:a.range,values});
  if(!structured)return bad();
  return {text:JSON.stringify(structured.value).slice(0,14000),summary:"Rows read",structured};
 }},
 {action:"sheet_append",risk:"write",label:"Append Google Sheets rows",description:"Append literal text rows only, exact workflow approval required.",schema:appendSchema,async run(){return bad();}}
];
