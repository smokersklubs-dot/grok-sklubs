import {test} from "node:test";
import assert from "node:assert/strict";
import {inflateRawSync} from "node:zlib";
import {Hono} from "hono";
import {createDocx,createXlsx,parseOfficeReport} from "../src/rich-report-office.js";
import {registerRichReportRoutes} from "../src/rich-report-routes.js";
const report={title:"Synthetic <report>",sections:[{title:"Overview",text:"A & B"},{title:"Data",columns:["Label","Amount"],rows:[["=SUM(1,2)",42],["<script>",-3.5],["Unicode é",0]]}]};
function unpack(bytes:Buffer){
 const files=new Map<string,string>();let offset=0;
 while(bytes.readUInt32LE(offset)===0x04034b50){const method=bytes.readUInt16LE(offset+8),length=bytes.readUInt32LE(offset+18),nameLength=bytes.readUInt16LE(offset+26),extra=bytes.readUInt16LE(offset+28),name=bytes.subarray(offset+30,offset+30+nameLength).toString("utf8"),start=offset+30+nameLength+extra,body=bytes.subarray(start,start+length);assert.ok(method===0||method===8);files.set(name,(method===8?inflateRawSync(body):body).toString("utf8"));offset=start+length;}
 assert.equal(bytes.readUInt32LE(offset),0x02014b50);return files;
}
test("Word document has native text and editable table markup",()=>{const f=unpack(createDocx(report));assert.ok(f.has("[Content_Types].xml"));assert.match(f.get("_rels/.rels")!,/word\/document.xml/);const doc=f.get("word/document.xml")!;assert.match(doc,/&lt;report&gt;/);assert.match(doc,/A &amp; B/);assert.match(doc,/<w:tbl>/);assert.doesNotMatch(doc,/<script>/);});
test("Excel cells are typed, formula-looking strings remain literal",()=>{const f=unpack(createXlsx(report));assert.match(f.get("xl/workbook.xml")!,/name="Table 1"/);const sheet=f.get("xl/worksheets/sheet1.xml")!;assert.match(sheet,/t="inlineStr"><is><t xml:space="preserve">=SUM\(1,2\)/);assert.match(sheet,/t="n"><v>42<\/v>/);assert.doesNotMatch(sheet,/<f[ >]|<script>/);});
test("reject malformed rows, invalid values and empty spreadsheet exports",()=>{assert.throws(()=>parseOfficeReport({...report,sections:[{title:"Bad",columns:["A"],rows:[[1,2]]}]}));assert.throws(()=>parseOfficeReport({...report,sections:[{title:"Bad",columns:["A"],rows:[[null]]}]}));assert.throws(()=>createXlsx({title:"Text",sections:[{title:"Only text",text:"Hello"}]}));});
test("route requires identity and returns attachment, not a public URL",async()=>{const anon=new Hono();registerRichReportRoutes(anon);const body=JSON.stringify(report);const options={method:"POST",headers:{"content-type":"application/json"},body};assert.equal((await anon.request("/rich-response/export/docx",options)).status,401);const app=new Hono<any>();app.use("*",async(c,next)=>{c.set("user",{id:"synthetic-test-owner"});await next();});registerRichReportRoutes(app);const res=await app.request("/rich-response/export/xlsx",options);assert.equal(res.status,200);assert.match(res.headers.get("cache-control")??"",/no-store/);assert.match(res.headers.get("content-disposition")??"",/attachment.*\.xlsx/);assert.ok(unpack(Buffer.from(await res.arrayBuffer())).has("xl/workbook.xml"));assert.equal((await app.request("/rich-response/export/pptx",options)).status,400);});
