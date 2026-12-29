import { api as nativeApi, ApiError } from "../../api";
import type { GraphicDoc } from "./document";
import { newUuid } from "../uuid";

// The editor, history and brand kit must stay on the account that opened the studio.
export interface VersionInfo { version: number; at: number; by: string; layers: number; pages: number }
export interface BrandKit { name: string; logo: string | null; colors: { name: string; value: string }[]; fonts: string[] }
export const emptyBrand = (): BrandKit => ({ name: "", logo: null, colors: [], fonts: [] });
const isBrand = (b: unknown): b is BrandKit => !!b && typeof b === "object" && Array.isArray((b as BrandKit).colors) && Array.isArray((b as BrandKit).fonts) && typeof (b as BrandKit).name === "string";

// A cookie may have switched in another tab. The server checks this account before reading or writing.
export function createDesignApi(account: string | undefined) {
  async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    if (!account) throw new ApiError("No active account", 409, "account_changed");
    return nativeApi<T>(method, path, body, undefined, account);
  }

  async function loadVersions(id: string): Promise<VersionInfo[]> {
    const r = await api<{ versions?: VersionInfo[] }>("GET", `/designs/${encodeURIComponent(id)}/versions`);
    return Array.isArray(r?.versions) ? r.versions.filter((v) => v && Number.isInteger(v.version)) : [];
  }
  async function loadVersionDoc(id: string, version: number): Promise<GraphicDoc | null> {
    const r = await api<{ doc?: GraphicDoc }>("GET", `/designs/${encodeURIComponent(id)}/versions/${version}`);
    return r?.doc && Array.isArray(r.doc.layers) ? r.doc : null;
  }
  const restoreVersion = (id: string, version: number, baseVersion: number) => api("POST", `/designs/${encodeURIComponent(id)}/restore`, { version, baseVersion });
  async function loadBrand(): Promise<BrandKit> { const r = await api<{ brand?: unknown }>("GET", "/designs/brand"); return isBrand(r?.brand) ? r.brand : emptyBrand(); }
  async function saveBrand(b: BrandKit): Promise<BrandKit> { const r = await api<{ brand?: unknown }>("PUT", "/designs/brand", b); if (!isBrand(r?.brand)) throw new Error("Unexpected reply"); return r.brand; }
  async function aiStatus(): Promise<AiStatus | null> {
    try { const s = await api<AiStatus>("GET", "/design/image/status"); return s && typeof s.configured === "boolean" && s.cost && typeof s.cost.usd === "number" ? s : null; } catch { return null; }
  }
  async function aiGenerate(f: { prompt: string; botId: string; acceptUsd: number }): Promise<string> {
    const r = await api<{ src?: string }>("POST", "/design/image", { prompt: f.prompt, botId: f.botId, confirm: true, acceptUsd: f.acceptUsd, nonce: newUuid() });
    if (typeof r?.src !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(r.src)) throw new Error("Unexpected reply");
    return r.src;
  }
  return { api, loadVersions, loadVersionDoc, restoreVersion, loadBrand, saveBrand, aiStatus, aiGenerate };
}
export type DesignRequest = ReturnType<typeof createDesignApi>["api"];

export const thumbUrl = (d: { id: string; version: number }) => `/api/designs/${encodeURIComponent(d.id)}/thumb?v=${d.version}`;

// Picture generation (Nano Banana 3 when the server's Higgsfield model is set): the server's own paid route, shared with the Atelier studio.
// It names the companion the cost is booked under, asks for the price to be accepted, and answers 402 with the price otherwise.
// The calls live in createDesignApi so a paid picture is always asked for on the account that opened the studio.
export interface AiStatus { configured: boolean; model: string | null; ownKey: boolean; cost: { usd: number; known: boolean; free: boolean } }
/** « Nano Banana 3 » when the configured model is that one, otherwise the model's own name. */
export const aiModelLabel = (model: string | null) => (model && /nano[_-]?banana[_-]?3/i.test(model) ? "Nano Banana 3" : model ?? "");
