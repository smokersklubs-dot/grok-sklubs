/**
 * Platform item 9 (EQU07): « Conversations de l'espace » on a bot's sharing panel (owner), saved at once, and the policy
 * line a person of the workspace sees on a shared bot. Server: server/src/memberchats.ts.
 */
import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import type { Bot } from "../types";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";

type Mode = "private" | "shared";

export function MemberChatsSetting({ bot }: { bot: Bot }) {
  const t = useT();
  const [mode, setMode] = useState<Mode | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void api<{ mode: Mode }>("GET", `/bots/${encodeURIComponent(bot.id)}/member-chats`).then((r) => setMode(r?.mode === "private" || r?.mode === "shared" ? r.mode : null), () => setMode(null)); }, [bot.id]);
  if (!mode) return null;
  const save = async (m: Mode) => {
    setError(null); const before = mode; setMode(m);
    try { setMode((await api<{ mode: Mode }>("PUT", `/bots/${encodeURIComponent(bot.id)}/member-chats`, { mode: m })).mode); } catch (e) { setMode(before); setError(errText(e)); }
  };
  return (
    <fieldset className="field">
      <legend className="field-label">{t("memberChats.title")}</legend>
      <label className="radio-row"><input type="radio" name={`mc-${bot.id}`} checked={mode === "private"} onChange={() => void save("private")} /> {t("memberChats.private")}</label>
      <label className="radio-row"><input type="radio" name={`mc-${bot.id}`} checked={mode === "shared"} onChange={() => void save("shared")} /> {t("memberChats.shared")}</label>
      <p className="field-hint">{t(mode === "private" ? "memberChats.privateHint" : "memberChats.sharedHint")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </fieldset>
  );
}

/** For someone of the workspace: who reads what they write to this shared bot. */
export function MemberChatsNote({ ownerName }: { ownerName: string }) {
  const t = useT();
  return <p className="muted small"><Icon name="lock" size={13} /> {t("memberChats.note", { owner: ownerName })}</p>;
}
