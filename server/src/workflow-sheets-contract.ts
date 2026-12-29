import { boundedJson } from "./workflow-data.js";
export const bad=()=>{throw Error("Google Sheets: invalid, unavailable or unverified range.");};
export type Base={spreadsheet_id:string;range:string};
export type SheetAppend=Base&{values:string[][]};
const rangePattern=/^(?:'([A-Za-z0-9_ -]{1,60})'|([A-Za-z0-9_ -]{1,60}))!([A-Z]{1,2})([1-9][0-9]{0,5})(?::([A-Z]{1,2})([1-9][0-9]{0,5}))?$/;
const col=(s:string)=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
export function rangeParts(s:unknown){
 if(typeof s!=="string")return bad();
 const m=rangePattern.exec(s);if(!m)return bad();
 const sheet=m[1]??m[2]!;if(sheet.trim()!==sheet)return bad();
 const left=col(m[3]!),right=col(m[5]??m[3]!),start=Number(m[4]),end=Number(m[6]??m[4]);
 if(right<left||right-left>=30||end<start||end-start>=500)return bad();
 return {sheet,left,right,start,end};
}
export const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function sheetArgs(raw:unknown,write:false):Base;
export function sheetArgs(raw:unknown,write:true):SheetAppend;
export function sheetArgs(raw:unknown,write:boolean):Base|SheetAppend{
 if(!plain(raw)||Object.keys(raw).sort().join(",")!==(write?"range,spreadsheet_id,values":"range,spreadsheet_id")||typeof raw.spreadsheet_id!=="string"||!/^[A-Za-z0-9_-]{10,120}$/.test(raw.spreadsheet_id)||typeof raw.range!=="string")return bad();
 const p=rangeParts(raw.range),rows=raw.values,base={spreadsheet_id:raw.spreadsheet_id,range:raw.range};
 if(!write)return base;
 if(!Array.isArray(rows)||rows.length<1||rows.length>100||!rows.every(row=>Array.isArray(row)&&row.length>=1&&row.length===rows[0]?.length&&row.length<=p.right-p.left+1&&row.every(cell=>typeof cell==="string"&&cell.length<=1000)))return bad();
 const values=boundedJson(raw.values) as string[][];
 if(values.some(row=>row.some(cell=>cell==="")))return bad(); // exact receipt; trailing empty cells not echoed reliably
 return {...base,values};
}
const baseFields={spreadsheet_id:{type:"string",minLength:10,maxLength:120},range:{type:"string",minLength:7,maxLength:80}};
export const readSchema={type:"object" as const,properties:baseFields,required:["spreadsheet_id","range"],additionalProperties:false};
export const appendSchema={type:"object" as const,properties:{...baseFields,values:{type:"array",minItems:1,maxItems:100,items:{type:"array",minItems:1,maxItems:30,items:{type:"string",minLength:1,maxLength:1000}}}},required:["spreadsheet_id","range","values"],additionalProperties:false};
export async function executeSheetAppend(a:SheetAppend,send:()=>Promise<unknown>){
 const p=rangeParts(a.range); const result=await send();
 if(!plain(result)||result.spreadsheetId!==a.spreadsheet_id||!plain(result.updates))return bad();
 const u=result.updates,rows=a.values.length,cols=a.values[0]!.length;
 const updated=typeof u.updatedRange==="string"?u.updatedRange.replace(/^'([^']+)'!/,"$1!"):"";
 const r=rangeParts(updated),data=u.updatedData;
 if(r.sheet!==p.sheet||r.left!==p.left||r.right!==p.left+cols-1||r.start<p.start||r.end-r.start+1!==rows||u.updatedRows!==rows||u.updatedColumns!==cols||u.updatedCells!==rows*cols||!plain(data)||JSON.stringify(data.values)!==JSON.stringify(a.values))return bad();
 return {spreadsheetId:a.spreadsheet_id,updatedRange:u.updatedRange,updatedRows:rows,updatedCells:rows*cols,verified:true};
}
