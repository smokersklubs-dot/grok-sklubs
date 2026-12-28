/**
 * Social Studio — what an agent may do: read the status, write and revise DRAFTS, propose a time, and ask the owner to
 * approve. Nothing here approves, publishes or deletes: those are the owner's own clicks in Social Studio
 * (social-routes.ts). A draft written by an agent is marked « agent:<bot> » in the post and in the audit log.
 */
import type { BuiltinTool, ToolContext } from "./agent/tools.js";
import { NETWORKS } from "./social-registry.js";
import { addLibraryMedia, createSocialDraft, requireSocialApprovalNetworks, social, socialStatus } from "./social-service.js";
import { SocialError, type PostInput } from "./social-store.js";
import { offerSocialHandoff } from "./social-handoff.js";
import { socialIdentities,SOCIAL_ACCOUNT_STATUS,SOCIAL_STATUS_TOOL_SCHEMA } from "./social-account-capability.js";
import { socialRemoteNetworkAllowed } from "./social-local-policy.js";
import { structuredResult } from "./connector-structured-result.js";

const by = (c: ToolContext) => `agent:${c.bot.id}`;
const owner = (c: ToolContext) => c.bot.userId;
const err = (e: unknown) => ({ isError: true, content: e instanceof SocialError ? `${e.message}${e.issues ? " " + JSON.stringify(e.issues) : ""}` : String((e as Error)?.message ?? e) });
const brief = (p: ReturnType<typeof social.posts.view>) => p && ({
  id: p.id, revision: p.revision, title: p.title, status: p.status, scheduledAt: p.scheduledAt,
  media: p.media.map(m=>({id:m.id,name:m.name,alt:m.alt})),
  deliveries: p.deliveries.map((d) => ({ accountId: d.accountId, network: d.network, handle: d.handle, status: d.status, url: d.externalUrl, problems: d.issues.filter((i) => i.blocking).map((i) => i.code) })),
});
const input = (a: Record<string, any>,c:ToolContext): PostInput => {
  // A render tool returns its bot's private library path. Resolve that exact file here rather than invent a URL or ID.
  // This convenience is confined to the current bot's own PNG/MP4 files and never searches other bot libraries.
  let media=a.media;
  if(a.libraryMedia!==undefined){
    if(!Array.isArray(a.libraryMedia)||a.libraryMedia.length>10||a.libraryMedia.some((m:unknown)=>!m||typeof m!=="object"||typeof (m as {path?:unknown}).path!=="string"))throw new SocialError(400,"Invalid library media.");
    if(media!==undefined&&!Array.isArray(media))throw new SocialError(400,"Invalid Social media.");
    media=[...(media??[]),...a.libraryMedia.map((m:{path:string;alt?:string})=>({id:addLibraryMedia(owner(c),c.bot.id,m.path,true).id,alt:m.alt??""}))];
  }
  return {
  title: a.title, text: a.text, link: a.link, firstComment: a.firstComment, scheduledAt: a.scheduledAt, campaignId: a.campaignId,
  media,
  accounts: Array.isArray(a.accounts) ? a.accounts.map(String) : undefined,
  variants: a.variants && typeof a.variants === "object" ? a.variants : undefined,
};};
const postProps = {
  title: { type: "string", description: "Title (YouTube, Reddit, blogs; optional elsewhere)." },
  text: { type: "string", description: "Post text." },
  link: { type: "string", description: "https:// link (optional)." },
  firstComment: { type: "string", description: "First comment, where the network allows it." },
  scheduledAt: { type: "string", description: "Proposed time, ISO 8601 with time zone, e.g. 2026-12-14T18:30:00+01:00." },
  accounts: { type: "array", items: { type: "string" }, description: "Account ids from social_status." },
  libraryMedia:{type:"array",items:{type:"object",properties:{path:{type:"string"},alt:{type:"string"}},required:["path"],additionalProperties:false},description:"Explicit PNG/MP4 library paths from your own completed studio exports (such as exports/film.mp4). Resolve to existing Social media. Omit to preserve on revision."},
  media: { type:"array", items:{type:"object",properties:{id:{type:"string"},alt:{type:"string"}},required:["id"],additionalProperties:false}, description:"Existing owner Social media IDs; omit to preserve common media on revision. No URLs or foreign IDs." },
  variants: { type: "object", description: "Per account id: { text?, title?, media?: [{id,alt}], options? }. Media IDs must already belong to this owner. An omitted media field inherits the common media; [] sends none." },
  campaignId: { type: "string" },
};

