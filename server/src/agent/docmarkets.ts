import { LOCALES } from "../clientshared/locales.js";

/** Only market names and ISO codes, never documents or user queries, are cached. */
const names = new Map<string, string>();
const codes = new Set<string>();
const hanNames = new Map<string, string>();
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function init() {
  if (codes.size) return;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  // Use ICU's translated country names so existing free-text scopes continue to work in all product languages.
  for (const locale of LOCALES) {
    const regions = new Intl.DisplayNames(locale, { type: "region", fallback: "none" });
    for (const a of alphabet) for (const b of alphabet) {
      const code = a + b;
      const label = regions.of(code);
      if (!label || new Intl.Locale("und-" + code).region !== code || code === "ZZ" || code === "XA" || code === "XB" || code === "UN") continue;
      codes.add(code);
      const key = normalize(label);
      if (key.length >= 3 || /\p{Script=Han}/u.test(key)) names.set(key, code);
      if (/\p{Script=Han}/u.test(key)) hanNames.set(key, code);
    }
  }
  for (const [label, code] of [["uk", "GB"], ["usa", "US"], ["uae", "AE"]]) names.set(label, code);
}

export function countryCode(raw: string): string | null {
  init();
  const code = raw.trim().toUpperCase();
  return codes.has(code) ? code : names.get(normalize(raw)) ?? null;
}

/** Whole country names (longest first), or capitalised codes. Lower-case "de", "in", "us" etc. are words. In a question
 * (`withCodes` false) two capitals are words too: « HT » is a price without tax, not Haiti; « CA » a turnover. */
export function marketHints(raw: string, withCodes = true): Set<string> {
  const hints = new Set<string>();
  if (!raw) return hints;
  init();
  const words = normalize(raw).split(" ");
  for (let i = 0; i < words.length; i++) {
    for (let len = Math.min(9, words.length - i); len > 0; len--) {
      const name = words.slice(i, i + len).join(" ");
      const code = names.get(name);
      if (code) {
        hints.add(code);
        i += len - 1;
        break;
      }
    }
  }
  // Japanese/Chinese text often has no word boundaries.
  if (/\p{Script=Han}/u.test(raw)) {
    const folded = normalize(raw);
    for (const [label, code] of hanNames) if (folded.includes(label)) hints.add(code);
  }
  if (withCodes) for (const code of raw.match(/(?<![\p{L}\p{N}])[A-Z]{2}(?![\p{L}\p{N}])/gu) ?? [])
    if (codes.has(code)) hints.add(code);
  return hints;
}

/** Optional explicit product/client qualifiers in existing appliesTo notes. Other prose is still shown verbatim. */
export function matchesQualifiers(scope: string, query: string): boolean {
  const words = " " + normalize(query) + " ";
  for (const part of scope.split(/[;,\n]/)) {
    const tag = /^\s*(?:product|produit|customer|client|brand|marque)\s*=\s*(.+)$/i.exec(part);
    if (tag && !words.includes(" " + normalize(tag[1]) + " ")) return false;
  }
  return true;
}
