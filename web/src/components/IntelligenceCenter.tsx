import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { IcBrainState, IcView } from "../../../server/src/intelcenter";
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
  const load = useCallback(() => {
    if (data) return;
    setLoading(true);
    api<IcView>("GET", "/intelligence-center").then((v) => { setView(v); setError(null); }, (e) => setError(errText(e))).finally(() => setLoading(false));
  }, [data]);
  useEffect(load, [load]);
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

      <div className="ic-pair">
        <section className="ic-block" aria-labelledby="ic-bench-h">
          <h3 id="ic-bench-h">{t("ic.bench")}</h3>
          <div className="ic-empty">
            <Icon name="chart" size={18} />
            <p>{t("ic.benchNone")}</p>
          </div>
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
