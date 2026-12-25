/**
 * Where a routine's result goes, and the « lire et préparer seulement » mode (Hermes line 134, OpenClaw E3, CopilotKit
 * l. 111, DS-Bot row 157, OpenMausBot « lecture et brouillon seulement » — our own code). A side table: a routine without
 * a row behaves exactly as before (its own thread, owner decision 22/11/2026).
 *
 * Destination, per routine:
 *   thread   (default) the run works in its own thread, its result on the message in the chat;
 *   chat     the run works in the main chat (routineoptions.ts announce "chat");
 *   telegram / slack / discord / matrix / signal   the result is also sent to the owner's private chat with the bot on that service;
 *   group    the result is posted in a group the owner turned on (a Slack channel, a Discord channel, a Telegram group);
 *   file     the result is written as a Markdown file in the bot's library (folder « routines »);
 *   webhook  the result is sent to one of the bot's own outgoing webhooks (signed like the others, outwebhooks.ts);
 *   none     nothing is posted: the chat shows one quiet line, the result stays in the run's thread and log.
 * For every destination but thread / chat, the phone channels do not get the result a second time (telegram.ts,
 * slack.ts and discord.ts ask phonesWanted). A delivery that fails leaves a notice in the chat (the result is never lost:
 * it is in the run's thread).
 *
 * The "routine succeeded" internal event (automations.ts, routine.run_ok) carries the result text (runResult), so a
 * trigger « routine réussie → webhook » sends what the routine produced.
 *
 * Read and prepare only (readOnly): during that routine's runs, every action that cannot be undone — sending, paying,
 * deleting, publishing, confirming, booking, a destructive command (agent/irreversible.ts) — is refused by the tools gate
 * (agent/authorize.ts calls readOnlyBlock), whatever a policy or an approval rule says. The run is told so at its start.
 *
 *   GET /routines/:id/delivery  → { dest, target, readOnly, choices }
 *   PUT /routines/:id/delivery  { dest?, target?, readOnly? } → same
 */
import type { Context, Hono } from "hono";
import { q } from "./db.js";
import { missionConfig } from "./routine-missions.js";
import { emit } from "./bus.js";
import { tr } from "./i18n.js";
import { body, fail } from "./routeinput.js";
import { onRunEnded, routines, type RoutineRecord } from "./routines.js";
import { routineOptions, setRoutineOptions } from "./routineoptions.js";
import { groups, groupSinkFor } from "./channelgroups.js"; import { guardGroupPost } from "./audiencecheck.js";
import { channelStore } from "./channelstore.js";
import { storeBytes } from "./computer.js";
import { queueAutomationEvent } from "./outwebhooks.js";
import { audit, bots, clip, rows, users, type BotRecord, type UserRecord } from "./store.js";
import type { Irreversible } from "./agent/irreversible.js";
import { saysNothingNew } from "./agent/routineframe.js";

q.run("CREATE TABLE IF NOT EXISTS routine_delivery (routine_id TEXT PRIMARY KEY, dest TEXT NOT NULL DEFAULT 'thread', target TEXT NOT NULL DEFAULT '', read_only INTEGER NOT NULL DEFAULT 0)");

export const DESTINATIONS = ["thread", "chat", "telegram", "slack", "discord", "matrix", "signal", "whatsapp", "imessage", "group", "file", "webhook", "none"] as const;
export type Destination = (typeof DESTINATIONS)[number];
export interface RoutineDelivery { dest: Destination; target: string; readOnly: boolean }
export interface DeliveryChoices { telegram: boolean; slack: boolean; discord: boolean; matrix: boolean; signal: boolean; whatsapp: boolean; imessage: boolean; groups: { id: string; label: string }[]; webhooks: { id: string; label: string }[] }

export function deliveryOf(routineId: string): RoutineDelivery {
  const r = q.get<{ dest: string; target: string; read_only: number }>("SELECT dest, target, read_only FROM routine_delivery WHERE routine_id = ?", routineId);
  const announce = routineOptions(routineId).announce;
  const dest = r && (DESTINATIONS as readonly string[]).includes(r.dest) && r.dest !== "thread" && r.dest !== "chat" ? (r.dest as Destination) : announce;
  return { dest, target: r?.target ?? "", readOnly: missionConfig(routineId)?.mode==="monitor" || !!r?.read_only };
}

const routineOfRun = (runId: string) => q.get<{ routine_id: string }>("SELECT routine_id FROM routine_runs WHERE id = ?", runId)?.routine_id ?? null;

/** Whether the phone channels (Telegram, Slack, Discord DMs) still get this run's result as before. */
export function phonesWanted(runId: string | undefined): boolean {
  if (!runId) return true;
  const id = routineOfRun(runId);
  const d = id ? deliveryOf(id).dest : "thread";
  return d === "thread" || d === "chat";
}

