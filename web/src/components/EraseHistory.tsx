import { useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/**
 * « Tout effacer » at the foot of a bot's conversations (server convshare.ts eraseHistory, OBT-052): every conversation
 * goes, and the bot's files too when ticked. It cannot be undone, so the button only works once the bot's name is typed.
 */
export function EraseHistory({ bot, onDone }: { bot: Bot; onDone: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [files, setFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().toLowerCase() === bot.name.trim().toLowerCase();
  const erase = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ erased: { messages: number; conversations: number } }>("POST", `/bots/${enc(bot.id)}/erase-history`, { confirm: name, files });
      await useStore.getState().loadRows(bot.id);
      useStore.getState().showToast(t("erase.done", { n: r.erased.messages, c: r.erased.conversations }));
      onDone();
    } catch (e) { setError(errText(e)); setBusy(false); }
  };
  if (!open) return <p className="erase-history"><button type="button" className="btn btn-small btn-ghost" onClick={() => setOpen(true)}><Icon name="trash" size={13} /> {t("erase.open")}</button></p>;
  return (
    <form className="erase-history is-open" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void erase(); }}>
      <p className="small"><strong>{t("erase.title", { name: bot.name })}</strong> {t("erase.what")}</p>
      <label className="check small"><input type="checkbox" checked={files} onChange={(e) => setFiles(e.target.checked)} disabled={busy} /> {t("erase.files")}</label>
      <label className="small">{t("erase.confirm", { name: bot.name })}
        <input className="input input-small" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} autoComplete="off" />
      </label>
      {error && <p className="notice-error small" role="alert">{error}</p>}
      <p className="erase-history-actions">
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => { setOpen(false); setName(""); setError(null); }}>{t("common.cancel")}</button>
        <button type="submit" className="btn btn-small btn-danger" disabled={!ready || busy}>{t("erase.go")}</button>
      </p>
    </form>
  );
}
