import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Client quote PDF (clientquote.ts + agent/tools-quote.ts) on the fictional France–China case:
// 500 rigid boxes sold 2,73 € HT each (the selling price after the internal quote check).
// The internal numbers of that case — factory 1,20 €, cost 819 €, margin 40 % — must never appear.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-devis-"));
process.env.SESSION_SECRET = "test-secret-for-client-quote";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { buildClientQuotePdf, clientQuoteText, clientQuoteTotals } = await import("../src/clientquote.js");
const { checkPdf } = await import("../src/design-export.js");
const { quoteTools } = await import("../src/agent/tools-quote.js");
const { users, bots } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { attachmentAt, readLibraryFile } = await import("../src/computer.js");

const input = {
  sellerName: "SKLUBS Packaging",
  sellerLines: ["12 rue des Ateliers, 75011 Paris"],
  clientName: "Maison Exemple",
  quoteNumber: "DEV-2026-001",
  date: "2026-12-28",
  validityDays: 30,
  items: [{
    description: "Boîtes rigides personnalisées 200 × 150 × 80 mm",
    details: ["Pelliculage mat, dorure logo"],
    quantity: 500,
    unitPrice: 2.73,
  }],
  transportAndDutyIncluded: true,
  deliveryNote: "4 à 5 semaines après validation du BAT",
  paymentTerms: "50 % à la commande, solde avant expédition",
};

/** The text actually printed in the PDF: WinAnsi bytes of the Tj strings, € restored. */
function pdfText(pdf: Buffer): string {
  return pdf.toString("latin1").replace(/\x80/g, "€");
}

test("totals are recomputed from selling prices; VAT is never guessed", () => {
  const t = clientQuoteTotals(input);
  assert.equal(t.ht, 1365);
  assert.equal(t.vat, null);
  assert.equal(t.ttc, null);
  const withVat = clientQuoteTotals({ ...input, vatRatePct: 20 });
  assert.equal(withVat.vat, 273);
  assert.equal(withVat.ttc, 1638);
  assert.throws(() => clientQuoteTotals({ ...input, items: [] }), /aucune ligne/);
  assert.throws(() => clientQuoteTotals({ ...input, items: [{ description: "x", quantity: 0, unitPrice: 1 }] }), /Quantité/);
});

test("the PDF is a real one-page PDF and prints selling prices only", () => {
  const pdf = buildClientQuotePdf(input);
  assert.equal(checkPdf(pdf).pages, 1);
  const printed = pdfText(pdf);
  for (const expected of ["DEVIS", "DEV-2026-001", "Maison Exemple", "500", "2,73", "1 365,00", "TVA en sus", "Transport et droits de douane inclus", "Bon pour accord"]) {
    assert.ok(printed.includes(expected), `missing on the quote: ${expected}`);
  }
  // The internal side of the same case never reaches the client document.
  for (const forbidden of ["819", "1,20", "40 %", "marge", "Marge", "coût", "usine"]) {
    assert.ok(!printed.includes(forbidden), `internal leak on the quote: ${forbidden}`);
  }
  const text = clientQuoteText(input).join("\n");
  assert.match(text, /Total HT : 1 365,00 €/);
  assert.doesNotMatch(text, /819|marge/i);
});

test("with a stated VAT rate the quote shows HT, TVA and TTC", () => {
  const printed = pdfText(buildClientQuotePdf({ ...input, vatRatePct: 20 }));
  assert.ok(printed.includes("Total TTC"));
  assert.ok(printed.includes("1 638,00"));
  assert.ok(!printed.includes("TVA en sus"));
});

test("the tool refuses internal numbers instead of dropping them silently", async () => {
  const tool = quoteTools[0]!;
  const ctx = {} as never;
  for (const bad of [
    { seller_name: "S", client_name: "C", margin_percent: 40, items: [{ description: "x", quantity: 1, unit_price_ht: 2 }] },
    { seller_name: "S", client_name: "C", items: [{ description: "x", quantity: 1, unit_price_ht: 2, factory_price: 1.2 }] },
    { seller_name: "S", client_name: "C", transport_cost: 180, items: [{ description: "x", quantity: 1, unit_price_ht: 2 }] },
  ]) {
    const r = await tool.run(bad as never, ctx) as { content: string; isError?: boolean };
    assert.equal(r.isError, true);
    assert.match(r.content, /selling prices only/);
  }
});

test("the tool creates the PDF in the bot library and attaches it to the chat", async () => {
  const user = users.create("devis@example.com", "Devis", hashPassword("password123"), "fr");
  const bot = bots.create(user.id, { name: "Packaging" });
  const tool = quoteTools[0]!;
  const r = await tool.run({
    seller_name: input.sellerName, seller_lines: input.sellerLines, client_name: input.clientName,
    quote_number: input.quoteNumber, date: input.date, validity_days: 30,
    items: [{ description: input.items[0]!.description, details: input.items[0]!.details, quantity: 500, unit_price_ht: 2.73 }],
    transport_and_duty_included: true, delivery_note: input.deliveryNote, payment_terms: input.paymentTerms,
  } as never, { bot, user, depth: 0, signal: new AbortController().signal, thread: 0 } as never) as { content: string; isError?: boolean };
  assert.equal(r.isError, undefined, r.content);
  assert.match(r.content, /NOT been sent to the client/);
  const att = attachmentAt(bot.id, "devis/devis-DEV-2026-001.pdf");
  assert.ok(att, "the PDF is in the bot library");
  assert.equal(att!.mime, "application/pdf");
  const bytes = readLibraryFile(bot.id, att!.path);
  assert.equal(checkPdf(bytes).pages, 1);
  assert.ok(!pdfText(bytes).includes("819"));
});
