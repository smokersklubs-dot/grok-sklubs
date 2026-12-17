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

// Picture generation (Nano Banana 3 when the server's Higgsfield model is set): the server's own paid route, shared with the Atelier studio.
// It names the companion the cost is booked under, asks for the price to be accepted, and answers 402 with the price otherwise.
export interface AiStatus { configured: boolean; model: string | null; ownKey: boolean; cost: { usd: number; known: boolean; free: boolean } }
export async function aiStatus(): Promise<AiStatus | null> {
  try { const s = await api<AiStatus>("GET", "/design/image/status"); return s && typeof s.configured === "boolean" && s.cost && typeof s.cost.usd === "number" ? s : null; } catch { return null; }
}
export async function aiGenerate(f: { prompt: string; botId: string; acceptUsd: number }): Promise<string> {
  const r = await api<{ src?: string }>("POST", "/design/image", { prompt: f.prompt, botId: f.botId, confirm: true, acceptUsd: f.acceptUsd, nonce: crypto.randomUUID() });
  if (typeof r?.src !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(r.src)) throw new Error("Unexpected reply");
  return r.src;
}
/** « Nano Banana 3 » when the configured model is that one, otherwise the model's own name. */
export const aiModelLabel = (model: string | null) => (model && /nano[_-]?banana[_-]?3/i.test(model) ? "Nano Banana 3" : model ?? "");
