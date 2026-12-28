import { buildClientQuotePdf, clientQuoteText, type ClientQuoteInput } from "../clientquote.js";
import { botPathOf, checkLibraryUpload, storeBytes } from "../computer.js";
import { rows } from "../store.js";
import type { BuiltinTool } from "./tools.js";

/**
 * The client quote PDF (« devis client »): the only quote document that may leave the house.
 * It carries selling prices only. Internal numbers (factory price, internal cost, transport or duty amounts,
 * margin) have no field in the schema, and if a caller tries to pass one anyway the call is refused outright —
 * never silently dropped, so the model learns the boundary instead of believing the number was used.
 * The file lands in the bot's library and in the chat as an attachment; sending it to the client stays a
 * separate, approved step.
 */

const INTERNAL = /margin|marge|cost|cout|coût|factory|usine|purchase|achat|supplier|fournisseur|customs|douane|duty|transport_cost|internal|interne/i;

function findInternal(value: unknown, path = ""): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) { const hit = findInternal(value[i], `${path}[${i}]`); if (hit) return hit; }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // « transport_and_duty_included » is a yes/no statement for the client, not an amount: allowed.
      if (k !== "transport_and_duty_included" && INTERNAL.test(k)) return path ? `${path}.${k}` : k;
      const hit = findInternal(v, path ? `${path}.${k}` : k);
      if (hit) return hit;
    }
  }
  return null;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const strList = (v: unknown) => (Array.isArray(v) ? v.map(str).filter((s): s is string => !!s).slice(0, 12) : undefined);
const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

export const quoteTools: BuiltinTool[] = [
  {
    spec: {
      name: "client_quote_pdf",
      description: "Make the client quote (« devis client ») as a clean French PDF and put it in the chat as a file. SELLING PRICES ONLY: give each line's description, quantity and selling unit price HT. Never pass a factory price, an internal cost, transport or duty amounts, or a margin — the call is refused if you do; check the arithmetic first with quote_check and bring only the final selling price here. The VAT rate is never guessed: give vat_rate_percent only if the user stated it, otherwise the quote says VAT is on top, rate to confirm. This creates the file; it does not send it to the client.",
      inputSchema: { type: "object", properties: {
        seller_name: { type: "string", description: "Who issues the quote (company name)" },
        seller_lines: { type: "array", items: { type: "string" }, description: "Address, SIRET, contact lines to print under the seller name" },
        client_name: { type: "string", description: "Client name" },
        client_lines: { type: "array", items: { type: "string" }, description: "Client address lines" },
        quote_number: { type: "string", description: "Quote number, if the user uses one" },
        date: { type: "string", description: "Quote date YYYY-MM-DD (default today)" },
        validity_days: { type: "number", description: "How many days the quote stays valid, if stated" },
        items: { type: "array", description: "Quote lines, selling prices only", items: { type: "object", properties: {
          description: { type: "string", description: "Client-facing description (product, size, finish…)" },
          quantity: { type: "number" },
          unit_price_ht: { type: "number", description: "SELLING price of one piece, HT" },
          details: { type: "array", items: { type: "string" }, description: "Client-facing detail lines (specification, packing…)" },
        }, required: ["description", "quantity", "unit_price_ht"] } },
        vat_rate_percent: { type: "number", description: "VAT rate in percent, only if the user stated it" },
        transport_and_duty_included: { type: "boolean", description: "True if the selling price already includes transport and customs duty (stated on the quote, amounts never shown)" },
        delivery_note: { type: "string", description: "Delivery time as the client should read it" },
        payment_terms: { type: "string", description: "Payment terms as the client should read them" },
        notes: { type: "array", items: { type: "string" }, description: "Other client-facing notes" },
        currency: { type: "string", description: "Currency symbol (default €)" },
      }, required: ["seller_name", "client_name", "items"] },
    },
    activity: "saving", label: "Making a client quote", group: "tasks", audited: true,
    run: async (a, ctx) => {
      const internal = findInternal(a);
      if (internal) return { content: `Refused: « ${internal} » is an internal number. A client quote carries selling prices only — never a factory price, internal cost, transport or duty amount, or margin. Check the arithmetic with quote_check, then call again with only the final selling price.`, isError: true };
      const items = Array.isArray(a.items) ? a.items.map((it: any) => ({
        description: str(it?.description) ?? "",
        quantity: num(it?.quantity) ?? NaN,
        unitPrice: num(it?.unit_price_ht) ?? NaN,
        details: strList(it?.details),
      })) : [];
      const input: ClientQuoteInput = {
        sellerName: str(a.seller_name) ?? "",
        sellerLines: strList(a.seller_lines),
        clientName: str(a.client_name) ?? "",
        clientLines: strList(a.client_lines),
        quoteNumber: str(a.quote_number),
        date: str(a.date),
        validityDays: num(a.validity_days),
        items,
        vatRatePct: num(a.vat_rate_percent) ?? null,
        transportAndDutyIncluded: a.transport_and_duty_included === true,
        deliveryNote: str(a.delivery_note),
        paymentTerms: str(a.payment_terms),
        notes: strList(a.notes),
        currency: str(a.currency)?.slice(0, 4),
      };
      let pdf: Buffer;
      try {
        pdf = buildClientQuotePdf(input);
      } catch (e) {
        return { content: e instanceof Error ? e.message : "Devis impossible à générer.", isError: true };
      }
      checkLibraryUpload(ctx.bot.id, pdf.length, true);
      const slug = (input.quoteNumber || input.clientName).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "client";
      const file = storeBytes(ctx.bot.id, "devis", `devis-${slug}.pdf`, pdf);
      rows.append(ctx.bot, { kind: "message", role: "assistant", text: `Devis client${input.quoteNumber ? ` n° ${input.quoteNumber}` : ""} pour ${input.clientName} — prix de vente uniquement, prêt à envoyer après relecture.`, attachments: [file] }, ctx.thread || 0);
      return {
        content: [`Client quote PDF created: ${botPathOf(file.path)} (${file.size} bytes). It is in the chat as an attachment; it has NOT been sent to the client.`, "Exact text printed on it:", ...clientQuoteText(input)].join("\n"),
        summary: "Client quote PDF ready",
      };
    },
  },
];
