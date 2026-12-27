import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import { getPage, pageCount, MAX_JSON, type GraphicDoc } from "./clientshared/graphicdoc.js";
import { localPortraitRunner, PORTRAIT_MODEL, PortraitError, type PortraitRunner } from "./portrait-matting.js";

import { localObjectRunner, OBJECT_MODEL, parseObjectPrompt, type ObjectRunner, type ObjectPrompt } from "./object-cutout.js";

type Owner = { id: string };
type E = { Variables: { user: Owner } };
type ReadDesign = (owner: string, id: string) => { version: number; doc: GraphicDoc };
const LIMIT = 4_096;
const srcHash = (src: string) => createHash("sha256").update(src, "utf8").digest("hex");

async function smallBody(c: Context<E>): Promise<Record<string, unknown>> {
  if (!c.req.header("content-type")?.toLowerCase().startsWith("application/json") ||
      Number(c.req.header("content-length") ?? 0) > LIMIT || !c.req.raw.body) throw new PortraitError(400, "portrait.invalid");
  const reader = c.req.raw.body.getReader();
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > LIMIT) { await reader.cancel(); throw new PortraitError(413, "portrait.too_large"); }
      chunks.push(chunk.value);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch (err) {
    if (err instanceof PortraitError) throw err;
    throw new PortraitError(400, "portrait.invalid");
  } finally { reader.releaseLock(); }
}

/** Mounted only on the already authenticated graphic-doc API. Gets the user's saved layer, never a URL or arbitrary upload. */
type CutoutRunner = {configured():Promise<boolean>;cutout(account:string,input:Buffer,maxBytes:number,
  signal:AbortSignal,prompt?:ObjectPrompt):Promise<Buffer>};
function registerCutoutRoutes<T extends E>(api:Hono<T>,read:ReadDesign,runner:CutoutRunner,
  mode:"portrait"|"object", model:string) {
  api.get("/designs/"+mode+"-cutout/status", async (c) => {
    c.header("Cache-Control", "private, no-store");
    if (!c.get("user")?.id) return c.json({ error: mode+".unauthorized" }, 401);
    return c.json({ configured: await runner.configured(), mode });
  });
  api.post("/designs/:id/"+mode+"-cutout", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const account = c.get("user")?.id;
    if (!account) return c.json({ error: mode+".unauthorized" }, 401);
    try {
      // Context generic is constrained by E; no request context is copied or trusted.
      const b = await smallBody(c as unknown as Context<E>);
      const { baseVersion, page, layerId, sourceHash } = b;
      if (!Number.isSafeInteger(baseVersion) || (baseVersion as number) < 1 ||
          !Number.isSafeInteger(page) || (page as number) < 0 ||
          typeof layerId !== "string" || !/^[\w-]{1,64}$/.test(layerId) ||
          typeof sourceHash !== "string" || !/^[a-f0-9]{64}$/.test(sourceHash))
        throw new PortraitError(400, "portrait.invalid");
      const prompt=mode==="object"?parseObjectPrompt(b.prompt):undefined;
      const id = c.req.param("id"), p = page as number;
      if(!id)throw new PortraitError(404,"portrait.not_found");
      const snapshot = () => {
        let saved: ReturnType<ReadDesign>;
        try { saved = read(account, id); }
        catch (err) {
          if ((err as {status?: unknown})?.status === 404) throw new PortraitError(404, "portrait.not_found");
          throw err;
        }
        if (saved.version !== baseVersion) throw new PortraitError(409, "portrait.stale");
        if (p >= pageCount(saved.doc)) throw new PortraitError(404, "portrait.not_found");
        const layer = getPage(saved.doc, p).layers.find(l => l.id === layerId);
        if (!layer) throw new PortraitError(404, "portrait.not_found");
        if (layer.locked || layer.type !== "image" || !layer.src || srcHash(layer.src) !== sourceHash)
          throw new PortraitError(409, "portrait.stale");
        return { saved, src: layer.src };
      };
      const { saved, src } = snapshot();
      const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
      if (!match || src.length >= 6_000_000) throw new PortraitError(400, "portrait.invalid");
      const input = Buffer.from(match[1], "base64");
      if (input.toString("base64") !== match[1]) throw new PortraitError(400, "portrait.invalid");
      // Reserve space for provenance, revision and serialisation overhead, not just individual image URI.
      const remainingChars = Math.min(5_999_999, MAX_JSON - JSON.stringify(saved.doc).length + src.length - 1_024);
      const maxBytes = Math.min(4_490_000, Math.floor((remainingChars - 22) / 4) * 3);
      if (maxBytes < 1) throw new PortraitError(413, "portrait.too_large");
      const png = await runner.cutout(account, input, maxBytes, c.req.raw.signal,prompt);
      snapshot(); // Reject changed/deleted/locked layer or another save during inference.
      const result = "data:image/png;base64," + png.toString("base64");
      if (result.length >= 6_000_000 || result.length > remainingChars) throw new PortraitError(413, "portrait.too_large");
      return c.json({ src: result, baseVersion, page, layerId, sourceHash, model });
    } catch (err) {
      if (err instanceof PortraitError) return c.json({ error: err.code.replace(/^portrait\./, mode+".") }, err.status);
      return c.json({ error: mode+".failed" }, 500);
    }
  });
}


export function registerPortraitMattingRoutes<T extends E>(api:Hono<T>,read:ReadDesign,runner:PortraitRunner=localPortraitRunner){
  registerCutoutRoutes(api,read,runner,"portrait",PORTRAIT_MODEL);
}
export function registerObjectCutoutRoutes<T extends E>(api:Hono<T>,read:ReadDesign,runner:ObjectRunner=localObjectRunner){
  registerCutoutRoutes(api,read,{configured:()=>runner.configured(),
    cutout:(account,input,maxBytes,signal,prompt)=>runner.cutout(account,input,maxBytes,parseObjectPrompt(prompt),signal)},
  "object",OBJECT_MODEL);
}