export function choicesFor(bot: BotRecord): DeliveryChoices {
  const slack = channelStore.info<{ ownerId?: string | null }>(bot.id, "slack");
  const discord = channelStore.info<{ ownerId?: string | null }>(bot.id, "discord");
  const matrix = channelStore.info<{ ownerId?: string | null }>(bot.id, "matrix");
  const signal = channelStore.info<{ ownerDm?: string | null }>(bot.id, "signal");
  const whatsappInfo = channelStore.info<{ ownerJid?: string | null }>(bot.id, "whatsapp");
  const imessageInfo = channelStore.info<{ ownerAddress?: string | null }>(bot.id, "imessage");
  return {
    telegram: !!bot.telegramChatId, slack: !!slack?.ownerId, discord: !!discord?.ownerId, matrix: !!matrix?.ownerId, signal: !!signal?.ownerDm, whatsapp: !!whatsappInfo?.ownerJid, imessage: !!imessageInfo?.ownerAddress,
    groups: groups.list(bot.id).filter((g) => g.status === "allowed").map((g) => ({ id: g.id, label: `${g.name || g.chatId} (${g.channel})` })),
    webhooks: q.all<{ id: string; url: string }>("SELECT id, url FROM bot_webhooks WHERE bot_id = ? AND user_id = ? AND active = 1", bot.id, bot.userId).map((w) => ({ id: w.id, label: hostOf(w.url) })),
  };
}
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return u.slice(0, 60); } };

export class DeliveryError extends Error {}

/** Saves the choice after checking it fits this bot (a connected channel, one of its groups or webhooks). */
export function setDelivery(r: RoutineRecord, patch: { dest?: unknown; target?: unknown; readOnly?: unknown }, locale?: UserRecord["locale"]): RoutineDelivery {
  const bot = bots.byId(r.botId);
  if (!bot) throw new DeliveryError(tr(locale, "That routine does not exist."));
  const cur = deliveryOf(r.id);
  const dest = patch.dest === undefined ? cur.dest : (DESTINATIONS as readonly string[]).includes(String(patch.dest)) ? (patch.dest as Destination) : null;
  if (!dest) throw new DeliveryError(tr(locale, "Unknown destination."));
  let target = patch.target === undefined && dest === cur.dest ? cur.target : String(patch.target ?? "").trim();
  const c = choicesFor(bot);
  if ((dest === "telegram" || dest === "slack" || dest === "discord" || dest === "matrix" || dest === "signal" || dest === "whatsapp" || dest === "imessage") && !c[dest]) throw new DeliveryError(tr(locale, "Connect and link this channel to the bot first."));
  if (dest === "group" && !c.groups.some((g) => g.id === target)) throw new DeliveryError(tr(locale, "Choose one of the groups you turned on for this bot."));
  if (dest === "webhook" && !c.webhooks.some((w) => w.id === target)) throw new DeliveryError(tr(locale, "Choose one of this bot's outgoing webhooks."));
  if (dest !== "group" && dest !== "webhook") target = "";
  const readOnly = missionConfig(r.id)?.mode === "monitor" || (typeof patch.readOnly === "boolean" ? patch.readOnly : cur.readOnly);
  // The run works in the main chat only for « chat »; every other destination keeps it in its own thread.
  setRoutineOptions(r.id, { announce: dest === "chat" ? "chat" : "thread" });
  q.run("INSERT INTO routine_delivery (routine_id, dest, target, read_only) VALUES (?, ?, ?, ?) ON CONFLICT(routine_id) DO UPDATE SET dest = excluded.dest, target = excluded.target, read_only = excluded.read_only", r.id, dest, target, readOnly ? 1 : 0);
  audit(bot.userId, "routine", `${r.name}: result goes to ${dest}${readOnly ? ", read and prepare only" : ""}`, bot.id);
  return deliveryOf(r.id);
}

// ── The run's result ─────────────────────────────────────────────────────────────────────────────────────────────
/** The full last words of a run (routinethread.ts notes them when the run's thread closes; the run log keeps 200 characters). */
const results = new Map<string, string>();
export function noteRunResult(runId: string, said: string) {
  if (!runId) return;
  results.set(runId, said);
  if (results.size > 300) results.delete(results.keys().next().value!);
}
/** The result of a run: its full last words when known, else the run log's note. */
export const runResult = (runId: string | undefined, note: string) => (runId ? results.get(runId) : undefined) ?? note;

/** Whether this run's result is posted nowhere (routinethread.ts then writes one quiet line). */
export const postedNowhere = (runId: string) => { const id = routineOfRun(runId); return !!id && deliveryOf(id).dest === "none"; };

