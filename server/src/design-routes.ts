import { brandSection, requestedSection } from "./brand-scope.js";
/**
 * Design Studio routes (DS02–DS05), all under the signed-in owner (`/api/design/...`). Every read and write is scoped
 * to the account (design-store.ts); a bot is only ever one of the owner's own (bots.owned).
 *
 *  - systems: the library (brand kit, house look, Open Design systems with attribution) and the licence texts;
 *  - docs: create, read, save a version (optimistic: `expected` version), restore a version, link to a bot so each
 *    version is also a render of a « Création » (agent/creations.ts), delete;
 *  - export: PNG, SVG, PDF, HTML, PPTX, each verified (design-export.ts); the check is returned in `x-design-check`;
 *  - proposals: what agents (and the free local assistant) propose, with the diff and a preview; the owner accepts
 *    (a new version, author "agent") or rejects — never applied before;
 *  - image: the OPTIONAL paid picture. Status first (service, estimated cost, Higgsfield connected or not); the
 *    generation itself needs `confirm: true` and `acceptUsd` at least the estimate, for that one call, and goes through
 *    the same budget reservation as the bots' image_generate (thirdparty.ts). The free path (upload, shapes, templates)
 *    never needs it.
 */
import type { Context, Hono } from "hono";
import { recordRender, slugOf } from "./agent/creations.js";
import { higgsfieldFor } from "./agent/tools.js";
import { DesignDocError } from "./design-doc.js";
import { exportDesign, ExportCheckError, isExportFormat, renderPng } from "./design-export.js";
import { applyOps, assist, ASSIST_KINDS, checkOps, diffOps, type AssistKind } from "./design-ops.js";
import { designs, proposals, type DesignView, type ProposalView } from "./design-store.js";
import { privateSystems } from "./design-private-systems.js";
import { IMPORT_LIMITS } from "./design-private-import-contract.js";
import { designSystem, designSystems, openDesignLicense, openDesignNotice } from "./design-systems.js";
import { storeBytes, storeExactBytes, readLibraryFile } from "./computer.js";
import { createHash } from "node:crypto";
import { addLibraryMedia, social } from "./social-service.js";
import { SOCIAL_LOCAL_MEDIA_MAX } from "./social-local-policy.js";
import { imageCapRefusal, countImage } from "./imagecap.js";
import { generateImage } from "./images.js";
import { imageCost } from "./mediacost.js";
import { imageServiceFor } from "./mediakeys.js";
import { bots, type UserRecord } from "./store.js";
import { idemKeyOf, release, reserve, settle, unknownSpend } from "./thirdparty.js";

type E = { Variables: { user: UserRecord } };
const err = (c: Context<E>, status: 400 | 404 | 409 | 402 | 500 | 403, code: string) => c.json({ error: code }, status);
const body = async (c: Context<E>) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

/** A saved version also becomes a render of the linked bot's « Création » (PNG in its library, designs/…). */
async function toCreation(userId: string, d: DesignView, note: string): Promise<{ creationId: string } | { error: string } | null> {
  if (!d.botId) return null;
  const bot = bots.owned(userId, d.botId);
  if (!bot) return { error: "design.err.bot" };
  try {
    const png = await renderPng(d.doc, 0, 1);
    const att = storeBytes(bot.id, "designs", `${slugOf(d.title) || "design"}-v${d.version}.png`, png);
    const r = recordRender(bot, { title: d.title, stage: "build", path: att.path, note: note || `Design Studio v${d.version}` });
    if ("error" in r) return { error: "design.err.creation" };
    designs.markCreation(d.id, d.version, r.creation.id);
    return { creationId: r.creation.id };
  } catch { return { error: "design.err.creation" }; }
}

function withPreview(userId: string, p: ProposalView) {
  const d = designs.get(userId, p.docId);
  if (!d) return { ...p, diff: [], preview: null };
  if (p.status === "pending" && p.baseVersion !== d.version) p = { ...p, status: "stale" };
  let preview = null;
  try { preview = p.status === "pending" ? applyOps(d.doc, p.pageId, p.ops) : null; } catch { p = { ...p, status: "stale" }; }
  return { ...p, diff: diffOps(d.doc, p.pageId, p.ops), preview };
}

/** localOnly: strict version checks on design writes (expected revision required).
 * images: the optional paid picture. Off only when asked; every call still needs the user's own confirmation at the
 * price shown, the image cap and a budget reservation (below), so the local mode no longer blocks it by itself. */
