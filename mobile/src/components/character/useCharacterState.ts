import { useStore } from "../../state/store";
import { useCall } from "../../voice/call";
import { stateOf } from "./model";

/** Subscribe to the call's expression rather than every transcription/audio update. */
export function useCharacterState(botId: string) {
  const live = useStore((s) => s.live[botId]);
  return useCall((s) => stateOf(live, s.call?.botId === botId ? s.call : undefined));
}
