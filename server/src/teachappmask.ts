import { config } from "./config.js";
import { containerName, docker } from "./linux.js";
import type { Box } from "./teachmask.js";

/**
 * L40 (second part) — secrets in the WINDOWS OF APPS (a terminal, a text editor, a password manager…) are blacked out of
 * the « Montre-moi » screenshots too. teachmask.ts already covers what a web page in the bot's browser shows; an app's
 * window cannot be asked for its fields, so on the bot's Linux computer each visible window that is not the browser is:
 *   - hidden whole when its title says it holds secrets (a password manager, a keyring, a pass-phrase or PIN prompt);
 *   - otherwise read with the OCR already in the image (Tesseract, word boxes in TSV), and two kinds of words are hidden:
 *     words that look like a key, a token or a card number (the same formats as the page check), and what follows a
 *     label such as « password: », « mot de passe : », « token = », « code » on the same line;
 *   - hidden whole when it cannot be read (no OCR, a time-out): when unsure, hide.
 * Boxes are in screen pixels; the recording's pictures are smaller (960 px wide), so boxes are scaled to the picture
 * (scaleBoxes) — this also fixes the page boxes, which were drawn at screen size on the smaller picture.
 *
 * Tools: `wmctrl -lG` (window id, desktop, x, y, width, height, host, title — https://linux.die.net/man/1/wmctrl),
 * ImageMagick `import -window root -crop WxH+X+Y`, `tesseract <image> stdout -l fra+eng tsv` (TSV columns: level,
 * page_num, block_num, par_num, line_num, word_num, left, top, width, height, conf, text —
 * https://tesseract-ocr.github.io/tessdoc/Command-Line-Usage.html#tsv-output).
 */

