import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { relTime } from "../lib/format";
import type { IcBenchGroup, IcBrainState, IcMethod, IcProcedure, IcSection, IcView } from "../../../server/src/intelcenter";
import { Icon } from "./Icon";
import { ErrorNote, Loading, Modal } from "./ui";
import "../styles/intel-center.css";

/**
 * « Intelligence Center » (server intelcenter.ts, GET /api/intelligence-center): the central intelligence's state (the
 * Contabo orchestrator, read with the bots' own client key, server side) and the model comparison grid. Sklubot shows;
 * the central server measures. Every cell reads « À évaluer » until a central benchmark publishes a result: no score is
 * made up here. Opened from the command center, for the owner and operators only (the server answers 403 to anyone else).
 */

const STATE_TONE: Record<IcBrainState, "ok" | "info" | "warn" | "danger"> = {
  ready: "ok", busy: "info", not_configured: "warn", invalid: "danger", unauthorized: "danger", timeout: "warn", offline: "danger", failed: "danger",
};
/** The modes' own names (technical names of the central server, the same in every language). */
const MODE_LABEL: Record<string, string> = { fast: "FAST", think: "THINK", deep: "DEEP THINK", work: "WORK", code: "WORK + CODE" };
const LOOP: Key[] = ["ic.loop.1", "ic.loop.2", "ic.loop.3", "ic.loop.4", "ic.loop.5", "ic.loop.6", "ic.loop.7", "ic.loop.8"];
const APPROVAL_STEP = 6;

/** The command center line, for the owner and operators. */
export function IntelligenceCommandStrip() {
  const t = useT();
  const allowed = useStore((s) => s.serverOwner === true || s.hosted?.operator === true);
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  return (
    <>
      <div className="chantier-strip">
        <Icon name="brain" size={16} />
        <span className="chantier-strip-text"><strong>{t("ic.title")}</strong> · <span className="muted">{t("ic.strip")}</span></span>
        <button type="button" className="btn btn-small" onClick={() => setOpen(true)}>{t("ic.open")}</button>
      </div>
      {open && (
        <Modal title={t("ic.title")} onClose={() => setOpen(false)} size="xl" className="ic-modal">
          <div className="modal-body"><IntelligenceCenter /></div>
        </Modal>
      )}
    </>
  );
}

