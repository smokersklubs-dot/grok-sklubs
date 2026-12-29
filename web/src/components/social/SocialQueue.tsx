/**
 * Social Studio — the queue (scheduled, publishing), what went out (with the network's id and link, and the last
 * check of its status) and what did not (failed, « à vérifier » after an unclear answer, where the owner says whether
 * the post is on the network). Also the analytics: only the numbers each network's API grants; « indisponible » else.
 */
import { useState } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { intlLocale, useLocale, useT } from "../../i18n";
import { Icon } from "../Icon";
import { EmptyState, NetworkLogo, StatusPill, when } from "./SocialBits";
import { confirmedPublication, deliveryDisplay } from "./deliveryState";
import type { Delivery, Overview, Post } from "./socialApi";

type Row = { p: Post; d: Delivery };
const rowsOf = (posts: Post[], ok: (d: Delivery) => boolean) => posts.flatMap((p) => p.deliveries.filter(ok).map((d) => ({ p, d })));

function Line({ r, children }: { r: Row; children?: React.ReactNode }) {
  const t = useT();
  const api=useSocialApi();
  const loc = intlLocale();
  const { p, d } = r;
  return (
    <li className="sx-q-row">
      {d.network && <NetworkLogo id={d.network} size={24} label={d.network} />}
      <div className="sx-q-main">
        <span className="sx-q-title">{p.title || p.text.slice(0, 90)}</span>
        <span className="sx-q-meta">
          <span>{d.handle}</span>
          <span><Icon name="clock" size={12} />{when(d.publishedAt ?? (d.status === "scheduled" ? d.nextTryAt : null) ?? p.scheduledAt, loc)}</span>
          {d.externalId && <span className="sx-q-id">{t("social.queue.id")} {d.externalId.length > 24 ? d.externalId.slice(0, 24) + "…" : d.externalId}</span>}
          {d.remoteStatus && d.status === "published" && <span>{t("social.queue.remote", { status: t(`social.remote.${d.remoteStatus}` as never) })}</span>}
          {d.attempts > 1 && <span>{t("social.queue.attempts", { n: d.attempts })}</span>}
        </span>
        {d.lastError && d.status !== "published" && <span className="sx-q-error">{d.lastError}</span>}
      </div>
      <StatusPill status={deliveryDisplay(d)} />
      {d.externalUrl && <a className="btn btn-small btn-ghost" href={d.externalUrl} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />{t("social.queue.view")}</a>}
      {children}
    </li>
  );
}

export function SocialQueue({ posts, onChanged, onOpen, remoteEnabled }: { posts: Post[]; onChanged: (n: string) => void; onOpen: (p: Post) => void; remoteEnabled:boolean }) {
  const t = useT();
  const api=useSocialApi();
  const [error, setError] = useState("");
  const [url, setUrl] = useState<Record<string, string>>({});
  const upcoming = rowsOf(posts, (d) => d.status === "scheduled" || d.status === "publishing");
  const receipts = rowsOf(posts, d => d.status === "published" && !confirmedPublication(d));
  const done = rowsOf(posts, confirmedPublication).sort((a, b) => (b.d.publishedAt ?? 0) - (a.d.publishedAt ?? 0));
  const bad = rowsOf(posts, (d) => d.status === "failed" || d.status === "needs_check");
  const check = async (r: Row, found: boolean) => {
    setError("");
    try { await api("POST", `/social/posts/${r.p.id}/check/${r.d.accountId}`, { found, url: url[r.p.id + r.d.accountId] ?? "" }); onChanged(t(found ? "social.notice.markedPublished" : "social.notice.retrying")); }
    catch (e) { setError(errText(e)); }
  };
  const del = async (r: Row) => {
    if (!window.confirm(t("social.confirm.remote"))) return;
    try { await api("DELETE", `/social/posts/${r.p.id}/remote/${r.d.accountId}`); onChanged(t("social.notice.remoteDeleted")); } catch (e) { setError(errText(e)); }
  };
  return (
    <>
      {error && <p className="sx-error" role="alert">{error}</p>}
      <section className="home-section" aria-labelledby="sx-q-up">
        <div className="home-section-head"><h2 id="sx-q-up"><Icon name="clock" size={18} />{t("social.queue.upcoming")}<span className="home-count">{upcoming.length}</span></h2></div>
        {upcoming.length ? <ul className="sx-q-list">{upcoming.map((r) => <Line key={r.p.id + r.d.accountId} r={r}><button type="button" className="btn btn-small btn-ghost" onClick={() => onOpen(r.p)}>{t("social.queue.open")}</button></Line>)}</ul>
          : <EmptyState icon="publish" title={t("social.queue.noneUpcoming")} />}
      </section>
      <section className="home-section" aria-labelledby="sx-q-bad">
        <div className="home-section-head"><h2 id="sx-q-bad"><Icon name="alert" size={18} />{t("social.queue.problems")}<span className="home-count">{bad.length}</span></h2></div>
        {bad.length ? (
          <ul className="sx-q-list">{bad.map((r) => (
            <Line key={r.p.id + r.d.accountId} r={r}>
              {r.d.status === "needs_check" ? (
                <div className="sx-q-check">
                  <p>{t("social.queue.checkHelp")}</p>
                  <input className="input" type="url" placeholder="https://…" aria-label={t("social.queue.checkUrl")} value={url[r.p.id + r.d.accountId] ?? ""} onChange={(e) => setUrl((u) => ({ ...u, [r.p.id + r.d.accountId]: e.target.value }))} />
                  <button type="button" className="btn btn-small" disabled={!remoteEnabled} onClick={() => void check(r, true)}>{t("social.queue.found")}</button>
                  <button type="button" className="btn btn-small btn-ghost" disabled={!remoteEnabled} onClick={() => void check(r, false)}>{t("social.queue.notFound")}</button>
                </div>
              ) : <button type="button" className="btn btn-small btn-ghost" onClick={() => onOpen(r.p)}>{t("social.queue.fix")}</button>}
            </Line>
          ))}</ul>
        ) : <p className="muted">{t("social.queue.noProblems")}</p>}
      </section>
      {receipts.length > 0 && <section className="home-section" aria-labelledby="sx-q-receipts"><div className="home-section-head"><h2 id="sx-q-receipts"><Icon name="clock" size={18}/>{t("social.queue.receipts")}<span className="home-count">{receipts.length}</span></h2></div><p className="dest-note">{t("social.queue.receiptsHint")}</p><ul className="sx-q-list">{receipts.map(r=><Line key={r.p.id+r.d.accountId} r={r}/>)}</ul></section>}
      <section className="home-section" aria-labelledby="sx-q-done">
        <div className="home-section-head"><h2 id="sx-q-done"><Icon name="check" size={18} />{t("social.queue.published")}<span className="home-count">{done.length}</span></h2></div>
        {done.length ? <ul className="sx-q-list">{done.slice(0, 60).map((r) => <Line key={r.p.id + r.d.accountId} r={r}>{r.d.remoteStatus !== "deleted" && <button type="button" className="btn btn-small btn-ghost" disabled={!remoteEnabled} onClick={() => void del(r)} title={t("social.queue.deleteRemote")} aria-label={t("social.queue.deleteRemote")}><Icon name="trash" size={14} /></button>}</Line>)}</ul>
          : <EmptyState icon="report" title={t("social.queue.noneDone")} />}
      </section>
    </>
  );
}

