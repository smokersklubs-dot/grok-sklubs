/**
 * Client quote (« devis client ») as a clean French PDF — the document that may leave the house.
 *
 * Safety by construction: the input type carries ONLY selling prices and client-facing text. There is no field
 * for a factory price, an internal cost, transport/duty amounts or a margin, so none of them can reach the page
 * (the bot tool in agent/tools-quote.ts also refuses such fields if a caller tries to pass them). Amounts are
 * recomputed here from quantity × selling unit price; a caller-supplied total is never trusted.
 * The VAT rate is never guessed: without it the quote shows the HT total and says VAT is on top, rate to confirm.
 *
 * The PDF is a small hand-written PDF 1.4 (same house style as design-export.ts): A4, Helvetica, WinAnsi text
 * (French accents and €), selectable text, no outside library, no network.
 */

export interface ClientQuoteItem {
  /** Client-facing description, e.g. « Boîtes rigides personnalisées 200 × 150 × 80 mm, pelliculage mat, dorure logo ». */
  description: string;
  quantity: number;
  /** Selling price of one piece, HT. This is the price the client pays — never an internal cost. */
  unitPrice: number;
  /** Optional client-facing detail lines (specification, finish, packing…). */
  details?: string[];
}

export interface ClientQuoteInput {
  sellerName: string;
  sellerLines?: string[]; // address, SIRET, contact… as the owner wants them printed
  clientName: string;
  clientLines?: string[];
  quoteNumber?: string;
  /** ISO date YYYY-MM-DD; defaults to today. */
  date?: string;
  validityDays?: number;
  items: ClientQuoteItem[];
  /** VAT rate in percent, only if the owner gave it. Absent = « TVA en sus, taux à confirmer ». */
  vatRatePct?: number | null;
  /** True when the selling price already includes transport and customs duty (stated, amounts never shown). */
  transportAndDutyIncluded?: boolean;
  deliveryNote?: string;
  paymentTerms?: string;
  notes?: string[];
  currency?: string; // default €
}

export interface ClientQuoteTotals { ht: number; vat: number | null; ttc: number | null; lines: { item: ClientQuoteItem; total: number }[] }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** French money: 1 365,00 € (narrow spaces become plain spaces so WinAnsi can print them). */
export const eur = (n: number, cur = "€") => `${r2(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ${cur}`;
const qty = (n: number) => (Number.isInteger(n) ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") : String(n).replace(".", ","));

/** Validates and totals a client quote. Throws Error with a plain French reason when something is missing. */
export function clientQuoteTotals(input: ClientQuoteInput): ClientQuoteTotals {
  if (!input.sellerName?.trim()) throw new Error("Nom de l'émetteur manquant.");
  if (!input.clientName?.trim()) throw new Error("Nom du client manquant.");
  if (!Array.isArray(input.items) || !input.items.length) throw new Error("Le devis n'a aucune ligne.");
  if (input.items.length > 40) throw new Error("Trop de lignes (40 maximum).");
  const lines = input.items.map((item) => {
    if (!item.description?.trim()) throw new Error("Une ligne n'a pas de description.");
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) throw new Error(`Quantité invalide pour « ${item.description} ».`);
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) throw new Error(`Prix de vente invalide pour « ${item.description} ».`);
    return { item, total: r2(item.quantity * item.unitPrice) };
  });
  const ht = r2(lines.reduce((s, l) => s + l.total, 0));
  const rate = input.vatRatePct ?? null;
  if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) throw new Error("Taux de TVA invalide.");
  const vat = rate === null ? null : r2(ht * rate / 100);
  return { ht, vat, ttc: vat === null ? null : r2(ht + vat), lines };
}

const frDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

