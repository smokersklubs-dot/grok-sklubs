import { api } from "../../api";
import type { GraphicDoc } from "./document";

// Calls of the Design Studio that are not the open design's autosave: history, brand kit. Replies are checked before use.
export interface VersionInfo { version: number; at: number; by: string; layers: number; pages: number }
export interface BrandKit { name: string; logo: string | null; colors: { name: string; value: string }[]; fonts: string[] }
export const emptyBrand = (): BrandKit => ({ name: "", logo: null, colors: [], fonts: [] });
const isBrand = (b: unknown): b is BrandKit => !!b && typeof b === "object" && Array.isArray((b as BrandKit).colors) && Array.isArray((b as BrandKit).fonts) && typeof (b as BrandKit).name === "string";

export async function loadVersions(id: string): Promise<VersionInfo[]> {
  const r = await api<{ versions?: VersionInfo[] }>("GET", `/designs/${encodeURIComponent(id)}/versions`);
  return Array.isArray(r?.versions) ? r.versions.filter((v) => v && Number.isInteger(v.version)) : [];
}
export async function loadVersionDoc(id: string, version: number): Promise<GraphicDoc | null> {
  const r = await api<{ doc?: GraphicDoc }>("GET", `/designs/${encodeURIComponent(id)}/versions/${version}`);
  return r?.doc && Array.isArray(r.doc.layers) ? r.doc : null;
}
export const restoreVersion = (id: string, version: number, baseVersion: number) => api("POST", `/designs/${encodeURIComponent(id)}/restore`, { version, baseVersion });
export async function loadBrand(): Promise<BrandKit> { const r = await api<{ brand?: unknown }>("GET", "/designs/brand"); return isBrand(r?.brand) ? r.brand : emptyBrand(); }
export async function saveBrand(b: BrandKit): Promise<BrandKit> { const r = await api<{ brand?: unknown }>("PUT", "/designs/brand", b); if (!isBrand(r?.brand)) throw new Error("Unexpected reply"); return r.brand; }
export const thumbUrl = (d: { id: string; version: number }) => `/api/designs/${encodeURIComponent(d.id)}/thumb?v=${d.version}`;
