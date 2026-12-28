import {countExportSecretMatches} from "./shared.js";
import type {Hono} from "hono";
import {RateWindow,readBodyWithinLimit,jsonTooDeep} from "./hardening.js";
import type {UserRecord} from "./store.js";
import {createDocx,createXlsx,parseOfficeReport,OFFICE_REPORT_BODY_MAX} from "./rich-report-office.js";
import { refusalText } from "./apierrors.js";
const limit=new RateWindow(10,60_000);
const formats={
 docx:{mime:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",create:createDocx},
 xlsx:{mime:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",create:createXlsx},
} as const;
export function registerRichReportRoutes(api:Hono<any>){
 api.post("/rich-response/export/:format",async c=>{
  c.header("Cache-Control","private, no-store");
  const user=c.get("user") as UserRecord|undefined;
  if(!user?.id)return c.json({ error: refusalText(c, "Authentication required.")},401);
  const format=c.req.param("format");
  if(format!=="docx"&&format!=="xlsx")return c.json({ error: refusalText(c, "Unsupported report format.")},400);
  if(limit.over(user.id))return c.json({ error: refusalText(c, "Too many exports.")},429);
  if(Number(c.req.header("content-length")??0)>OFFICE_REPORT_BODY_MAX)return c.json({ error: refusalText(c, "Report is too large.")},413);
  const text=await readBodyWithinLimit(c.req.raw,OFFICE_REPORT_BODY_MAX);
  if(text===null)return c.json({ error: refusalText(c, "Report is too large or unreadable.")},413);
  if(jsonTooDeep(text,12))return c.json({ error: refusalText(c, "Report nesting limit.")},400);
  try{
   const report=parseOfficeReport(JSON.parse(text));
   if(countExportSecretMatches(report))return c.json({ error: refusalText(c, "Potential secret detected. Remove sensitive values before exporting.")},400);
   const output=formats[format].create(report);
   return new Response(new Uint8Array(output),{headers:{"cache-control":"private, no-store","content-type":formats[format].mime,"content-disposition":`attachment; filename="sklubot-report.${format}"`,"x-content-type-options":"nosniff","content-security-policy":"sandbox; default-src 'none'"}});
  }catch{return c.json({ error: refusalText(c, "Invalid or unsupported report data.")},400);}
 });
}
