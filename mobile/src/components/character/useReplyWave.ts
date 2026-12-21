import { useEffect, useState } from "react";
import { useStore } from "../../state/store";
import { useMotionAllowed } from "./motionPreferences";

/** A wave acknowledges a new reply in the open conversation, never a successful task.
 * Observe the actual start and end. An interrupted stream can be closed as a message
 * before the stop notice arrives, so a change of streaming flag alone is insufficient. */
export function useReplyWave(botId: string, enabled: boolean) {
  const allowed = useMotionAllowed();
  const [wavingFor, setWavingFor] = useState<string | null>(null);
  useEffect(() => {
    setWavingFor(null);
    if (!enabled || !allowed) return;
    let start: { generation: number; seq: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = useStore.subscribe((s, prev) => {
      const thread = s.threads[botId], live = s.live[botId];
      const before = prev.live[botId];
      if (live === before && thread === prev.threads[botId] && s.online === prev.online &&
          s.openBotId === prev.openBotId && s.client === prev.client && s.user?.id === prev.user?.id) return;
      clearTimeout(timer);
      setWavingFor(null);
      if (!s.online || s.openBotId !== botId || s.client !== prev.client || s.user?.id !== prev.user?.id ||
          !thread?.loaded || thread.loading || thread.error || !live || live.thread || live.awaiting || live.queued ||
          live.tasks?.length || (start && start.generation !== thread.generation)) {
        start = null;
        return;
      }
      // GET /bots may omit idle agents. A full roster refresh is not a turn transition.
      if (s.bots !== prev.bots) { start = null; return; }
      if (live.running) {
        if (!before?.running) start = { generation: thread.generation, seq: thread.rows.at(-1)?.seq ?? -1 };
        return;
      }
      const mark = start;
      start = null;
      const last = thread.rows.at(-1);
      if (!mark || !before?.running || !last || last.seq <= mark.seq || last.thread) return;
      const b = last.body;
      if (b.kind !== "message" || b.role !== "assistant" || b.deleted ||
          b.streaming || b.editedTo || !(b.text.trim() || b.page || b.attachments?.length)) return;
      for (let i = thread.rows.length - 1; i >= 0 && thread.rows[i].seq > mark.seq; i--) {
        const part = thread.rows[i].body;
        if (part.kind === "notice" || part.kind === "card" ||
            (part.kind === "step" && part.status !== "done") ||
            (part.kind === "event" && part.tone === "warn")) return;
      }
      // Let a trailing interruption cancel the gesture before it starts.
      timer = setTimeout(() => {
        setWavingFor(botId);
        timer = setTimeout(() => setWavingFor(null), 1500);
      }, 180);
    });
    return () => { off(); clearTimeout(timer); };
  }, [botId, enabled, allowed]);
  return enabled && allowed && wavingFor === botId;
}
