/**
 * Typing « / » in the box lists the commands built into Sklubot too (sweep reports, Hermes / OpenClaw « commandes
 * visibles »), next to the owner's own shortcuts (ComposerSlash.tsx). Each built-in is understood by the server already
 * (goals.ts /objectif, compactplus.ts /compact, turnplusroutes.ts /plan, sidequestion.ts /btw and /apres,
 * stopcommand.ts /stop, routes.ts /skill) — except two that the web app does itself, without sending anything:
 *   - /modele: opens the « modèle de cette conversation » menu above the box (ComposerMeta.tsx);
 *   - /reessayer: writes the bot's latest reply again (POST /bots/:id/rows/:seq/regenerate, messageactionroutes.ts).
 * Picking a server command puts its word in the box, to finish and send; nothing goes out on its own. Our own code.
 */
import type { Key } from "../i18n";

export type BuiltinAction = "insert" | "model" | "retry" | "learn";
export interface Builtin { name: string; aliases: string[]; hint: Key; action: BuiltinAction }

export const BUILTINS: Builtin[] = [
  { name: "objectif", aliases: ["goal"], hint: "slashb.objectif", action: "insert" },
  { name: "plan", aliases: [], hint: "slashb.plan", action: "insert" },
  { name: "compact", aliases: ["resumer", "résumer"], hint: "slashb.compact", action: "insert" },
  { name: "btw", aliases: ["question"], hint: "slashb.btw", action: "insert" },
  { name: "apres", aliases: ["après", "later"], hint: "slashb.apres", action: "insert" },
  { name: "skill", aliases: [], hint: "slashb.skill", action: "insert" },
  { name: "modele", aliases: ["modèle", "model"], hint: "slashb.modele", action: "model" },
  { name: "reessayer", aliases: ["réessayer", "retry"], hint: "slashb.reessayer", action: "retry" },
  { name: "stop", aliases: [], hint: "slashb.stop", action: "insert" },
  // « Apprendre maintenant » (server agent/skillpass.ts): proposes a skill from the latest work; nothing is saved without a yes.
  { name: "apprendre", aliases: ["learn"], hint: "slashb.apprendre", action: "learn" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The built-ins that match what is typed after « / » (all of them for an empty word), the best first. */
export function matchBuiltins(query: string): Builtin[] {
  const q = fold(query);
  if (!q) return BUILTINS;
  const score = (b: Builtin) => { const names = [b.name, ...b.aliases].map(fold); return names.some((n) => n.startsWith(q)) ? 2 : names.some((n) => n.includes(q)) ? 1 : 0; };
  return BUILTINS.filter((b) => score(b) > 0).sort((a, b) => score(b) - score(a));
}

/** A whole message that is one of the two commands the web app runs itself, or null (it goes out as usual). */
export function localCommand(text: string): "model" | "retry" | "learn" | null {
  const s = fold(text.trim());
  if (/^\/(modele|model)$/.test(s)) return "model";
  if (/^\/(reessayer|retry)$/.test(s)) return "retry";
  if (/^\/(apprendre|learn)$/.test(s)) return "learn";
  return null;
}

/** The latest finished reply of the bot in the main chat (what /reessayer writes again), or null. */
export function lastReplySeq(rows: { seq: number; thread?: number; body: { kind: string; role?: string; streaming?: boolean; deleted?: boolean } }[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.thread || r.body.kind !== "message") continue;
    if (r.body.role === "user") return null;
    if (r.body.role === "assistant" && !r.body.streaming && !r.body.deleted) return r.seq;
  }
  return null;
}

/** The event that asks the model menu above the box to open (ComposerMeta.tsx listens). */
export const OPEN_MODEL_MENU = "sklubot:open-model-menu";

/**
 * « Changer de modèle » from a card in the conversation: opens the model menu above the box, in place (AGENTS.md: a
 * decision is taken in the conversation). False when this conversation has no menu (a shared or read-only bot): the
 * caller then opens the bot's settings instead.
 */
export function openModelMenu(botId: string): boolean {
  if (typeof document === "undefined" || !document.querySelector(".composer-model")) return false;
  window.dispatchEvent(new CustomEvent(OPEN_MODEL_MENU, { detail: botId }));
  return true;
}
