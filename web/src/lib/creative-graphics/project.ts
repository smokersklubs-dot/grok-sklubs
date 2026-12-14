import type { VersionFile } from "../../../../server/src/missiontypes.ts";
import { parseDoc, serializeDoc, type EditorDoc } from "./editor.ts";

/** Sidecar of one immutable native Créations version; no URL, tenant or alternate storage. */
export interface CanvixProject {
  format: "sklubot-canvix";
  version: 1;
  source: { path: string; digest: string; bytes: number };
  preview: { path: string; digest: string; bytes: number };
  document: EditorDoc;
}
export const MAX_PROJECT_BYTES = 1_000_000;
export const MAX_IMAGE_BYTES = 72 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
function fail(): never { throw new Error("Invalid Canvix project"); }

/** Only our generated, bounded PNG snapshots can be a saved project's base image. */
function reference(value: unknown): CanvixProject["source"] {
  const f = value as CanvixProject["source"] | null;
  if (!f || typeof f !== "object" || typeof f.path !== "string" || f.path.length > 1000 ||
    !/^uploads\/[\w .-]+\.png$/.test(f.path) || !SHA.test(f.digest) ||
    !Number.isSafeInteger(f.bytes) || f.bytes < 1 || f.bytes > MAX_IMAGE_BYTES) fail();
  return { path: f.path, digest: f.digest, bytes: f.bytes };
}

export function serializeProject(doc: EditorDoc, source: VersionFile, preview: VersionFile): string {
  return JSON.stringify({ format: "sklubot-canvix", version: 1, source: reference(source), preview: reference(preview), document: JSON.parse(serializeDoc(doc)) });
}

export function parseProject(text: string): CanvixProject {
  if (new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) fail();
  const p = JSON.parse(text) as CanvixProject | null;
  if (!p || typeof p !== "object" || p.format !== "sklubot-canvix" || p.version !== 1) fail();
  return { format: "sklubot-canvix", version: 1, source: reference(p.source), preview: reference(p.preview), document: parseDoc(JSON.stringify(p.document)) };
}

export function projectFileFor(preview: VersionFile, files: readonly VersionFile[]): VersionFile | null {
  if (preview.kind !== "library" || !preview.name.endsWith("-canvix.png")) return null;
  const name = preview.name.slice(0, -"-canvix.png".length) + ".canvix.json";
  const found = files.filter(f => f.kind === "library" && f.name === name);
  if (found.length > 1) fail();
  return found[0] ?? null; // Existing flattened PNG versions remain editable as ordinary images.
}

/** A JSON cannot choose an arbitrary file, even one another bot in this account can read. */
export function projectSource(project: CanvixProject, preview: VersionFile, files: readonly VersionFile[]): VersionFile {
  const matches = (file: VersionFile, ref: CanvixProject["source"]) => file.kind === "library" &&
    file.path === ref.path && file.digest === ref.digest && file.bytes === ref.bytes && file.available !== false;
  if (!matches(preview, project.preview) || project.source.path === project.preview.path) fail();
  const sources = files.filter(file => matches(file, project.source));
  if (sources.length !== 1) fail();
  return sources[0];
}

export async function blobDigest(blob: Blob): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Check the encoded PNG's bounds before asking the browser to decompress it. */
export async function checkSourcePng(blob: Blob): Promise<void> {
  if (blob.size < 33 || blob.size > MAX_IMAGE_BYTES) fail();
  const bytes = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
  if ([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].some((b, i) => bytes[i] !== b)) fail();
  const view = new DataView(bytes.buffer);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (width < 1 || height < 1 || width > 4096 || height > 4096) fail();
}
