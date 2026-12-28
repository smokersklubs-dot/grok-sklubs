import { apiUpload, ApiError, enc } from "../../api";
import { versionText } from "../atelierApi";
import { getCreation, saveCreationVersion } from "../workApi";
import type { CreationVersion, VersionFile } from "../../types";
import { createDoc, type EditorDoc } from "./editor.ts";
import { blobDigest, checkSourcePng, MAX_IMAGE_BYTES, parseProject, projectFileFor, projectSource, serializeProject } from "./project.ts";
import { canvixPng } from "./render.ts";
import { newUuid } from "../uuid";

export interface CanvixInput {
  imageUrl: string; preview: VersionFile; files: VersionFile[]; baseVersionId: string | null;
}
export interface CanvixLoaded {
  image: HTMLImageElement; doc: EditorDoc; source: VersionFile | null; project: VersionFile | null; dispose: () => void;
}

function imageAt(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Canvix image unavailable"));
    image.src = url;
  });
}

export async function loadCanvix(botId: string, creationId: string, input: CanvixInput): Promise<CanvixLoaded> {
  const projectFile = projectFileFor(input.preview, input.files);
  if (!projectFile) {
    const image = await imageAt(input.imageUrl);
    const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
    return { image, doc: createDoc(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale))), source: null, project: null, dispose: () => {} };
  }
  if (!input.baseVersionId || !projectFile.digest) throw new Error("Unversioned Canvix project");
  const saved = await versionText(creationId, input.baseVersionId, projectFile.path);
  if (!saved.exact || !saved.text || await blobDigest(new Blob([saved.text])) !== projectFile.digest) throw new Error("Canvix project changed");
  const project = parseProject(saved.text);
  const source = projectSource(project, input.preview, input.files);
  // Always build the route from this bot; the document cannot supply an account, URL or bot id.
  const response = await fetch(`/api/bots/${enc(botId)}/files/view?path=${enc(source.path)}`, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/png" ||
    Number(response.headers.get("content-length")) !== source.bytes || (source.bytes ?? 0) > MAX_IMAGE_BYTES) throw new Error("Canvix source unavailable");
  const blob = await response.blob();
  if (blob.size !== source.bytes || await blobDigest(blob) !== source.digest) throw new Error("Canvix source changed");
  await checkSourcePng(blob);
  const url = URL.createObjectURL(blob);
  try { return { image: await imageAt(url), doc: project.document, source, project: projectFile, dispose: () => URL.revokeObjectURL(url) }; }
  catch (error) { URL.revokeObjectURL(url); throw error; }
}

/** Native uploads enforce ownership/quota; native versions enforce the immutable base with 409. */
async function upload(botId: string, blob: Blob, name: string): Promise<VersionFile> {
  const digest = await blobDigest(blob);
  const { attachment } = await apiUpload<{ attachment: { path: string; name: string; size: number } }>(`/bots/${enc(botId)}/uploads`, new File([blob], name, { type: blob.type }));
  return { kind: "library", path: attachment.path, name: attachment.name, bytes: blob.size, digest };
}

export interface CanvixSave {
  baseVersionId: string | null;
  preview: VersionFile;
  source: VersionFile | null;
  project: VersionFile | null;
}
export async function saveCanvix(botId: string, creationId: string, base: CanvixSave, image: HTMLImageElement, doc: EditorDoc,
  title: string, summary: string): Promise<{ version: CreationVersion; preview: VersionFile; source: VersionFile; project: VersionFile }> {
  const current = await getCreation(creationId);
  // Refuse stale editors before uploads too; the final atomic insert repeats this check.
  if (current.botId !== botId || !current.access.owner) throw new ApiError("Canvix access denied", 403);
  if (current.currentVersionId !== base.baseVersionId) throw new ApiError("This creation changed since you opened it.", 409, "version_conflict", { latest: current.versions.find(v => v.id === current.currentVersionId) });
  const version = current.versions.find(v => v.id === base.baseVersionId);
  if (base.baseVersionId && !version?.files.some(f => f.path === base.preview.path && f.kind === base.preview.kind)) throw new Error("Canvix version unavailable");
  const name = `${(title.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-") || "image").slice(0, 32)}-${newUuid()}`;
  const source = await upload(botId, await canvixPng(image), `${name}-source.png`);
  const preview = await upload(botId, await canvixPng(image, doc), `${name}-canvix.png`);
  const project = await upload(botId, new Blob([serializeProject(doc, source, preview)], { type: "application/json" }), `${name}.canvix.json`);
  const replaced = new Set([base.preview.path, base.source?.path, base.project?.path]);
  const files = [preview, project, source, ...(version?.files ?? []).filter(f => !replaced.has(f.path))];
  const result = await saveCreationVersion(creationId, { baseVersionId: base.baseVersionId, summary, files, sources: version?.sources ?? [] });
  return { version: result.version, preview, source, project };
}
