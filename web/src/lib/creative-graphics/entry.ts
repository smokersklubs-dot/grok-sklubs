import type { CreationDetail, CreationVersion, VersionFile } from "../../types.ts";

/** Canvix uses the same save contract as its persistence layer: only the current, owned version.
 * The Atelier must also be clean; don't start a second editor above a dirty or conflicting draft. */
export function canvixEntryAccount(o: {
  account: string | undefined;
  access: CreationDetail["access"];
  currentVersionId: string | null;
  baseVersionId: string | null;
  loadedVersionId: string | null;
  state: string;
  dirty: boolean;
}): string | undefined {
  return o.account && o.access.owner && o.access.canEdit && o.currentVersionId &&
    o.currentVersionId === o.baseVersionId && o.currentVersionId === o.loadedVersionId &&
    o.state === "saved" && !o.dirty ? o.account : undefined;
}

export type CanvixEntry = { creationId: string; botId: string; versionId: string; preview: VersionFile };

/** Repeat the permission and snapshot check against the server answer, before any source/project is loaded.
 * Never use a stale version, a file with a changed fingerprint, or a reference from another creation. */
export function confirmedCanvixEntry(cr: CreationDetail, want: CanvixEntry): { version: CreationVersion; preview: VersionFile } | null {
  if (cr.id !== want.creationId || cr.botId !== want.botId || !cr.access.owner || !cr.access.canEdit ||
      cr.currentVersionId !== want.versionId || want.preview.available === false) return null;
  const version = cr.versions.find(v => v.id === want.versionId && v.creationId === cr.id);
  if (!version) return null;
  const matches = version.files.filter(f => f.kind === want.preview.kind && f.path === want.preview.path);
  if (matches.length !== 1) return null;
  const preview = matches[0];
  return preview.available !== false && preview.digest === want.preview.digest &&
    preview.renderId === want.preview.renderId && preview.pageToken === want.preview.pageToken &&
    preview.pageVersion === want.preview.pageVersion ? { version, preview } : null;
}
