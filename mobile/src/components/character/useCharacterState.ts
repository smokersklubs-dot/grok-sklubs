import { useEffect, useState } from "react";
import { useStore } from "../../state/store";
import { useCall } from "../../voice/call";
import { stateOf } from "./model";
import { companionLiveState } from "../../../../server/src/clientshared/companionPresence";
import { completedCompanionReply, markCompanionTurn, type CompanionTurnMark } from "../../../../server/src/clientshared/companionTurn";

/** Subscribe to the call's expression rather than every transcription/audio update.
 * A short greeting after a verified fresh answer is local presentation, not a mission-success signal. */
export function useCharacterState(botId: string) {
  const live = useStore((s) => s.live[botId]);
  const focused = useStore((s) => s.openBotId === botId && s.boot === "ready");
  const base = useCall((s) => stateOf(live, s.call?.botId === botId ? s.call : undefined));
  const [happy, setHappy] = useState<string | null>(null);
  useEffect(() => {
    setHappy(null);
    if (!focused) return;
    let mark: CompanionTurnMark | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => { clearTimeout(timer); setHappy(null); };
    const off = useStore.subscribe((s, prev) => {
      // A reconnect, account, server or chat change must not celebrate an old reply.
      if (s.openBotId !== botId || s.boot !== "ready" || !s.online || s.user?.id !== prev.user?.id || s.client !== prev.client || s.origin !== prev.origin || !prev.online) {
        mark = null; clear(); return;
      }
      const before = prev.live[botId], now = s.live[botId];
      if (!before?.running && now?.running) {
        clear(); mark = markCompanionTurn(s.threads[botId], now.thread ?? 0);
      } else if (before?.running && now && !now.running) {
        const witnessed = completedCompanionReply(mark, s.threads[botId], companionLiveState(now) === "waiting");
        mark = null;
        if (witnessed) {
          clear(); setHappy(botId);
          timer = setTimeout(() => setHappy(null), 1500);
        }
      } else if (companionLiveState(now) === "waiting") { mark = null; clear(); }
    });
    return () => { off(); clearTimeout(timer); };
  }, [botId, focused]);
  return focused && happy === botId && base === "idle" ? "happy" : base;
}