export function IntelligenceCenter({ data }: { data?: IcView }) {
  const t = useT();
  const [view, setView] = useState<IcView | null>(data ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const load = useCallback(() => {
    if (data) return;
    setLoading(true);
    api<IcView>("GET", "/intelligence-center").then((v) => { setView(v); setError(null); }, (e) => setError(errText(e))).finally(() => setLoading(false));
  }, [data]);
  useEffect(load, [load]);
  const decide = async (p: IcProcedure, decision: "activate" | "retire") => {
    const key = `${p.slug}@${p.version}`;
    if (deciding || data) return;
    setDeciding(key);
    try {
      await api("POST", `/intelligence-center/procedures/${encodeURIComponent(p.slug)}/${p.version}`, { decision });
      useStore.getState().showToast(t(decision === "activate" ? "ic.proc.activated" : "ic.proc.retired"));
      load();
    } catch (e) { setError(errText(e)); } finally { setDeciding(null); }
  };
  if (!view) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const { brain } = view;
  const tone = STATE_TONE[brain.state];
  const time = new Date(brain.checkedAt).toLocaleTimeString(document.documentElement.lang || undefined, { hour: "2-digit", minute: "2-digit" });
  const live = brain.state === "ready" || brain.state === "busy";
  return (
    <div className="ic">
      <p className="ic-intro muted">{t("ic.intro")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>

      <section className={`ic-brain is-${tone}`} aria-labelledby="ic-brain-h">
        <header className="ic-brain-head">
          <div>
            <h3 id="ic-brain-h">{t("ic.brain")}</h3>
            <p className="ic-state" role="status"><span className="ic-dot" aria-hidden="true" />{t(`ic.state.${brain.state}` as Key)}</p>
          </div>
          <button type="button" className="btn btn-small" onClick={load} disabled={loading || !!data}>
            <Icon name="refresh" size={14} />{loading ? t("ic.refreshing") : t("ic.refresh")}
          </button>
        </header>
        {!live && <p className="ic-help">{t(`ic.help.${brain.state}` as Key)}</p>}
        {live && (
          <dl className="ic-facts">
            <div><dt>{t("ic.model")}</dt><dd>{brain.model ?? "—"}</dd></div>
            <div><dt>{t("ic.version")}</dt><dd>{brain.version ?? "—"}</dd></div>
            <div><dt>{t("ic.queue")}</dt><dd>{t("ic.queueValue", { active: brain.active, queued: brain.queued })}</dd></div>
            {brain.tokens24h !== null && <div><dt>{t("ic.budget")}</dt><dd>{brain.dailyTokens !== null ? t("ic.budgetOf", { used: fmt(brain.tokens24h), cap: fmt(brain.dailyTokens) }) : t("ic.budgetNoCap", { used: fmt(brain.tokens24h) })}</dd></div>}
            <div className="ic-facts-wide"><dt>{t("ic.modes")}</dt><dd className="ic-modes">{brain.modes.length ? brain.modes.map((m) => <span key={m} className="ic-mode">{MODE_LABEL[m] ?? m}</span>) : "—"}</dd></div>
          </dl>
        )}
        <p className="ic-checked muted">{t("ic.checked", { time })}</p>
      </section>

      <section className="ic-block" aria-labelledby="ic-grid-h">
        <div className="ic-block-head">
          <h3 id="ic-grid-h">{t("ic.grid")}</h3>
          <p className="muted">{t("ic.gridNote")}</p>
        </div>
        <div className="ic-table-wrap" tabIndex={0} role="region" aria-labelledby="ic-grid-h">
          <table className="ic-table">
            <thead>
              <tr>
                <th scope="col" className="ic-model-col">{t("ic.modelCol")}</th>
                {view.criteria.map((c) => <th key={c} scope="col">{t(`ic.crit.${c}` as Key)}</th>)}
              </tr>
            </thead>
            <tbody>
              {view.models.map((m) => (
                <tr key={m.id} className={m.main ? "is-main" : undefined}>
                  <th scope="row" className="ic-model-col">
                    <span className="ic-model-name">{m.name ?? t("ic.openSource")}</span>
                    {m.main && <span className="ic-main">{t("ic.main")}</span>}
                  </th>
                  {view.criteria.map((c) => {
                    const s = m.scores[c];
                    return <td key={c}>{s === null ? <span className="ic-tbd">{t("ic.toEvaluate")}</span> : <span className="ic-score">{s}</span>}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ic-block" aria-labelledby="ic-bench-h">
        <div className="ic-block-head">
          <h3 id="ic-bench-h">{t("ic.bench")}</h3>
          <p className="muted">{t("ic.benchNote")}</p>
        </div>
        <SectionBody section={view.bench} empty={t("ic.benchNone")}>{(rows) => <BenchTable rows={rows} />}</SectionBody>
      </section>

      <section className="ic-block" aria-labelledby="ic-proc-h">
        <div className="ic-block-head">
          <h3 id="ic-proc-h">{t("ic.proc")}</h3>
          <p className="muted">{t("ic.procNote")}</p>
        </div>
        <SectionBody section={view.procedures} empty={t("ic.procNone")}>
          {(rows) => <Procedures rows={rows} deciding={deciding} readOnly={!!data} onDecide={decide} />}
        </SectionBody>
      </section>

      <div className="ic-pair">
        <section className="ic-block" aria-labelledby="ic-exp-h">
          <div className="ic-block-head">
            <h3 id="ic-exp-h">{t("ic.exp")}</h3>
            <p className="muted">{t("ic.expNote")}</p>
          </div>
          <SectionBody section={view.experiences} empty={t("ic.expNone")}>{(rows) => <MethodsTable rows={rows} />}</SectionBody>
        </section>
        <section className="ic-block" aria-labelledby="ic-loop-h">
          <h3 id="ic-loop-h">{t("ic.loop")}</h3>
          <ol className="ic-loop">
            {LOOP.map((k, i) => <li key={k} className={i === APPROVAL_STEP ? "is-here" : undefined}><span className="ic-step">{i + 1}</span>{t(k)}</li>)}
          </ol>
          <p className="muted ic-small">{t("ic.loopNote")}</p>
        </section>
      </div>
    </div>
  );
}

const lang = () => document.documentElement.lang || undefined;
const fmt = (n: number) => n.toLocaleString(lang());
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)} %`);
const secs = (n: number | null) => (n === null ? "—" : n >= 90 ? `${Math.round(n / 60)} min` : `${Math.round(n)} s`);
const when = (iso: string | null) => { const at = iso ? Date.parse(iso) : NaN; return Number.isFinite(at) ? relTime(at) : "—"; };

/** A section read from the central server: its rows, an empty note, or why it cannot be read. */
function SectionBody<T>({ section, empty, children }: { section: IcSection<T>; empty: string; children: (rows: T[]) => ReactNode }) {
  const t = useT();
  if (section.state !== "ok") return <p className={`ic-note is-${section.state}`}>{t(`ic.section.${section.state}` as Key)}</p>;
  if (!section.rows.length) return <div className="ic-empty"><Icon name="chart" size={18} /><p>{empty}</p></div>;
  return <>{children(section.rows)}</>;
}

function BenchTable({ rows }: { rows: IcBenchGroup[] }) {
  const t = useT();
  return (
    <div className="ic-table-wrap" tabIndex={0} role="region" aria-label={t("ic.bench")}>
      <table className="ic-table ic-data">
        <thead><tr>
          <th scope="col" className="ic-model-col">{t("ic.col.suite")}</th><th scope="col">{t("ic.modelCol")}</th><th scope="col">{t("ic.col.method")}</th>
          <th scope="col" className="ic-num">{t("ic.col.runs")}</th><th scope="col" className="ic-num">{t("ic.col.succeeded")}</th><th scope="col" className="ic-num">{t("ic.col.exact")}</th>
          <th scope="col" className="ic-num">{t("ic.col.median")}</th><th scope="col">{t("ic.col.last")}</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.suite}|${r.model}|${r.method}|${r.level}`}>
              <th scope="row" className="ic-model-col"><span className="ic-model-name">{r.suite}</span>{r.level !== "-" && <span className="ic-sub">{r.level}</span>}</th>
              <td>{r.model}</td><td className="ic-mono">{r.method}</td>
              <td className="ic-num">{r.runs}</td><td className="ic-num">{r.succeeded}/{r.runs}</td><td className="ic-num">{pct(r.exactRate)}</td>
              <td className="ic-num">{secs(r.medianSeconds)}</td><td>{when(r.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MethodsTable({ rows }: { rows: IcMethod[] }) {
  const t = useT();
  return (
    <div className="ic-table-wrap" tabIndex={0} role="region" aria-label={t("ic.exp")}>
      <table className="ic-table ic-data ic-compact">
        <thead><tr>
          <th scope="col" className="ic-model-col">{t("ic.col.method")}</th><th scope="col" className="ic-num">{t("ic.col.missions")}</th>
          <th scope="col" className="ic-num">{t("ic.col.success")}</th><th scope="col" className="ic-num">{t("ic.col.meanTime")}</th><th scope="col" className="ic-num">{t("ic.col.calls")}</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.method}>
              <th scope="row" className="ic-model-col ic-mono">{r.method}</th><td className="ic-num">{r.missions}</td><td className="ic-num">{pct(r.successRate)}</td>
              <td className="ic-num">{secs(r.meanSeconds)}</td><td className="ic-num">{r.meanCalls === null ? "—" : r.meanCalls.toLocaleString(lang())}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STATUS_ORDER = { proposed: 0, active: 1, retired: 2 } as const;
function Procedures({ rows, deciding, readOnly, onDecide }: { rows: IcProcedure[]; deciding: string | null; readOnly: boolean; onDecide: (p: IcProcedure, d: "activate" | "retire") => void }) {
  const t = useT();
  const [showRetired, setShowRetired] = useState(false);
  const sorted = [...rows].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.slug.localeCompare(b.slug) || b.version - a.version);
  const retired = sorted.filter((p) => p.status === "retired");
  const shown = showRetired ? sorted : sorted.filter((p) => p.status !== "retired");
  return (
    <div className="ic-procs">
      {shown.map((p) => {
        const key = `${p.slug}@${p.version}`;
        const busy = deciding === key;
        return (
          <article key={key} className={`ic-proc is-${p.status}`}>
            <header className="ic-proc-head">
              <div className="ic-proc-title">
                <strong>{p.title}</strong>
                <span className="ic-sub ic-mono">{p.slug} · v{p.version} · {t("ic.proc.stage", { stage: p.stage })}</span>
              </div>
              <span className={`ic-badge is-${p.status}`}>{t(`ic.proc.status.${p.status}` as Key)}</span>
            </header>
            {p.body && <p className="ic-proc-body">{p.body}</p>}
            {!readOnly && p.status !== "retired" && (
              <div className="ic-proc-actions">
                {p.status === "proposed" && <button type="button" className="btn btn-small btn-primary" disabled={!!deciding} aria-busy={busy} onClick={() => onDecide(p, "activate")}>{busy ? t("ic.proc.sending") : t("ic.proc.activate")}</button>}
                <button type="button" className="btn btn-small" disabled={!!deciding} onClick={() => onDecide(p, "retire")}>{t("ic.proc.retire")}</button>
              </div>
            )}
          </article>
        );
      })}
      {!shown.length && <p className="muted ic-small">{t("ic.procNone")}</p>}
      {retired.length > 0 && <button type="button" className="btn btn-small btn-ghost ic-more" onClick={() => setShowRetired((v) => !v)}>{showRetired ? t("ic.proc.hideRetired") : t("ic.proc.showRetired", { n: retired.length })}</button>}
    </div>
  );
}
