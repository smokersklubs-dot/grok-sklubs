import { parseCall } from "./artifactBridge.ts";
import { isPagesOrigin } from "./pagesOrigin.ts";
import { importPortableProject } from "./artifactWorkbench.ts";

export const guestRoles = ["viewer", "commenter", "contributor", "editor"] as const;
export type GuestRole = typeof guestRoles[number];
export type Role = GuestRole | "owner";
export type DataScope = "personal" | "shared";
export type DataRecord = { revision: number; value: unknown };
export interface Member { id: string; name: string; role: GuestRole | null }
export interface Proposal { id: number; name: string; text: string; version: number }
export interface Collaboration {
  role: Role;
  title: string;
  members: Member[];
  comments: { name: string; text: string; at: number }[];
  proposals: Proposal[];
  format: "html" | "react" | null;
  source: string | null;
  preview: string;
  version: number;
}

export function canComment(role: Role) {
  return ["owner", "editor", "contributor", "commenter"].includes(role);
}

export function canWrite(role: Role, scope: DataScope) {
  if (scope === "personal") return role === "owner" || guestRoles.some(g => g === role);
  return scope === "shared" && ["owner", "editor", "contributor"].includes(role);
}

/** Only a version preview supplied by the app. The server verifies its signature and expiry. */
export function guestPreview(src: string, origin: string, token: string, version: number): string | null {
  try {
    if (!/^[\w-]{16,64}$/.test(token) || !Number.isSafeInteger(version) || version < 1) return null;
    const url = new URL(src, origin);
    if (!isPagesOrigin(url.origin, origin) || !/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    const prefix = "/p/" + token + "/v/" + version + "/";
    if (!url.pathname.startsWith(prefix) || !/^g\.[A-Za-z0-9_-]{24}\.\d{9,11}\.[A-Za-z0-9_-]{32}\/$/.test(url.pathname.slice(prefix.length))) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

export const MAX_DATA_BYTES = 64 * 1024;
export const MAX_SOURCE_BYTES = 512 * 1024;
/** Null is reserved for an explicit, confirmed deletion. Never conflate parse failure with deletion. */
export function parseReplacement(text: string): { value: unknown } | null {
  if (text.length > MAX_DATA_BYTES || new TextEncoder().encode(text).byteLength > MAX_DATA_BYTES) return null;
  try {
    const value = JSON.parse(text, (_key, v: unknown) => {
      if (typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))) throw Error();
      return v;
    });
    if (value === null || !parseCall({ id: 1, action: "save", value, revision: 0, scope: "personal" })) return null;
    return { value };
  } catch { return null; }
}

/** Keep the revision seen by the editor. A refresh must never rebase a draft implicitly. */
export function proposalBody(info: Collaboration, draft: { text: string; version: number }) {
  if (info.role !== "editor" || !info.source || !info.format || draft.version !== info.version) return null;
  if (!draft.text.trim() || draft.text === info.source || new TextEncoder().encode(draft.text).byteLength > MAX_SOURCE_BYTES) return null;
  if (info.format === "react") {
    try { importPortableProject(draft.text); } catch { return null; }
  }
  return { version: draft.version, text: draft.text };
}