const REFRESH_FAILED: Record<string, string> = {
  fr: "Actualisation impossible. Les chiffres affichés n’ont pas été actualisés.",
  en: "Could not refresh. The displayed figures have not been updated.",
  zh: "无法刷新。显示的统计数据尚未更新。",
  es: "No se pudo actualizar. Las cifras mostradas no se han actualizado.",
  de: "Aktualisierung fehlgeschlagen. Die angezeigten Zahlen wurden nicht aktualisiert.",
  it: "Impossibile aggiornare. I dati visualizzati non sono stati aggiornati.",
  pt: "Não foi possível atualizar. Os valores apresentados não foram atualizados.",
  ja: "更新できませんでした。表示中の数値は更新されていません。",
  ar: "تعذر التحديث. لم تُحدَّث الأرقام المعروضة.",
  hi: "रीफ़्रेश नहीं हो सका। दिखाए गए आँकड़े अपडेट नहीं हुए हैं।",
};
export function SocialAnalytics({ posts, overview }: { posts: Post[]; overview: Overview }) {
  const t = useT(), locale = useLocale();
  const api=useSocialApi();
  const [m, setM] = useState<Record<string, Record<string, Record<string, number> | "unavailable" | { error: string }>>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [refreshErrors, setRefreshErrors] = useState<Record<string, boolean>>({});
  const done = posts.filter(p => p.deliveries.some(confirmedPublication));
  const refresh = async (p: Post) => {
    setBusy(x => ({ ...x, [p.id]: true })); setRefreshErrors(x => ({ ...x, [p.id]: false }));
    try {
      const r = await api<{ metrics: (typeof m)[string] }>("POST", `/social/posts/${p.id}/metrics`);
      if (!r.metrics || typeof r.metrics !== "object" || Array.isArray(r.metrics)) throw Error("Missing metrics");
      setM(x => ({ ...x, [p.id]: r.metrics }));
    } catch { setRefreshErrors(x => ({ ...x, [p.id]: true })); }
    finally { setBusy(x => ({ ...x, [p.id]: false })); }
  };
  if (!done.length) return <section className="home-section"><EmptyState icon="report" title={t("social.analytics.empty")} text={t("social.analytics.emptyText")} /></section>;
  return (
    <section className="home-section" aria-labelledby="sx-an-title">
      <div className="home-section-head"><h2 id="sx-an-title"><Icon name="chart" size={18} />{t("social.analytics.title")}</h2></div>
      <p className="dest-note"><Icon name="info" size={14} />{t("social.analytics.rule")}</p>
      <ul className="sx-q-list">
        {done.slice(0, 40).map((p) => (
          <li key={p.id} className="sx-an-post">
            <div className="sx-row"><strong>{p.title || p.text.slice(0, 80)}</strong><span className="sx-spacer" />
              <button type="button" className="btn btn-small" disabled={!overview.remoteEnabled || busy[p.id]} onClick={() => void refresh(p)}><Icon name="refresh" size={14} />{t("social.analytics.refresh")}</button></div>
            {refreshErrors[p.id] && <p className="sx-error" role="alert">{REFRESH_FAILED[locale] ?? REFRESH_FAILED.en}</p>}
            <ul className="sx-an-rows">
              {p.deliveries.filter(confirmedPublication).map((d) => {
                const got = m[p.id]?.[d.accountId] ?? d.metrics;
                const net = overview.networks.find((n) => n.id === d.network);
                return (
                  <li key={d.accountId}>
                    {d.network && <NetworkLogo id={d.network} size={20} label={net?.label} />}<span>{d.handle}</span>
                    {got === "unavailable" || (!got && net && !net.can.metrics) ? <span className="status-chip">{t("social.analytics.unavailable")}</span>
                      : got && "error" in got ? <span className="sx-error">{String(got.error)}</span>
                      : got ? <span className="sx-an-values">{Object.entries(got as Record<string, number>).map(([k, v]) => <span key={k}><strong>{v}</strong> {k}</span>)}</span>
                      : <span className="muted">{t("social.analytics.notYet")}</span>}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
