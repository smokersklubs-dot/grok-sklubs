/**
 * Texts for plain modules that node tests load without the app (lib/blockfold.ts…): they cannot import ./index (React,
 * the dictionaries), so they ask through this tiny registry, which ./index fills at start-up. Without it (in a node
 * test) the English text given by the caller is used. docs/LANGUES.md.
 */
type Lookup = (key: string, vars?: Record<string, string | number>) => string | undefined;
let lookup: Lookup | null = null;

export function setLookup(fn: Lookup): void {
  lookup = fn;
}

/** The text of `key` in the current language, else `english` (both with `{name}` filled from `vars`). */
export function text(key: string, english: string, vars: Record<string, string | number> = {}): string {
  const found = lookup?.(key, vars);
  if (found !== undefined && found !== key) return found;
  return fill(english, vars, "en");
}

/** `{name}`, or `{name|one|other}`: a word that agrees with the count `name` ("{n} {n|appareil|appareils}"). */
const SLOT = /\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}/g;
const pluralRules = new Map<string, Intl.PluralRules>();

/** A count given as a number or as already-formatted text ("1 234", "1,5"): its value, NaN when it is not a number. */
function countOf(v: string | number): number {
  if (typeof v === "number") return v;
  return Number(v.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));
}

/**
 * Fills a text's slots from `vars`: `{name}` takes the value, `{name|one|other}` takes the form that agrees with the
 * count `name` by the language's plural rules (French: 0 and 1 are singular; English: only 1; Chinese: always
 * "other"). A slot whose variable is missing stays as it is. A value that ends with a full stop (« 22 déc. ») takes the
 * place of the one that would follow it. docs/LANGUES.md.
 */
export function fill(text: string, vars: Record<string, string | number> | undefined, locale: string): string {
  if (!vars) return text;
  return text.replace(SLOT, (m, name: string, one: string | undefined, other: string | undefined, at: number) => {
    if (!(name in vars)) return m;
    if (one === undefined || other === undefined) {
      const value = String(vars[name]), end = at + m.length;
      return value.endsWith(".") && text[end] === "." && text[end + 1] !== "." ? value.slice(0, -1) : value;
    }
    let pr = pluralRules.get(locale);
    if (!pr) pluralRules.set(locale, (pr = new Intl.PluralRules(locale)));
    const n = countOf(vars[name]!);
    return Number.isFinite(n) && pr.select(n) === "one" ? one : other;
  });
}
