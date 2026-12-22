import { useEffect, useState, type ReactNode } from "react";
import { api, enc } from "../api";
import { shownOffers } from "../lib/serverOffers";
import type { Bot } from "../types";
import { BotSshComputers } from "./BotSshComputers";
import { BotWorktrees } from "./BotWorktrees";
import { asDeveloperStatus } from "./DeveloperStudioPanels";

/** A bot's worktrees and SSH computers in its settings, only where this server offers them (GET /bots/:id/developer). */
export function BotMachineTools({ bot, children }: { bot: Bot; children: ReactNode }) {
  const [shown, setShown] = useState(() => shownOffers(null));
  useEffect(() => {
    const ctl = new AbortController();
    api<unknown>("GET", `/bots/${enc(bot.id)}/developer`, undefined, ctl.signal).then((s) => { if (!ctl.signal.aborted) setShown(shownOffers(asDeveloperStatus(s))); }, () => undefined);
    return () => ctl.abort();
  }, [bot.id]);
  return (
    <>
      {shown.worktrees && <BotWorktrees bot={bot} />}
      {children}
      {shown.ssh !== "off" && <BotSshComputers bot={bot} removeOnly={shown.ssh === "remove"} />}
    </>
  );
}
