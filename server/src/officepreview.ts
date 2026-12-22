import { inflateRawSync } from "node:zlib";

/**
 * L148 « Visionneuses » (backlog A-FAIRE): Excel (.xlsx), Word (.docx) and PowerPoint (.pptx) files shown in the app,
 * read here on the server as data, never run. These formats are ZIP archives of XML parts (ECMA-376, Office Open XML):
 * only the parts that hold text and cell values are read; macros (vbaProject.bin in .xlsm/.docm/.pptm), embedded objects,
 * external links and pictures are never opened (a file that carries macros is said so). Written for Sklubot from the
 * format specifications, no third-party code:
 *  - ZIP: PKWARE APPNOTE.TXT 6.3.10 — End of central directory record (4.3.16), central directory headers (4.3.12),
 *    local file headers (4.3.7); methods 0 (stored) and 8 (deflate, read with zlib's raw inflate). ZIP64 and encrypted
 *    entries are refused.
 *  - SpreadsheetML: xl/workbook.xml (sheets, r:id), xl/_rels/workbook.xml.rels, xl/sharedStrings.xml (si/t, r/t),
 *    xl/worksheets/sheetN.xml (row/c@r, c@t = s | inlineStr | b | str | e, v, is/t).
 *  - WordprocessingML: word/document.xml (w:p, w:pStyle, w:t, w:tab, w:br, w:tbl/w:tr/w:tc).
 *  - PresentationML: ppt/presentation.xml (p:sldId order), ppt/_rels/presentation.xml.rels, ppt/slides/slideN.xml (a:p, a:t).
 * Limits stop archive bombs: entries, size per part, total inflated bytes and the compression ratio, all measured on what
 * really comes out of the decompression (a part whose real size is not the one the file announces is refused); then the
 * amount of text shown (`text`, in bytes of the answer sent; one cell: Excel's own limit). Every part is read in one pass
 * (`Finder`): the time follows the size, whatever the content. officeworker.ts runs all this beside the server, with a time
 * limit.
 */
export const OFFICE_LIMITS = { fileBytes: 30_000_000, entries: 5000, partBytes: 40_000_000, totalBytes: 120_000_000, ratio: 200, rows: 5000, cols: 200, sheets: 30, blocks: 4000, slides: 300, cellChars: 32_767, text: 40_000_000 };

export class OfficeError extends Error {}

interface Entry { name: string; method: number; compressed: number; size: number; offset: number; flags: number }

