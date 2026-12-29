// Minimal PDF writer for the Design Studio export: one JPEG picture per page, no library, no network.
// Pure functions (no DOM) so the structure is checked by tests.
export interface PdfPage { jpeg: Uint8Array; /** Size of the picture in pixels. */ width: number; height: number }

/** Width and height of a JPEG, read from its start-of-frame marker. Throws on anything that is not a baseline/progressive JPEG. */
export function jpegSize(b: Uint8Array): { width: number; height: number } {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw Error("Not a JPEG");
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  throw Error("JPEG size not found");
}
export function dataUrlBytes(url: string): Uint8Array {
  const m = url.match(/^data:[^;,]+;base64,(.*)$/);
  if (!m) throw Error("Not a base64 data URL");
  const bin = atob(m[1]); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export type PrintDpi = 96|150|300;
export type PrintOptions = { dpi: PrintDpi; bleedMm: 0|3 };
export const DEFAULT_PRINT_OPTIONS: Readonly<PrintOptions> = Object.freeze({dpi:96,bleedMm:0});
/** Rounded raster dimensions: no invented pixels. Bleed presets are the entire artwork incl. the outside 3 mm. */
export const PRINT_FORMATS: readonly ({name:string;width:number;height:number}&PrintOptions)[] = [
  {name:"A4 · 300 dpi",width:2480,height:3508,dpi:300,bleedMm:0},
  {name:"A4 + 3 mm · 300 dpi",width:2551,height:3579,dpi:300,bleedMm:3},
  {name:"A5 · 300 dpi",width:1748,height:2480,dpi:300,bleedMm:0},
  {name:"A5 + 3 mm · 300 dpi",width:1819,height:2551,dpi:300,bleedMm:3},
];
export function printDefaults(width:number,height:number):PrintOptions{
  const found=PRINT_FORMATS.find(p=>p.width===width&&p.height===height);
  return found?{dpi:found.dpi,bleedMm:found.bleedMm}:{...DEFAULT_PRINT_OPTIONS};
}
/** A page's physical size is derived from its real raster dimensions, not added resolution. */
export function pdfPageGeometry(width:number,height:number,options:PrintOptions=DEFAULT_PRINT_OPTIONS) {
  if(![width,height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=8000)||width*height>16_000_000)throw Error("Invalid PDF page dimensions");
  if(![96,150,300].includes(options.dpi)||![0,3].includes(options.bleedMm))throw Error("Invalid print resolution or bleed");
  const widthPt=width*72/options.dpi,heightPt=height*72/options.dpi,bleedPt=options.bleedMm*72/25.4;
  if(2*bleedPt>=Math.min(widthPt,heightPt))throw Error("PDF page too small for bleed");
  const widthMm=width*25.4/options.dpi,heightMm=height*25.4/options.dpi;
  return {widthPt,heightPt,widthMm,heightMm,trimWidthMm:widthMm-2*options.bleedMm,trimHeightMm:heightMm-2*options.bleedMm,bleedPt};
}
const pt=(n:number)=>+n.toFixed(4);
/** Raster RGB PDF; DPI changes physical page size only. Bleed marks a trim box inside artwork already present. */
export function buildPdf(pages: PdfPage[],options:PrintOptions=DEFAULT_PRINT_OPTIONS): Uint8Array {
  if (!pages.length) throw Error("No page");
  const enc = new TextEncoder(); const chunks: Uint8Array[] = []; const offsets: number[] = []; let len = 0;
  const put = (v: string | Uint8Array) => { const b = typeof v === "string" ? enc.encode(v) : v; chunks.push(b); len += b.length; };
  const obj = (n: number, body: string | Uint8Array[]) => { offsets[n] = len; put(`${n} 0 obj\n`); if (typeof body === "string") put(body); else body.forEach(put); put("\nendobj\n"); };
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  // Objects: 1 catalog, 2 pages tree, then per page: page, content, image.
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const actual=jpegSize(p.jpeg);if(actual.width!==p.width||actual.height!==p.height)throw Error("JPEG dimensions do not match page dimensions");
    const g=pdfPageGeometry(p.width,p.height,options), n=3+i*3,w=pt(g.widthPt),h=pt(g.heightPt);
    const boxes=options.bleedMm?` /BleedBox [0 0 ${w} ${h}] /TrimBox [${pt(g.bleedPt)} ${pt(g.bleedPt)} ${pt(g.widthPt-g.bleedPt)} ${pt(g.heightPt-g.bleedPt)}]`:"";
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}]${boxes} /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(n + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    obj(n + 2, [enc.encode(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`), p.jpeg, enc.encode("\nendstream")]);
  });
  const count = 3 + pages.length * 3, xref = len;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) put(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
