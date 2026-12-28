/**
 * « Modèle de secours automatique » — the bot's main model takes a rest when its provider says "come back later".
 *
 * The loop already moves on to the next model of the chain when a call fails (reliability.ts modelChain, backupmodels.ts).
 * What this adds, across turns:
 * - when the main model fails because the provider's limit or credit is used up, or the provider is down (the failure
 *   classes of failures.ts classifyFailure: rate_limited / subscription_limit, out_of_budget, provider_down / timeout),
 *   it is put to rest for a while: the next turns start straight on the backup, without waiting for new tries again;
 * - the rest grows with each new failure (twice as long each time, within a ceiling per cause) and follows the
 *   provider's Retry-After when it gives one; once it is over, the main model is tried again first;
 * - one short, calm line in the chat when the bot switches (once per switch, never at every turn), and one when it is
 *   back on its main model;
 * - a resting model is never dropped: it goes to the end of the turn's chain, so when every backup fails it is still
 *   tried before the turn gives up (the failure coordinator then shows its card with a remedy, failures.ts).
 *
 * Memory only: after a restart the main model is simply tried first again. Our own code (behaviour in our own words).
 */
import { byLocale, type LocaleTexts } from "../lang/index.js";
import { modelLabel, ProviderError, resolveModel } from "../llm/index.js";
import type { Locale } from "../shared.js";
import { rows, type BotRecord } from "../store.js";
import { classifyFailure } from "./failures.js";

export type RestCause = "limit" | "credit" | "down";
export interface Rest { until: number; cause: RestCause; strikes: number; lastAt: number }

const MIN = 60_000;
/** First rest per cause, and its ceiling (each new failure within REMEMBER_MS doubles it). */
export const REST_BASE_MS: Record<RestCause, number> = { limit: 5 * MIN, credit: 30 * MIN, down: 2 * MIN };
export const REST_MAX_MS: Record<RestCause, number> = { limit: 60 * MIN, credit: 6 * 60 * MIN, down: 30 * MIN };
/** How long a rest is remembered after it ends: a model that fails again soon after goes straight to the backup. */
export const REMEMBER_MS = 6 * 60 * MIN;

const rests = new Map<string, Rest>();
/** Per bot: the switch the chat was told about ({ from: main model, to: backup }). */
const told = new Map<string, { from: string; to: string }>();
const keyOf = (userId: string, ref: string) => `${userId}\n${ref}`;

/** Why a failed call should put its model to rest, or null (a bad request, a refused tool…: no rest). */
export function restCauseOf(err: unknown): RestCause | null {
  const { cls } = classifyFailure({ err });
  if (cls === "rate_limited" || cls === "subscription_limit") return "limit";
  if (cls === "out_of_budget") return "credit";
  if (cls === "provider_down" || cls === "timeout") return "down";
  return null;
}

/** Puts a model to rest after `err`; returns the rest, or null when the error is not of that kind. */
export function restModel(userId: string, ref: string, err: unknown, at = Date.now()): Rest | null {
  const cause = restCauseOf(err);
  if (!cause) return null;
  const prev = rests.get(keyOf(userId, ref));
  const strikes = prev && at - prev.lastAt < REMEMBER_MS ? prev.strikes + 1 : 1;
  const retryAfter = err instanceof ProviderError ? err.retryAfterMs : null;
  const ms = retryAfter && retryAfter > 0
    ? Math.min(REST_MAX_MS[cause], Math.max(30_000, retryAfter))
    : Math.min(REST_MAX_MS[cause], REST_BASE_MS[cause] * 2 ** (strikes - 1));
  const rest: Rest = { until: at + ms, cause, strikes, lastAt: at };
  rests.set(keyOf(userId, ref), rest);
  if (rests.size > 5000) for (const [k, r] of rests) if (at - r.lastAt > REMEMBER_MS) rests.delete(k);
  return rest;
}

