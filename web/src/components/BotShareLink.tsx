import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/** Server botshare.ts BotShare. */
export interface BotShareItem { id: string; url: string; botName: string; createdAt: number; expiresAt: number }
const DAYS = [1, 7, 30] as const;

/**
 * « Partager ce bot » (server botshare.ts): a public link to a copy of this bot (its card, its instructions and
 * skills — no conversations, memories or keys), that anyone signed in can add to their own account. The link ends
 * after 1, 7 or 30 days, and the owner can stop it at any time. Same gestures as the conversation share.
 */
export function BotShareLink({ bot }: { bot: Bot }) {
  const t = useT();
  const [shares, setShares] = useState<BotShareItem[] | null>(null);
  const [days, setDays] = useState<number>(7);
  const [made, setMade] = useState<BotShareItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/bots/${enc(bot.id)}`;
  useEffect(() => {
    let dead = false;
    api<{ shares: BotShareItem[] }>("GET", `${base}/shares`).then((r) => !dead && setShares(r.shares), () => !dead && setShares([]));
    return () => { dead = true; };
  }, [base]);
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };
  const share = () => run(async () => {
    const r = await api<{ share: BotShareItem; shares: BotShareItem[] }>("POST", `${base}/share`, { days });
    setMade(r.share); setShares(r.shares);
    try { await navigator.clipboard?.writeText(r.share.url); useStore.getState().showToast(t("convx.copied")); } catch { /* shown in the box */ }
  });
  const stop = (id: string) => run(async () => {
    const r = await api<{ shares: BotShareItem[] }>("DELETE", `${base}/shares/${enc(id)}`);
    setShares(r.shares); if (made?.id === id) setMade(null);
  });
  const until = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  return (
    <>
      <h3 className="pane-heading">{t("botshare.title")}</h3>
      <div className="conv-share">
        <label className="small conv-share-days">{t("convx.shareFor")}
          <select className="input input-small" value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={busy}>
            {DAYS.map((d) => <option key={d} value={d}>{t(d === 1 ? "convx.day1" : "convx.days", { n: d })}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void share()}><Icon name="external" size={13} /> {t("convx.share")}</button>
      </div>
      <p className="muted small">{t("botshare.hint")}</p>
      {made && <input className="input conv-share-url" readOnly value={made.url} aria-label={t("convx.link")} onFocus={(e) => e.currentTarget.select()} />}
      {shares && shares.length > 0 && (
        <ul className="conv-share-list">
          {shares.map((s) => (
            <li key={s.id}><span className="muted small">{t("convx.until", { date: until(s.expiresAt) })}</span>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void stop(s.id)}>{t("convx.stop")}</button></li>
          ))}
        </ul>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </>
  );
}
