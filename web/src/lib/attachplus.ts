/**
 * Platform item 6 (web): attachments the chat box handles itself.
 *  - A very long paste (more than LONG_PASTE_CHARS characters or LONG_PASTE_LINES lines) is attached as a .txt file
 *    instead of filling the box: the message stays readable and the bot reads the file whole.
 *  - An iPhone HEIC photo: turned into a JPEG before it is sent when this browser can read HEIC (Safari can:
 *    createImageBitmap + canvas); elsewhere it is sent as it is and the chip says the bot gets it as a file.
 *  - A RAR / 7z archive: the chip says what happens (RAR: its list of files is read, nothing unpacked; 7z: not opened).
 */
export const LONG_PASTE_CHARS = 8000;
export const LONG_PASTE_LINES = 200;

const two = (n: number) => String(n).padStart(2, "0");
export const pastedName = (d = new Date()) => `texte-colle-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.txt`;

/** The pasted text as a file when it is too long for the box, else null. */
export function longPasteFile(text: string, now = new Date()): File | null {
  if (text.length <= LONG_PASTE_CHARS && text.split("\n").length <= LONG_PASTE_LINES) return null;
  return new File([text], pastedName(now), { type: "text/plain", lastModified: now.getTime() });
}

type Named = { name: string; type: string };
export const isHeicFile = (f: Named) => /^image\/hei[cf](-sequence)?$/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
export const archiveKind = (f: Named): "rar" | "7z" | null => (/\.rar$/i.test(f.name) || /vnd\.rar|x-rar/i.test(f.type) ? "rar" : /\.7z$/i.test(f.name) || /x-7z/i.test(f.type) ? "7z" : null);

/** Safari (macOS / iOS 17+) shows HEIC pictures in <img>; Chrome, Edge and Firefox do not. */
export const browserShowsHeic = () => typeof navigator !== "undefined" && /Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS|Android/.test(navigator.userAgent);
/** A HEIC photo as a JPEG when this browser can decode it; null when it cannot (the original is sent then). */
export async function heicToJpeg(file: File): Promise<File | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    return blob ? new File([blob], file.name.replace(/\.hei[cf]$/i, "") + ".jpg", { type: "image/jpeg", lastModified: file.lastModified }) : null;
  } catch { return null; }
}

/** HEIC files turned into JPEG where possible; tells which were converted and which were kept as they are. */
export async function prepareFiles(files: File[]): Promise<{ files: File[]; converted: number; kept: number }> {
  let converted = 0, kept = 0;
  const out = await Promise.all(files.map(async (f) => {
    if (!isHeicFile(f)) return f;
    const jpg = await heicToJpeg(f);
    if (jpg) { converted++; return jpg; }
    kept++; return f;
  }));
  return { files: out, converted, kept };
}