/** Every line of text printed on the quote, in order — the exact content, checkable without parsing the PDF. */
export function clientQuoteText(input: ClientQuoteInput): string[] {
  const t = clientQuoteTotals(input);
  const cur = input.currency?.trim() || "€";
  const date = input.date?.trim() || new Date().toISOString().slice(0, 10);
  const out: string[] = [input.sellerName.trim(), ...(input.sellerLines ?? []), "DEVIS"];
  if (input.quoteNumber?.trim()) out.push(`N° ${input.quoteNumber.trim()}`);
  out.push(`Date : ${frDate(date)}`);
  if (input.validityDays) out.push(`Validité : ${input.validityDays} jours`);
  out.push("Client :", input.clientName.trim(), ...(input.clientLines ?? []));
  for (const { item, total } of t.lines) {
    out.push(item.description.trim(), ...(item.details ?? []).map((d) => `  ${d}`));
    out.push(`${qty(item.quantity)} × ${eur(item.unitPrice, cur)} HT = ${eur(total, cur)} HT`);
  }
  out.push(`Total HT : ${eur(t.ht, cur)}`);
  if (t.vat !== null) out.push(`TVA (${String(input.vatRatePct).replace(".", ",")} %) : ${eur(t.vat, cur)}`, `Total TTC : ${eur(t.ttc!, cur)}`);
  else out.push("TVA en sus, taux à confirmer.");
  if (input.transportAndDutyIncluded) out.push("Transport et droits de douane inclus dans le prix.");
  if (input.deliveryNote?.trim()) out.push(`Délai : ${input.deliveryNote.trim()}`);
  if (input.paymentTerms?.trim()) out.push(`Paiement : ${input.paymentTerms.trim()}`);
  out.push(...(input.notes ?? []));
  out.push("Bon pour accord (date et signature) :");
  return out;
}

// ── PDF ──────────────────────────────────────────────────────────────────────
// WinAnsi (CP1252) bytes for the characters French text needs beyond Latin-1.
const WINANSI: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };
function winAnsi(s: string): Buffer {
  const bytes: number[] = [];
  for (const ch of s.replace(/[\u00a0\u202f]/g, " ")) {
    const code = ch.codePointAt(0)!;
    if (code < 0x100) bytes.push(code);
    else if (WINANSI[ch] !== undefined) bytes.push(WINANSI[ch]!);
    else bytes.push(0x3f); // « ? » rather than a broken byte
  }
  return Buffer.from(bytes);
}
const pdfString = (s: string) => Buffer.concat([Buffer.from("("), winAnsi(s.replace(/([()\\])/g, "\\$1")), Buffer.from(")")]);

interface DrawLine { text: string; x: number; y: number; size: number; bold?: boolean; right?: boolean }
const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 56; // A4 in points
/** Rough Helvetica width (0.52 em average) — only used to right-align amounts. */
const textWidth = (s: string, size: number) => s.length * size * 0.52;

