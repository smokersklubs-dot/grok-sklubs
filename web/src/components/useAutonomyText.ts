import { useEffect } from "react";
import { useT } from "../i18n";
import { autonomyTextKey } from "../lib/autonomyText";
import { useStore } from "../store";
import type { Autonomy } from "../types";

/** The text under an autonomy level, for the computers this server gives its bots (lib/autonomyText.ts). */
export function useAutonomyText(): (level: Autonomy) => string {
  const t = useT();
  const computer = useStore((s) => s.computer);
  useEffect(() => { if (!computer) void useStore.getState().loadComputer(); }, [computer]);
  return (level) => t(autonomyTextKey(level, computer?.kind));
}
