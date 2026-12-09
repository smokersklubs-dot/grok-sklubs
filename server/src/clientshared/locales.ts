/**
 * The languages of Sklubot — the single source of truth for the server, the web app and the mobile app
 * (web/src/i18n/index.ts, mobile/src/i18n/index.ts, server/src/lang/index.ts). How to add one: docs/LANGUES.md.
 *
 * English is the fallback everywhere: a text missing in a language is shown in English, never as a raw key.
 */
export const LOCALES = ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"] as const;
export type Locale = (typeof LOCALES)[number];

/** The language's own name, as shown in the language pickers. */
export const LOCALE_LABELS: Record<Locale, string> = {
  fr: "Français",
  en: "English",
  es: "Español",
  de: "Deutsch",
  it: "Italiano",
  pt: "Português",
  zh: "简体中文",
  ja: "日本語",
  ar: "العربية",
  hi: "हिन्दी",
};

/** The language's name in English, for the AI prompts ("Write … in Spanish"). */
export const LOCALE_ENGLISH_NAMES: Record<Locale, string> = {
  fr: "French",
  en: "English",
  es: "Spanish",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  zh: "Simplified Chinese",
  ja: "Japanese",
  ar: "Arabic",
  hi: "Hindi",
};

/** The `Intl` tag to format dates and numbers when no browser region is known. */
export const LOCALE_INTL: Record<Locale, string> = {
  fr: "fr-FR",
  en: "en-GB",
  es: "es-ES",
  de: "de-DE",
  it: "it-IT",
  pt: "pt-BR",
  zh: "zh-CN",
  ja: "ja-JP",
  ar: "ar",
  hi: "hi-IN",
};

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** The language's English name for a prompt; unknown values read as English. */
export function languageName(locale: unknown): string {
  return isLocale(locale) ? LOCALE_ENGLISH_NAMES[locale] : "English";
}

/**
 * A language tag (`es-MX`, `pt_BR`, `zh-Hans-CN`, `de`) or an Accept-Language header to one of our languages:
 * the first listed language we have wins; `null` when none matches.
 */
export function localeFromTag(tag: string | null | undefined): Locale | null {
  for (const part of String(tag ?? "").split(",")) {
    const code = part.trim().split(/[-_;]/)[0].toLowerCase();
    if (isLocale(code)) return code;
  }
  return null;
}

/**
 * Plural form for `_one` / `_other` texts without `Intl.PluralRules` (the mobile app's engine may lack it).
 * French and Portuguese count 0 and 1 as singular, Hindi 0 to 1 (`Intl`: "one" for 0 and 1); Chinese and Japanese have no
 * plural form (always `_other`).
 */
export function pluralForm(locale: Locale, n: number): "one" | "other" {
  if (NO_PLURAL.includes(locale)) return "other";
  if (locale === "fr" || locale === "pt") return Math.abs(n) < 2 ? "one" : "other";
  if (locale === "hi") return Math.abs(n) <= 1 ? "one" : "other";
  return n === 1 ? "one" : "other";
}

/** Languages without plural forms: their dictionaries need only the `_other` text of a pair. */
export const NO_PLURAL: readonly Locale[] = ["zh", "ja"];

/** Languages written right to left: the web app and the server pages set `<html dir="rtl">` for them. */
export const RTL_LOCALES: readonly Locale[] = ["ar"];

/** The writing direction of a language (`dir` attribute); unknown values read as left to right. */
export function textDir(locale: unknown): "rtl" | "ltr" {
  return isLocale(locale) && RTL_LOCALES.includes(locale) ? "rtl" : "ltr";
}

/** Arabic's plural category for `n` (`Intl.PluralRules("ar")` without `Intl`): zero, one, two, few (3–10), many (11–99), other. */
export function arabicPlural(n: number): "zero" | "one" | "two" | "few" | "many" | "other" {
  if (!Number.isInteger(n)) return "other";
  const a = Math.abs(n), h = a % 100;
  if (a === 0) return "zero";
  if (a === 1) return "one";
  if (a === 2) return "two";
  if (h >= 3 && h <= 10) return "few";
  if (h >= 11 && h <= 99) return "many";
  return "other";
}
