import {writeZip,type ZipFile} from "./zipwrite.js";
export type OfficeSection={title:string;note?:string;text?:string;columns?:string[];rows?:(string|number)[][]};
export type OfficeReport={title:string;sections:OfficeSection[]};
export const OFFICE_REPORT_BODY_MAX=1_000_000;
const bad=():never=>{throw new Error("Invalid office report");};
function object(v:unknown,allowed:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return bad();const o=v as Record<string,unknown>;if(Object.keys(o).some(k=>!allowed.includes(k)))return bad();return o;}
export function parseOfficeReport(raw:unknown):OfficeReport{
 const o=object(raw,["title","sections"]);let chars=0,cells=0;
 function str(v:unknown,max=4000){if(typeof v!=="string"||v.length>max)return bad();chars+=v.length;if(chars>500000)return bad();return v;}
 if(!Array.isArray(o.sections)||!o.sections.length||o.sections.length>100)return bad();
 const sections=Array.from(o.sections,v=>{const s=object(v,["title","note","text","columns","rows"]);const result:OfficeSection={title:str(s.title,200)};
 if(s.note!==undefined)result.note=str(s.note);if(s.text!==undefined)result.text=str(s.text);
 if(s.columns!==undefined||s.rows!==undefined){if(!Array.isArray(s.columns)||!s.columns.length||s.columns.length>30||!Array.isArray(s.rows)||s.rows.length>5000)return bad();
 const columns=Array.from(s.columns,c=>str(c));result.columns=columns;
 result.rows=Array.from(s.rows,r=>{if(!Array.isArray(r)||r.length!==columns.length)return bad();cells+=r.length;if(cells>50000)return bad();return Array.from(r,c=>typeof c==="number"&&Number.isFinite(c)&&Math.abs(c)<=1e15?c:str(c));});}
 return result;});
 return {title:str(o.title,200),sections};
}
const xml=(v:string|number)=>String(v).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,"\uFFFD").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relNs="http://schemas.openxmlformats.org/package/2006/relationships",officeRel="http://schemas.openxmlformats.org/officeDocument/2006/relationships",ctNs="http://schemas.openxmlformats.org/package/2006/content-types";
const contentTypes=(overrides:string)=>decl+`<Types xmlns="${ctNs}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`;
const rootRels=(target:string)=>decl+`<Relationships xmlns="${relNs}"><Relationship Id="rId1" Type="${officeRel}/officeDocument" Target="${target}"/></Relationships>`;
const override=(part:string,type:string)=>`<Override PartName="/${part}" ContentType="${type}"/>`;
const entry=(name:string,data:string):ZipFile=>({name,data,mtime:new Date(1980,0,1)});
function pack(files:ZipFile[]){if(files.reduce((n,f)=>n+Buffer.byteLength(f.data),0)>12_000_000)throw new Error("Office report output limit");return writeZip(files);}
export function createDocx(raw:unknown){
 const r=parseOfficeReport(raw);
 const p=(s:string|number,bold=false)=>`<w:p><w:r>${bold?"<w:rPr><w:b/></w:rPr>":""}<w:t xml:space="preserve">${xml(s)}</w:t></w:r></w:p>`;
 const table=(s:OfficeSection)=>{const rows=[s.columns!,...s.rows!];return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${["top","left","bottom","right","insideH","insideV"].map(k=>`<w:${k} w:val="single" w:sz="4" w:color="CBD5E1"/>`).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${s.columns!.map(()=>'<w:gridCol w:w="1000"/>').join("")}</w:tblGrid>${rows.map((row,i)=>`<w:tr>${i===0?"<w:trPr><w:tblHeader/></w:trPr>":""}${row.map(c=>`<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${p(c,i===0)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;};
 const body=p(r.title,true)+p("Definition snapshot; live widget state is not included.")+r.sections.map(s=>p(s.title,true)+(s.note?p(s.note):"")+(s.text!==undefined?p(s.text):"")+(s.columns&&s.rows?table(s):"")).join("");
 const doc=decl+`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900" w:header="450" w:footer="450" w:gutter="0"/></w:sectPr></w:body></w:document>`;
 return pack([entry("[Content_Types].xml",contentTypes(override("word/document.xml","application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"))),entry("_rels/.rels",rootRels("word/document.xml")),entry("word/document.xml",doc)]);
}
export function createXlsx(raw:unknown){
 const r=parseOfficeReport(raw),tables=r.sections.filter(s=>s.columns&&s.rows);if(!tables.length)throw new Error("No tabular sections");
 const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
 const column=(i:number)=>{let n=i+1,s="";while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
 const sheet=(s:OfficeSection)=>{const rows=[ [s.title], ...(s.note?[[s.note]]:[]), s.columns!,...s.rows! ];return decl+`<worksheet xmlns="${ns}"><sheetData>${rows.map((row,i)=>`<row r="${i+1}">${row.map((v,j)=>{const ref=column(j)+(i+1);return typeof v==="number"?`<c r="${ref}" t="n"><v>${v}</v></c>`:`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;}).join("")}</row>`).join("")}</sheetData></worksheet>`;};
 const book=decl+`<workbook xmlns="${ns}" xmlns:r="${officeRel}"><sheets>${tables.map((_,i)=>`<sheet name="Table ${i+1}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`;
 const rels=decl+`<Relationships xmlns="${relNs}">${tables.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${officeRel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}</Relationships>`;
 const types=contentTypes(override("xl/workbook.xml","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")+tables.map((_,i)=>override("xl/worksheets/sheet"+(i+1)+".xml","application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml")).join(""));
 return pack([entry("[Content_Types].xml",types),entry("_rels/.rels",rootRels("xl/workbook.xml")),entry("xl/workbook.xml",book),entry("xl/_rels/workbook.xml.rels",rels),...tables.map((s,i)=>entry("xl/worksheets/sheet"+(i+1)+".xml",sheet(s)))]);
}
