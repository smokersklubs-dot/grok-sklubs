import { q } from "./db.js";
import { byLocale, type LocaleTexts } from "./lang/index.js";
import { modelLabel } from "./llm/index.js";
import type { ModelSwitchReason, ModelSwitchView } from "./modelgrouptypes.js";
import type { FailureClass, Locale } from "./shared.js";
import { bots, now, rows, users } from "./store.js";

/**
 * « Réponse de X (Y avait atteint sa limite) » (audit magpie, À faire n° 7): after a model gave way to another — a member
 * of a named group (modelgroups.ts) or a backup model of the bot's chain (agent/failures.ts noteFallback) — one short
 * line in the chat (groups; the loop already writes its own for backups) and a line on the usage page.
 * Stored per account (model_switches); only the account's own lines are ever read (by user id).
 */
q.run(`CREATE TABLE IF NOT EXISTS model_switches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, bot_id TEXT NOT NULL, at INTEGER NOT NULL,
  from_ref TEXT NOT NULL, to_ref TEXT NOT NULL, reason TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT '')`);
q.run("CREATE INDEX IF NOT EXISTS model_switches_by_user ON model_switches (user_id, at)");

/** The failure classes after which another model may answer, and how the line words them. */
export function switchReasonOf(cls: FailureClass): ModelSwitchReason | null {
  if (cls === "rate_limited" || cls === "out_of_budget" || cls === "subscription_limit") return "limit";
  if (cls === "provider_down" || cls === "timeout") return "down";
  if (cls === "auth_expired") return "gone";
  return null;
}

const TEXT: LocaleTexts<Record<ModelSwitchReason, string>> = {
  fr: { limit: "Réponse de {to} ({from} avait atteint sa limite).", down: "Réponse de {to} ({from} ne répondait pas).", gone: "Réponse de {to} ({from} n'est plus disponible)." },
  en: { limit: "Answer from {to} ({from} had reached its limit).", down: "Answer from {to} ({from} was not answering).", gone: "Answer from {to} ({from} is no longer available)." },
  es: { limit: "Respuesta de {to} ({from} había alcanzado su límite).", down: "Respuesta de {to} ({from} no respondía).", gone: "Respuesta de {to} ({from} ya no está disponible)." },
  de: { limit: "Antwort von {to} ({from} hatte sein Limit erreicht).", down: "Antwort von {to} ({from} hat nicht geantwortet).", gone: "Antwort von {to} ({from} ist nicht mehr verfügbar)." },
  it: { limit: "Risposta di {to} ({from} aveva raggiunto il suo limite).", down: "Risposta di {to} ({from} non rispondeva).", gone: "Risposta di {to} ({from} non è più disponibile)." },
  pt: { limit: "Resposta de {to} ({from} tinha atingido o limite).", down: "Resposta de {to} ({from} não estava respondendo).", gone: "Resposta de {to} ({from} não está mais disponível)." },
  zh: { limit: "由 {to} 回答（{from} 已达到上限）。", down: "由 {to} 回答（{from} 没有响应）。", gone: "由 {to} 回答（{from} 已不可用）。" },
  ja: { limit: "{to} が回答しました（{from} が上限に達しました）。", down: "{to} が回答しました（{from} が応答しませんでした）。", gone: "{to} が回答しました（{from} はもう使えません）。" },
  ar: { limit: "الرد من {to} (وصل {from} إلى حده).", down: "الرد من {to} ({from} لم يكن يستجيب).", gone: "الرد من {to} ({from} لم يعد متاحًا)." },
  hi: { limit: "जवाब {to} से ({from} अपनी सीमा तक पहुँच गया था)।", down: "जवाब {to} से ({from} जवाब नहीं दे रहा था)।", gone: "जवाब {to} से ({from} अब उपलब्ध नहीं है)।" },
};
/** The line, in the reader's language. */
export function switchText(locale: Locale, reason: ModelSwitchReason, from: string, to: string): string {
  return byLocale(locale, TEXT)[reason].replace("{to}", to).replace("{from}", from);
}

/** Writes the switch down; `chat`: also the short line in the bot's chat (in the thread of its turn, store.ts rowScope). */
export function noteModelSwitch(botId: string, from: string, to: string, reason: ModelSwitchReason, o: { group?: string; chat?: boolean } = {}): void {
  try {
    const bot = bots.byId(botId.split("~")[0]);
    if (!bot) return;
    q.run("INSERT INTO model_switches (user_id, bot_id, at, from_ref, to_ref, reason, group_name) VALUES (?, ?, ?, ?, ?, ?, ?)", bot.userId, bot.id, now(), from, to, reason, o.group ?? "");
    q.run("DELETE FROM model_switches WHERE user_id = ? AND id NOT IN (SELECT id FROM model_switches WHERE user_id = ? ORDER BY at DESC, id DESC LIMIT 200)", bot.userId, bot.userId);
    if (o.chat) rows.append(bot, { kind: "notice", tone: "info", text: switchText(users.localeOf(bot.userId), reason, modelLabel(from, bot.userId), modelLabel(to, bot.userId)) });
  } catch (err) { console.error("[model switch]", (err as Error)?.message ?? err); }
}

/** The account's switches since `since`, newest first (the usage page). */
export function switchesOf(userId: string, since: number, limit = 50): ModelSwitchView[] {
  const names = new Map(bots.list(userId, true).map((b) => [b.id, b.name]));
  return q.all<{ at: number; bot_id: string; from_ref: string; to_ref: string; reason: ModelSwitchReason; group_name: string }>(
    "SELECT at, bot_id, from_ref, to_ref, reason, group_name FROM model_switches WHERE user_id = ? AND at >= ? ORDER BY at DESC, id DESC LIMIT ?", userId, since, limit)
    .map((r) => ({ at: r.at, botId: r.bot_id, botName: names.get(r.bot_id) ?? "—", from: modelLabel(r.from_ref, userId), to: modelLabel(r.to_ref, userId), reason: r.reason, group: r.group_name }));
}
