/** Local, viewer-scoped wallpaper settings. No remote URLs are accepted here; the viewer's own photo or video (asset "custom") stays on this device. */
export type WallpaperKind = "none" | "image" | "video";
export type WallpaperScope = "conversation" | "agent" | "global";
export const WALLPAPER_ASSETS = ["companions", "light", "dark"] as const;
/** "custom" is the viewer's own photo or video (« Mon fond »), kept on this device by lib/wallpaperUpload.ts. */
export type WallpaperAsset = (typeof WALLPAPER_ASSETS)[number] | "custom";
export type Wallpaper = { kind: WallpaperKind; intensity: number; blur: number; asset?: WallpaperAsset };
export const DEFAULT_WALLPAPER: Wallpaper = { kind: "none", intensity: 70, blur: 0 };
export const WALLPAPER_POSTER = "/wallpapers/xfield-companions.webp";
export const WALLPAPER_VIDEO = "/wallpapers/xfield-companions.mp4";
export function wallpaperMedia(asset: WallpaperAsset = "companions") { // "custom" is read from the device (wallpaperUpload.ts)
  switch (asset) {
    case "light": return { poster: "/xfield/xfield-light-1200.webp", video: "/xfield/xfield-light-loop.mp4" };
    case "dark": return { poster: "/xfield/xfield-dark-1200.webp", video: "/xfield/xfield-dark-loop.mp4" };
    default: return { poster: WALLPAPER_POSTER, video: WALLPAPER_VIDEO };
  }
}
export interface WallpaperIdentity { viewer: string; bot: string; generation: number }
export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export function wallpaperKey(identity: WallpaperIdentity, scope: WallpaperScope): string {
  const parts: (string | number)[] = [identity.viewer, scope];
  if (scope !== "global") parts.push(identity.bot);
  if (scope === "conversation") parts.push(identity.generation);
  return "sklubot.wallpaper.v1:" + JSON.stringify(parts);
}
export function parseWallpaper(raw: string | null): Wallpaper | undefined {
  if (!raw) return undefined;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return undefined;
    const o = v as Record<string, unknown>;
    if (o.kind !== "none" && o.kind !== "image" && o.kind !== "video") return undefined;
    if (typeof o.intensity !== "number" || !Number.isFinite(o.intensity) || o.intensity < 0 || o.intensity > 100 ||
        typeof o.blur !== "number" || !Number.isFinite(o.blur) || o.blur < 0 || o.blur > 16) return undefined;
    if (o.asset !== undefined && o.asset !== "custom" && !(WALLPAPER_ASSETS as readonly unknown[]).includes(o.asset)) return undefined;
    return { kind: o.kind, intensity: o.intensity, blur: o.blur, ...(o.asset !== undefined ? { asset: o.asset as WallpaperAsset } : {}) };
  } catch { return undefined; }
}
export function readWallpaper(storage: PreferenceStorage | undefined, identity: WallpaperIdentity, scope: WallpaperScope): Wallpaper | undefined {
  try { return parseWallpaper(storage?.getItem(wallpaperKey(identity, scope)) ?? null); }
  catch { return undefined; }
}
export function resolveWallpaper(storage: PreferenceStorage | undefined, identity: WallpaperIdentity): Wallpaper {
  return readWallpaper(storage, identity, "conversation") ?? readWallpaper(storage, identity, "agent") ??
    readWallpaper(storage, identity, "global") ?? DEFAULT_WALLPAPER;
}
export function writeWallpaper(storage: PreferenceStorage | undefined, identity: WallpaperIdentity, scope: WallpaperScope, value: Wallpaper | undefined): boolean {
  if (!storage || !identity.viewer || !identity.bot) return false;
  try {
    const key = wallpaperKey(identity, scope);
    if (value === undefined) storage.removeItem(key);
    else {
      const parsed = parseWallpaper(JSON.stringify(value));
      if (!parsed) return false;
      storage.setItem(key, JSON.stringify(parsed));
    }
    return true;
  } catch { return false; }
}
