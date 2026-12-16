/**
 * Import of 3D colour lookup tables in the Adobe/Resolve `.cube` text format (written here from the public description
 * of the format: TITLE, LUT_3D_SIZE, optional DOMAIN_MIN/DOMAIN_MAX, then size³ lines of three numbers, red varying fastest).
 * The table is resampled to a small grid (17³ by default, 14.7 KB) so that it is stored in the project itself and the
 * export needs no extra file. Used by the server (bot) and by the editor (file picker).
 *
 * This module must not import anything at run time (the editor and the export load it in a browser).
 */
export const LUT_GRID = 17;
const MAX_TEXT = 12_000_000;

export function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export function base64ToBytes(data: string): Uint8Array {
  const text = atob(data), out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/** Reads a `.cube` file. Throws an Error with a plain sentence when the file cannot be used. */
export function parseCube(text: string, fallbackName = "LUT"): { name: string; size: number; data: string } {
  if (typeof text !== "string" || !text.trim()) throw new Error("The LUT file is empty.");
  if (text.length > MAX_TEXT) throw new Error("The LUT file is too large (12 MB at most).");
  let name = fallbackName, size = 0;
  let min = [0, 0, 0], max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const word = line.split(/\s+/)[0].toUpperCase();
    if (word === "TITLE") { name = line.replace(/^TITLE\s*/i, "").replace(/^"|"$/g, "").trim().slice(0, 80) || fallbackName; continue; }
    if (word === "LUT_1D_SIZE") throw new Error("1D LUTs are not supported: use a 3D LUT (LUT_3D_SIZE).");
    if (word === "LUT_3D_SIZE") { size = Number(line.split(/\s+/)[1]); continue; }
    if (word === "DOMAIN_MIN" || word === "DOMAIN_MAX") {
      const v = line.split(/\s+/).slice(1, 4).map(Number);
      if (v.length !== 3 || v.some(n => !Number.isFinite(n))) throw new Error(`${word} must hold three numbers.`);
      if (word === "DOMAIN_MIN") min = v; else max = v;
      continue;
    }
    if (/^[A-Za-z_]/.test(line)) continue; // other keywords (LUT_3D_INPUT_RANGE…) are not needed
    const v = line.split(/\s+/).map(Number);
    if (v.length !== 3 || v.some(n => !Number.isFinite(n))) throw new Error("A line of the LUT does not hold three numbers.");
    values.push(v[0], v[1], v[2]);
  }
  if (!Number.isInteger(size) || size < 2 || size > 128) throw new Error("LUT_3D_SIZE is missing or not between 2 and 128.");
  if (values.length !== size ** 3 * 3) throw new Error(`The LUT announces ${size ** 3} lines and holds ${values.length / 3}.`);
  if (max.some((m, i) => !(m > min[i]))) throw new Error("DOMAIN_MAX must be above DOMAIN_MIN.");
  // Inputs are taken over the usual 0–1 range whatever the domain says; outputs are clamped to 0–1.
  const at = (r: number, g: number, b: number, c: number) => Math.min(1, Math.max(0, values[((b * size + g) * size + r) * 3 + c]));
  const out = new Uint8Array(LUT_GRID ** 3 * 3);
  const last = size - 1;
  for (let b = 0; b < LUT_GRID; b++) for (let g = 0; g < LUT_GRID; g++) for (let r = 0; r < LUT_GRID; r++) {
    const fr = r / (LUT_GRID - 1) * last, fg = g / (LUT_GRID - 1) * last, fb = b / (LUT_GRID - 1) * last;
    const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
    const r1 = Math.min(last, r0 + 1), g1 = Math.min(last, g0 + 1), b1 = Math.min(last, b0 + 1);
    const dr = fr - r0, dg = fg - g0, db = fb - b0;
    for (let c = 0; c < 3; c++) {
      const lerp = (a: number, z: number, t: number) => a + (z - a) * t;
      const v = lerp(
        lerp(lerp(at(r0, g0, b0, c), at(r1, g0, b0, c), dr), lerp(at(r0, g1, b0, c), at(r1, g1, b0, c), dr), dg),
        lerp(lerp(at(r0, g0, b1, c), at(r1, g0, b1, c), dr), lerp(at(r0, g1, b1, c), at(r1, g1, b1, c), dr), dg), db);
      out[((b * LUT_GRID + g) * LUT_GRID + r) * 3 + c] = Math.round(v * 255);
    }
  }
  return { name, size: LUT_GRID, data: bytesToBase64(out) };
}
