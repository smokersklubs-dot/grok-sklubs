import type {Context,Hono} from "hono";
import {activepiecesIndex,activepiecesLicenseUrl,activepiecesSourceCatalog,ACTIVEPIECES_SOURCE_COMMIT,ACTIVEPIECES_ROOT_LICENSE_SHA256} from "./activepieces-manifest.js";
/** Static, read-only catalogue. Never expands into a live connector registry. */
const index=activepiecesIndex();
const normalize=(s:string)=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
export function registerActivepiecesCatalog(api:Hono<any>,refuse:(c:Context,msg:string)=>string=(_c,msg)=>msg){
 api.get("/connectors/activepieces/catalog",c=>{
  c.header("Cache-Control","private, no-store");if(!c.get("user")?.id)return c.json({error:refuse(c,"Please sign in.")},401);
  const p=new URL(c.req.url).searchParams,q=p.get("q")??"",limit=p.get("limit"),offset=p.get("offset");
  if([...p.keys()].some(k=>!["q","limit","offset"].includes(k)||p.getAll(k).length!==1)||! /^[\p{L}\p{M}\p{N}_. -]{0,80}$/u.test(q)||limit!==null&&!/^(?:[1-9]|[12]\d|30)$/.test(limit)||offset!==null&&!/^(?:0|[1-9]\d{0,3})$/.test(offset))return c.json({error:refuse(c,"Invalid query"),code:"invalid_query"},400);
  const term=normalize(q),n=limit===null?20:Number(limit),start=offset===null?0:Number(offset),filtered=index.filter(x=>normalize(`${x.slug} ${x.name}`).includes(term));
  return c.json({source:"activepieces_community_manifest",sourceCommit:ACTIVEPIECES_SOURCE_COMMIT,licenseUrl:activepiecesLicenseUrl,licenseSha256:ACTIVEPIECES_ROOT_LICENSE_SHA256,sourceCatalogUrl:activepiecesSourceCatalog,results:filtered.slice(start,start+n),total:filtered.length,nextOffset:start+n<filtered.length?start+n:null});
 });
}
