import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/** Server convshare.ts ConvShare. */
export interface ConvShareItem { id: string; generation: number; url: string; createdAt: number; expiresAt: number; revoked: boolean }
const DAYS = [1, 7, 30] as const;

/**
 * One conversation by hand (server convshare.ts): « Partager » (a read-only link that ends after 1, 7 or 30 days, stopped
 * at any time), « Archiver » / « Désarchiver », « Supprimer » (an earlier conversation, after a second tap).
 */
export function ConversationActions({ bot, generation, current, archived, onChanged }: { bot: Bot; generation: number; current: boolean; archived: boolean; onChanged: () => void }) {
  const t = useT();
  const [shares, setShares] = useState<ConvShareItem[] | null>(null);
  const [days, setDays] = useState<number>(7);
  const [made, setMade] = useState<ConvShareItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/bots/${enc(bot.id)}`;
  useEffect(() => {
    let dead = false;
    api<{ shares: ConvShareItem[] }>("GET", `${base}/conversation-shares`).then((r) => !dead && setShares(r.shares.filter((s) => s.generation === generation)), () => !dead && setShares([]));
    return () => { dead = true; };
  }, [base, generation]);
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };
  const share = () => run(async () => {
    const r = await api<{ share: ConvShareItem; shares: ConvShareItem[] }>("POST", `${base}/conversations/${generation}/shares`, { days });
    setMade(r.share); setShares(r.shares.filter((s) => s.generation === generation));
    try { await navigator.clipboard?.writeText(r.share.url); useStore.getState().showToast(t("convx.copied")); } catch { /* shown in the box */ }
  });
  const stop = (id: string) => run(async () => {
    const r = await api<{ shares: ConvShareItem[] }>("DELETE", `${base}/conversation-shares/${enc(id)}`);
    setShares(r.shares.filter((s) => s.generation === generation)); if (made?.id === id) setMade(null);
  });
  const archive = () => run(async () => { await api("POST", `${base}/conversations/${generation}/archive`, { archived: !archived }); onChanged(); });
  const remove = () => { if (!confirmDelete) { setConfirmDelete(true); return; } void run(async () => { await api("DELETE", `${base}/conversations/${generation}`); onChanged(); }); };
  const until = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  return (
    <div className="conv-actions" role="group" aria-label={t("convx.label")}>
      <div className="conv-share">
        <label className="small conv-share-days">{t("convx.shareFor")}
          <select className="input input-small" value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={busy}>
            {DAYS.map((d) => <option key={d} value={d}>{t(d === 1 ? "convx.day1" : "convx.days", { n: d })}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void share()}><Icon name="external" size={13} /> {t("convx.share")}</button>
      </div>
      <p className="muted small">{t("convx.shareHint")}</p>
      {made && <input className="input conv-share-url" readOnly value={made.url} aria-label={t("convx.link")} onFocus={(e) => e.currentTarget.select()} />}
      {shares && shares.length > 0 && (
        <ul className="conv-share-list">
          {shares.map((s) => (
            <li key={s.id}><span className="muted small">{t("convx.until", { date: until(s.expiresAt) })}</span>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void stop(s.id)}>{t("convx.stop")}</button></li>
          ))}
        </ul>
      )}
      <div className="conv-actions-row">
        {!current && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void archive()}><Icon name="folder" size={13} /> {t(archived ? "convx.unarchive" : "convx.archive")}</button>}
        {!current && <button type="button" className={`btn btn-small ${confirmDelete ? "btn-danger" : "btn-ghost"}`} disabled={busy} onClick={remove}><Icon name="trash" size={13} /> {t(confirmDelete ? "convx.deleteConfirm" : "convx.delete")}</button>}
        {current && <span className="muted small">{t("convx.currentHint")}</span>}
      </div>
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}
