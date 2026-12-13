/**
 * Design Studio (DS04): exports, each one VERIFIED before it is handed out (never a file that only looks like it):
 *  - SVG: the drawing itself (design-svg.ts), parsed back by sharp (librsvg) to check it renders at the right size;
 *  - PNG: the SVG rendered by sharp, then read back (signature, width, height);
 *  - PDF: one page per design page (presentations), each page a JPEG drawn by sharp inside a small PDF 1.4 written here
 *    (objects, xref table, trailer); checked by re-reading the header, the page count, the xref offsets and %%EOF;
 *  - HTML: a standalone page (web designs, motion: the animation runs in the page), checked for its doctype and drawing;
 *  - PPTX: Office Open XML written with the house zip writer (zipwrite.ts): one slide per page holding the page's PNG
 *    (a picture deck: faithful, not editable text). Checked by reading the zip back (entries, content types, slides).
 * No outside library beyond sharp (already a server dependency) and no network.
 */
import sharp from "sharp";
import { inflateRawSync } from "node:zlib";
import { escapeXml, pageSvg, type DesignDocData } from "./design-svg.js";
import { writeZip } from "./zipwrite.js";

export const EXPORT_FORMATS = ["png", "svg", "pdf", "html", "pptx"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const isExportFormat = (v: unknown): v is ExportFormat => typeof v === "string" && (EXPORT_FORMATS as readonly string[]).includes(v);
export const MIME: Record<ExportFormat, string> = {
  png: "image/png", svg: "image/svg+xml", pdf: "application/pdf", html: "text/html; charset=utf-8",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export interface ExportResult { bytes: Buffer; mime: string; ext: ExportFormat; check: string }
export class ExportCheckError extends Error {}

/** Longest side of a raster export (PNG, PDF and PPTX pictures). */
export const RASTER_MAX = 4096;
const scaleFor = (doc: DesignDocData, scale = 1) => Math.max(0.1, Math.min(scale, RASTER_MAX / Math.max(doc.width, doc.height)));

export async function renderPng(doc: DesignDocData, page = 0, scale = 1): Promise<Buffer> {
  const s = scaleFor(doc, scale);
  return sharp(Buffer.from(pageSvg(doc, page)), { density: 72 * s, limitInputPixels: false }).resize(Math.round(doc.width * s), Math.round(doc.height * s)).png().toBuffer();
}
async function renderJpeg(doc: DesignDocData, page: number): Promise<Buffer> {
  const s = scaleFor(doc, 2);
  return sharp(Buffer.from(pageSvg(doc, page)), { density: 72 * s }).resize(Math.round(doc.width * s), Math.round(doc.height * s)).flatten({ background: "#ffffff" }).jpeg({ quality: 90 }).toBuffer();
}

// ── PDF ──────────────────────────────────────────────────────────────────────
/** A PDF with one picture per page, sized like the design (1 px = 0.75 pt). */
export function writeImagePdf(pages: { jpeg: Buffer; pxW: number; pxH: number; w: number; h: number }[], title: string): Buffer {
  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Buffer | string) => { const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b; chunks.push(buf); size += buf.length; };
  const obj = (n: number, body: (Buffer | string)[]) => { offsets[n] = size; push(`${n} 0 obj\n`); body.forEach(push); push("\nendobj\n"); };
  push("%PDF-1.4\n%âãÏÓ\n");
  const count = pages.length;
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${count} >>`]);
  pages.forEach((p, i) => {
    const pageN = 3 + i * 3, imgN = pageN + 1, contentN = pageN + 2;
    const W = Math.round(p.w * 0.75 * 100) / 100, H = Math.round(p.h * 0.75 * 100) / 100;
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(pageN, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgN} 0 R >> >> /Contents ${contentN} 0 R >>`]);
    obj(imgN, [`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, "\nendstream"]);
    obj(contentN, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
  });
  const infoN = 3 + count * 3;
  const safeTitle = title.replace(/[^\x20-\x7e]/g, "?").replace(/[()\\]/g, "\\$&").slice(0, 100);
  obj(infoN, [`<< /Title (${safeTitle}) /Producer (Sklubot Design Studio) >>`]);
  const xref = size;
  push(`xref\n0 ${infoN + 1}\n0000000000 65535 f \n`);
  for (let k = 1; k <= infoN; k++) push(`${String(offsets[k]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${infoN + 1} /Root 1 0 R /Info ${infoN} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

/** Re-reads a PDF written above: header, %%EOF, startxref pointing at "xref", each object offset, the page count. */
export function checkPdf(buf: Buffer): { pages: number } {
  const text = buf.toString("latin1");
  if (!text.startsWith("%PDF-1.")) throw new ExportCheckError("pdf header");
  if (!/%%EOF\s*$/.test(text)) throw new ExportCheckError("pdf end");
  const sx = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text);
  if (!sx || text.slice(Number(sx[1]), Number(sx[1]) + 4) !== "xref") throw new ExportCheckError("pdf xref");
  const table = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(text.slice(Number(sx[1])));
  if (!table) throw new ExportCheckError("pdf table");
  table[2].trim().split("\n").slice(1).forEach((l, i) => {
    const off = Number(l.slice(0, 10));
    if (!text.startsWith(`${i + 1} 0 obj`, off)) throw new ExportCheckError(`pdf object ${i + 1}`);
  });
  const count = /\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(text);
  const pages = (text.match(/\/Type \/Page /g) ?? []).length;
  if (!count || Number(count[1]) !== pages || !pages) throw new ExportCheckError("pdf pages");
  return { pages };
}

// ── PPTX ─────────────────────────────────────────────────────────────────────
const EMU = 9525; // per pixel at 96 dpi
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A picture deck: one slide per page, the page's PNG filling the slide. */
export function writePptx(slides: Buffer[], w: number, h: number, title: string): Buffer {
  const cx = Math.round(w * EMU), cy = Math.round(h * EMU);
  const files: { name: string; data: string | Buffer }[] = [];
  const over = slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("");
  files.push({ name: "[Content_Types].xml", data: `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${over}</Types>` });
  files.push({ name: "_rels/.rels", data: `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` });
  files.push({ name: "docProps/core.xml", data: `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title><dc:creator>Sklubot Design Studio</dc:creator></cp:coreProperties>` });
  const ids = slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
  files.push({ name: "ppt/presentation.xml", data: `${X}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="${cy}" cy="${cx}"/></p:presentation>` });
  files.push({ name: "ppt/_rels/presentation.xml.rels", data: `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>${slides.map((_, i) => `<Relationship Id="rId${i + 2}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join("")}<Relationship Id="rId${slides.length + 2}" Type="${REL}/theme" Target="theme/theme1.xml"/></Relationships>` });
  const tree = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
  files.push({ name: "ppt/slideMasters/slideMaster1.xml", data: `${X}<p:sldMaster ${NS}>${tree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>` });
  files.push({ name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/></Relationships>` });
  files.push({ name: "ppt/slideLayouts/slideLayout1.xml", data: `${X}<p:sldLayout ${NS} type="blank">${tree}</p:sldLayout>` });
  files.push({ name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>` });
  const clr = (n: string, v: string) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  const scheme = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"].map((k, i) => clr(k, i % 2 ? "FFFFFF" : "1B2F5C")).join("");
  const font = '<a:latin typeface="Inter"/><a:ea typeface=""/><a:cs typeface=""/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>';
  files.push({ name: "ppt/theme/theme1.xml", data: `${X}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Sklubot"><a:themeElements><a:clrScheme name="Sklubot">${scheme}</a:clrScheme><a:fontScheme name="Sklubot"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Sklubot"><a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst><a:lnStyleLst>${ln}${ln}${ln}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>` });
  slides.forEach((png, i) => {
    files.push({ name: `ppt/slides/slide${i + 1}.xml`, data: `${X}<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${i + 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld></p:sld>` });
    files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/image" Target="../media/image${i + 1}.png"/></Relationships>` });
    files.push({ name: `ppt/media/image${i + 1}.png`, data: png });
  });
  return writeZip(files.map((f) => ({ ...f, mtime: new Date(1980, 0, 1) })));
}

/** Reads a zip's central directory back (names and their data), enough to check what we wrote. */
export function readZip(buf: Buffer): Map<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new ExportCheckError("zip end");
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new ExportCheckError("zip directory");
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    out.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw));
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

export function checkPptx(buf: Buffer, slides: number): void {
  const z = readZip(buf);
  for (const need of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/slideMasters/slideMaster1.xml", "ppt/theme/theme1.xml"]) if (!z.has(need)) throw new ExportCheckError(`pptx ${need}`);
  for (let i = 1; i <= slides; i++) {
    if (!z.has(`ppt/slides/slide${i}.xml`)) throw new ExportCheckError(`pptx slide ${i}`);
    const png = z.get(`ppt/media/image${i}.png`);
    if (!png || png.readUInt32BE(0) !== 0x89504e47) throw new ExportCheckError(`pptx image ${i}`);
  }
  if ((z.get("ppt/presentation.xml")!.toString().match(/<p:sldId /g) ?? []).length !== slides) throw new ExportCheckError("pptx count");
}

/** A standalone HTML page showing every page of the design (web, motion), animations kept. */
export function designHtml(doc: DesignDocData, title: string, lang = "fr"): string {
  const pages = doc.pages.map((_, i) => `<section aria-label="${escapeXml(doc.pages[i].name)}">${pageSvg(doc, i, { animate: true })}</section>`).join("\n");
  return `<!doctype html>\n<html lang="${escapeXml(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeXml(title)}</title>`
    + `<style>body{margin:0;background:#f4f4f7;display:grid;gap:24px;padding:24px;justify-items:center;font-family:system-ui,sans-serif}section{width:min(100%,${doc.width}px)}section svg{width:100%;height:auto;display:block;border-radius:12px;box-shadow:0 8px 32px rgba(27,47,92,.12)}</style></head>`
    + `<body>\n${pages}\n<!-- Made with Sklubot Design Studio -->\n</body></html>\n`;
}

/** One verified export. `page`: the page for PNG and SVG (PDF, HTML and PPTX take every page). */
export async function exportDesign(doc: DesignDocData, format: ExportFormat, title: string, page = 0, scale = 1): Promise<ExportResult> {
  const idx = Math.max(0, Math.min(doc.pages.length - 1, page));
  if (format === "svg") {
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n${pageSvg(doc, idx, { animate: true, title })}`;
    const meta = await sharp(Buffer.from(svg)).metadata();
    if (meta.format !== "svg" || meta.width !== Math.round(doc.width) || meta.height !== Math.round(doc.height)) throw new ExportCheckError("svg size");
    return { bytes: Buffer.from(svg), mime: MIME.svg, ext: "svg", check: `svg ${meta.width}x${meta.height}` };
  }
  if (format === "png") {
    const png = await renderPng(doc, idx, scale);
    const meta = await sharp(png).metadata();
    if (png.readUInt32BE(0) !== 0x89504e47 || meta.format !== "png" || !meta.width || !meta.height) throw new ExportCheckError("png");
    if (Math.abs(meta.width / meta.height - doc.width / doc.height) > 0.02) throw new ExportCheckError("png ratio");
    return { bytes: png, mime: MIME.png, ext: "png", check: `png ${meta.width}x${meta.height}` };
  }
  if (format === "pdf") {
    const pages = [];
    for (let i = 0; i < doc.pages.length; i++) {
      const jpeg = await renderJpeg(doc, i);
      const m = await sharp(jpeg).metadata();
      pages.push({ jpeg, pxW: m.width!, pxH: m.height!, w: doc.width, h: doc.height });
    }
    const pdf = writeImagePdf(pages, title);
    const { pages: count } = checkPdf(pdf);
    if (count !== doc.pages.length) throw new ExportCheckError("pdf count");
    return { bytes: pdf, mime: MIME.pdf, ext: "pdf", check: `pdf ${count} page(s)` };
  }
  if (format === "html") {
    const html = designHtml(doc, title);
    if (!html.startsWith("<!doctype html>") || (html.match(/<svg /g) ?? []).length !== doc.pages.length) throw new ExportCheckError("html");
    return { bytes: Buffer.from(html), mime: MIME.html, ext: "html", check: `html ${doc.pages.length} page(s)` };
  }
  const slides: Buffer[] = [];
  for (let i = 0; i < doc.pages.length; i++) slides.push(await renderPng(doc, i, 1));
  const pptx = writePptx(slides, doc.width, doc.height, title);
  checkPptx(pptx, slides.length);
  return { bytes: pptx, mime: MIME.pptx, ext: "pptx", check: `pptx ${slides.length} slide(s)` };
}
