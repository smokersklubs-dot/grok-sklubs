import { q } from "../db.js";
import { bots } from "../store.js";
import { overBudget } from "../usage.js";
import { blockingCap } from "../usagecaps.js";
import { ollobuReady } from "./ollobu.js";

/**
 * Budget voix — retiré du parcours par défaut (intégration Ollobu, 28/12/2026).
 *
 * La voix native est gratuite : Ollobu (voice/ollobu.ts) et les services locaux
 * gratuits (whisper.cpp, Piper, Kokoro, Pocket) ne sont jamais bloqués par un
 * budget, un plafond d'usage ou une notion de prix. Le garde-fou budgétaire ne
 * subsiste que pour un choix explicite de fournisseur payant hors parcours par
 * défaut (Fish Audio, ElevenLabs, OpenAI avec clé, voix Fish d'un bot), où il
 * protège la clé de la personne. Uses the existing ledger and cap modes; this
 * stops further work, it is not an in-flight cost reservation.
 */
const PAID = new Set(["fish", "elevenlabs", "openai"]);

function paidPath(userId: string, botId?: string | null): boolean {
  if (ollobuReady(userId)) return false;
  let s: { stt?: { provider?: string }; tts?: { provider?: string } } = {};
  try { s = JSON.parse(q.get<{ voice: string }>("SELECT voice FROM settings WHERE user_id = ?", userId)?.voice || "{}"); } catch { /* réglages illisibles : parcours gratuit par défaut */ }
  if (PAID.has(s.stt?.provider ?? "") || PAID.has(s.tts?.provider ?? "")) return true;
  if (botId) {
    const r = q.get<{ provider: string }>("SELECT provider FROM bot_voices WHERE bot_id = ?", botId);
    if (r?.provider === "fish") return true;
  }
  return false;
}

export function voiceBudgetBlock(userId: string, botId?: string | null, attended = true): string | null {
  const bot = botId ? bots.byId(botId) : null;
  if (botId && (!bot || bot.userId !== userId)) return "voice_owner";
  if (!paidPath(userId, botId)) return null;
  if (overBudget(userId)) return "monthly_budget";
  const scope = bot ?? { id: "", userId, parentId: null };
  return blockingCap(scope, attended) ? "usage_cap" : null;
}
export function assertVoiceBudget(userId: string, botId?: string | null, attended = true): void {
  const reason = voiceBudgetBlock(userId, botId, attended);
  if (reason) throw new Error(`Voice stopped: ${reason}`);
}
