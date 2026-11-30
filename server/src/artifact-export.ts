import { Readable } from "node:stream";
import { tarStream } from "./tarstream.js";
import type { PageFile } from "./pagefiles.js";
import { writeZip } from "./zipwrite.js";

/**
 * Keep index.html and its relative asset paths together, including nested stylesheets and modules. `zip` (P0-6, the
 * workshop's download, zipwrite.ts) or the former `tar` (kept for links already handed out); a page without files is
 * its HTML alone.
 */
export function exportArtifact(name: string, html: string, files: PageFile[], format: "tar" | "zip" = "tar") {
  const ext = files.length ? format : "html";
  const headers = {
    "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'",
    "content-disposition": `attachment; filename="${name}.${ext}"`,
    "content-type": ext === "zip" ? "application/zip" : ext === "tar" ? "application/x-tar" : "application/octet-stream",
  };
  if (!files.length) return new Response(html, { headers });
  const all = [{ file: "index.html", content: html }, ...files];
  if (format === "zip") return new Response(new Uint8Array(writeZip(all.map(({ file, content }) => ({ name: file, data: content, mtime: new Date(1980, 0, 1) })))), { headers });
  const entries = all.map(({ file, content }) => ({
    name: file, type: "file" as const, mode: 0o644, mtime: 0, data: Buffer.from(content),
  }));
  const stream = tarStream(entries, { files: 0, bytes: 0, changed: [] });
  return new Response(Readable.toWeb(Readable.from(stream)) as ReadableStream<Uint8Array>, { headers });
}
