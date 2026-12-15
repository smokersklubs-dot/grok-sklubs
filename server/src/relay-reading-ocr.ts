import { visualGrid } from "./relay-scene.js";
import { execFile } from "node:child_process";
import sharp from "sharp";
import type { WordBox } from "./relay-reading-core.js";
import type { LivePicture } from "./relay-live-observation.js";

// Gently darken midtones for gray placeholders on light panels against a dark desktop.
// The lookup avoids per-pixel exponentiation and a second OCR pass.
const ocrLevels = Uint8Array.from({ length: 256 }, (_, value) => Math.round(255 * (value / 255) ** 1.2));

/** Only word boxes with credible confidence and coordinates fully inside the original frame. */
export function textBoxes(tsv: string, width: number, height: number): WordBox[] {
  const boxes: WordBox[] = [];
  for (const row of tsv.split("\n")) {
    const v = row.split("\t");
    if (v.length !== 12 || v[0] !== "5" || !v[10] || !(Number(v[10]) >= 60)) continue;
    const [x, y, w, h] = v.slice(6, 10).map(Number);
    const text = v[11].trim();
    if (!text || text.length > 64 || ![x, y, w, h].every(Number.isSafeInteger) ||
        x < 0 || y < 0 || w < 1 || h < 1 || x + w > width || y + h > height) continue;
    boxes.push({ text, x, y, w, h });
    if (boxes.length === 200) break;
  }
  return boxes;
}

/** Decode the JPEG first. The OCR subprocess accepts only a freshly generated grayscale bitmap on stdin. */
export async function readScreen(frame: LivePicture, signal: AbortSignal, language: "fra+eng" | "eng" = "fra+eng") {
  signal.throwIfAborted();
  const { width, height } = frame;
  if (width * height > 2_500_000 || frame.data.length > 4_194_304) throw Error("Image outside reading limits");
  const pic = sharp(Buffer.from(frame.data, "base64"), { limitInputPixels: 2_500_000, failOn: "error" });
  const meta = await pic.metadata();
  if (meta.format !== "jpeg" || meta.width !== width || meta.height !== height) throw Error("Invalid picture");
  const pixels = await pic.removeAlpha().greyscale().raw().toBuffer();
  signal.throwIfAborted();
  if (pixels.length !== width * height) throw Error("Invalid bitmap");
  const grid = visualGrid(pixels, width, height); // Scene changes always use unmodified luminance.
  for (let i = 0; i < pixels.length; i++) pixels[i] = ocrLevels[pixels[i]];
  const words = await new Promise<WordBox[]>((resolve, reject) => {
    const child = execFile("/usr/bin/tesseract", ["stdin", "stdout", "-l", language, "--psm", "11", "tsv"], {
      signal, timeout: 3500, killSignal: "SIGKILL", maxBuffer: 256 * 1024, encoding: "utf8",
      env: { OMP_THREAD_LIMIT: "1", LANG: "C.UTF-8" },
    }, (error, stdout) => {
      if (error || signal.aborted) { reject(Error("Reading unavailable")); return; }
      resolve(textBoxes(stdout, width, height));
    });
    child.stdin?.on("error", () => { /* handled on process exit */ });
    child.stdin?.end(Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), pixels]));
  });
  return { words, grid };
}

export async function readWords(frame: LivePicture, signal: AbortSignal, language: "fra+eng" | "eng" = "fra+eng") {
  return (await readScreen(frame, signal, language)).words;
}