/** The model's rest while it lasts, else null. */
export function resting(userId: string, ref: string, at = Date.now()): Rest | null {
  const r = rests.get(keyOf(userId, ref));
  return r && r.until > at ? r : null;
}

/** Whether a model rested lately (its rest may be over): failing again, it goes to the backup without new tries. */
export function restedLately(userId: string, ref: string, at = Date.now()): boolean {
  const r = rests.get(keyOf(userId, ref));
  return !!r && at - r.lastAt < REMEMBER_MS;
}

/** The model answered: its rest is forgotten. */
export const clearRest = (userId: string, ref: string) => { rests.delete(keyOf(userId, ref)); };
/** Tests. */
export const resetRests = () => { rests.clear(); told.clear(); };

/** A failed call that should not get new tries: its model rested lately, a backup is left, and the error is of that kind. */
export function skipRetries(userId: string, chain: string[], at: number, err: unknown): boolean {
  return at < chain.length - 1 && restedLately(userId, chain[at]) && restCauseOf(err) !== null;
}

/** The provider's name for the line in the chat ("Anthropic", "OpenAI"…), or the reference's prefix. */
export function providerName(ref: string, userId: string): string {
  try { return resolveModel(ref, userId).provider.label; } catch { return ref.split(":")[0]; }
}

const SWITCH: LocaleTexts<Record<RestCause, string>> = {
  fr: { limit: "{name} continue sur {model} : la limite de {provider} est atteinte. Retour automatique dès que possible.", credit: "{name} continue sur {model} : le crédit de {provider} est épuisé. Retour automatique dès que possible.", down: "{name} continue sur {model} : {provider} ne répond pas pour l'instant. Retour automatique dès que possible." },
  en: { limit: "{name} is carrying on with {model}: the {provider} limit has been reached. Automatic return as soon as possible.", credit: "{name} is carrying on with {model}: the {provider} credit is used up. Automatic return as soon as possible.", down: "{name} is carrying on with {model}: {provider} is not answering right now. Automatic return as soon as possible." },
  es: { limit: "{name} sigue con {model}: se alcanzó el límite de {provider}. Vuelta automática en cuanto sea posible.", credit: "{name} sigue con {model}: el crédito de {provider} se agotó. Vuelta automática en cuanto sea posible.", down: "{name} sigue con {model}: {provider} no responde por ahora. Vuelta automática en cuanto sea posible." },
  de: { limit: "{name} macht mit {model} weiter: Das Limit von {provider} ist erreicht. Automatische Rückkehr, sobald es geht.", credit: "{name} macht mit {model} weiter: Das Guthaben bei {provider} ist aufgebraucht. Automatische Rückkehr, sobald es geht.", down: "{name} macht mit {model} weiter: {provider} antwortet gerade nicht. Automatische Rückkehr, sobald es geht." },
  it: { limit: "{name} continua con {model}: il limite di {provider} è stato raggiunto. Ritorno automatico appena possibile.", credit: "{name} continua con {model}: il credito di {provider} è esaurito. Ritorno automatico appena possibile.", down: "{name} continua con {model}: {provider} non risponde per ora. Ritorno automatico appena possibile." },
  pt: { limit: "{name} continua com {model}: o limite de {provider} foi atingido. Volta automática assim que possível.", credit: "{name} continua com {model}: o crédito de {provider} acabou. Volta automática assim que possível.", down: "{name} continua com {model}: {provider} não está respondendo agora. Volta automática assim que possível." },
  zh: { limit: "{name} 改用 {model} 继续：{provider} 的额度已用完。一旦可以就会自动切回。", credit: "{name} 改用 {model} 继续：{provider} 的余额已用完。一旦可以就会自动切回。", down: "{name} 改用 {model} 继续：{provider} 暂时没有响应。一旦可以就会自动切回。" },
  ja: { limit: "{name} は {model} で続けます：{provider} の上限に達しました。できるだけ早く自動で戻ります。", credit: "{name} は {model} で続けます：{provider} のクレジットを使い切りました。できるだけ早く自動で戻ります。", down: "{name} は {model} で続けます：{provider} が今は応答していません。できるだけ早く自動で戻ります。" },
  ar: { limit: "يتابع {name} باستخدام {model}: تم بلوغ حد {provider}. سيعود تلقائيًا في أقرب وقت.", credit: "يتابع {name} باستخدام {model}: نفد رصيد {provider}. سيعود تلقائيًا في أقرب وقت.", down: "يتابع {name} باستخدام {model}: {provider} لا يستجيب حاليًا. سيعود تلقائيًا في أقرب وقت." },
  hi: { limit: "{name} अब {model} के साथ जारी है: {provider} की सीमा पूरी हो गई है। जल्द से जल्द अपने-आप वापस आएगा।", credit: "{name} अब {model} के साथ जारी है: {provider} का क्रेडिट खत्म हो गया है। जल्द से जल्द अपने-आप वापस आएगा।", down: "{name} अब {model} के साथ जारी है: {provider} अभी जवाब नहीं दे रहा। जल्द से जल्द अपने-आप वापस आएगा।" },
};
const BACK: LocaleTexts<string> = {
  fr: "{name} reprend avec {model}.", en: "{name} is back on {model}.", es: "{name} vuelve a {model}.", de: "{name} ist wieder bei {model}.",
  it: "{name} torna a {model}.", pt: "{name} voltou para {model}.", zh: "{name} 已切回 {model}。", ja: "{name} は {model} に戻りました。", ar: "عاد {name} إلى {model}.", hi: "{name} वापस {model} पर है।",
};
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);

