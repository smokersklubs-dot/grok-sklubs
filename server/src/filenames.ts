/**
 * The name of a file, in any language: kept with its accents when it is sent, saved, downloaded or taken out of a zip,
 * and never able to do more than name one file.
 */

/**
 * Letters, their accents and digits of every script, and what French names hold besides (« n°3 », « Capture d’écran »).
 * Everything else becomes "_": what a shell or a path reads, control characters, and the marks nobody sees or that turn
 * a name around ("exe.gpj"). Some of those count as letters or accents, hence the second part.
 */
const NOT_IN_A_NAME = /[^\p{L}\p{M}\p{N}._ °’-]|\p{Default_Ignorable_Code_Point}/gu;
/** Control characters and marks that nobody sees or that turn a name around. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
/** What a disk takes for one name, in bytes: a Chinese character is three of them. */
const NAME_BYTES = 255;
/** What a file sent or generated is given at most, in characters: the video studio takes a name of 180 at most, folder and "-2" aside. */
export const STORED_NAME_CHARS = 160;

/** The name, with `mark` before its extension ("-2"), cut to what a disk takes (and to `chars`): whole characters, the extension kept. */
export function fitFileName(name: string, mark = "", chars = NAME_BYTES): string {
  const dot = name.lastIndexOf(".");
  const fits = Buffer.byteLength(name) + Buffer.byteLength(mark) <= NAME_BYTES && name.length + mark.length <= chars;
  const ext = dot > 0 && (fits || Buffer.byteLength(name.slice(dot)) <= 32) ? name.slice(dot) : "";
  const stem = name.slice(0, name.length - ext.length);
  if (fits) return stem + mark + ext;
  let left = NAME_BYTES - Buffer.byteLength(mark + ext), end = 0;
  for (const ch of stem) { left -= Buffer.byteLength(ch); if (left < 0 || end + ch.length + mark.length + ext.length > chars) break; end += ch.length; }
  return stem.slice(0, end) + mark + ext;
}

/** One file name (never a path) as it is written in a library. The caller refuses "", "." and "..". */
export function libraryFileName(raw: string): string {
  // Cut first: putting accents in order (NFC) takes a time that grows with the square of a run of them.
  const name = raw.length > 2000 ? raw.slice(0, 1000) + raw.slice(-1000) : raw;
  return fitFileName(name.normalize("NFC").replace(NOT_IN_A_NAME, "_"));
}

/** The header that gives a download its name: in full (RFC 8187), and in plain letters for a program that reads only that. */
export function contentDisposition(raw: string, kind: "attachment" | "inline" = "attachment"): string {
  const name = Buffer.from(raw.replace(HIDDEN, "_").replace(/[/\\]/g, "_")).toString(); // half a character becomes U+FFFD: encodeURIComponent refuses it
  const plain = name.slice(0, 2000).normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\w. -]/g, "_");
  return `${kind}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * Code page 850, from 0x80 on: how Windows' own zip menu writes names in western Europe. Its accented letters are at the
 * same places as in the American code page 437, which has fewer: the rest there is lines and Greek letters.
 */
const CP850 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0";
/** A zip entry's name. Without the flag for UTF-8 (`utf8`) it may still be UTF-8, as a Mac writes it, else it is Windows'. */
export function zipEntryName(raw: Buffer, utf8: boolean): string {
  if (utf8) return raw.toString("utf8");
  let name: string;
  try { name = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw); } catch { name = Array.from(raw, (b) => (b < 0x80 ? String.fromCharCode(b) : CP850[b - 0x80])).join(""); }
  // Marks that nobody sees were unreadable bytes until now; an ASCII control character still refuses the archive (safeEntryName).
  // Accents are put in order one folder name at a time, and never in one too long to exist: a run of 60 000 of them,
  // which an archive can hold thousands of times, would keep the whole server waiting.
  return name.replace(HIDDEN, (ch) => (ch < " " ? ch : "_")).split("/").map((part) => (part.length > 400 ? part : part.normalize("NFC"))).join("/");
}
