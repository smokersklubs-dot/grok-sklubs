/**
 * Social Studio — what the browser reads from the server (server/src/social-routes.ts) and the shared pure checks
 * (server/src/social-text.ts, the same rules the server applies before approval and before publishing).
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api as nativeApi } from "../../api";
import { useStore } from "../../store";
import type { Capabilities, FieldSpec, NetworkId } from "../../../../server/src/social-types.js";
import type { Issue } from "../../../../server/src/social-text.js";
export { countChars, validatePost } from "../../../../server/src/social-text.js";
export type { Capabilities, Issue, NetworkId };

export interface NetworkInfo {
  id: NetworkId; label: string; auth: string; caps: Capabilities; api: { base: string; version: string; docs: string[] };
  scopes: string[]; pkce: boolean; appFields: FieldSpec[]; connectFields: FieldSpec[];
  can: { status: boolean; remove: boolean; metrics: boolean; reconcile: boolean };
  rate: { perDay: number; minGapMs: number }; note: string | null; guide: string;
  appShared?: boolean; appConfigured: boolean; appKeys: Record<string, string>;
}
export interface Account { id: string; network: NetworkId; externalId: string; handle: string; displayName: string; scopes: string[]; meta: Record<string, string>; status: "connected" | "needs_reauth" | "revoked"; lastError: string | null; expiresAt: number | null }
export interface Stats { scheduled: number; awaiting: number; accounts: number; needsReauth: number; publishedWeek: number; failed: number }
export interface Overview { remoteEnabled:boolean; agentToolsEnabled:boolean; stats: Stats; networks: NetworkInfo[]; accounts: Account[]; telegramBots: { id: string; name: string }[]; sandbox: boolean; redirectUri: string }
export type DeliveryStatus = "draft" | "awaiting_approval" | "scheduled" | "publishing" | "published" | "failed" | "needs_check" | "cancelled";
export interface Variant { text?: string; title?: string; options?: Record<string, string>; media?: PostMedia[] }
export type VariantInput = Omit<Variant, "media"> & { media?: { id: string; alt: string }[] };
export interface Delivery {
  accountId: string; network: NetworkId | null; handle: string; variant: Variant; contentHash: string; status: DeliveryStatus;
  externalId: string | null; externalUrl: string | null; remoteStatus: string | null; attempts: number; nextTryAt: number | null; lastError: string | null;
  publishedAt: number | null; verifiedAt: number | null; approval: { id: string; status: string; requested_by: string; decided_by: string | null; decided_at: number | null } | null;
  issues: Issue[]; metrics: Record<string, number> | null;
}
export interface PostMedia { id: string; alt: string; name: string; kind: "image" | "video"; mime: string; url: string; bytes?: number | null; width?: number | null; height?: number | null; seconds?: number | null }
export interface Post {
  id: string; campaignId: string | null; title: string; text: string; link: string; firstComment: string; media: PostMedia[];
  scheduledAt: string | null; createdBy: string; revision: number; createdAt: number; updatedAt: number; status: string; deliveries: Delivery[];
}
export interface Campaign { id: string; name: string; goal: string; color: string; startsAt: number | null; endsAt: number | null; posts: number }
export interface LibraryFile { botId: string; botName: string; path: string; name: string; size: number; mime: string; kind: "image" | "video"; modifiedAt: number }
export interface MediaRow { id: string; name: string; mime: string; kind: "image" | "video"; bytes: number | null; source: string; url: string; width?: number | null; height?: number | null; seconds?: number | null }
export interface PostInput { title?: string; text?: string; link?: string; firstComment?: string; media?: { id: string; alt: string }[]; scheduledAt?: string | null; campaignId?: string | null; accounts?: string[]; variants?: Record<string, VariantInput> }

/** The whole studio's data: overview (networks, accounts, counts), posts and campaigns; reload after any change. */
export const SocialAccountContext=createContext<string|null>(null);
export function useSocialApi(){
 const account=useContext(SocialAccountContext);
 return useCallback(<T=unknown>(method:string,path:string,body?:unknown)=>{
  if(!account||useStore.getState().user?.id!==account)return Promise.reject(new Error("Active account changed."));
  return nativeApi<T>(method,path,body,undefined,account);
 },[account]);
}
export function useSocialData() {
  const api=useSocialApi();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [error, setError] = useState<unknown>(null);
  const generation=useRef(0);
  const reload = useCallback(async () => {
    const request=++generation.current;
    try {
      const [o, p, c] = await Promise.all([
        api<Overview>("GET", "/social/overview"), api<{ posts: Post[] }>("GET", "/social/posts"), api<{ campaigns: Campaign[] }>("GET", "/social/campaigns"),
      ]);
      if(request!==generation.current)return;
      setOverview(o); setPosts(p.posts); setCampaigns(c.campaigns); setError(null);
    } catch (e) { if(request===generation.current)setError(e); }
  }, [api]);
  useEffect(() => { void reload(); return ()=>{ generation.current++; }; }, [reload]);
  return { overview, posts, campaigns, error, reload };
}

/** ISO time with the browser's offset, from a datetime-local value. */
export function localToIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  const off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-", abs = Math.abs(off);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${v.length === 16 ? v + ":00" : v}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
export function isoToLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const accountOf = (o: Overview | null, id: string) => o?.accounts.find((a) => a.id === id);
export const networkOf = (o: Overview | null, id: NetworkId | null) => o?.networks.find((n) => n.id === id);
/** Who wrote a post: the owner, an agent (bot id), a workflow, an import. */
export const authorOf = (createdBy: string): { kind: "user" | "agent" | "workflow" | "other"; botId?: string } =>
  createdBy === "user" ? { kind: "user" } : createdBy.startsWith("agent:") ? { kind: "agent", botId: createdBy.slice(6) } : createdBy.startsWith("workflow") ? { kind: "workflow" } : { kind: "other" };
export const GUIDE_URL = "https://github.com/smokersklubs-dot/grok-sklubs/blob/main/docs/SOCIAL-RESEAUX.md";
