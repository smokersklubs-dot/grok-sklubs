/**
 * Social Studio — the running service: the store on the app's database, the publisher on the app's scheduler, the
 * media links networks fetch, the reuse of a bot's Telegram token, and the functions other code calls (the agents'
 * tools, the Workflow Studio node): `createSocialDraft`, `socialStatus`.
 */
import { createHash } from "node:crypto";
import { closeSync, readSync } from "node:fs";
import { isLocalSocialMime, SOCIAL_LOCAL_MEDIA_MAX, socialRemoteEnabled, socialRemoteNetworkAllowed } from "./social-local-policy.js";
import { config } from "./config.js";
import { openValue } from "./datakey.js";
import { db } from "./db.js";
import { listFiles, mimeOf, openLibraryFile, readLibraryFile } from "./computer.js";
import { setTelegramTokenSource } from "./social-net-chat.js";
import { setLocalMediaLoader } from "./social-http.js";
import { createPublisher, startSocialPublisher } from "./social-publisher.js";
import { createSocialStore, SocialError, type PostInput } from "./social-store.js";
import { createSocialFeeds } from "./social-feeds.js";
import { guardedFetch } from "./net.js";
import { bots } from "./store.js";
import { operatorHeld } from "./hosted.js";

export const social = createSocialStore(db);
export const publisher = createPublisher(social);

const MEDIA_PATH = "/social-media/";
social.setPublicUrl((m) => (m.source === "url" ? m.ref : `${config.publicUrl}${MEDIA_PATH}${m.token}/${encodeURIComponent(m.name)}`));

/** A library file behind a media token: the owner's own bot only, read from disk (never through the network). */
export function mediaFile(token: string): { bytes: Buffer; type: string; name: string } | null {
  const m = social.media.byToken(token);
  if (!m || m.source !== "library") return null;
  const [botId, ...rest] = m.ref.split(":");
  const bot = bots.byId(botId);
  if (!bot || bot.userId !== m.owner_id || operatorHeld(m.owner_id)) return null;
  try { return { bytes: readLibraryFile(botId, rest.join(":")), type: m.mime, name: m.name }; } catch { return null; }
}
setLocalMediaLoader((url) => {
  const prefix = `${config.publicUrl}${MEDIA_PATH}`;
  if (!url.startsWith(prefix)) return null;
  const f = mediaFile(url.slice(prefix.length).split("/")[0]);
  return f ? { bytes: f.bytes, type: f.type } : null;
});

// Telegram: the token of one of the owner's own bots, if it is linked to Telegram (telegram.ts keeps it sealed).
setTelegramTokenSource((ownerId, botId) => {
  const b = bots.byId(botId);
  if (!b || b.userId !== ownerId || !b.telegramTokenEnc) return null;
  const o = openValue(b.telegramTokenEnc);
  return o.ok ? o.value : null;
});
export const telegramBots = (ownerId: string) => bots.list(ownerId).filter((b) => b.telegramTokenEnc).map((b) => ({ id: b.id, name: b.name }));

