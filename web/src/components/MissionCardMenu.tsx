import { useState } from "react";
import { useT } from "../i18n";
import { useStore } from "../store";
import { openBoard } from "../lib/workboard";
import { openMission } from "../lib/workRoute";
import type { MissionSummary } from "../types";
import { Icon } from "./Icon";
import { Menu, MenuItem } from "./ui";

/**
 * The « … » at the right of a mission card (as on the owner's mockup): open the mission, talk to the companion in
 * charge, or see the board. Every entry opens a real screen; none changes the mission behind the person's back.
 */
export function MissionCardMenu({ m }: { m: MissionSummary }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const bot = useStore((s) => (m.botId ? s.bots[m.botId] : undefined));
  const close = () => setOpen(false);
  return (
    <span className="xf-mcard-more">
      <button type="button" className="icon-btn xf-icon-soft" aria-label={t("xf.mcard.menu", { title: m.title })} title={t("xf.mcard.menu", { title: m.title })}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="more" size={18} />
      </button>
      <Menu open={open} onClose={close} align="right" label={t("xf.mcard.menu", { title: m.title })}>
        <MenuItem icon="target" onClick={() => { close(); openMission(m.id); }}>{t("xf.mcard.open")}</MenuItem>
        {bot && <MenuItem icon="chat" onClick={() => { close(); useStore.getState().selectBot(bot.id); }}>{t("xf.mcard.talk", { name: bot.name })}</MenuItem>}
        <MenuItem icon="tasks" onClick={() => { close(); openBoard("board"); }}>{t("xf.mcard.board")}</MenuItem>
      </Menu>
    </span>
  );
}
