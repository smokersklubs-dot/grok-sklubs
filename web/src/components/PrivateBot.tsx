/**
 * Bot settings → Sécurité: « Bot privé » (server agent/privatebots.ts). On: every message between this bot and another
 * bot waits for the owner's yes, and the bot leaves (and is kept out of) every group chat.
 */
import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import type { Bot } from "../types";
import { ErrorNote, Toggle } from "./ui";

export function BotPrivateToggle({ bot }: { bot: Bot }) {
  const t = useT();
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void api<{ private: boolean }>("GET", `/bots/${encodeURIComponent(bot.id)}/private`).then((r) => setOn(typeof r?.private === "boolean" ? r.private : null), () => setOn(null)); }, [bot.id]);
  if (on === null || bot.kind !== "agent") return null;
  const save = async (next: boolean) => {
    setError(null);
    try { setOn((await api<{ private: boolean }>("PUT", `/bots/${encodeURIComponent(bot.id)}/private`, { on: next })).private); } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="action-row private-bot">
      <div><p className="action-title">{t("privateBot.title")}</p><p className="muted small">{t("privateBot.hint", { name: bot.name })}</p>
        <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote></div>
      <Toggle checked={on} label={t("privateBot.title")} onChange={(next) => void save(next)} />
    </div>
  );
}
