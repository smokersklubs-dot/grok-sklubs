/** Design Studio — the calls to /api/design (server/src/design-routes.ts) and their wire types. */
import { api as nativeApi, ApiError } from "../../api";
import { createContext, useContext, useMemo } from "react";
import { useStore } from "../../store";
import type { Key, t as T } from "../../i18n";
import type { DesignDocData } from "./designModel.ts";
import type { StudioId, SystemTokens } from "./designTemplates.ts";

export interface DesignSummary { id: string; title: string; studio: StudioId; systemId: string; botId: string | null; version: number; createdAt: number; updatedAt: number; thumb?: string }
export interface DesignFull extends DesignSummary { doc: DesignDocData }
export interface DesignSystem { id: string; name: string; category: string; description: string; tokens: SystemTokens; source: "brand" | "sklubot" | "open-design" | "private-import"; attribution: string | null; design?: string | null }
export interface DesignImportInput { design:string; tokensCss:string; provenance:string; confirmRights:true; sectionId?:string|null;previewFingerprint?:string }
export interface DesignImportPreview {name:string;tokens:SystemTokens;provenance:string;ignored:number;fingerprint:string}
export interface DesignVersion { n: number; note: string; author: string; creationId: string | null; at: number }
export interface DiffLine { kind: "update" | "add" | "remove" | "reorder" | "background"; target: string; field?: string; before?: string; after?: string }
export interface Proposal { id: string; docId: string; baseVersion: number; pageId: string; summary: string; author: string; authorBot: string | null; status: "pending" | "accepted" | "rejected" | "stale"; at: number; diff: DiffLine[]; preview: DesignDocData | null }
export interface ImageStatus { configured: boolean; model: string | null; ownKey: boolean; cost: { usd: number; known: boolean; free: boolean }; higgsfield: boolean }
export type CreationResult = { creationId: string } | { error: string } | null;

export const DesignAccountContext = createContext<string|null>(null);
function assertAccount(account:string|null): asserts account is string {
  if(!account || useStore.getState().user?.id!==account)throw new ApiError("design.err.generic",409,"account_changed");
}
export function useDesignApi(){
  const account=useContext(DesignAccountContext);
  return useMemo(()=>makeDesignApi(account),[account]);
}
function makeDesignApi(account:string|null){
 const api=async<T=unknown>(method:string,path:string,body?:unknown):Promise<T>=>{
  assertAccount(account);
  const result=await nativeApi<T>(method,path,body,undefined,account);
  assertAccount(account);
  return result;
 };
 return {
  systems: (sectionId?: string | null) => api<{ systems: DesignSystem[] }>("GET", "/design/systems" + (sectionId ? "?sectionId=" + encodeURIComponent(sectionId) : "")).then((r) => r.systems),
  system: (id: string) => api<{ system: DesignSystem }>("GET", `/design/systems/${encodeURIComponent(id)}`).then((r) => r.system),
  previewImport:(b:DesignImportInput)=>api<{preview:DesignImportPreview}>("POST","/design/systems/preview-import",b).then(r=>r.preview),
  importSystem:(b:DesignImportInput)=>api<{system:DesignSystem}>("POST","/design/systems/import",b).then(r=>r.system),
  removeSystem:(id:string)=>api("DELETE",`/design/systems/${encodeURIComponent(id)}`),
  attribution: () => api<{ license: string; notice: string }>("GET", "/design/attribution"),
  list: () => api<{ docs: DesignSummary[] }>("GET", "/design/docs").then((r) => r.docs),
  get: (id: string) => api<{ design: DesignFull }>("GET", `/design/docs/${id}`).then((r) => r.design),
  create: (b: { title: string; studio: StudioId; systemId: string; doc: DesignDocData }) => api<{ design: DesignFull }>("POST", "/design/docs", b).then((r) => r.design),
  save: (id: string, b: { doc: DesignDocData; expected: number; note?: string; title?: string; systemId?: string }) => api<{ design: DesignFull; creation: CreationResult }>("PUT", `/design/docs/${id}`, b),
  remove: (id: string) => api<{ removed: boolean }>("DELETE", `/design/docs/${id}`),
  setBot: (id: string, botId: string | null) => api("PUT", `/design/docs/${id}/bot`, { botId }),
  versions: (id: string) => api<{ versions: DesignVersion[] }>("GET", `/design/docs/${id}/versions`).then((r) => r.versions),
  version: (id: string, n: number) => api<{ doc: DesignDocData }>("GET", `/design/docs/${id}/versions/${n}`).then((r) => r.doc),
  restore: (id: string, n: number, expected:number) => api<{ design: DesignFull }>("POST", `/design/docs/${id}/restore/${n}`, {expected}).then((r) => r.design),
  proposals: (id: string) => api<{ proposals: Proposal[] }>("GET", `/design/docs/${id}/proposals`).then((r) => r.proposals),
  assist: (id: string, kind: string, pageId: string, systemId?: string) => api<{ proposal: Proposal | null }>("POST", `/design/docs/${id}/assist`, { kind, pageId, systemId }).then((r) => r.proposal),
  accept: (pid: string) => api<{ design: DesignFull; creation: CreationResult }>("POST", `/design/proposals/${pid}/accept`),
  reject: (pid: string) => api("POST", `/design/proposals/${pid}/reject`),
  imageStatus: () => api<ImageStatus>("GET", "/design/image/status"),
  generateImage: (b: { prompt: string; botId: string; confirm: true; acceptUsd: number; nonce: string }) => api<{ src: string }>("POST", "/design/image", b),
  downloadExport:(id:string,format:string,page:number,scale:number)=>downloadExport(account,id,format,page,scale),
 };
}

/** Downloads an export and returns its server check (« png 1080x1350 ») and size. */
async function downloadExport(account:string|null,id: string, format: string, page: number, scale: number): Promise<{ check: string; bytes: number; name: string }> {
  assertAccount(account);
  const res = await fetch(`/api/design/docs/${encodeURIComponent(id)}/export?format=${encodeURIComponent(format)}&page=${page}&scale=${scale}`, { credentials: "same-origin", headers:{"X-Sklubot-Account":account} });
  assertAccount(account);
  if (!res.ok) {
    const data = await res.json().catch(() => ({})) as { error?: string };
    throw new ApiError(data.error ?? "design.err.export", res.status);
  }
  const blob = await res.blob();
  assertAccount(account);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `design.${format}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { check: res.headers.get("x-design-check") ?? "", bytes: blob.size, name };
}

/** A picture file → a data URL the server accepts (PNG/JPEG/WebP, longest side ≤ 2048, re-encoded when needed). */
export async function fileToDataUrl(file: Blob, max = 2048): Promise<{ src: string; w: number; h: number }> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  let src = c.toDataURL("image/webp", 0.9);
  if (!src.startsWith("data:image/webp")) src = c.toDataURL("image/png");
  if (src.length > 2_900_000) src = c.toDataURL("image/jpeg", 0.8);
  return { src, w, h };
}

/** A refusal in the owner's language: the server's `design.err.*` code, else a generic line. */
export const errText = (t: typeof T, e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  return m.startsWith("design.err.") ? t(m as Key) : t("design.err.generic");
};
