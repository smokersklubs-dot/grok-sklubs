import { getLocales } from "expo-localization";
import { useSyncExternalStore } from "react";
import { I18nManager } from "react-native";
import { LOCALE_LABELS, localeFromTag, pluralForm, textDir, type Locale } from "../../../server/src/clientshared/locales";
import { en } from "./en";
import { de, serverDe } from "./de";
import { es, serverEs } from "./es";
import { it, serverIt } from "./it";
import { pt, serverPt } from "./pt";
import { zh, serverZh } from "./zh";
import { ja, serverJa } from "./ja";
import { ar, serverAr } from "./ar";
import { hi, serverHi } from "./hi";
import { fr, type Key } from "./fr";

/**
 * The app's texts. Languages come from server/src/clientshared/locales.ts (one list for the server, web and mobile);
 * a language is offered once it has a dictionary here. A text missing in a language shows in English, never as a raw
 * key. How to add a language: docs/LANGUES.md.
 */
export type { Key, Locale };
const DICTS: Partial<Record<Locale, Partial<Record<Key, string>>>> = { fr, en, es, de, it, pt, zh, ja, ar, hi };

/** The languages offered in the pickers (those with a dictionary), with their own names. */
export const LANGUAGES: { id: Locale; label: string }[] = (Object.keys(LOCALE_LABELS) as Locale[])
  .filter((id) => DICTS[id])
  .map((id) => ({ id, label: LOCALE_LABELS[id] }));
const offered = (l: Locale | null): l is Locale => !!l && !!DICTS[l];

/** The phone's language when the app has it (es-MX → es); French otherwise (the owner's default). */
export function deviceLocale(): Locale {
  try {
    for (const l of getLocales()) {
      const code = localeFromTag(l.languageTag ?? l.languageCode);
      if (offered(code)) return code;
    }
    return "fr";
  } catch {
    return "fr";
  }
}

/**
 * Arabic reads right to left: React Native mirrors the whole layout (rows, margins, icons that use `start`/`end`), but
 * only from the next start of the app (I18nManager). Texts themselves follow their own direction at once.
 */
function applyDirection(l: Locale): void {
  const rtl = textDir(l) === "rtl";
  try {
    I18nManager.allowRTL(rtl);
    if (I18nManager.isRTL !== rtl) I18nManager.forceRTL(rtl);
  } catch {
    /* not available (tests, web): the layout stays left to right */
  }
}

let current: Locale = deviceLocale();
applyDirection(current);
const listeners = new Set<() => void>();

export const getLocale = () => current;
export function setLocale(l: Locale) {
  if (!offered(l)) l = "en";
  if (l === current) return;
  current = l;
  applyDirection(l);
  for (const fn of listeners) fn();
}

export function translate(locale: Locale, key: Key, vars?: Record<string, string | number>): string {
  const s = DICTS[locale]?.[key] ?? en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined ? String(vars[k]) : m)) : s;
}

export const t = (key: Key, vars?: Record<string, string | number>) => translate(current, key, vars);

/** Plural forms: "<key>_one" / "<key>_other" (French counts 0 and 1 as singular; Chinese has no singular form). */
export function tn(base: string, n: number, locale: Locale = current): string {
  return translate(locale, `${base}_${pluralForm(locale, n)}` as Key, { n });
}

/** Re-renders the component when the language changes. */
export function useT() {
  const locale = useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, getLocale, getLocale);
  return Object.assign((key: Key, vars?: Record<string, string | number>) => translate(locale, key, vars), {
    locale,
    n: (base: string, n: number) => tn(base, n, locale),
  });
}

/** The server answers in English for a few account errors (server/src/routes.ts): shown in the person's language. */
const SERVER_FR: Record<string, string> = {
  "Wrong email or password.": "E-mail ou mot de passe incorrect.",
  "Too many attempts. Wait a few minutes and try again.": "Trop de tentatives. Attends quelques minutes et réessaie.",
  "New accounts are closed on this server.": "Les inscriptions sont fermées sur ce serveur.",
  "An account with this email already exists.": "Un compte existe déjà avec cet e-mail.",
  "Enter a valid email address.": "Saisis une adresse e-mail valide.",
  "Choose a password of at least 12 characters.": "Choisis un mot de passe d’au moins 12 caractères.",
  "Please sign in.": "Connecte-toi.",
  "That request no longer exists.": "Cette demande n’existe plus.",
  "Write a message first.": "Écris d’abord un message.",
  "Files can be up to 1 GB.": "Les fichiers peuvent faire jusqu’à 1 Go.",
  "Files can be up to 96 MB.": "Les fichiers peuvent faire jusqu’à 96 Mo.",
  "Files can be up to 25 MB.": "Les fichiers peuvent faire jusqu’à 25 Mo.",
  "That file does not exist.": "Ce fichier n’existe pas.",
  "That file is empty.": "Ce fichier est vide.",
  "No file was sent.": "Aucun fichier n’a été envoyé.",
  "This address is not allowed to create an account on this server.": "Cette adresse ne peut pas créer de compte sur ce serveur.",
};

const SERVER_TEXT: Partial<Record<Locale, Record<string, string>>> = { fr: SERVER_FR, es: serverEs, de: serverDe, it: serverIt, pt: serverPt, zh: serverZh, ja: serverJa, ar: serverAr, hi: serverHi };

/** Plumbing, not an explanation: a one-word code or an HTTP status line, never shown as it is. */
const RAW_MESSAGE = /^[a-z][a-z0-9_.-]*$/i;

/** A readable message for any error thrown by the API client, in the screen's language. */
export function errText(e: unknown): string {
  const err = e as { status?: number; serverMessage?: string | null; message?: string };
  if (err && err.status === 0) return t("api.unreachable");
  if (err && err.serverMessage && !RAW_MESSAGE.test(err.serverMessage.trim()))
    return SERVER_TEXT[current]?.[err.serverMessage] ?? err.serverMessage;
  if (err && typeof err.status === "number") {
    if (err.status === 401) return t("api.errSession");
    if (err.status === 403) return t("api.errForbidden");
    if (err.status === 404) return t("api.errNotFound");
    if (err.status === 409) return t("api.errConflict");
    if (err.status === 413) return t("api.errTooLarge");
    if (err.status === 429) return t("api.errTooMany");
    if (err.status >= 500) return t("api.errServer");
    return t("api.failed", { status: err.status });
  }
  return t("api.generic");
}
