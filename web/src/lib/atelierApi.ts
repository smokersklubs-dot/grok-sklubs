/**
 * The Atelier's calls (refonte lot C): a version's text file as that version recorded it (server missionroutes.ts
 * `GET /creations/:id/versions/:vid/text`, botfileops.ts textAtDigest), and the library's text editor
 * (`PUT /bots/:id/files/text` with the library version the text was opened on — a file changed since answers 409).
 */
import { api, ApiError, enc } from "../api";

export interface VersionText { path: string; text: string | null; exact: boolean; libraryVersion: string | null }

/** The dev gallery answers with sample texts (dev/workFixtures.ts); never set in the app. */
let galleryText: ((creationId: string, versionId: string, path: string) => VersionText | null) | null = null;
export const setGalleryVersionText = (fn: typeof galleryText): void => { galleryText = fn; };

export function versionText(creationId: string, versionId: string, path: string): Promise<VersionText> {
  if (galleryText) { const t = galleryText(creationId, versionId, path); return t ? Promise.resolve(t) : Promise.reject(new Error("—")); }
  return api<VersionText>("GET", `/creations/${enc(creationId)}/versions/${enc(versionId)}/text?path=${enc(path)}`);
}

/** Write one file of the library; `base` null for a file that does not exist yet. 409: the file changed since. */
export const writeLibraryText = (botId: string, path: string, text: string, base: string | null) =>
  api<{ path: string; version: string; size: number }>("PUT", `/bots/${enc(botId)}/files/text`, { path, text, base });

export const isFileChanged = (e: unknown): boolean => e instanceof ApiError && e.status === 409;