/** A window whose title says it is a secret store or a secret prompt: hidden whole. */
export const SECRET_WINDOW = /keepass|1password|bitwarden|lastpass|dashlane|enpass|proton ?pass|keyring|seahorse|kwallet|pinentry|passphrase|pass-?phrase|ssh-askpass|authenticat|password|mot de passe|\bpin\b|\bvault\b|coffre/i;
/** The page check's formats (teachmask.ts secretBoxesScript KEY), for one OCR word. */
const KEY_WORD = /(?:sk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{16,}|(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[abeprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xai-[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/;
/** A label after which the rest of the line is a secret. */
// The start of a known key: OCR often cuts a long key at its dashes into several words, so a word that starts like a
// key hides itself and the rest of its line (when unsure, hide).
const KEY_START = /^(?:sk-(?:ant-|proj-|or-)?|(?:sk|rk|pk)_(?:live|test)_|gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|AKIA|AIza|xai-|hf_|eyJ)[A-Za-z0-9_-]{2,}/;
const LABEL = /^(?:pass(?:word|wd|phrase)?|pwd|mdp|motdepasse|passe|token|secret|api[-_]?key|apikey|key|cl[ée]|code|otp|pin|cvv|cvc|iban)[:=]?$/i;

/** One visible window as wmctrl lists it. */
export interface AppWindow { x: number; y: number; w: number; h: number; title: string }
const MAX_WINDOWS = 12, MAX_WINDOW_ROWS = 128, MAX_BOXES = 200, MAX_OCR_WORDS = 10_000;
const MAX_WINDOW_BYTES = 64 * 1024, MAX_OCR_BYTES = 1024 * 1024;
const invalidInspection = () => new Error("Uninspectable screen");
const safeInteger = (v: string) => /^-?\d+$/.test(v) && Number.isSafeInteger(Number(v));
/** Docker's ordinary stdout buffer can drop early chunks when full. A bounded sink never returns a partial list. */
async function inspectionOutput(run: typeof docker, args: string[], timeoutMs: number, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = []; let size = 0;
  const r = await run(args, { timeoutMs, maxBytes, output: async (chunk) => {
    size += chunk.length;
    if (size > maxBytes) throw invalidInspection();
    chunks.push(chunk);
  }});
  if (r.code !== 0 || r.timedOut) throw invalidInspection();
  // Direct-buffer runners used in tests return stdout rather than streaming to the sink.
  const raw = chunks.length ? Buffer.concat(chunks) : r.stdout;
  if (raw.length > maxBytes) throw invalidInspection();
  return new TextDecoder("utf-8", { fatal: true }).decode(raw);
}

/** `wmctrl -lG` output → windows (sticky panels of desktop -1 and empty ones dropped). */
export function parseWindows(text: string): AppWindow[] {
  if (Buffer.byteLength(text) > MAX_WINDOW_BYTES) throw invalidInspection();
  const out: AppWindow[] = []; let count = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    if (++count > MAX_WINDOW_ROWS) throw invalidInspection();
    const m = /^0x[0-9a-f]+\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+\S+\s?(.*)$/i.exec(line.trim());
    if (!m || !m.slice(1, 6).every(safeInteger) || Number(m[1]) < -1) throw invalidInspection();
    if (m[1] === "-1") continue;
    // Under openbox, wmctrl's y can be below the window's real top by up to its title bar's height (and x a little):
    // the box grows by that much upward and leftward, so nothing at the top of the window is left out.
    const x = Number(m[2]), y = Number(m[3]), width = Number(m[4]), height = Number(m[5]);
    if (!Number.isSafeInteger(x + width) || !Number.isSafeInteger(y + height)) throw invalidInspection();
    // Clip only to the actual desktop: partial off-screen windows keep their complete visible portion.
    const x0 = Math.max(0, x - 8), y0 = Math.max(0, y - 48);
    const x1 = Math.min(screenWidth(), x + width), y1 = Math.min(screenHeight(), y + height);
    if (width > 0 && height > 0 && x1 > x0 && y1 > y0) {
      if (out.length >= MAX_WINDOWS) throw invalidInspection();
      out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, title: m[6].trim() });
    }
  }
  return out;
}

/** The browser's own window: its page is masked by teachmask.ts. */
export const isBrowserWindow = (w: AppWindow) => /chrom/i.test(w.title);

/** Tesseract TSV of a window → boxes (screen pixels) of the words to hide. */
export function secretWordBoxes(tsv: string, ox: number, oy: number, bounds?: Pick<AppWindow, "w" | "h">): Box[] {
  if (Buffer.byteLength(tsv) > MAX_OCR_BYTES) throw invalidInspection();
  const [header, ...rows] = tsv.split("\n");
  if (header?.trim() !== "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext") throw invalidInspection();
  const words: { line: string; left: number; top: number; width: number; height: number; text: string }[] = [];
  for (const row of rows) {
    if (!row.trim()) continue;
    const c = row.replace(/\r$/, "").split("\t");
    if (c.length < 12 || !/^[1-5]$/.test(c[0])) throw invalidInspection();
    if (c[0] !== "5") continue;
    if (!c.slice(1, 10).every(safeInteger) || c.slice(1, 10).some(v => Number(v) < 0)) throw invalidInspection();
    if (!c[11]?.trim()) continue;
    if (!Number(c[8]) || !Number(c[9]) || words.length >= MAX_OCR_WORDS) throw invalidInspection();
    const right = Number(c[6]) + Number(c[8]), bottom = Number(c[7]) + Number(c[9]);
    if (!Number.isSafeInteger(right) || !Number.isSafeInteger(bottom) || (bounds && (right > bounds.w || bottom > bounds.h))) throw invalidInspection();
    words.push({ line: `${c[1]}.${c[2]}.${c[3]}.${c[4]}`, left: Number(c[6]), top: Number(c[7]), width: Number(c[8]), height: Number(c[9]), text: c[11].trim() });
  }
  // Tesseract can split one key into "sk-" + "fake-for-tests-0000000", or split off its last digits.
  // Match adjoining OCR fragments together, then hide every word touched by the match. Keep page/line and wide
  // horizontal gaps as boundaries so a key cannot be assembled from unrelated columns or separate lines.
  const runs: (typeof words)[] = [];
  for (const w of words) {
    const run = runs.at(-1), prev = run?.at(-1);
    const gap = prev ? w.left - (prev.left + prev.width) : Infinity;
    if (!prev || prev.line !== w.line || gap > Math.max(prev.height, w.height) * 0.75) runs.push([w]);
    else run!.push(w);
  }
  const keyWords = new Set<(typeof words)[number]>();
  for (const run of runs) {
    if (run.length < 2) continue;
    const text = run.map((w) => w.text).join("");
    for (const match of text.matchAll(new RegExp(KEY_WORD.source, "g"))) {
      let offset = 0;
      for (const w of run) {
        const end = offset + w.text.length;
        if (offset < match.index! + match[0].length && end > match.index!) keyWords.add(w);
        offset = end;
      }
    }
  }
  const out: Box[] = [];
  const add = (w: (typeof words)[number]) => {
    if (out.length >= MAX_BOXES) throw invalidInspection();
    out.push([w.left + ox - 3, w.top + oy - 3, w.width + 6, w.height + 6]);
  };
  let hideLine = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (hideLine && w.line !== hideLine) hideLine = "";
    const bare = w.text.replace(/^[«"'(]+|[»"'),.;]+$/g, "");
    // « mot de passe : » is three words: the label is its last word.
    const label = LABEL.test(bare) || (/^passe[:=]?$/i.test(bare) && /^de$/i.test(words[i - 1]?.text ?? ""));
    if (hideLine) { add(w); continue; }
    if (keyWords.has(w) || KEY_WORD.test(bare) || /^(?:\d[ -]?){13,19}$/.test(bare)) add(w);
    else if (KEY_START.test(bare)) { add(w); hideLine = w.line; continue; }
    // "password:" (or "password" then ":") hides the rest of the line; "password=hunter2" hides the word itself.
    if (label) hideLine = w.line;
    else if (/^[^=:]{2,24}[=:].+/.test(bare) && LABEL.test(bare.replace(/[=:].*$/, ""))) add(w);
    else if (/^[:=]$/.test(bare) && LABEL.test(words[i - 1]?.text.replace(/[:=]$/, "") ?? "") && words[i - 1]?.line === w.line) hideLine = w.line;
  }
  return out;
}

/** Boxes in screen pixels → in a picture `factor` times the screen's size. */
export const scaleBoxes = (boxes: Box[], factor: number): Box[] =>
  factor === 1 || !Number.isFinite(factor) || factor <= 0 ? boxes : boxes.map(([x, y, w, h]) => [Math.floor(x * factor), Math.floor(y * factor), Math.ceil(w * factor) + 1, Math.ceil(h * factor) + 1] as Box);

/** The width of the bot's screen in pixels (DESKTOP_RESOLUTION "1280x800x24"). */
export const screenWidth = () => Number(config.desktopResolution.split("x")[0]) || 1280;
export const screenHeight = () => Number(config.desktopResolution.split("x")[1]) || 800;

/** The boxes to hide in the windows of apps on the bot's Linux screen (screen pixels); all of it when they cannot be listed. Never throws. */
export async function appSecretBoxes(botId: string, run: typeof docker = docker, browserInspected = true): Promise<Box[]> {
  const name = containerName(botId);
  const screen: Box[] = [[0, 0, screenWidth(), screenHeight()]];
  let windows: AppWindow[];
  try {
    windows = parseWindows(await inspectionOutput(run, ["exec", name, "sh", "-c", "DISPLAY=:1 wmctrl -lG 2>/dev/null"], 6000, MAX_WINDOW_BYTES));
  } catch { return screen; }
  const out: Box[] = [];
  const browserCount = windows.filter(isBrowserWindow).length;
  for (const w of windows) {
    const whole: Box = [w.x, w.y, w.w, w.h];
    let masks: Box[];
    if (isBrowserWindow(w)) masks = !browserInspected || browserCount !== 1 ? [whole] : [];
    else if (SECRET_WINDOW.test(w.title)) masks = [whole];
    else {
      try {
        const crop = `${w.w}x${w.h}+${w.x}+${w.y}`;
        const text = await inspectionOutput(run, ["exec", name, "sh", "-c", `command -v tesseract >/dev/null || exit 40; DISPLAY=:1 import -silent -window root -crop ${crop} png:- 2>/dev/null | OMP_THREAD_LIMIT=1 timeout --foreground -k 2 10 tesseract stdin stdout -l fra+eng tsv 2>/dev/null`], 12_000, MAX_OCR_BYTES);
        masks = secretWordBoxes(text, w.x, w.y, w);
      } catch { masks = [whole]; }
    }
    // Never return the first N rectangles: every remaining secret would be visible.
    if (out.length + masks.length > MAX_BOXES) return screen;
    out.push(...masks);
  }
  return out;
}