const MEDIA_EXT = /\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v)$/i;
/** Images and videos in the owner's bots' libraries (root and first-level folders), newest first. */
export function libraryMedia(ownerId: string) {
  const out: { botId: string; botName: string; path: string; name: string; size: number; mime: string; kind: "image" | "video"; modifiedAt: number }[] = [];
  for (const b of bots.list(ownerId).filter((x) => x.kind === "agent")) {
    const walk = (rel: string, depth: number) => {
      let entries;
      try { entries = listFiles(b.id, rel); } catch { return; }
      for (const e of entries) {
        const path = rel ? `${rel}/${e.name}` : e.name;
        if (e.dir) { if (depth < 1) walk(path, depth + 1); continue; }
        if (!MEDIA_EXT.test(e.name)) continue;
        const mime = mimeOf(e.name) === "application/octet-stream" ? (/mov$/i.test(e.name) ? "video/quicktime" : "video/mp4") : mimeOf(e.name);
        out.push({ botId: b.id, botName: b.name, path, name: e.name, size: e.size, mime, kind: mime.startsWith("video/") ? "video" : "image", modifiedAt: e.modifiedAt });
      }
    };
    walk("", 0);
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt).slice(0, 300);
}
export function addLibraryMedia(ownerId: string, botId: string, path: string, reuse = false) {
  const b = bots.byId(botId);
  if (!b || b.userId !== ownerId || b.hidden || b.kind !== "agent") throw new SocialError(404, "That bot does not exist.");
  // Exact file lookup: the visible library is capped at 300, but a saved export remains addressable.
  const pieces=path.split("/");
  if(pieces.length>2||pieces.some(part=>!part||part.startsWith(".")||part.includes("\\")))throw new SocialError(404,"That file is not in this library.");
  let entry;
  try { entry=listFiles(botId,pieces.length===2?pieces[0]:"").find(e=>!e.dir&&e.name===pieces.at(-1)); } catch {}
  const name=entry?.name;
  const mime=name&&MEDIA_EXT.test(name)?(mimeOf(name)==="application/octet-stream"?(/mov$/i.test(name)?"video/quicktime":"video/mp4"):mimeOf(name)):null;
  const item=entry&&name&&mime?{name,mime,kind:(mime.startsWith("video/")?"video":"image") as "video"|"image",size:entry.size}:null;
  if (!item) throw new SocialError(404, "That file is not an image or a video of this library.");
  if(!isLocalSocialMime(item.mime)||item.size<1||item.size>SOCIAL_LOCAL_MEDIA_MAX)throw new SocialError(400,"Unsupported or oversized local media.");
  if(reuse){
    try{
      const {fd,size}=openLibraryFile(botId,path);
      try {
        if(size!==item.size)throw Error("changed");
        // The studio handoff admits only actual PNG and MP4 artifacts, not arbitrary renamed content.
        const header=Buffer.alloc(12),n=readSync(fd,header,0,header.length,0);
        if(n<12||!(item.mime==="image/png"&&header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||item.mime==="video/mp4"&&header.toString("ascii",4,8)==="ftyp"))throw Error("invalid");
      }finally{closeSync(fd);}
    }catch{throw new SocialError(400,"The exported PNG or MP4 is missing or invalid.","bad_media");}
  }
  const ref=`${botId}:${path}`;
  const prior=reuse?social.media.findLibrary(ownerId,ref,item.size):undefined;
  if(prior)return prior;
  return social.media.add(ownerId, { source: "library", ref, name: item.name, mime: item.mime, kind: item.kind, bytes: item.size });
}
export function addUrlMedia(ownerId: string, url: string, alt?: string) {
  if (!/^https:\/\/\S+$/.test(url) || url.length > 2000) throw new SocialError(400, "A media address must start with https://.", "bad_url");
  const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "media");
  const mime = mimeOf(name);
  const kind = mime.startsWith("video/") ? "video" : mime.startsWith("image/") ? "image" : null;
  if (!kind) throw new SocialError(400, "Only images and videos (by their file extension).", "bad_media");
  void alt;
  return social.media.add(ownerId, { source: "url", ref: url, name, mime, kind });
}

/**
 * For other code (agents' tools, the Workflow Studio « Brouillon social » node): a DRAFT only. It never asks for
 * approval on its own unless `requestApproval` is set, and it can never approve or publish: that is the owner's alone.
 */
/** Provider approval requests are local records, but must never promise unavailable deliveries. */
export function requireSocialApprovalNetworks(ownerId: string, postId: string, phase: "request" | "approve", accountIds?: string[]) {
  const post = social.posts.view(ownerId, postId);
  if (!post) throw new SocialError(404, "Post not found.");
  const candidates = post.deliveries.filter(d => (phase === "request" ? d.status === "draft" || d.status === "failed" : d.status === "awaiting_approval") &&
    (!accountIds || accountIds.includes(d.accountId)));
  if (!socialRemoteEnabled() || candidates.some(d => !d.network || !socialRemoteNetworkAllowed(d.network))) {
    throw new SocialError(403, "A selected social network is not enabled.", "network_disabled");
  }
  return candidates;
}
export function createSocialDraft(ownerId: string, input: PostInput & { requestApproval?: boolean }, createdBy: string) {
  const post = social.posts.create(ownerId, input, createdBy);
  if (!input.requestApproval || !post.scheduledAt || !post.deliveries.length || !socialRemoteEnabled()) return post;
  requireSocialApprovalNetworks(ownerId, post.id, "request");
  return social.posts.requestApproval(ownerId, post.id, createdBy);
}
/** A short status for agents and workflows: counts and what waits for the owner. */
export function socialStatus(ownerId: string) {
  const weekStart = Date.now() - 7 * 86_400_000;
  return { ...social.stats(ownerId, weekStart), accounts: social.accounts.list(ownerId).map((a) => ({ id: a.id, network: a.network, handle: a.handle, status: a.status === "connected" && !socialRemoteNetworkAllowed(a.network) ? "disabled" : a.status })) };
}