/** A run ended (routines.ts onRunEnded): its result goes where its routine says. Never throws. */
export async function deliverResult(r: RoutineRecord, status: string, note: string, runId: string | undefined): Promise<string | null> {
  if (status !== "done" || !runId) return null;
  const d = deliveryOf(r.id);
  if (d.dest === "thread" || d.dest === "chat" || d.dest === "none") return null;
  const bot = bots.byId(r.botId);
  if (!bot) return null;
  const loc = users.localeOf(bot.userId);
  const result = runResult(runId, note);
  // Nothing new goes nowhere: no Telegram/Slack/file/webhook copy of a quiet run either (its thread and log keep it).
  if (saysNothingNew(result)) return null;
  const text = tr(loc, "Routine “{name}”: {result}", { name: r.name, result });
  try {
    if (d.dest === "telegram") { const { send } = await import("./telegram.js"); if (!(await send(bot, text)).length) throw new Error("Telegram"); }
    else if (d.dest === "slack") { const { slack } = await import("./slack.js"); if (!(await slack.toOwner(bot, text))) throw new Error("Slack"); }
    else if (d.dest === "discord") { const { discord } = await import("./discord.js"); if (!(await discord.toOwner(bot, text))) throw new Error("Discord"); }
    else if (d.dest === "matrix") { const { matrix } = await import("./matrix.js"); if (!(await matrix.toOwner(bot, text))) throw new Error("Matrix"); }
    else if (d.dest === "signal") { const { signal } = await import("./signal.js"); if (!(await signal.toOwner(bot, text))) throw new Error("Signal"); }
    else if (d.dest === "whatsapp") { const { whatsapp } = await import("./whatsapp.js"); if (!(await whatsapp.toOwner(bot, text))) throw new Error("WhatsApp"); }
    else if (d.dest === "imessage") { const { imessage } = await import("./imessage.js"); if (!(await imessage.toOwner(bot, text))) throw new Error("iMessage"); }
    else if (d.dest === "group") {
      const g = groups.byId(bot.id, d.target);
      const sink = g && g.status === "allowed" ? groupSinkFor(bot, g) : null;
      if (!sink) throw new Error("group");
      await guardGroupPost(bot, g!, text, (t) => sink.text(t), "routine"); // V1-062 (audiencecheck.ts): held for the owner when it may show private information
    } else if (d.dest === "file") {
      const day = new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-");
      const slug = r.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "routine";
      const f = storeBytes(bot.id, "routines", `${slug}-${day}.md`, Buffer.from(`# ${r.name}\n\n${result}\n`, "utf8"));
      return f.path;
    } else if (d.dest === "webhook") {
      if (!queueAutomationEvent(bot, d.target, `routine:${runId}`, { source: "routine", label: r.name, routineId: r.id, runId, result: clip(result, 20_000) })) throw new Error("webhook");
    }
    return d.dest;
  } catch (err) {
    console.error("[routine delivery]", (err as Error).message);
    rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, "The result of the routine “{name}” could not be delivered where you chose. It is in the routine's thread.", { name: r.name }) });
    return null;
  }
}

// ── Read and prepare only ────────────────────────────────────────────────────────────────────────────────────────
/** The routine a turn's spend scope belongs to ("routine:<runId>", agent/spend.ts scopeKey.routine), if any. */
function routineOfScope(spendKey: string | undefined): string | null {
  const m = /^routine:(.+)$/.exec(spendKey ?? "");
  return m ? routineOfRun(m[1]) : null;
}
export const readOnlyRoutine = (routineId: string) => missionConfig(routineId)?.mode === "monitor" || deliveryOf(routineId).readOnly;

/** The tools gate (agent/authorize.ts): an action that cannot be undone, in a « read and prepare only » routine → refused. */
export function readOnlyBlock(turn: { spendKey?: string; user: { locale: UserRecord["locale"] } }, irr: Irreversible | null): { kind: "block"; reason: string } | null {
  if (!irr) return null;
  const id = routineOfScope(turn.spendKey);
  if (!id || !readOnlyRoutine(id)) return null;
  return { kind: "block", reason: tr(turn.user.locale, "This routine is set to « read and prepare only »: nothing is sent, deleted, published or paid during its runs. Prepare it as a draft and say so in your report.") };
}

/** The line added to a « read and prepare only » run's instruction (scheduler.ts). */
export const readOnlyNote = (routineId: string) => (readOnlyRoutine(routineId) ? "\n\n[Read and prepare only: during this run you may read, search and prepare drafts, but nothing that cannot be undone — no sending, deleting, publishing, confirming, booking or paying. Those actions are refused. End with what you prepared and what the user must do to finish it.]" : "");

// ── Routes ───────────────────────────────────────────────────────────────────────────────────────────────────────
type Env = { Variables: { user: UserRecord } };
export function registerRoutineDeliveryRoutes(api: Hono<Env>) {
  const own = (c: Context<Env>) => routines.owned(c.get("user").id, c.req.param("id") ?? "") ?? fail(404, tr(c.get("user").locale, "That routine does not exist."));
  const view = (r: RoutineRecord) => ({ ...deliveryOf(r.id), choices: choicesFor(bots.byId(r.botId)!) });
  api.get("/routines/:id/delivery", (c) => c.json(view(own(c))));
  api.put("/routines/:id/delivery", async (c) => {
    const r = own(c);
    const b = await body(c);
    try { setDelivery(r, { dest: b.dest, target: b.target, readOnly: b.readOnly }, c.get("user").locale); } catch (err) { if (err instanceof DeliveryError) fail(400, err.message); throw err; }
    emit(c.get("user").id, { type: "routines", botId: r.botId });
    return c.json(view(r));
  });
}

onRunEnded((r, status, note, runId) => { void deliverResult(r, status, note, runId); });
