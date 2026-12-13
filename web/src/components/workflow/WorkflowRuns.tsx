/**
 * Workflow Studio — runs: the live run (status, duration, cost, pause / resume / cancel), its approvals (each bound to
 * the exact payload shown: approving sends that payload's hash back), its steps, a logs drawer per step (redacted
 * inputs, outputs and log lines), and the run history.
 */
import { useEffect, useRef, useState } from "react";
import { errText } from "../../api";
import { intlTag, useLocale, useT, type Key } from "../../i18n";
import { Icon } from "../Icon";
import type { EditorGraph } from "./graph";
import { wfApi, type ApprovalView, type RunView, type StepView } from "./wfApi";

const FINAL = new Set(["completed", "failed", "cancelled"]);
export const isFinalRun = (s: string) => FINAL.has(s);
const fmtMs = (ms: number | null) => ms === null ? "—" : ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`;
const fmtUsd = (n: number) => `${n.toFixed(n && n < 0.01 ? 4 : 2)} $US`;
const pretty = (v: unknown) => { try { return typeof v === "string" ? v : JSON.stringify(v, null, 2); } catch { return String(v); } };

export function RunStatusPill({ status }: { status: string }) {
  const t = useT();
  return <span className={`wf-pill is-run is-${status}`}>{t(`wf.run.${status}` as Key)}</span>;
}

function LogsDrawer({ step, label, onClose }: { step: StepView; label: string; onClose(): void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="wf-drawer" aria-labelledby="wf-drawer-title" onClose={onClose} onCancel={onClose}>
      <header><h3 id="wf-drawer-title">{t("wf.logs.title", { name: label })}</h3><button type="button" className="btn btn-ghost btn-icon" onClick={() => ref.current?.close()} aria-label={t("wf.logs.close")} autoFocus><Icon name="close" size={16} /></button></header>
      <dl className="wf-drawer-meta">
        <div><dt>{t("wf.logs.status")}</dt><dd><RunStatusPill status={step.status} /></dd></div>
        <div><dt>{t("wf.logs.attempts")}</dt><dd>{step.attempt}</dd></div>
        <div><dt>{t("wf.logs.duration")}</dt><dd>{fmtMs(step.durationMs)}</dd></div>
        <div><dt>{t("wf.logs.cost")}</dt><dd>{fmtUsd(step.costUsd)}</dd></div>
      </dl>
      {step.error && <p className="wf-field-error">{step.error}</p>}
      <h4>{t("wf.logs.input")}</h4><pre className="wf-pre">{pretty(step.input)}</pre>
      <h4>{t("wf.logs.output")}</h4><pre className="wf-pre">{pretty(step.output)}</pre>
      <h4>{t("wf.logs.lines")}</h4><pre className="wf-pre">{step.logs.join("\n") || "—"}</pre>
      <p className="wf-field-help">{t("wf.logs.redacted")}</p>
    </dialog>
  );
}

export function ApprovalCard({ approval, label, onDone }: { approval: ApprovalView; label: string; onDone(): void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const decide = async (approve: boolean) => {
    setBusy(true); setError("");
    try { await wfApi.decide(approval.id, approve, approval.payloadHash); onDone(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <article className="wf-approval" aria-labelledby={`wfa-${approval.id}`}>
      <h4 id={`wfa-${approval.id}`}><Icon name="shield" size={16} /> {t("wf.approval.title", { name: label })}</h4>
      <p className="wf-field-help">{approval.summary.external ? t("wf.approval.external") : t("wf.approval.human")}</p>
      <pre className="wf-pre">{pretty(approval.summary.input)}</pre>
      <p className="wf-hash">{t("wf.approval.bound", { hash: approval.payloadHash.slice(0, 12) })}</p>
      {error && <p className="wf-field-error" role="alert">{error}</p>}
      <div className="wf-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide(true)}><Icon name="check" size={15} /> {t("wf.approval.approve")}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void decide(false)}>{t("wf.approval.reject")}</button>
      </div>
    </article>
  );
}

export function WorkflowRuns({ graph, run, runs, onPick, onChanged }: { graph: EditorGraph; run: RunView | null; runs: RunView[]; onPick(id: string): void; onChanged(): void }) {
  const t = useT();
  const locale = useLocale();
  const [open, setOpen] = useState<StepView | null>(null);
  const [error, setError] = useState("");
  const labelOf = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;
  const act = async (a: "cancel" | "pause" | "resume") => {
    if (!run) return;
    setError("");
    try { await wfApi.runAction(run.id, a); onChanged(); } catch (e) { setError(errText(e)); }
  };
  return (
    <section className="wf-runs" aria-labelledby="wf-runs-title">
      <h3 id="wf-runs-title">{t("wf.runs.title")}</h3>
      {run ? (
        <div className="wf-run-live" aria-live="polite">
          <div className="wf-run-head">
            <RunStatusPill status={run.status} />
            <span>{t("wf.runs.duration", { d: fmtMs(run.durationMs) })}</span>
            <span>{t("wf.runs.cost", { c: fmtUsd(run.costUsd) })}</span>
            <span className="wf-grow" />
            {["queued", "running", "retrying", "waiting_approval"].includes(run.status) && <button type="button" className="btn btn-small" onClick={() => void act("pause")}><Icon name="pause" size={14} /> {t("wf.runs.pause")}</button>}
            {run.status === "paused" && <button type="button" className="btn btn-small" onClick={() => void act("resume")}><Icon name="play" size={14} /> {t("wf.runs.resume")}</button>}
            {!isFinalRun(run.status) && <button type="button" className="btn btn-small" onClick={() => void act("cancel")}><Icon name="stop" size={14} /> {t("wf.runs.cancel")}</button>}
          </div>
          {run.error && <p className="wf-field-error">{run.error}</p>}
          {error && <p className="wf-field-error" role="alert">{error}</p>}
          {(run.approvals ?? []).filter((a) => a.status === "pending").map((a) => <ApprovalCard key={a.id} approval={a} label={labelOf(a.nodeId)} onDone={onChanged} />)}
          <ol className="wf-steps">
            {(run.steps ?? []).map((s) => (
              <li key={s.key}>
                <button type="button" className="wf-step-row" onClick={() => setOpen(s)} aria-label={t("wf.runs.openLogs", { name: labelOf(s.nodeId) })}>
                  <span className={`wf-dot is-${s.status}`} aria-hidden="true" />
                  <span className="wf-step-name">{labelOf(s.nodeId)}{s.key.includes("@") ? ` #${Number(s.key.split(":").pop()) + 1}` : ""}</span>
                  <RunStatusPill status={s.status} />
                  <span className="wf-step-time">{fmtMs(s.durationMs)}</span>
                </button>
              </li>
            ))}
          </ol>
          {run.report != null && Array.isArray(run.report) && (run.report as { title: string; body: string }[]).map((r, i) => (
            <article key={i} className="wf-report"><h4><Icon name="file" size={15} /> {r.title}</h4><p>{r.body}</p></article>
          ))}
        </div>
      ) : <p className="muted">{t("wf.runs.none")}</p>}
      {runs.length > 0 && <>
        <h4 className="wf-sub">{t("wf.runs.history")}</h4>
        <ul className="wf-history">
          {runs.map((r) => (
            <li key={r.id}><button type="button" className={`wf-history-row${run?.id === r.id ? " is-current" : ""}`} aria-current={run?.id === r.id} onClick={() => onPick(r.id)}>
              <RunStatusPill status={r.status} /><span>{new Date(r.createdAt).toLocaleString(intlTag(locale))}</span><span className="wf-grow" /><span>{t(`wf.trigger.${r.triggerType}` as Key)}</span>
            </button></li>
          ))}
        </ul>
      </>}
      {open && <LogsDrawer step={open} label={labelOf(open.nodeId)} onClose={() => setOpen(null)} />}
    </section>
  );
}