function wrap(s: string, maxChars: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > maxChars) { lines.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

/** Lays the quote out on A4 pages (header, client, item table, totals, conditions, signature). */
function layout(input: ClientQuoteInput): DrawLine[][] {
  const t = clientQuoteTotals(input);
  const cur = input.currency?.trim() || "€";
  const date = input.date?.trim() || new Date().toISOString().slice(0, 10);
  const pages: DrawLine[][] = [[]];
  let y = PAGE_H - MARGIN;
  const page = () => pages[pages.length - 1]!;
  const add = (text: string, opts: Partial<DrawLine> = {}) => {
    const size = opts.size ?? 10.5;
    if (y < MARGIN + 30) { pages.push([]); y = PAGE_H - MARGIN; }
    page().push({ text, x: opts.x ?? MARGIN, y, size, bold: opts.bold, right: opts.right });
    y -= opts.size ? size * 1.45 : 15;
  };
  const gap = (h: number) => { y -= h; };

  add(input.sellerName.trim(), { size: 15, bold: true });
  for (const l of input.sellerLines ?? []) add(l, { size: 9.5 });
  gap(14);
  add("DEVIS", { size: 20, bold: true });
  const meta = [input.quoteNumber?.trim() ? `N° ${input.quoteNumber.trim()}` : "", `Date : ${frDate(date)}`, input.validityDays ? `Validité : ${input.validityDays} jours` : ""].filter(Boolean).join("   ·   ");
  add(meta, { size: 10 });
  gap(12);
  add("Client :", { size: 10, bold: true });
  add(input.clientName.trim(), { size: 11.5, bold: true });
  for (const l of input.clientLines ?? []) add(l, { size: 9.5 });
  gap(16);
  add("Description", { size: 9, bold: true });
  page().push({ text: "Montant HT", x: PAGE_W - MARGIN, y: y + 13.05, size: 9, bold: true, right: true });
  gap(2);
  for (const { item, total } of t.lines) {
    for (const l of wrap(item.description.trim(), 78)) add(l, { size: 10.5 });
    for (const d of item.details ?? []) for (const l of wrap(d, 84)) add(`  ${l}`, { size: 9 });
    add(`${qty(item.quantity)} × ${eur(item.unitPrice, cur)} HT`, { size: 10 });
    page().push({ text: eur(total, cur), x: PAGE_W - MARGIN, y: y + 14.5, size: 10.5, right: true });
    gap(6);
  }
  gap(8);
  const totalLine = (label: string, amount: string, bold = false, size = 11) => {
    add(label, { size, bold });
    page().push({ text: amount, x: PAGE_W - MARGIN, y: y + size * 1.45, size, bold, right: true });
  };
  totalLine("Total HT", eur(t.ht, cur));
  if (t.vat !== null) {
    totalLine(`TVA (${String(input.vatRatePct).replace(".", ",")} %)`, eur(t.vat, cur));
    totalLine("Total TTC", eur(t.ttc!, cur), true, 13);
  } else add("TVA en sus, taux à confirmer.", { size: 10 });
  gap(12);
  if (input.transportAndDutyIncluded) add("Transport et droits de douane inclus dans le prix.", { size: 10 });
  if (input.deliveryNote?.trim()) for (const l of wrap(`Délai : ${input.deliveryNote.trim()}`, 92)) add(l, { size: 10 });
  if (input.paymentTerms?.trim()) for (const l of wrap(`Paiement : ${input.paymentTerms.trim()}`, 92)) add(l, { size: 10 });
  for (const n of input.notes ?? []) for (const l of wrap(n, 92)) add(l, { size: 9.5 });
  gap(26);
  add("Bon pour accord (date et signature) :", { size: 10 });
  return pages;
}

/** Builds the client quote PDF. Only selling prices are printed — see the module header. */
export function buildClientQuotePdf(input: ClientQuoteInput): Buffer {
  const pages = layout(input);
  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Buffer | string) => { const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b; chunks.push(buf); size += buf.length; };
  const obj = (n: number, body: (Buffer | string)[]) => { offsets[n] = size; push(`${n} 0 obj\n`); body.forEach(push); push("\nendobj\n"); };
  push("%PDF-1.4\n%âãÏÓ\n");
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`]);
  obj(3, ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]);
  const boldN = 4 + pages.length * 2;
  pages.forEach((lines, i) => {
    const pageN = 4 + i * 2, contentN = pageN + 1;
    obj(pageN, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 ${boldN} 0 R >> >> /Contents ${contentN} 0 R >>`]);
    const ops: Buffer[] = [];
    for (const l of lines) {
      const x = l.right ? l.x - textWidth(l.text, l.size) : l.x;
      ops.push(Buffer.from(`BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${x.toFixed(1)} ${l.y.toFixed(1)} Td `), pdfString(l.text), Buffer.from(" Tj ET\n"));
    }
    const stream = Buffer.concat(ops);
    obj(contentN, [`<< /Length ${stream.length} >>\nstream\n`, stream, "\nendstream"]);
  });
  obj(boldN, ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"]);
  const infoN = boldN + 1;
  const title = `Devis${input.quoteNumber?.trim() ? " " + input.quoteNumber.trim() : ""} — ${input.clientName.trim()}`;
  obj(infoN, ["<< /Title ", pdfString(title), " /Producer (Sklubot) >>"]);
  const xref = size;
  push(`xref\n0 ${infoN + 1}\n0000000000 65535 f \n`);
  for (let k = 1; k <= infoN; k++) push(`${String(offsets[k]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${infoN + 1} /Root 1 0 R /Info ${infoN} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
