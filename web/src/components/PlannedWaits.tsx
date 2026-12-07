import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";

/**
 * OBT-043 — the waits the bot opened (« repasse plus tard », server agent/waitlater.ts), above the composer: what it waits
 * for and around when it comes back. « Annuler » drops one: the bot will not wake up for it. `tick` changes when the
 * chat gets a new line (a wait opened, or the bot woke up), which is when the list is read again.
 */
interface Wait { id: number; thread: number; dueAt: number; reason: string }

export function PlannedWaits({ botId, tick }: { botId: string; tick: number }) {
  const t = useT();
  const [waits, setWaits] = useState<Wait[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  useEffect(() => {
    let dead = false;
    api<{ waits: Wait[] }>("GET", `/bots/${enc(botId)}/waits`).then((r) => { if (!dead) setWaits(Array.isArray(r?.waits) ? r.waits : []); }, () => undefined);
    return () => { dead = true; };
  }, [botId, tick]);
  if (!waits.length) return null;
  const cancel = async (id: number) => {
    setBusy(id);
    try { setWaits((await api<{ waits: Wait[] }>("DELETE", `/bots/${enc(botId)}/waits/${id}`)).waits); useStore.getState().showToast(t("waits.cancelled")); }
    catch (e) { useStore.getState().showToast(errText(e)); setWaits((l) => l.filter((w) => w.id !== id)); }
    finally { setBusy(null); }
  };
  const at = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="queued-notes" role="region" aria-label={t("waits.title")}>
      <p className="queued-notes-title"><Icon name="clock" size={12} /> {t("waits.title")}</p>
      <ul>
        {waits.map((w) => (
          <li key={w.id}>
            <span className="queued-notes-text">{t("waits.item", { time: at(w.dueAt), reason: w.reason })}</span>
            <span className="queued-notes-actions">
              <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void cancel(w.id)}>{t("common.cancel")}</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
