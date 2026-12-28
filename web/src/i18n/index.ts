/**
 * A tiny i18n layer: dictionaries, a `t()` lookup with `{name}` placeholders, plural forms, and a `useT()` hook that
 * re-renders its component when the language changes.
 *
 * Languages come from server/src/clientshared/locales.ts (one list for the server, web and mobile). Every language,
 * French and English included, is its own file (`./fr.ts`, `./es.ts`, …) loaded on demand: the first load carries
 * only the language shown (plus English as the fallback of a partial language), never two full dictionaries.
 * A text missing in a language falls back to English, never to the raw key.
 * How to add a language: docs/LANGUES.md.
 */
import { useSyncExternalStore } from "react";
import { LOCALE_INTL, LOCALE_LABELS, isLocale as isKnownLocale, localeFromTag, textDir, type Locale } from "../../../server/src/clientshared/locales";
import type { Dict } from "./en"; // type only: the English texts themselves load on demand, like every language
import { fill, setLookup } from "./lookup";

export type { Locale };
export type Key = keyof Dict;
export type Vars = Record<string, string | number>;
/** Keys that come in `_one` / `_other` pairs, without the suffix. */
export type PluralKey = { [K in Key]: K extends `${infer Base}_one` ? Base : never }[Key];
/** Compile-time check: every `_one` key has its `_other`. */
export const PLURALS_COMPLETE: `${PluralKey}_other` extends Key ? true : false = true;

/** A language's texts; only French and English must be complete (the others fall back to English, key by key). */
export type PartialDict = Partial<Dict> & ExtraPlurals;
/**
 * Plural forms beyond `_one` / `_other` for languages that have them (Arabic: `_zero`, `_two`, `_few`, `_many`), picked
 * by `tn()` from `Intl.PluralRules`; a missing form falls back to `_other`. docs/LANGUES.md.
 */
export type ExtraPlurals = Partial<Record<`${PluralKey}_${"zero" | "two" | "few" | "many"}`, string>>;

/**
 * Every language loaded on demand, French and English included: register a new dictionary here (one line),
 * see docs/LANGUES.md. Each loader is a separate chunk in the production build (npm run check:bundle -w web checks it).
 */
const LOADERS: Partial<Record<Locale, () => Promise<LangModule>>> = {
  fr: () => import("./fr").then((m) => ({ dict: m.fr })),
  en: () => import("./en").then((m) => ({ dict: m.en })),
  es: () => import("./es").then((m) => ({ dict: m.es, side: m.side })),
  de: () => import("./de").then((m) => ({ dict: m.de, side: m.side })),
  it: () => import("./it").then((m) => ({ dict: m.it, side: m.side })),
  pt: () => import("./pt").then((m) => ({ dict: m.pt, side: m.side })),
  zh: () => import("./zh").then((m) => ({ dict: m.zh, side: m.side })),
  ja: () => import("./ja").then((m) => ({ dict: m.ja, side: m.side })),
  ar: () => import("./ar").then((m) => ({ dict: m.ar, side: m.side })),
  hi: () => import("./hi").then((m) => ({ dict: m.hi, side: m.side })),
};

/** A language file: its main texts, and its part of the component-local tables (`side`, see `sideText`). */
interface LangModule { dict: PartialDict; side?: SideTexts }
/** Per table name (web/src/i18n/sides.ts), the table's texts in one language. */
export type SideTexts = Record<string, Record<string, string>>;

const DICTS: Partial<Record<Locale, PartialDict>> = {};
const SIDES: Partial<Record<Locale, SideTexts>> = {};

/** The languages offered in the pickers: every language with a dictionary. */
export const LOCALES: { id: Locale; label: string }[] = (Object.keys(LOCALE_LABELS) as Locale[])
  .filter((id) => LOADERS[id])
  .map((id) => ({ id, label: LOCALE_LABELS[id] }));
const STORAGE_KEY = "sklubot.locale";

/** A language the app can show (known and with a dictionary). */
export function isLocale(v: unknown): v is Locale {
  return isKnownLocale(v) && LOCALES.some((l) => l.id === v);
}

/** Before sign-in: the saved choice, else the browser language (es-MX → es, fr-CA → fr…), else English. */
function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  const navs = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language || ""]) : [];
  for (const tag of navs) {
    const l = localeFromTag(tag);
    if (l && isLocale(l)) return l;
  }
  return "en";
}

let current: Locale = initialLocale();
/** Bumped when the current language's texts arrive, so `useT()` redraws. */
let version = 0;
const listeners = new Set<() => void>();
/** `<html lang dir>`: the language for fonts and screen readers, the writing direction for Arabic (right to left). */
function markDocument(locale: Locale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale;
  document.documentElement.dir = textDir(locale);
}
markDocument(current);

const LOADING = new Map<Locale, Promise<void>>();
/** Loads one language's dictionary once. Never throws: on failure, the English fallback (or the key) shows. */
function loadOne(locale: Locale): Promise<void> {
  if (DICTS[locale] || !LOADERS[locale]) return Promise.resolve();
  let pending = LOADING.get(locale);
  if (!pending) {
    pending = LOADERS[locale]!().then(
      (m) => {
        DICTS[locale] = m.dict;
        SIDES[locale] = m.side ?? {};
        // Already showing this language (in the fallback while it loaded): redraw with its texts.
        if (locale === current) { version++; BOUND.clear(); for (const fn of listeners) fn(); }
      },
      () => undefined,
    );
    LOADING.set(locale, pending);
  }
  return pending;
}

