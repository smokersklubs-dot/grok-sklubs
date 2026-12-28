import type { Context, Hono } from "hono";
import { createDesign, designThumb, duplicateDesign, getBrand, getDesign, GraphicDocError, listDesigns, listVersions, readVersion, removeDesign, restoreVersion, saveBrand, saveDesign, setDesignBots } from "./graphicdocs.js";
import { fail,HttpError } from "./routeinput.js";
import {bots,type UserRecord} from "./store.js";
import {getPage,pageCount,serializeDoc,MAX_PIXELS} from "./clientshared/graphicdoc.js";
import {sha256Of,storeDesignMedia,type GraphicSnapshotReceipt} from "./design-media-snapshot.js";
import sharp from "sharp";
const MAX_GRAPHIC_SNAPSHOT=8*1024*1024;
const MAX_SNAPSHOT_REQUEST=Math.ceil(MAX_GRAPHIC_SNAPSHOT*4/3)+4096;
async function snapshotBody(c:Context<E>):Promise<Record<string,unknown>>{
 const length=Number(c.req.header("content-length"));if(Number.isFinite(length)&&length>MAX_SNAPSHOT_REQUEST)return fail(413,"PNG snapshot is too large");
 const stream=c.req.raw.body;if(!stream)return fail(400,"Invalid snapshot");
 const reader=stream.getReader();const chunks:Buffer[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_SNAPSHOT_REQUEST){await reader.cancel();return fail(413,"PNG snapshot is too large");}chunks.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 try{const parsed=JSON.parse(Buffer.concat(chunks,total).toString("utf8"));if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return fail(400,"Invalid snapshot");return parsed;}catch(e){if(e instanceof HttpError)throw e;return fail(400,"Invalid snapshot");}
}

type E = { Variables: { user: UserRecord } };

/** « Design Studio SKLUBS » (graphicdocs.ts): the account's own designs. Only the owner's session reaches them. */
export function registerGraphicDocRoutes(api: Hono<E>) {
  const uid = (c: Context<E>) => c.get("user").id;
  const body = async (c: Context<E>) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const guard = <T>(run: () => T, c: Context<E>) => {
    try { return c.json(run() as object); } catch (err) {
      if (err instanceof GraphicDocError) return fail(err.status, err.message);
      throw err;
    }
  };
  api.get("/designs", (c) => c.json({ designs: listDesigns(uid(c), c.req.query("kind") === "template" ? "template" : "design") }));
  // Brand kit (before /designs/:id so "brand" is never read as a design id).
  api.get("/designs/brand", (c) => c.json({ brand: getBrand(uid(c)) }));
  api.put("/designs/brand", async (c) => { const b = await body(c); return guard(() => ({ brand: saveBrand(uid(c), b) }), c); });
  api.post("/designs", async (c) => { const b = await body(c); return guard(() => ({ design: createDesign(uid(c), b) }), c); });
  api.get("/designs/:id", (c) => guard(() => ({ design: getDesign(uid(c), c.req.param("id")) }), c));
  api.put("/designs/:id", async (c) => { const b = await body(c); return guard(() => ({ design: saveDesign(uid(c), c.req.param("id"), b) }), c); });
  // The actual Konva PNG is rendered in the browser. Confirm document hash and saved version, validate complete PNG
  // and dimensions, persist exact bytes and a private receipt. No model conversion and no public URL / publish.
  api.post("/designs/:id/media-snapshot",async c=>{
    const owner=uid(c),id=c.req.param("id");
    try{
      const d=getDesign(owner,id),b=await snapshotBody(c);
      if(b.expected!==d.version||b.inputSha256!==sha256Of(serializeDoc(d.doc)))return fail(409,"Design changed. Reopen the saved version.");
      const page=b.page,bot=typeof b.botId==='string'?bots.owned(owner,b.botId):null,destination=b.destination;
      if(!bot||bot.hidden||bot.kind!=="agent")return fail(404,"Design bot not found");
      if(typeof page!=="number"||!Number.isInteger(page)||page<0||page>=pageCount(d.doc)||(destination!=="social"&&destination!=="video"))return fail(400,"Invalid snapshot selection");
      if(typeof b.png!=="string"||b.png.length>Math.ceil(MAX_GRAPHIC_SNAPSHOT*4/3)+32||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(b.png))return fail(413,"PNG snapshot is invalid or too large");
      const encoded=b.png.slice(22),bytes=Buffer.from(encoded,"base64"),hash=sha256Of(bytes);
      if(!bytes.length||bytes.length>MAX_GRAPHIC_SNAPSHOT||bytes.toString("base64")!==encoded||hash!==b.outputSha256)return fail(400,"PNG checksum is invalid");
      const p=getPage(d.doc,page);
      try{const img=sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:"error"});const meta=await img.metadata();if(meta.format!=="png"||meta.width!==p.width||meta.height!==p.height||((meta.pages??1)!==1))return fail(400,"PNG dimensions are invalid");await img.stats();}catch(e){if(e instanceof HttpError)throw e;return fail(400,"PNG snapshot cannot be decoded");}
      const latest=getDesign(owner,id);if(latest.version!==d.version||sha256Of(serializeDoc(latest.doc))!==b.inputSha256)return fail(409,"Design changed. Reopen the saved version.");
      const receipt:GraphicSnapshotReceipt={designId:id,version:d.version,page,inputSha256:b.inputSha256 as string,outputSha256:hash,width:p.width,height:p.height,renderSource:"browser-graphic-canvas"};
      return c.json(storeDesignMedia(owner,bot.id,d,page,bytes,destination,receipt));
    }catch(e){if(e instanceof HttpError)throw e;if(e instanceof GraphicDocError)return fail(e.status,e.message);return fail(400,"Design media could not be prepared");}
  });
  api.put("/designs/:id/bots", async (c) => { const b = await body(c); return guard(() => ({ design: setDesignBots(uid(c), c.req.param("id"), b.bots) }), c); });
  api.get("/designs/:id/thumb", (c) => {
    const t = designThumb(uid(c), c.req.param("id"));
    return t ? new Response(new Uint8Array(t.bytes), { headers: { "content-type": t.type, "cache-control": "private, max-age=60", "x-content-type-options": "nosniff" } }) : fail(404, "Design not found");
  });
  /** Copy a design as a new design (title optional), or keep it as a template of the account (kind "template"). */
  api.post("/designs/:id/copy", async (c) => { const b = await body(c); return guard(() => ({ design: duplicateDesign(uid(c), c.req.param("id"), { title: b.title, kind: b.kind === "template" ? "template" : "design" }) }), c); });
  api.get("/designs/:id/versions", (c) => guard(() => ({ versions: listVersions(uid(c), c.req.param("id")) }), c));
  api.get("/designs/:id/versions/:v", (c) => guard(() => ({ doc: readVersion(uid(c), c.req.param("id"), Number(c.req.param("v"))) }), c));
  api.post("/designs/:id/restore", async (c) => { const b = await body(c); return guard(() => ({ design: restoreVersion(uid(c), c.req.param("id"), b) }), c); });
  api.delete("/designs/:id", (c) => (removeDesign(uid(c), c.req.param("id")) ? c.json({ ok: true }) : fail(404, "Design not found")));
}
