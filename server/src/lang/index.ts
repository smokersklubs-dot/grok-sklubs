/**
 * Server texts in every language. The server writes its texts in English (the English wording is the key); French
 * lives in the French maps next to the code (i18n.ts, *i18n.ts, local `FR` maps), every other language in one file
 * here (`lang/<code>.ts`, keyed by the same English wording). Missing text → English. How to add a language: docs/LANGUES.md.
 */
import { isLocale, localeFromTag, LOCALE_INTL, type Locale } from "../clientshared/locales.js";
import { de } from "./de.js";
import { es } from "./es.js";
import { it } from "./it.js";
import { pt } from "./pt.js";
import { zh } from "./zh.js";

/** The languages other than French and English: register a new dictionary here. */
const DICTS: Partial<Record<Locale, Record<string, string>>> = { es, de, it, pt, zh };

/** Native terminal refusals, shared by API error localization. No authorization changes. */
const TERMINAL_REFUSALS: Record<string, Partial<Record<Locale, string>>> = {
  "Terminal operation failed; check the session or desktop image. No command was replayed.": {
    "fr": "L’opération du terminal a échoué ; vérifie la session ou l’image du bureau. Aucune commande n’a été rejouée.",
    "es": "La operación del terminal falló; comprueba la sesión o la imagen del escritorio. No se repitió ningún comando.",
    "de": "Der Terminalvorgang ist fehlgeschlagen. Prüfe die Sitzung oder das Desktop-Image. Kein Befehl wurde erneut ausgeführt.",
    "it": "Operazione del terminale non riuscita; controlla la sessione o l’immagine del desktop. Nessun comando è stato rieseguito.",
    "pt": "A operação do terminal falhou; verifica a sessão ou a imagem do ambiente de trabalho. Nenhum comando foi repetido.",
    "zh": "终端操作失败；请检查会话或桌面镜像。未重新执行任何命令。"
  },
  "Terminal engine unavailable; the desktop image must include tmux.": {
    "fr": "Moteur du terminal indisponible : l’image du bureau doit inclure tmux.",
    "es": "Motor del terminal no disponible; la imagen del escritorio debe incluir tmux.",
    "de": "Terminal-Engine nicht verfügbar; das Desktop-Image muss tmux enthalten.",
    "it": "Motore del terminale non disponibile; l’immagine del desktop deve includere tmux.",
    "pt": "Motor do terminal indisponível; a imagem do ambiente de trabalho deve incluir tmux.",
    "zh": "终端引擎不可用；桌面镜像必须包含 tmux。"
  },
  "Native terminal is not enabled for this computer.": {
    "fr": "Le terminal natif n’est pas activé sur cet ordinateur.",
    "es": "El terminal nativo no está habilitado en este ordenador.",
    "de": "Das native Terminal ist auf diesem Computer nicht aktiviert.",
    "it": "Il terminale nativo non è abilitato su questo computer.",
    "pt": "O terminal nativo não está ativado neste computador.",
    "zh": "此计算机未启用原生终端。"
  },
  "Terminal does not exist.": {
    "fr": "Ce terminal n’existe pas.",
    "es": "El terminal no existe.",
    "de": "Das Terminal existiert nicht.",
    "it": "Il terminale non esiste.",
    "pt": "O terminal não existe.",
    "zh": "终端不存在。"
  },
  "Send one supported key or up to 4096 bytes of plain text.": {
    "fr": "Envoie une touche prise en charge ou jusqu’à 4096 octets de texte brut.",
    "es": "Envía una tecla compatible o hasta 4096 bytes de texto sin formato.",
    "de": "Sende eine unterstützte Taste oder bis zu 4096 Byte Klartext.",
    "it": "Invia un tasto supportato o fino a 4096 byte di testo semplice.",
    "pt": "Envia uma tecla suportada ou até 4096 bytes de texto simples.",
    "zh": "发送一个受支持的按键或最多 4096 字节的纯文本。"
  },
  "A terminal operation is active or awaiting operator recovery.": {
    "fr": "Une opération du terminal est active ou attend une intervention de récupération de l’opérateur.",
    "es": "Hay una operación del terminal activa o pendiente de recuperación por el operador.",
    "de": "Ein Terminalvorgang läuft oder wartet auf die Wiederherstellung durch den Betreiber.",
    "it": "Un’operazione del terminale è attiva o in attesa di ripristino da parte dell’operatore.",
    "pt": "Uma operação do terminal está ativa ou aguarda recuperação pelo operador.",
    "zh": "终端操作正在进行或等待操作员恢复。"
  },
  "SSH profile is no longer authorized. Close the session.": {
    "fr": "Le profil SSH n’est plus autorisé. Ferme la session.",
    "es": "El perfil SSH ya no está autorizado. Cierra la sesión.",
    "de": "Das SSH-Profil ist nicht mehr autorisiert. Schließe die Sitzung.",
    "it": "Il profilo SSH non è più autorizzato. Chiudi la sessione.",
    "pt": "O perfil SSH já não está autorizado. Fecha a sessão.",
    "zh": "SSH 配置不再获得授权。请关闭会话。"
  },
  "Computer is asleep or unavailable; terminal state was not replayed.": {
    "fr": "L’ordinateur est en veille ou indisponible ; l’état du terminal n’a pas été rejoué.",
    "es": "El ordenador está en reposo o no está disponible; no se reprodujo el estado del terminal.",
    "de": "Der Computer befindet sich im Ruhezustand oder ist nicht verfügbar; der Terminalzustand wurde nicht erneut abgespielt.",
    "it": "Il computer è in sospensione o non disponibile; lo stato del terminale non è stato riprodotto.",
    "pt": "O computador está em suspensão ou indisponível; o estado do terminal não foi reproduzido.",
    "zh": "计算机处于休眠状态或不可用；未重放终端状态。"
  },
  "SSH profile does not exist.": {
    "fr": "Ce profil SSH n’existe pas.",
    "es": "El perfil SSH no existe.",
    "de": "Das SSH-Profil existiert nicht.",
    "it": "Il profilo SSH non esiste.",
    "pt": "O perfil SSH não existe.",
    "zh": "SSH 配置不存在。"
  }
};


