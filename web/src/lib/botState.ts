/**
 * What a bot's character is doing right now, derived from the live store:
 * waiting > speaking (voice call) > working/thinking > euphoric (a gem, see cheer.ts) or happy (just replied)
 * > listening (voice call) > sleeping (its Linux computer is asleep) > idle.
 */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { useStore } from "../store";
import { useCheer } from "./cheer";
import { operationalState } from "./agentProfile";
import { companionLiveState } from "../../../server/src/clientshared/companionPresence";
import { characterMissionState, resolveCharacterState, turnOutcome, type CharacterMissionState, type CharacterState } from "./characterState";

export { CHARACTER_STATES, type CharacterState } from "./characterState";

const HAPPY_MS = 1500;

/* ---------- "Just replied": a short happy moment after a turn ends with a new assistant message ---------- */

const useHappy = create<{ until: Record<string, number> }>(() => ({ until: {} }));

interface RunMark { seq: number; generation: number; lane: number }
const runStart: Record<string, RunMark> = {};
let watching = false;

function watchTurns(): void {
  if (watching) return;
  watching = true;
  useStore.subscribe((s, prev) => {
    if (s.live === prev.live) return;
    for (const [id, l] of Object.entries(s.live)) {
      const before = prev.live[id]?.running;
      const thread = s.threads[id];
      if (!before && l.running) {
        delete runStart[id];
        if (thread?.loaded) runStart[id] = { seq: thread.rows.at(-1)?.seq ?? -1, generation: thread.generation, lane: l.thread ?? 0 };
        if (useHappy.getState().until[id]) useHappy.setState((h) => ({ until: { ...h.until, [id]: 0 } }));
      } else if (before && !l.running) {
        const mark = runStart[id];
        delete runStart[id];
        // A reconnect, an unread thread or a new conversation gives no evidence that this turn succeeded.
        if (!mark || companionLiveState(l) === "waiting" || !thread?.loaded || thread.generation !== mark.generation) continue;
        if (turnOutcome(thread.rows, mark.lane, mark.seq) === "reply") {
          useHappy.setState((h) => ({ until: { ...h.until, [id]: Date.now() + HAPPY_MS } }));
        }
      }
    }
  });
}

/* ---------- The derived state ---------- */

/** Reuse the current chat's authorized data when a command card is not on screen. */
export function useBotWorkState(botId?: string, cardState?: CharacterMissionState): CharacterMissionState {
  return useStore((s) => {
    if (cardState || !botId) return cardState ?? "idle";
    const bot = s.bots[botId];
    const live = s.live[botId];
    const liveActivity = companionLiveState(live);
    if (liveActivity === "waiting") return "waiting";
    const state = operationalState({ pause: bot?.pause, live });
    const tasks = bot && !bot.access ? s.tasks : null;
    if (state === "paused" || state === "waiting") return state;
    if (tasks?.some(t => t.botId === botId && t.state === "needs_input")) return "waiting";
    if (state === "working" || liveActivity === "working" || liveActivity === "thinking") return "working";
    const thread = s.threads[botId];
    if (thread?.loaded && turnOutcome(thread.rows) === "error") return "error";
    return tasks?.some(t => t.botId === botId && t.state === "working") ? "working" : "idle";
  });
}

function baseState(s: ReturnType<typeof useStore.getState>, botId: string): CharacterState {
  const live = s.live[botId];
  const liveActivity = companionLiveState(live);
  if (liveActivity === "waiting") return "waiting";
  const call = s.call;
  const inCall = !!call && call.botId === botId && call.status === "live";
  if (inCall && call.speaking) return "speaking";
  if (liveActivity !== "idle") return liveActivity;
  if (inCall && !call.muted) return "listening";
  const c = s.computer;
  if (c && c.kind === "linux") {
    const d = c.desktops.find((x) => x.botId === botId);
    if (d && !d.open) return "sleeping";
  }
  return "idle";
}

/** The character state of a bot (re-renders only when that bot's state word changes). */
export function useBotPresence(botId: string | undefined, cardState?: CharacterMissionState) {
  watchTurns();
  const work = useBotWorkState(botId, cardState);
  const base = useStore((s) => (botId ? baseState(s, botId) : "idle"));
  const happyUntil = useHappy((h) => (botId ? h.until[botId] ?? 0 : 0));
  const cheerUntil = useCheer((c) => (botId ? c.until[botId] ?? 0 : 0));
  const [, setNow] = useState(0);
  const now = Date.now();
  const happy = happyUntil > now;
  const euphoric = cheerUntil > now;
  useEffect(() => {
    const ends = [happy ? happyUntil : 0, euphoric ? cheerUntil : 0].filter(Boolean);
    if (!ends.length) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(...ends) - Date.now() + 10);
    return () => window.clearTimeout(timer);
  }, [happy, happyUntil, euphoric, cheerUntil]);
  const expression = resolveCharacterState(base, happy && work === "idle", euphoric && work === "idle");
  return { state: characterMissionState(expression, work), work };
}

export function useBotState(botId: string | undefined): CharacterState {
  return useBotPresence(botId).state;
}