/** The calm line of a switch, in the reader's language. */
export function switchLine(locale: Locale | undefined, cause: RestCause, name: string, model: string, provider: string): string {
  return fill(byLocale(locale, SWITCH)[cause], { name, model, provider });
}
export const backLine = (locale: Locale | undefined, name: string, model: string) => fill(byLocale(locale, BACK), { name, model });

type Cause = RestCause | "key" | "slow" | "refused" | "other";
const CAUSE: LocaleTexts<Record<Cause, string>> = {
  fr: { limit: "trop de demandes", credit: "plus de crédit", down: "service en panne", key: "clé ou compte refusé", slow: "pas de réponse à temps", refused: "demande refusée", other: "erreur inattendue" },
  en: { limit: "too many requests", credit: "no credit left", down: "service down", key: "key or account refused", slow: "no answer in time", refused: "request refused", other: "unexpected error" },
  es: { limit: "demasiadas solicitudes", credit: "sin crédito", down: "servicio caído", key: "clave o cuenta rechazada", slow: "sin respuesta a tiempo", refused: "solicitud rechazada", other: "error inesperado" },
  de: { limit: "zu viele Anfragen", credit: "kein Guthaben mehr", down: "Dienst ausgefallen", key: "Schlüssel oder Konto abgelehnt", slow: "keine Antwort in der vorgesehenen Zeit", refused: "Anfrage abgelehnt", other: "unerwarteter Fehler" },
  it: { limit: "troppe richieste", credit: "credito esaurito", down: "servizio non disponibile", key: "chiave o account rifiutato", slow: "nessuna risposta in tempo", refused: "richiesta rifiutata", other: "errore imprevisto" },
  pt: { limit: "pedidos demais", credit: "sem crédito", down: "serviço fora do ar", key: "chave ou conta recusada", slow: "sem resposta a tempo", refused: "pedido recusado", other: "erro inesperado" },
  zh: { limit: "请求过多", credit: "余额已用完", down: "服务故障", key: "密钥或账户被拒绝", slow: "未及时响应", refused: "请求被拒绝", other: "意外错误" },
  ja: { limit: "リクエストが多すぎます", credit: "クレジット切れ", down: "サービス停止中", key: "キーまたはアカウントが拒否されました", slow: "時間内に応答なし", refused: "リクエストが拒否されました", other: "予期しないエラー" },
  ar: { limit: "طلبات كثيرة جدًا", credit: "نفد الرصيد", down: "الخدمة معطلة", key: "رُفض المفتاح أو الحساب", slow: "لا رد في الوقت المحدد", refused: "رُفض الطلب", other: "خطأ غير متوقع" },
  hi: { limit: "बहुत ज़्यादा अनुरोध", credit: "क्रेडिट ख़त्म", down: "सेवा बंद है", key: "कुंजी या खाता अस्वीकार हुआ", slow: "समय पर जवाब नहीं मिला", refused: "अनुरोध अस्वीकार हुआ", other: "अनपेक्षित त्रुटि" },
};
/** Why a model call failed, in a few plain words for the chat. The provider's own words stay in the activity log. */
export function simpleCause(locale: Locale | undefined, err: unknown): string {
  const { cls } = classifyFailure({ err });
  const cause: Cause = cls === "timeout" ? "slow" : cls === "auth_expired" ? "key" : cls === "bad_input" || cls === "content_filtered" ? "refused" : restCauseOf(err) ?? "other";
  return byLocale(locale, CAUSE)[cause];
}