/** SM01 drafts (social-draft-store.ts) become posts once, on the owner's request. */
export function importSm01Drafts(ownerId: string): number {
  let rows: { id: string; json: string }[] = [];
  try { rows = db.prepare("SELECT id, json FROM social_drafts WHERE owner_id = ?").all(ownerId) as { id: string; json: string }[]; } catch { return 0; }
  const done = new Set((db.prepare("SELECT target FROM social_audit WHERE owner_id = ? AND action = 'import.sm01'").all(ownerId) as { target: string }[]).map((r) => r.target));
  let n = 0;
  for (const r of rows) {
    if (done.has(r.id)) continue;
    const d = JSON.parse(r.json) as { title: string; text: string; scheduledAt: string | null };
    social.posts.create(ownerId, { title: d.title, text: d.text, scheduledAt: d.scheduledAt }, "sm01");
    social.audit(ownerId, "user", "import.sm01", r.id, createHash("sha256").update(r.json).digest("hex").slice(0, 12));
    n++;
  }
  return n;
}

/** SO15: RSS / Atom feeds read through the guarded fetch (public addresses only, no redirect to a private one), 1 MB at most. */
async function readFeed(url: string): Promise<{ status: number; text: string }> {
  const r = await guardedFetch(url, { headers: { accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8" }, signal: AbortSignal.timeout(15_000) });
  const reader = r.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 1_000_000) { await reader.cancel(); return { status: r.status, text: "x".repeat(1_000_001) }; }
    chunks.push(value);
  }
  return { status: r.status, text: Buffer.concat(chunks).toString("utf8") };
}
export const socialFeeds = createSocialFeeds(db, {
  fetch: readFeed,
  draft: (ownerId, input) => createSocialDraft(ownerId, input, "rss"),
  accountIds: (ownerId) => social.accounts.list(ownerId).map((a) => a.id),
});
let feedTimer: ReturnType<typeof setInterval> | null = null;
/** Feeds only make drafts, so they run in local mode too; checked every 5 minutes, each feed every 30. */
function startSocialFeeds() {
  if (feedTimer) return;
  feedTimer = setInterval(() => { void socialFeeds.tick(); }, 5 * 60_000);
  feedTimer.unref?.();
}

export function startSocial() { startSocialFeeds(); if (socialRemoteEnabled()) startSocialPublisher(publisher); }

/** Owner-scoped local preview. Bound reads to the actual verified file size and never expose the public token. */
export function privateSocialMedia(ownerId:string,id:string):{bytes:Buffer;type:string}|null {
 const m=social.media.one(ownerId,id);
 if(!m||m.source!=="library"||!isLocalSocialMime(m.mime))return null;
 const [botId,...rest]=m.ref.split(":");const bot=bots.byId(botId);
 if(!bot||bot.userId!==ownerId)return null;
 try{
  const {fd,size}=openLibraryFile(botId,rest.join(":"));
  try{
   if(size<1||size>SOCIAL_LOCAL_MEDIA_MAX)return null;
   const bytes=Buffer.alloc(size);let offset=0;
   while(offset<size){const n=readSync(fd,bytes,offset,size-offset,offset);if(n===0)return null;offset+=n;}
   return {bytes,type:m.mime};
  }finally{closeSync(fd);}
 }catch{return null;}
}
