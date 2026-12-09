/**
 * SM01: Authenticated Social Studio draft API.
 * No credential handling, remote Postiz requests, social publishing or approval bypass.
 * Imported by routes.ts after auth / origin / session middleware.
 */
import type { Context, Hono } from "hono";
import { db } from "./db.js";
import type { UserRecord } from "./store.js";
import { createSocialDraftStore, SocialDraftError } from "./social-draft-store.js";
type E = { Variables: { user: UserRecord } };
const store = createSocialDraftStore(db);
function error(c: Context<E>, e: unknown) {
  if(e instanceof SocialDraftError) return c.json({ error: e.message }, e.status);
  if(e instanceof SyntaxError) return c.json({ error:"Invalid JSON." },400);
  throw e;
}
async function json(c: Context<E>) {
  const size=Number(c.req.header("content-length")||0);
  if(!Number.isFinite(size) || size>50_000) throw new SocialDraftError(413,"Request too large.");
  const value:unknown=await c.req.json().catch(()=>undefined);
  if(!value || typeof value!=="object" || Array.isArray(value)) throw new SocialDraftError(400,"JSON object required.");
  return value as Record<string,unknown>;
}
export function registerSocialDraftRoutes(api:Hono<E>) {
  api.get("/social/status", c => c.json({
    publishingEnabled:false, provider:"postiz", connected:false,
    message:"Postiz connection and publishing permissions have not yet been configured for this account.",
  }));
  api.get("/social/drafts", c => c.json({ drafts:store.list(c.get("user").id) }));
  api.post("/social/drafts", async c => {
    try {
      const ownerId=c.get("user").id, raw=await json(c);
      return c.json({item:store.create(ownerId,{...raw,ownerId})},201);
    } catch(e) { return error(c,e); }
  });
  api.get("/social/drafts/:id", c => {
    const item=store.get(c.get("user").id,c.req.param("id"));
    return item?c.json({item}):c.json({error:"Social draft not found."},404);
  });
  api.put("/social/drafts/:id", async c => {
    try {
      const ownerId=c.get("user").id;
      // Someone else's draft (or none) is not found, whatever the body says: 404 before any check of the body.
      if(!store.get(ownerId,c.req.param("id"))) return c.json({error:"Social draft not found."},404);
      const raw=await json(c);
      if(!raw.draft || typeof raw.draft!=="object" || Array.isArray(raw.draft))
        throw new SocialDraftError(400,"Draft object required.");
      if(typeof raw.expectedRevision!=="number") throw new SocialDraftError(400,"Expected revision required.");
      return c.json({item:store.update(ownerId,c.req.param("id"),raw.expectedRevision,{...(raw.draft as Record<string,unknown>),ownerId})});
    } catch(e) { return error(c,e); }
  });
  api.get("/social/drafts/:id/history",c=>{
    const ownerId=c.get("user").id,id=c.req.param("id");
    if(!store.get(ownerId,id)) return c.json({error:"Social draft not found."},404);
    return c.json({history:store.revisions(ownerId,id)});
  });
  api.delete("/social/drafts/:id",c=>{
    try {
      if(!store.get(c.get("user").id,c.req.param("id"))) return c.json({error:"Social draft not found."},404);
      const revision=Number(c.req.query("revision"));
      if(!Number.isSafeInteger(revision)||revision<1) throw new SocialDraftError(400,"Expected revision required.");
      store.remove(c.get("user").id,c.req.param("id"),revision);
      return c.json({removed:true});
    } catch(e) { return error(c,e); }
  });
}