/** The archive's table of contents (central directory). */
export function zipEntries(buf: Buffer): Entry[] {
  if (buf.length > OFFICE_LIMITS.fileBytes) throw new OfficeError("This file is too large to preview.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new OfficeError("This file is not a valid Office document.");
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new OfficeError("This file is too large to preview.");
  if (count > OFFICE_LIMITS.entries) throw new OfficeError("This file has too many parts to preview.");
  const out: Entry[] = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new OfficeError("This file is not a valid Office document.");
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    out.push({ name: buf.subarray(p + 46, p + 46 + nameLen).toString("utf8"), method, compressed, size, offset, flags });
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

const notValid = () => new OfficeError("This file is not a valid Office document.");
const tooLarge = () => new OfficeError("This file is too large to preview.");

class Archive {
  private readonly buf: Buffer;
  private readonly entries: Map<string, Entry>;
  private inflated = 0;
  constructor(buf: Buffer) { this.buf = buf; this.entries = new Map(zipEntries(buf).map((e) => [e.name, e])); }
  has(name: string) { return this.entries.has(name); }
  names() { return [...this.entries.keys()]; }
  text(name: string): string | null {
    const e = this.entries.get(name);
    if (!e) return null;
    if (e.flags & 1) throw new OfficeError("This file is protected by a password.");
    if (e.size > OFFICE_LIMITS.partBytes || (e.compressed > 0 && e.size / e.compressed > OFFICE_LIMITS.ratio)) throw tooLarge();
    if (this.inflated + e.size > OFFICE_LIMITS.totalBytes) throw tooLarge();
    const h = e.offset;
    if (h + 30 > this.buf.length || this.buf.readUInt32LE(h) !== 0x04034b50) throw notValid();
    const start = h + 30 + this.buf.readUInt16LE(h + 26) + this.buf.readUInt16LE(h + 28);
    if (start + e.compressed > this.buf.length) throw notValid();
    let out = this.buf.subarray(start, start + e.compressed), read = out.length;
    if (e.method === 8) {
      // The size announced is the ceiling, and `engine` tells how much of the file was really used to get there.
      try { const r = inflateRawSync(out, { maxOutputLength: Math.max(1, e.size), info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }; out = r.buffer; read = r.engine.bytesWritten; } catch { throw notValid(); }
    } else if (e.method !== 0) throw new OfficeError("This file uses a compression Sklubot cannot read.");
    if (out.length !== e.size) throw notValid();
    if (out.length > OFFICE_LIMITS.ratio * read) throw tooLarge();
    this.inflated += out.length;
    return out.toString("utf8");
  }
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const char = (n: number) => (Number.isInteger(n) && n <= 0x10ffff ? String.fromCodePoint(n) : "\ufffd");
export const unxml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
  e[0] === "#" ? char(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? "");
const ATTRS = new Map<string, RegExp>();
const attr = (tag: string, name: string) => {
  let re = ATTRS.get(name);
  if (!re) ATTRS.set(name, re = new RegExp(`\\s${name}="([^"]*)"`));
  return re.exec(tag)?.[1];
};

/** The next opening tag of this name from a position: where it starts, where its attributes start, where its ">" is. */
function openTag(xml: string, name: string, from: number): { start: number; attrs: number; gt: number } | null {
  for (let at = from;;) {
    const start = xml.indexOf(`<${name}`, at);
    if (start < 0) return null;
    const attrs = at = start + name.length + 1;
    if (!/[\s/>]/.test(xml.charAt(attrs))) continue; // a longer name
    const gt = xml.indexOf(">", attrs);
    return gt < 0 ? null : { start, attrs, gt };
  }
}
/** The attributes of every tag of this name, in order. */
function* tags(xml: string, name: string): Generator<string> {
  for (let t = openTag(xml, name, 0); t; t = openTag(xml, name, t.gt + 1)) yield xml.slice(t.attrs, t.gt);
}

/** An element: its attributes, and what is between its tags ("" for <x/>). */
interface Piece { start: number; end: number; attrs: string; body: string }
/**
 * The elements of one name in a text, looked for going forward only: a search never goes over what an earlier one read, and a
 * closing tag that is not there is looked for once. The first closing tag ends the element (no element inside its like).
 */
class Finder {
  private readonly xml: string;
  private readonly name: string;
  private found: Piece | null | undefined; // the last one found; null: there are no more
  private at = 0;
  private close = 0; // the first closing tag after `at`; -1: there are no more
  constructor(xml: string, name: string) { this.xml = xml; this.name = name; }
  /** The first element that starts at `from` or after (`from` only grows from one call to the next). */
  next(from: number): Piece | null {
    if (this.found === null || (this.found && this.found.start >= from)) return this.found;
    this.at = Math.max(this.at, from);
    return this.found = this.search();
  }
  private search(): Piece | null {
    const { xml, name } = this, end = `</${name}>`;
    for (let t = openTag(xml, name, this.at); t; t = openTag(xml, name, this.at)) {
      this.at = t.gt + 1;
      if (xml[t.gt - 1] === "/") return { start: t.start, end: this.at, attrs: xml.slice(t.attrs, t.gt - 1), body: "" };
      if (this.close >= 0 && this.close < this.at) this.close = xml.indexOf(end, this.at);
      if (this.close >= 0) return { start: t.start, end: this.close + end.length, attrs: xml.slice(t.attrs, t.gt), body: xml.slice(this.at, this.close) };
    }
    return null;
  }
}
function* elements(xml: string, name: string): Generator<Piece> {
  const f = new Finder(xml, name);
  for (let e = f.next(0); e; e = f.next(e.end)) yield e;
}
const first = (xml: string, name: string) => new Finder(xml, name).next(0);
/** The text of every <t>-like element in a fragment (w:t, a:t, t), in order. */
const texts = (xml: string, tag: string) => { let out = ""; for (const e of elements(xml, tag)) out += unxml(e.body); return out; };
const rels = (xml: string | null) => { const out = new Map<string, string>(); for (const t of tags(xml ?? "", "Relationship")) out.set(attr(t, "Id") ?? "", attr(t, "Target") ?? ""); return out; };
/** A relationship's target as the name of a part: from `base`, or from the root when it starts with "/". */
const resolve = (base: string, target: string) => {
  const out: string[] = [];
  for (const s of (target.startsWith("/") ? target.slice(1) : base + target).split("/")) if (s === "..") out.pop(); else if (s !== ".") out.push(s);
  return out.join("/");
};
/** How much the preview may still hold; `take` says whether this text (or this row of texts) fits, counted as it will be sent. */
class Room { private left = OFFICE_LIMITS.text; take(what: string | string[]): boolean { this.left -= Buffer.byteLength(JSON.stringify(what)) + 1; return this.left >= 0; } }

export interface SheetPreview { name: string; rows: string[][]; totalRows: number; truncated: boolean }
export interface OfficePreview {
  kind: "xlsx" | "docx" | "pptx"; macros: boolean;
  sheets?: SheetPreview[];
  blocks?: { type: "heading" | "paragraph" | "table"; level?: number; text?: string; rows?: string[][] }[];
  slides?: { n: number; title: string; lines: string[] }[];
}

/** "B12" → column 1 (0-based). */
export function columnOf(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readXlsx(z: Archive): SheetPreview[] {
  const shared: string[] = [];
  for (const si of elements(z.text("xl/sharedStrings.xml") ?? "", "si")) shared.push(texts(si.body, "t").slice(0, OFFICE_LIMITS.cellChars));
  const r = rels(z.text("xl/_rels/workbook.xml.rels"));
  const sheets: { name: string; target: string }[] = [];
  for (const t of tags(z.text("xl/workbook.xml") ?? "", "sheet")) {
    if (sheets.length >= OFFICE_LIMITS.sheets) break;
    sheets.push({ name: unxml(attr(t, "name") ?? "Sheet").slice(0, OFFICE_LIMITS.cellChars), target: r.get(attr(t, "r:id") ?? "") ?? "" });
  }
  const room = new Room();
  let full = false;
  return sheets.map(({ name, target }) => {
    const xml = target ? z.text(resolve("xl/", target)) ?? "" : "";
    const rows: string[][] = [];
    let total = 0;
    for (const row of elements(xml, "row")) {
      total++;
      if (full || rows.length >= OFFICE_LIMITS.rows) continue;
      const index = Number(attr(row.attrs, "r") ?? rows.length + 1) - 1;
      const line: string[] = [];
      for (const c of elements(row.body, "c")) {
        const col = columnOf(attr(c.attrs, "r") ?? "");
        if (col >= OFFICE_LIMITS.cols) continue;
        const type = attr(c.attrs, "t");
        const v = first(c.body, "v")?.body;
        let value = "";
        if (type === "s") value = v ? shared[Number(v)] ?? "" : "";
        else if (type === "inlineStr") value = texts(c.body, "t");
        else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
        else value = v === undefined ? "" : unxml(v);
        while (line.length < col) line.push("");
        line[col] = value.slice(0, OFFICE_LIMITS.cellChars);
      }
      while (rows.length < Math.min(index, OFFICE_LIMITS.rows)) rows.push([]);
      if (rows.length >= OFFICE_LIMITS.rows) continue;
      if (room.take(line)) rows.push(line); else full = true;
    }
    return { name, rows, totalRows: total, truncated: total > rows.length };
  });
}

function readDocx(z: Archive): NonNullable<OfficePreview["blocks"]> {
  const xml = z.text("word/document.xml") ?? "";
  const from = xml.indexOf("<w:body>"), to = xml.lastIndexOf("</w:body>");
  const body = from >= 0 && to >= from + 8 ? xml.slice(from + 8, to) : xml;
  const blocks: NonNullable<OfficePreview["blocks"]> = [];
  const para = (p: string) => texts(p.replace(/<w:tab\/>/g, "<w:t>\t</w:t>").replace(/<w:br\/>/g, "<w:t>\n</w:t>"), "w:t");
  const tables = new Finder(body, "w:tbl"), paragraphs = new Finder(body, "w:p"), room = new Room();
  for (let at = 0; blocks.length < OFFICE_LIMITS.blocks;) {
    const table = tables.next(at), p = paragraphs.next(at);
    const next = table && (!p || table.start < p.start) ? table : p;
    if (!next) break;
    at = next.end;
    if (next === table) {
      const rows: string[][] = [];
      for (const tr of elements(next.body, "w:tr")) {
        if (rows.length >= OFFICE_LIMITS.rows) break;
        const line: string[] = [];
        for (const tc of elements(tr.body, "w:tc")) { const lines: string[] = []; for (const q of elements(tc.body, "w:p")) if (tc.body[q.end - 2] !== "/") lines.push(para(q.body)); line.push(lines.join("\n")); } // <w:p/> gives no line
        if (!room.take(line)) break;
        rows.push(line);
      }
      blocks.push({ type: "table", rows });
      continue;
    }
    const text = para(next.body);
    if (!text.trim()) continue;
    if (!room.take(text)) break;
    const style = /<w:pStyle w:val="([^"]+)"/.exec(next.body)?.[1] ?? "";
    const level = /^(?:Heading|Titre)(\d)$/i.exec(style)?.[1] ?? (/^Title$/i.test(style) ? "1" : null);
    blocks.push(level ? { type: "heading", level: Math.min(4, Number(level)), text } : { type: "paragraph", text });
  }
  return blocks;
}

function readPptx(z: Archive): NonNullable<OfficePreview["slides"]> {
  const r = rels(z.text("ppt/_rels/presentation.xml.rels"));
  let targets: string[] = [];
  for (const t of tags(z.text("ppt/presentation.xml") ?? "", "p:sldId")) { const to = r.get(attr(t, "r:id") ?? ""); if (to) targets.push(resolve("ppt/", to)); }
  if (!targets.length) targets = z.names().filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a.slice(16))?.[0]) - Number(/\d+/.exec(b.slice(16))?.[0]));
  const room = new Room();
  const paragraphs = (xml: string) => { const out: string[] = []; for (const p of elements(xml, "a:p")) if (xml[p.end - 2] !== "/") out.push(texts(p.body, "a:t")); return out; };
  return targets.slice(0, OFFICE_LIMITS.slides).map((t, i) => {
    const xml = z.text(t) ?? "";
    const lines = paragraphs(xml).map((l) => l.trim()).filter((l) => l && room.take(l));
    let title = lines[0] ?? "";
    for (const shape of elements(xml, "p:sp")) if (/<p:ph type="(?:title|ctrTitle)"/.test(shape.body)) { const named = paragraphs(shape.body).join(" ").trim(); if (room.take(named)) title = named; break; }
    return { n: i + 1, title, lines: lines.filter((l, j) => !(j === 0 && l === title)) };
  });
}

/** The preview of an Office file from its bytes; `ext` from the file name (xlsx, xlsm, docx, docm, pptx, pptm). */
export function officePreview(buf: Buffer, ext: string): OfficePreview {
  const z = new Archive(buf);
  const e = ext.toLowerCase();
  const macros = z.names().some((n) => /vbaProject\.bin$/i.test(n));
  if (e === "xlsx" || e === "xlsm") return { kind: "xlsx", macros, sheets: readXlsx(z) };
  if (e === "docx" || e === "docm") return { kind: "docx", macros, blocks: readDocx(z) };
  if (e === "pptx" || e === "pptm") return { kind: "pptx", macros, slides: readPptx(z) };
  throw new OfficeError("Only Word, Excel and PowerPoint files (.docx, .xlsx, .pptx) can be previewed.");
}
export const OFFICE_EXT = /\.(xlsx|xlsm|docx|docm|pptx|pptm)$/i;