/** Says the switch in the chat, once: the same switch already told is not said again at the next turn. */
export function tellSwitch(bot: BotRecord, thread: number, locale: Locale | undefined, from: string, to: string, cause: RestCause): void {
  const prev = told.get(bot.id);
  told.set(bot.id, { from, to });
  if (prev && prev.from === from && prev.to === to) return;
  rows.append(bot, { kind: "notice", tone: "info", botStatus: "switch", text: switchLine(locale, cause, bot.name, modelLabel(to, bot.userId), providerName(from, bot.userId)) }, thread);
}

/**
 * At the start of a turn: when the main model (chain[0]) rests, it moves to the end of the chain and the first backup not
 * known broken comes first (`pick` chooses it, backupmodels.ts nextBackupIndex). A switch that was told but whose main
 * model changed since is forgotten. Returns the rest that applied, or null.
 */
export function startOnBackup(bot: BotRecord, thread: number, locale: Locale | undefined, chain: string[], pick: (chain: string[]) => number): Rest | null {
  const main = chain[0];
  if (told.get(bot.id) && told.get(bot.id)!.from !== main) told.delete(bot.id);
  const rest = chain.length > 1 ? resting(bot.userId, main) : null;
  if (!rest) return null;
  chain.push(chain.shift()!);
  const i = pick(chain);
  if (i > 0 && i < chain.length) chain.unshift(...chain.splice(i, 1));
  if (chain[0] === main) return rest;
  tellSwitch(bot, thread, locale, main, chain[0], rest.cause);
  return rest;
}

/**
 * The turn's model just answered: its rest is forgotten, and when it is the main model the chat was told the bot had
 * left, one line says it is back.
 */
export function answered(bot: BotRecord, thread: number, locale: Locale | undefined, ref: string): void {
  clearRest(bot.userId, ref);
  const t = told.get(bot.id);
  if (!t || t.from !== ref) return;
  told.delete(bot.id);
  rows.append(bot, { kind: "notice", tone: "info", botStatus: "back", text: backLine(locale, bot.name, modelLabel(ref, bot.userId)) }, thread);
}

/**
 * The loop moves from `from` to `next` after a failure: a failure of the right kind puts `from` to rest; when `from` is
 * the main model the chat gets the calm line (once) and true is returned. Otherwise false: the caller writes its usual line.
 */
export function restAndTell(bot: BotRecord, thread: number, locale: Locale | undefined, main: string, from: string, next: string, err: unknown): boolean {
  const rest = restModel(bot.userId, from, err);
  if (!rest || from !== main) return false;
  tellSwitch(bot, thread, locale, main, next, rest.cause);
  return true;
}