/**
 * One text in the reader's language: French from the caller's French map (`fr`), other languages from their file
 * here, English otherwise. Placeholders are left as they are (the caller fills them).
 */
export function localize(locale: Locale | string | undefined | null, english: string, fr?: Record<string, string>): string {
  if (locale === "fr") return fr?.[english] ?? TERMINAL_REFUSALS[english]?.fr ?? english;
  if (!locale || locale === "en" || !isLocale(locale)) return english;
  return DICTS[locale]?.[english] ?? TERMINAL_REFUSALS[english]?.[locale] ?? english;
}

/** Same as `localize`, then `{name}` placeholders filled from `vars` (missing ones become empty). */
export function localizeVars(locale: Locale | string | undefined | null, english: string, fr: Record<string, string> | undefined, vars: Record<string, string | number> = {}): string {
  return localize(locale, english, fr).replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ""));
}

/** The account language from a stored or posted value, else the browser's (Accept-Language), else English. */
export function pickLocale(value: unknown, acceptLanguage?: string | null): Locale {
  return isLocale(value) ? value : localeFromTag(acceptLanguage) ?? "en";
}

/** A stored value read back as a language (old rows hold "fr" or "en"; anything unknown reads as English). */
export const asLocale = (value: unknown): Locale => (isLocale(value) ? value : "en");

/** Texts kept per language next to the code (`{ fr, en, es }`): French and English required, the others optional (→ English). */
export type LocaleTexts<T> = { en: T; fr: T } & Partial<Record<Locale, T>>;

/** Picks a per-language variant from `{ fr, en, … }` (missing → English). */
export function byLocale<T>(locale: Locale | undefined, variants: { en: T } & Partial<Record<Locale, T>>): T {
  return (locale && variants[locale]) ?? variants.en;
}

export const languagesWithDictionary = (): Locale[] => Object.keys(DICTS) as Locale[];

/** The `Intl` tag for dates and numbers in the reader's language (English: `en`, "en-GB" unless the caller wants "en-US"). */
export const intlOf = (locale: Locale | string | undefined | null, english = "en-GB"): string =>
  isLocale(locale) && locale !== "en" ? LOCALE_INTL[locale] : english;

/** "label: value" punctuation per language: French puts a space before the colon, Chinese uses a full-width colon. */
export const colon = (locale: Locale | string | undefined | null): string => (locale === "fr" ? " : " : locale === "zh" ? "：" : ": ");
