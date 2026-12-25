import { useEffect, useId, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { dateTime } from "../lib/format";
import { Loading } from "./ui";
import "../styles/surveillance.css";
import "./Hosted.css";

/** Administration → Pages (hosted operators; server: pagemoderation.ts): the reports visitors sent, and the pages taken down. */
interface PageLine { id: string; title: string; url: string | null; account: string }
interface PageReport extends PageLine { reason: string; note: string; contact: string; status: "open" | "done"; createdAt: number; blocked: boolean }
interface PagesData { blocked: (PageLine & { blockedAt: number })[]; reports: PageReport[] }

export function PagesModeration({ onError }: { onError: (e: string | null) => void }) {
  const t = useT();
  const id = useId();
  const [data, setData] = useState<PagesData | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (method: "GET" | "POST" | "DELETE", path: string, body?: unknown) => {
    setBusy(true); onError(null);
    try { setData(await api<PagesData>(method, `/admin/pages${path}`, body)); return true; } catch (e) { onError(errText(e)); return false; } finally { setBusy(false); }
  };
  useEffect(() => { void run("GET", ""); }, []);
  const line = (p: PageLine, at: number) => (
    <>
      <p className="surv-card-text"><b dir="auto">{p.title}</b></p>
      <p className="surv-card-meta">{p.account} · {dateTime(at)}</p>
      <p className="surv-card-meta">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" dir="ltr">{p.url}</a> : t("pagemod.noPage")}</p>
    </>
  );
  return (
    <div className="hosted-pages">
      <p className="muted">{t("pagemod.intro")}</p>
      <form className="field" onSubmit={(e) => { e.preventDefault(); void run("POST", "/block", { page: address.trim() }).then((ok) => { if (ok) setAddress(""); }); }}>
        <label className="field-label" htmlFor={id}>{t("pagemod.address")}</label>
        <input id={id} className="input" dir="ltr" value={address} maxLength={400} placeholder="https://…/p/…" onChange={(e) => setAddress(e.target.value)} />
        <div className="hosted-actions"><button type="submit" className="btn btn-small" disabled={busy || !address.trim()}>{t("pagemod.block")}</button></div>
      </form>
      {!data ? busy && <Loading /> : (
        <>
          <h3>{t("pagemod.reports")}</h3>
          {data.reports.length === 0 && <p className="muted">{t("pagemod.noReports")}</p>}
          <ul className="surv-list">
            {data.reports.map((r) => (
              <li key={r.id} className={`surv-card is-warn ${r.status === "done" ? "is-acked" : ""}`}>
                <div className="surv-card-chips">
                  <span className="chip surv-sev is-warn">{t(`pagemod.reason.${r.reason}` as Key)}</span>
                  {r.blocked && <span className="chip">{t("pagemod.isBlocked")}</span>}
                  {r.status === "done" && <span className="chip">{t("reports.handled")}</span>}
                </div>
                {line(r, r.createdAt)}
                {r.note && <p className="surv-card-text">{t("reports.note", { note: r.note })}</p>}
                {r.contact && <p className="surv-card-meta">{t("pagemod.contact", { email: r.contact })}</p>}
                <div className="hosted-actions">
                  {r.url && !r.blocked && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run("POST", "/block", { page: r.url })}>{t("pagemod.block")}</button>}
                  <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run("POST", `/reports/${enc(r.id)}/done`, { done: r.status !== "done" })}>{t(r.status === "done" ? "reports.reopen" : "reports.done")}</button>
                </div>
              </li>
            ))}
          </ul>
          <h3>{t("pagemod.blocked")}</h3>
          {data.blocked.length === 0 && <p className="muted">{t("pagemod.noBlocked")}</p>}
          <ul className="surv-list">
            {data.blocked.map((p) => (
              <li key={p.id} className="surv-card">
                {line(p, p.blockedAt)}
                <div className="hosted-actions"><button type="button" className="btn btn-small" disabled={busy} onClick={() => void run("DELETE", `/block/${enc(p.id)}`)}>{t("pagemod.unblock")}</button></div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
