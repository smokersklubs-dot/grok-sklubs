import { closeSync, readSync } from "node:fs";
import { archiveNote, listArchive } from "./archivelist.js";
import { openLibraryFile } from "./computer.js";
import type { Attachment } from "./shared.js";

/**
 * Platform item 6: an extra line for the bot next to some attachments — a RAR / 7z archive (archivelist.ts: listed from
 * its headers or refused clearly, never unpacked) and an iPhone HEIC photo (the models read PNG / JPEG / GIF / WebP only,
 * and this server's image library has no HEIC decoder, so the bot is told instead of being sent nothing silently).
 */
export const isHeic = (a: Pick<Attachment, "mime" | "name">) => /^image\/hei[cf](-sequence)?$/i.test(a.mime) || /\.hei[cf]$/i.test(a.name ?? "");
const isArchive = (a: Pick<Attachment, "mime" | "name">) => /\.(rar|7z)$/i.test(a.name ?? "") || /x-rar|vnd\.rar|x-7z/i.test(a.mime);

export function extraNote(botId: string, a: Attachment): string {
  if (isHeic(a)) return " — HEIC photo (iPhone): you cannot see it directly. If you need to see it, convert it to JPEG with the tools on your computer, or ask the user to send it as JPEG";
  if (!isArchive(a)) return "";
  try {
    const { fd, size } = openLibraryFile(botId, a.path);
    try {
      const buf = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
      readSync(fd, buf, 0, buf.length, 0);
      const note = archiveNote(listArchive(buf));
      return note ? ` — ${note}` : "";
    } finally { closeSync(fd); }
  } catch { return ""; }
}
