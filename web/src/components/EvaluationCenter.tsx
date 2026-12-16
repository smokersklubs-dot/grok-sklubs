import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { useT, intlTag } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { comparisonDifferences, EvaluationImportError, MAX_EVALUATION_BYTES, MAX_EVALUATION_REPORTS,
  parseEvaluationReport, type EvaluationReport, type Json } from "../lib/evaluationReport";
import { BenchmarkEvidence } from "./BenchmarkEvidence";
import { VoiceEvaluationReport } from "./VoiceEvaluationReport";
import "./EvaluationCenter.css";

interface ImportedReport { filename: string; report: EvaluationReport }
const pretty = (value: Json) => JSON.stringify(value, null, 2);

/** Local report viewer: importing never uploads a file, invokes a model or changes account settings. */
export function EvaluationCenter() {
  const t = useT(), locale = useStore(s => s.locale), id = useId();
  const [reports, setReports] = useState<ImportedReport[]>([]);
  const [activeId, setActiveId] = useState(""), [missionId, setMissionId] = useState(""), [compareId, setCompareId] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [dragging, setDragging] = useState(false);
  const [callLimit, setCallLimit] = useState(50);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  const active = reports.find(item => item.report.runId === activeId) ?? reports[0];
  const report = active?.report;
  const mission = report?.results.find(r => `${r.id}/${r.repetition}` === missionId) ?? report?.results[0];
  const compared = reports.find(item => item.report.runId === compareId && item !== active)?.report;
  const differences = report && compared ? comparisonDifferences(report, compared) : [];
  const count = (n: number) => new Intl.NumberFormat(intlTag(locale)).format(n);
  const cost = (n: number | null) => n === null ? t("evaluation.unknown") : n > 0 && n < 0.000001 ? t("evaluation.tinyCost")
    : new Intl.NumberFormat(intlTag(locale), { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(n);
  const duration = (ms: number | null) => ms === null ? t("evaluation.unknown") : t("evaluation.seconds", { value: new Intl.NumberFormat(intlTag(locale), { maximumFractionDigits: 2 }).format(ms / 1000) });
  const date = (value: string) => new Date(value).toLocaleString(intlTag(locale));

  const importFiles = async (files: FileList | File[]) => {
    const items = Array.from(files);
    if (!items.length || busy) return;
    setError("");
    if (items.length + reports.length > MAX_EVALUATION_REPORTS) { setError(t("evaluation.error.count", { max: MAX_EVALUATION_REPORTS })); return; }
    if (items.some(f => f.size > MAX_EVALUATION_BYTES)) { setError(t("evaluation.error.size")); return; }
    const request = ++generation.current;
    setBusy(true);
    try {
      const imported = await Promise.all(items.map(async file => ({ filename: file.name.slice(0, 200), report: parseEvaluationReport(await file.text()) })));
      if (request !== generation.current) return;
      const combined = [...reports, ...imported];
      if (new Set(combined.map(item => item.report.runId)).size !== combined.length) { setError(t("evaluation.error.duplicate")); return; }
      setReports(combined);
      if (!activeId) setActiveId(imported[0].report.runId);
    } catch (e) {
      if (request !== generation.current) return;
      setError(t(e instanceof EvaluationImportError ? `evaluation.error.${e.code}` : "evaluation.error.read"));
    } finally { if (request === generation.current) setBusy(false); }
  };
  const dropped = (event: DragEvent) => { event.preventDefault(); setDragging(false); void importFiles(event.dataTransfer.files); };
  const reset = () => { generation.current++; setReports([]); setActiveId(""); setCompareId(""); setMissionId(""); setCallLimit(50); setError(""); setBusy(false); };
  const remove = (runId: string) => { generation.current++; setBusy(false); setReports(items => items.filter(item => item.report.runId !== runId)); setMissionId(""); setCallLimit(50); };

  return <section className="evaluation-center" aria-labelledby={`${id}-title`}>
    <header className="evaluation-header">
      <div><p className="evaluation-eyebrow">{t("evaluation.eyebrow")}</p><h3 id={`${id}-title`}>{t("evaluation.title")}</h3><p className="muted small">{t("evaluation.intro")}</p></div>
      {reports.length > 0 ? <button className="btn btn-small" type="button" onClick={reset}>{t("evaluation.reset")}</button> : null}
    </header>
    <BenchmarkEvidence />
    <div className={`evaluation-import${dragging ? " is-dragging" : ""}`} onDragOver={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }} onDragLeave={() => setDragging(false)} onDrop={dropped}>
      <Icon name="upload" size={22} />
      <div><strong>{t("evaluation.importTitle")}</strong><p className="muted small">{t("evaluation.importHint", { max: MAX_EVALUATION_REPORTS })}</p></div>
      <label className={`btn btn-small evaluation-file${busy ? " is-busy" : ""}`}>
        {t(busy ? "evaluation.importing" : "evaluation.choose")}
        <input type="file" accept=".json,application/json" multiple disabled={busy} aria-label={t("evaluation.choose")} onChange={event => {
          if (event.currentTarget.files) void importFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }} />
      </label>
    </div>
    <p className="muted small evaluation-local-note">{t("evaluation.localOnly")}</p>
    {error ? <p className="evaluation-error" role="alert">{error}</p> : null}
    {!report ? <div className="evaluation-empty"><Icon name="chart" size={28} /><h4>{t("evaluation.emptyTitle")}</h4><p className="muted">{t("evaluation.emptyHint")}</p></div> : null}
    {report && active ? <>
      <div className="evaluation-reports" aria-label={t("evaluation.importedReports")}>
        {reports.map(item => <div key={item.report.runId} className={`evaluation-report-choice${item === active ? " is-active" : ""}`}>
          <button type="button" aria-pressed={item === active} onClick={() => { setActiveId(item.report.runId); setMissionId(""); setCallLimit(50); }}>
            <strong>{item.report.model}</strong><span className="muted small">{item.filename}</span>
            <span className={`evaluation-badge is-${item.report.mode === "live" ? "live" : "mock"}`}>{t(item.report.mode === "live" ? "evaluation.mode.live" : "evaluation.mode.mock")}</span>
          </button>
          <button className="evaluation-remove" type="button" aria-label={t("evaluation.remove", { model: item.report.model })} title={t("evaluation.remove", { model: item.report.model })} onClick={() => remove(item.report.runId)}><Icon name="close" size={16} /></button>
        </div>)}
      </div>
      <div className="evaluation-run-head"><div><h4>{report.model}</h4><p className="muted small">{date(report.startedAt)} · {report.fixtureVersion}</p></div><span className="evaluation-badge">{t("evaluation.imported")}</span></div>
      <p className="evaluation-attestation muted small">{t("evaluation.attestation")}</p>
      <div className="evaluation-stats">
        <div><span className="evaluation-stat-value">{report.summary.passed} / {report.summary.total}</span><span>{t("evaluation.passed")}</span><progress max={report.summary.total} value={report.summary.passed} aria-label={t("evaluation.passed")} /></div>
        <div><span className="evaluation-stat-value">{count(report.summary.modelCalls)}</span><span>{t("evaluation.calls")}</span><small>{t("evaluation.failedCount", { count: report.summary.failed })}</small></div>
        <div><span className="evaluation-stat-value">{cost(report.summary.measuredCostUsd)}</span><span>{t(report.summary.costComplete ? "evaluation.knownCost" : "evaluation.partialCost")}</span><small>{t("evaluation.costCoverage", { known: report.summary.costKnownCalls, total: report.summary.modelCalls })}</small></div>
        <div><span className="evaluation-stat-value">{duration(report.summary.p95CallLatencyMs)}</span><span>{t("evaluation.p95")}</span><small>{t("evaluation.latencyIncludesErrors")}</small></div>
      </div>
      {!report.summary.costComplete ? <p className="evaluation-caveat">{t("evaluation.costCaveat")}</p> : null}
      {report.nativeCalls.length ? <Evidence title={t("evaluation.nativeCalls", { count: report.nativeCalls.length })} value={report.nativeCalls} /> : null}

      <div className="evaluation-mission-header"><h4>{t("evaluation.missions")}</h4><label className="evaluation-select"><span className="sr-only">{t("evaluation.selectMission")}</span><select className="input" value={mission ? `${mission.id}/${mission.repetition}` : ""} onChange={event => setMissionId(event.target.value)}>
        {report.results.map(result => <option value={`${result.id}/${result.repetition}`} key={`${result.id}/${result.repetition}`}>{result.id} · {t("evaluation.repeat", { count: result.repetition })} · {t(`evaluation.status.${result.status}`)}</option>)}
      </select></label></div>
      {mission ? <article className="evaluation-mission">
        <div className="evaluation-run-head"><strong>{mission.id}</strong><span className={`evaluation-badge is-${mission.passed ? "passed" : "failed"}`}>{t(`evaluation.status.${mission.status}`)}</span></div>
        <p className="muted small">{t("evaluation.missionDuration", { duration: duration(mission.latencyMs) })}</p>
        <ul className="evaluation-checks">{Object.entries(mission.checks).map(([name, ok]) => <li key={name}><span className={`evaluation-check is-${ok ? "passed" : "failed"}`}>{t(ok ? "evaluation.checkYes" : "evaluation.checkNo")}</span><code>{name}</code></li>)}</ul>
        {mission.error || mission.failureCode ? <p className="evaluation-error">{mission.failureCode ? <code>{mission.failureCode} · </code> : null}{mission.error}</p> : null}
        {mission.finalReport ? <div className="evaluation-final"><h5>{t("evaluation.finalReport")}</h5><p>{mission.finalReport}</p></div> : null}
        <Evidence title={t("evaluation.actual")} value={mission.actual} />
        <Evidence title={t("evaluation.receipts", { count: mission.receipts.length })} value={mission.receipts} />
        {mission.delegatedTools.length ? <Evidence title={t("evaluation.delegated", { count: mission.delegatedTools.length })} value={mission.delegatedTools} /> : null}
        {mission.artifacts.length ? <Evidence title={t("evaluation.artifacts")} value={mission.artifacts} /> : null}
      </article> : null}

      <details className="evaluation-evidence"><summary>{t("evaluation.callEvidence", { count: report.calls.length })}</summary>
        <p className="muted small">{t("evaluation.usageCoverage", { known: report.summary.usageKnownCalls, total: report.calls.length })}</p>
        <div className="table-wrap"><table className="table evaluation-call-table"><caption className="sr-only">{t("evaluation.callEvidence", { count: report.calls.length })}</caption><thead><tr>
          <th scope="col">#</th><th scope="col">{t("evaluation.lane")}</th><th scope="col">{t("evaluation.callStatus")}</th><th scope="col">{t("evaluation.duration")}</th><th scope="col">{t("evaluation.tokens")}</th><th scope="col">{t("evaluation.cost")}</th>
        </tr></thead><tbody>{report.calls.slice(0, callLimit).map(call => <tr key={call.sequence}>
          <th scope="row">{call.sequence}</th><td><code>{call.lane}</code><span className="muted small evaluation-block">{call.model ?? t("evaluation.unknown")}</span></td>
          <td>{t(call.status === "ok" ? "evaluation.callReceived" : "evaluation.callError")}{call.errorCode ? <code className="evaluation-block">{call.errorCode}</code> : null}</td>
          <td>{duration(call.latencyMs)}</td><td>{call.usage ? `${count(call.usage.inputTokens)} / ${count(call.usage.outputTokens)}` : t("evaluation.unknown")}</td>
          <td>{cost(call.costUsd)}<span className="muted small evaluation-block">{t(`evaluation.costSource.${call.costSource}`)}</span></td>
        </tr>)}</tbody></table></div>
        {report.calls.length > callLimit ? <button type="button" className="btn btn-small" onClick={() => setCallLimit(n => n + 50)}>{t("evaluation.moreCalls", { shown: callLimit, total: report.calls.length })}</button> : null}
      </details>

      {reports.length > 1 ? <section className="evaluation-comparison" aria-labelledby={`${id}-compare`}>
        <h4 id={`${id}-compare`}>{t("evaluation.compare")}</h4><label className="evaluation-select"><span>{t("evaluation.compareWith")}</span><select className="input" value={compared?.runId ?? ""} onChange={e => setCompareId(e.target.value)}>
          <option value="">{t("evaluation.noComparison")}</option>{reports.filter(item => item !== active).map(item => <option value={item.report.runId} key={item.report.runId}>{item.report.model} · {item.filename}</option>)}
        </select></label>
        {compared && differences.length ? <div className="evaluation-caveat" role="status"><strong>{t("evaluation.notComparable")}</strong><ul>{differences.map(reason => <li key={reason}>{t(`evaluation.difference.${reason}`)}</li>)}</ul></div> : null}
        {compared && !differences.length ? <><p className="muted small">{t("evaluation.comparable")}</p><div className="table-wrap"><table className="table"><caption className="sr-only">{t("evaluation.compare")}</caption><thead><tr><th scope="col">{t("evaluation.metric")}</th><th scope="col">{report.model}</th><th scope="col">{compared.model}</th></tr></thead><tbody>
          <tr><th scope="row">{t("evaluation.passed")}</th>{[report, compared].map(r => <td key={r.runId}>{r.summary.passed} / {r.summary.total}</td>)}</tr>
          <tr><th scope="row">{t("evaluation.calls")}</th>{[report, compared].map(r => <td key={r.runId}>{r.summary.modelCalls}</td>)}</tr>
          <tr><th scope="row">{t("evaluation.p95")}</th>{[report, compared].map(r => <td key={r.runId}>{duration(r.summary.p95CallLatencyMs)}</td>)}</tr>
          <tr><th scope="row">{t("evaluation.knownCost")}</th>{[report, compared].map(r => <td key={r.runId}>{r.summary.costComplete ? cost(r.summary.measuredCostUsd) : t("evaluation.incompleteCost")}</td>)}</tr>
        </tbody></table></div></> : null}
      </section> : null}
      <details className="evaluation-evidence"><summary>{t("evaluation.conditions")}</summary><p>{report.scope}</p><pre>{pretty({ runId: report.runId, revision: report.revision, transport: report.transport, runtime: report.runtime,
        fixtureVersion: report.fixtureVersion, fixtureDigest: report.fixtureDigest, fixtureInstanceHash: report.fixtureInstanceHash,
        browser: report.browser, agents: report.agents, limits: report.limits, configuration: report.configuration,
        outputTokenLimitRequested: report.outputTokenLimitRequested, evidenceHash: report.evidenceHash })}</pre><p className="muted small">{t("evaluation.hashNotice")}</p></details>
      {report.source !== null ? <Evidence title={t("evaluation.source")} value={report.source} /> : null}
      {report.artifacts.length ? <Evidence title={t("evaluation.artifacts")} value={report.artifacts} /> : null}
    </> : null}
    <VoiceEvaluationReport />
  </section>;
}

function Evidence({ title, value }: { title: string; value: Json }) {
  return <details className="evaluation-evidence"><summary>{title}</summary><pre>{pretty(value)}</pre></details>;
}