export function registerDesignRoutes(api: Hono<E>, {localOnly = false, images = true}: {localOnly?:boolean; images?:boolean} = {}) {
  api.use("/design/*",async(c,next)=>{
    c.header("Cache-Control","private, no-store");
    if(!images && c.req.method==="POST" && c.req.path.replace(/^\/api(?=\/)/,"")==="/design/image")return err(c,403,"design.err.image_unconfigured");
    await next();
  });
  const user = (c: Context<E>) => c.get("user");
  const guard = async <T>(c: Context<E>, fn: () => Promise<T> | T) => {
    try { return await fn(); } catch (e) {
      if (e instanceof DesignDocError) return err(c, 400, e.message);
      if (e instanceof Error && e.message.startsWith("design.err.")) return err(c, 400, e.message);
      throw e;
    }
  };

  api.get("/design/systems", (c) => c.json({ systems: designSystems(user(c).id, requestedSection(c)) }));
  api.get("/design/systems/:sid", (c) => { const s = designSystem(user(c).id, c.req.param("sid"), requestedSection(c)); return s ? c.json({ system: s }) : err(c, 404, "design.err.system"); });
  const importBody=async(c:Context<E>)=>{
    const stream=c.req.raw.body;if(!stream)throw new DesignDocError("design.err.import");
    const reader=stream.getReader(), chunks:Uint8Array[]=[];let total=0;
    try{for(;;){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>IMPORT_LIMITS.request){await reader.cancel();throw new DesignDocError("design.err.import");}chunks.push(part.value);}}
    finally{reader.releaseLock();}
    try{const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));if(!b||typeof b!=="object"||Array.isArray(b))throw Error();return b as Record<string,unknown>;}
    catch{throw new DesignDocError("design.err.import");}
  };
  api.post("/design/systems/preview-import",(c)=>guard(c,async()=>{
    const b=await importBody(c);requestedSection(c,b);
    const {name,tokens,provenance,ignored,fingerprint}=privateSystems.preview(b);
    return c.json({preview:{name,tokens,provenance,ignored,fingerprint}});
  }));
  api.post("/design/systems/import",(c)=>guard(c,async()=>{
    const b=await importBody(c);
    return c.json({system:privateSystems.add(user(c).id,requestedSection(c,b),b)},201);
  }));
  api.delete("/design/systems/:sid",(c)=>{
    const r=privateSystems.remove(user(c).id,requestedSection(c),c.req.param("sid"));
    return r==="missing"?err(c,404,"design.err.system"):r==="in-use"?err(c,409,"design.err.importInUse"):c.json({removed:true});
  });
  api.get("/design/attribution", (c) => c.json({ license: openDesignLicense(), notice: openDesignNotice() }));

  api.get("/design/docs", (c) => c.json({ docs: designs.list(user(c).id) }));
  api.post("/design/docs", (c) => guard(c, async () => { const b = await body(c); return c.json({ design: designs.create(user(c).id, { title: b.title, studio: b.studio, systemId: b.systemId, doc: b.doc }) }); }));
  api.get("/design/docs/:id", (c) => { const d = designs.get(user(c).id, c.req.param("id")); return d ? c.json({ design: d }) : err(c, 404, "design.err.missing"); });
  api.put("/design/docs/:id", (c) => guard(c, async () => {
    const b = await body(c);
    if(localOnly && !designs.get(user(c).id,c.req.param("id")))return err(c,404,"design.err.missing");
    if(localOnly && (typeof b.expected!=="number"||!Number.isSafeInteger(b.expected)||b.expected<1))return err(c,409,"design.err.conflict");
    const r = designs.save(user(c).id, c.req.param("id"), { doc: b.doc, note: b.note, title: b.title, systemId: b.systemId, expected: b.expected });
    if (r === "missing") return err(c, 404, "design.err.missing");
    if (r === "conflict") return err(c, 409, "design.err.conflict");
    return c.json({ design: r, creation: await toCreation(user(c).id, r, String(b.note ?? "")) });
  }));
  api.delete("/design/docs/:id", (c) => (designs.remove(user(c).id, c.req.param("id")) ? c.json({ removed: true }) : err(c, 404, "design.err.missing")));
  api.put("/design/docs/:id/bot", async (c) => {
    const b = await body(c);
    const botId = b.botId ? String(b.botId) : null;
    if (botId && !bots.owned(user(c).id, botId)) return err(c, 404, "design.err.bot");
    return designs.setBot(user(c).id, c.req.param("id"), botId) ? c.json({ ok: true }) : err(c, 404, "design.err.missing");
  });
  api.get("/design/docs/:id/versions", (c) => (designs.get(user(c).id, c.req.param("id")) ? c.json({ versions: designs.versions(user(c).id, c.req.param("id")) }) : err(c, 404, "design.err.missing")));
  api.get("/design/docs/:id/versions/:n", (c) => { const v = designs.version(user(c).id, c.req.param("id"), Number(c.req.param("n"))); return v ? c.json({ doc: v }) : err(c, 404, "design.err.missing"); });
  api.post("/design/docs/:id/restore/:n", (c) => guard(c, async () => {
    const id = c.req.param("id"), n = Number(c.req.param("n"));
    const v = designs.version(user(c).id, id, n);
    if (!v) return err(c, 404, "design.err.missing");
    const b:Record<string,unknown>=localOnly?await body(c):{};
    if(localOnly && (typeof b.expected!=="number"||!Number.isSafeInteger(b.expected)||b.expected<1))return err(c,409,"design.err.conflict");
    const r = designs.save(user(c).id, id, { doc: v, note: `restore v${n}`, expected:b.expected });
    return r==="conflict"?err(c,409,"design.err.conflict"):r==="missing"?err(c,404,"design.err.missing"):c.json({design:r});
  }));

  api.get("/design/docs/:id/export", async (c) => {
    const d = designs.get(user(c).id, c.req.param("id"));
    if (!d) return err(c, 404, "design.err.missing");
    const format = c.req.query("format");
    if (!isExportFormat(format)) return err(c, 400, "design.err.format");
    try {
      const out = await exportDesign(d.doc, format, d.title, Number(c.req.query("page") ?? 0) || 0, Math.min(4, Math.max(0.25, Number(c.req.query("scale") ?? 1) || 1)));
      const name = (slugOf(d.title) || "design") + "." + out.ext;
      return c.body(new Uint8Array(out.bytes), 200, {
        "content-type": out.mime, "content-length": String(out.bytes.length), "content-disposition": `attachment; filename="${name}"`,
        "x-design-check": out.check, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", "cache-control": "private, no-store",
      });
    } catch (e) {
      if (e instanceof ExportCheckError) return err(c, 500, "design.err.export_check");
      throw e;
    }
  });

  // Prepare the selected *saved* PNG in the owner's existing library. No draft or publication is made here.
  const savedMedia = async (c:Context<E>, destination:"social"|"video") => {
    const owner=user(c).id, id=c.req.param("id"), b=await body(c), d=designs.get(owner,id);
    if(!d)return err(c,404,"design.err.missing");
    if(b.expected!==d.version)return err(c,409,"design.err.conflict");
    const page=b.page, scale=b.scale;
    if(typeof page!=="number"||!Number.isInteger(page)||page<0||page>=d.doc.pages.length||typeof scale!=="number"||![0.5,1,2,3].includes(scale))return err(c,400,"design.err.export");
    const bot=typeof b.botId==="string"?bots.owned(owner,b.botId):null;
    if(!bot||bot.hidden||bot.kind!=="agent")return err(c,404,"design.err.bot");
    try {
      const out=await exportDesign(d.doc,"png",d.title,page,scale);
      if(out.mime!=="image/png"||out.bytes.length<1||out.bytes.length>SOCIAL_LOCAL_MEDIA_MAX)return err(c,400,"design.err.export");
      if(designs.get(owner,id)?.version!==d.version)return err(c,409,"design.err.conflict");
      const latest=bots.owned(owner,bot.id);if(!latest||latest.hidden||latest.kind!=="agent")return err(c,404,"design.err.bot");
      const hash=createHash("sha256").update(out.bytes).digest("hex");
      // A repeated handoff reuses precisely the same snapshot. Never overwrite another library item.
      const folder=destination==="video"?"uploads":"designs";
      const rel=`${folder}/${slugOf(d.title).slice(0,30)||"design"}-v${d.version}-p${page+1}-${hash}.png`;
      try {storeExactBytes(bot.id,rel,out.bytes);} catch(e) {
        if((e as NodeJS.ErrnoException).code!=="EEXIST"||!readLibraryFile(bot.id,rel).equals(out.bytes))throw e;
      }
      if(destination==="video")return c.json({media:{botId:bot.id,path:rel,title:d.title,mime:out.mime,bytes:out.bytes.length,sha256:hash}});
      const m=addLibraryMedia(owner,bot.id,rel,true);
      return c.json({media:{id:m.id,name:m.name,mime:m.mime,kind:m.kind,bytes:m.bytes,source:m.source,url:social.mediaUrl(m)}});
    } catch {return err(c,500,"design.err.export");}
  };
  api.post("/design/docs/:id/social-media",c=>savedMedia(c,"social"));
  api.post("/design/docs/:id/video-media",c=>savedMedia(c,"video"));

  api.get("/design/docs/:id/proposals", (c) => (designs.get(user(c).id, c.req.param("id")) ? c.json({ proposals: proposals.list(user(c).id, c.req.param("id")).map((p) => withPreview(user(c).id, p)) }) : err(c, 404, "design.err.missing")));
  api.post("/design/docs/:id/assist", (c) => guard(c, async () => {
    const b = await body(c);
    const d = designs.get(user(c).id, c.req.param("id"));
    if (!d) return err(c, 404, "design.err.missing");
    const kind = String(b.kind) as AssistKind;
    if (!ASSIST_KINDS.includes(kind)) return err(c, 400, "design.err.assist");
    const pageId = String(b.pageId ?? d.doc.pages[0].id);
    const attached = d.botId && kind === "system" ? bots.owned(user(c).id, d.botId) : null;
    if (kind === "system" && d.botId && !attached) return err(c, 404, "design.err.bot");
    const sys = kind === "system" ? designSystem(user(c).id, String(b.systemId ?? d.systemId ?? "sklubot"), attached ? brandSection(attached) : requestedSection(c, b)) : null;
    if (kind === "system" && !sys) return err(c, 404, "design.err.system");
    const ops = assist(kind, d.doc, pageId, sys?.tokens);
    if (!ops.length) return c.json({ proposal: null });
    const p = proposals.add(user(c).id, d.id, { pageId, ops, summary: `assist:${kind}${sys ? `:${sys.name}` : ""}`, author: "assistant" })!;
    return c.json({ proposal: withPreview(user(c).id, p) });
  }));
  api.post("/design/proposals/:pid/accept", (c) => guard(c, async () => {
    const p = proposals.get(user(c).id, c.req.param("pid"));
    if (!p) return err(c, 404, "design.err.missing");
    const d = designs.get(user(c).id, p.docId)!;
    if (p.status !== "pending" || p.baseVersion !== d.version) return err(c, 409, "design.err.stale");
    const doc = applyOps(d.doc, p.pageId, p.ops);
    const r = designs.save(user(c).id, d.id, { doc, note: p.summary, author: p.author === "assistant" ? "assistant" : `agent:${p.author}`, expected: d.version, acceptedProposalId:p.id });
    if (typeof r === "string") return err(c, 409, "design.err.conflict");
    return c.json({ design: r, creation: await toCreation(user(c).id, r, p.summary) });
  }));
  api.post("/design/proposals/:pid/reject", (c) => proposals.decide(user(c).id, c.req.param("pid"), "rejected") ? c.json({ ok: true }) : err(c, 404, "design.err.missing"));

  // ── Optional paid picture ──
  api.get("/design/image/status", (c) => {
    if(!images)return c.json({configured:false,model:null,ownKey:false,cost:{usd:0,known:false,free:false},higgsfield:false,localOnly});
    const svc = imageServiceFor(user(c).id);
    return c.json({ configured: !!svc, model: svc?.model ?? null, ownKey: !!svc?.ownKey, cost: imageCost(svc?.kind ?? "api"), higgsfield: !!higgsfieldFor(user(c).id) });
  });
  api.post("/design/image", async (c) => {
    const u = user(c);
    const b = await body(c);
    const prompt = String(b.prompt ?? "").trim().slice(0, 1500);
    if (!prompt) return err(c, 400, "design.err.prompt");
    const bot = bots.owned(u.id, String(b.botId ?? ""));
    if (!bot) return err(c, 400, "design.err.bot");
    const svc = imageServiceFor(u.id);
    if (!svc) return err(c, 400, "design.err.image_unconfigured");
    const cost = imageCost(svc.kind ?? "api");
    // Explicit opt-in for THIS call, at the price shown.
    if (b.confirm !== true || !(Number(b.acceptUsd) >= cost.usd)) return c.json({ error: "design.err.confirm", cost }, 402);
    const capped = imageCapRefusal(u.id);
    if (capped) return err(c, 400, "design.err.image_cap");
    const r = reserve({ userId: u.id, botId: bot.id, tool: "image", provider: svc.ownKey ? "own" : "api", maxUsd: cost.usd, ownKey: svc.ownKey, idemKey: idemKeyOf(bot.id, "image", "design", { prompt, nonce: String(b.nonce ?? "") }) });
    if (r.kind !== "reserved") return c.json({ error: r.kind === "refused" ? "design.err.budget" : "design.err.busy", message: r.kind === "refused" ? r.message : undefined }, 402);
    let img: { bytes: Buffer; mime: string };
    try { img = await generateImage(prompt, c.req.raw.signal, svc); }
    catch (e) { if (!unknownSpend(r.id, e, c.req.raw.signal.aborted)) release(r.id); return err(c, 500, "design.err.image_failed"); }
    countImage(u.id);
    settle(r.id, cost.usd, "Design Studio picture", svc.model, !!svc.ownKey);
    return c.json({ src: `data:${img.mime};base64,${img.bytes.toString("base64")}`, cost });
  });
}
