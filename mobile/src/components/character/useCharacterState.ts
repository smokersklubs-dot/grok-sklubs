import { useStore } from "../../state/store";
import { useCall } from "../../voice/call";
import { stateOf } from "./model";

/** Subscribe to the call's expression rather than every transcription/audio update. */
export function useCharacterState(botId: string) {
  const live = useStore((s) => s.live[botId]);
  const callState = useCall((s) => stateOf(undefined, s.call?.botId === botId ? s.call : undefined));
  if (live?.awaiting) return "waiting" as const;
  if (callState === "speaking") return callState;
  if (live?.running) return stateOf(live);
  return callState;
}