export const socialAgentTools: BuiltinTool[] = [
  {
    spec:{name:SOCIAL_ACCOUNT_STATUS,description:"Read one existing Social account’s stored identity and connection status. No remote verification, reconnection or publishing.",inputSchema:SOCIAL_STATUS_TOOL_SCHEMA},
    activity:"reading",label:"Lire le compte Social",parallel:true,
    run:async(a,c)=>{
      const entry=socialIdentities(social.accounts.list(owner(c)),socialRemoteNetworkAllowed).find(x=>x.id===a.account_id);
      if(!entry||entry.status!=="connected")return {isError:true,content:"Social account unavailable."};
      const {id,network,handle,displayName,status,remoteVerified}=entry;
      const value={id,network,handle,displayName,status,remoteVerified};
      return {content:JSON.stringify(value),structured:structuredResult("native-text",{text:JSON.stringify(value),summary:""})};
    },
  },
  {
    spec: { name: "social_status", description: "Social Studio: connected accounts (ids, networks), each network's limits, and counts (scheduled, awaiting approval, published this week). Read-only.", inputSchema: { type: "object", properties: { postId: { type: "string", description: "Optional: one post's detail." } } } },
    activity: "reading", label: "Lire le Social Studio", parallel: true,
    run: async (a, c) => {
      if (a.postId) { const p = social.posts.view(owner(c), String(a.postId)); return p ? { content: JSON.stringify(brief(p)) } : { isError: true, content: "Post not found." }; }
      const s = socialStatus(owner(c));
      const limits = Object.fromEntries([...new Set(s.accounts.map((x) => x.network))].map((n) => [n, { maxChars: NETWORKS[n].caps.maxChars, media: NETWORKS[n].caps.maxMedia, needsMedia: NETWORKS[n].caps.requiresMedia ?? null, title: NETWORKS[n].caps.title ?? null }]));
      const recent = social.posts.list(owner(c)).slice(0, 15).map(brief);
      return { content: JSON.stringify({ ...s, limits, recent }), summary: `${s.accounts.length} compte(s), ${s.awaiting} à valider` };
    },
  },
  {
    spec: { name: "social_draft_create", description: "Write a social post as a DRAFT in Social Studio (one variant per account if needed). Never publishes: the owner approves in Social Studio.", inputSchema: { type: "object", properties: postProps, required: ["text"] } },
    activity: "writing", label: "Rédiger une publication", audited: true,
    run: async (a, c) => {
      try { const p = createSocialDraft(owner(c), input(a,c), by(c)); offerSocialHandoff(c, p); return { content: JSON.stringify(brief(p)), summary: `Brouillon ${p.title || p.text.slice(0, 40)}` }; } catch (e) { return err(e); }
    },
  },
  {
    spec: { name: "social_draft_revise", description: "Revise a draft (text, variants, accounts, time). Any change revokes a pending or given approval: the owner approves again.", inputSchema: { type: "object", properties: { postId: { type: "string" }, expectedRevision: { type: "number" }, ...postProps }, required: ["postId", "expectedRevision"] } },
    activity: "writing", label: "Réviser une publication", audited: true,
    run: async (a, c) => {
      try { const p = social.posts.update(owner(c), String(a.postId), Number(a.expectedRevision), input(a,c), by(c)); offerSocialHandoff(c, p); return { content: JSON.stringify(brief(p)) }; } catch (e) { return err(e); }
    },
  },
  {
    spec: { name: "social_schedule_propose", description: "Propose a publication time for a draft (it is only a proposal until the owner approves).", inputSchema: { type: "object", properties: { postId: { type: "string" }, expectedRevision: { type: "number" }, scheduledAt: postProps.scheduledAt }, required: ["postId", "expectedRevision", "scheduledAt"] } },
    activity: "planning", label: "Proposer une date", audited: true,
    run: async (a, c) => {
      try { const p = social.posts.reschedule(owner(c), String(a.postId), Number(a.expectedRevision), String(a.scheduledAt), by(c)); return { content: JSON.stringify(brief(p)) }; } catch (e) { return err(e); }
    },
  },
  {
    spec: { name: "social_request_approval", description: "Ask the owner to approve a draft as it is now (checked against each network's limits first). The owner approves or refuses in Social Studio; you cannot approve.", inputSchema: { type: "object", properties: { postId: { type: "string" } }, required: ["postId"] } },
    activity: "waiting", label: "Demander la validation", audited: true,
    run: async (a, c) => {
      try { requireSocialApprovalNetworks(owner(c), String(a.postId), "request"); const p = social.posts.requestApproval(owner(c), String(a.postId), by(c)); return { content: JSON.stringify(brief(p)), summary: "Validation demandée" }; } catch (e) { return err(e); }
    },
  },
];