/**
 * Loads a language ready to show: French and English are complete, so they load alone; every other language also
 * loads English, its key-by-key fallback. Never throws.
 */
function load(locale: Locale): Promise<void> {
  return locale === "fr" || locale === "en" ? loadOne(locale) : Promise.all([loadOne(locale), loadOne("en")]).then(() => undefined);
}

/** Resolves once the starting language's texts are loaded (main.tsx waits for it before the first render). */
export const localeReady: Promise<void> = load(current);

export function getLocale(): Locale {
  return current;
}

let switching = 0;
/** Switch language everywhere: dictionaries, `<html lang>`, and the saved choice. Resolves once its texts are shown. */
export async function setLocale(next: Locale): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* storage unavailable: the choice just won't persist on this device */
  }
  const ticket = ++switching;
  await load(next);
  if (ticket !== switching) return; // a later choice won
  markDocument(next);
  if (next === current) return;
  current = next;
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function translate(locale: Locale, key: Key, vars?: Vars): string {
  const text = DICTS[locale]?.[key] ?? DICTS.en?.[key] ?? key;
  // A text missing in this language is English: its plural forms follow English rules.
  return fill(text, vars, DICTS[locale]?.[key] !== undefined ? locale : "en");
}

/** Look up a text in the current language. */
export function t(key: Key, vars?: Vars): string {
  return translate(current, key, vars);
}
// Known key = present in the shown language or in the English fallback; before either loads, the caller's English shows.
setLookup((key, vars) => (DICTS[current]?.[key as Key] !== undefined || DICTS.en?.[key as Key] !== undefined ? translate(current, key as Key, vars) : undefined));

const rules = new Map<Locale, Intl.PluralRules>();
/**
 * Plural-aware lookup: picks `key_one` or `key_other` by the language's rules; `{n}` is the count.
 * Chinese has no singular form: `Intl` always answers "other" there, so a zh dictionary needs only `_other`.
 */
export function tn(key: PluralKey, n: number, vars?: Vars): string {
  let pr = rules.get(current);
  if (!pr) rules.set(current, (pr = new Intl.PluralRules(current)));
  const category = pr.select(n);
  // Arabic and others: a dedicated form (`_two`, `_few`, `_many`, `_zero`) when the dictionary has it.
  if (category !== "one" && category !== "other") {
    const extra = (DICTS[current] as Record<string, string> | undefined)?.[`${key}_${category}`];
    if (extra !== undefined) return fill(extra, { n, ...vars }, current);
  }
  const form = category === "one" ? "one" : "other";
  return translate(current, `${key}_${form}` as Key, { n, ...vars });
}

/** The locale tag to give `Intl`: keeps the browser's region (en-GB, fr-CA, es-MX) when it matches the language. */
export function intlLocale(): string {
  const nav = typeof navigator !== "undefined" ? navigator.language || "" : "";
  return nav.toLowerCase().startsWith(current) ? nav : current;
}

/** The `Intl` tag of a language (es → es-ES, pt → pt-BR…), for dates and numbers shown in that language. */
export const intlTag = (locale: Locale | string | undefined | null): string => (isKnownLocale(locale) ? LOCALE_INTL[locale] : "en-GB");

/** "label: value" punctuation: French puts a space before the colon, Chinese and Japanese use a full-width one. */
export const colon = (locale: Locale | string | undefined | null): string => (locale === "fr" ? " : " : locale === "zh" || locale === "ja" ? "：" : ": ");
/** An amount in euros in the reader's language ("12 €", "€12", "12,50 €"…). */
export const euros = (n: number, locale: Locale | string | undefined | null, digits = 2): string =>
  n.toLocaleString(intlTag(locale), { style: "currency", currency: "EUR", minimumFractionDigits: Number.isInteger(n) ? 0 : digits, maximumFractionDigits: digits });

const BOUND = new Map<Locale, typeof t>();
function boundFor(locale: Locale): typeof t {
  let fn = BOUND.get(locale);
  if (!fn) BOUND.set(locale, (fn = (key, vars) => translate(locale, key, vars)));
  return fn;
}

const sideCache = new Map<string, object>();
/**
 * A component-local table `{ fr: {…}, en: {…} }` (authText.ts, Hosted.tsx…, listed in web/src/i18n/sides.ts) in one
 * language: French and English from the table itself, any other language from its dictionary file's `side.<name>`,
 * text by text, with English for what is missing.
 */
export function sideText<F extends Record<string, string>>(name: string, table: { fr: F; en: { [K in keyof F]: string } }, locale: Locale): { [K in keyof F]: string } {
  type T = { [K in keyof F]: string };
  if (locale === "fr" || locale === "en") return table[locale];
  const extra = SIDES[locale]?.[name];
  if (!extra) return table.en;
  const id = `${locale}:${name}`;
  let merged = sideCache.get(id) as T | undefined;
  if (!merged) sideCache.set(id, (merged = { ...table.en, ...extra } as T));
  return merged;
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

const getVersion = () => version;
/** `const t = useT()` — re-renders on language change; the returned function changes identity with the language. */
export function useT(): typeof t {
  const locale = useLocale();
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return boundFor(locale);
}
