import { useEffect, useId, useRef, useState } from "react";
import { useStore } from "../store";
import { getVoiceEvaluationCopy, type VoiceEvaluationCopy } from "../lib/voiceEvaluationCopy";
import { enableVoiceDiagnostics, getVoiceDiagnostics } from "../lib/voiceDiagnostics";
import { MAX_VOICE_EVALUATION_BYTES, MAX_VOICE_EVALUATION_REPORTS, parseVoiceEvaluationReport,
  VoiceEvaluationImportError, voiceComparisonDifferences, type VoiceEvaluationReport as Report,
  type VoiceCohortSummary, type VoiceMetric } from "../lib/voiceEvaluationReport";
import "./VoiceEvaluationReport.css";

interface Imported { filename: string; report: Report }
const metrics: VoiceMetric[] = ["firstSoundMs", "usefulResponseMs", "bargeInStopMs"];
const cohortName = (name: string, c: VoiceEvaluationCopy) => name.startsWith("recovery:")
  ? `${c.recovery} · ${name.slice(9)}` : c.cohortNames[name as keyof typeof c.cohortNames] ?? name;

/** An optional reader inside EvaluationCenter, not another voice studio or an execution path. */
export function VoiceEvaluationReport() {
  const locale = useStore(s => s.locale), id = useId();
  const { copy: c, numberLocale, fallbackNotice } = getVoiceEvaluationCopy(locale);
  const [open, setOpen] = useState(false), [reports, setReports] = useState<Imported[]>([]);
  const [activeId, setActiveId] = useState(""), [compareId, setCompareId] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [limit, setLimit] = useState(30);
  const generation = useRef(0), reading = useRef(false);
  const [trace, setTrace] = useState(getVoiceDiagnostics);
  // The diagnostic module clears its buffer when stopped; retain that explicit stop's snapshot in this screen.
  useEffect(() => {
    if (!open) return;
    const refresh = () => { const live = getVoiceDiagnostics(); if (live.enabled) setTrace(live); };
    refresh(); const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [open]);
  useEffect(() => () => { generation.current++; }, []);
  const active = reports.find(item => item.report.runId === activeId) ?? reports[0], report = active?.report;
  const compared = reports.find(item => item.report.runId === compareId && item !== active)?.report;
  const differences = report && compared ? voiceComparisonDifferences(report, compared) : [];
  const value = (n: number | null) => n === null ? c.unknown : new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 2 }).format(n);
  const duration = (n: number | null) => n === null ? c.unknown : `${value(n)} ms`;
  const reset = () => { generation.current++; reading.current = false; setBusy(false); setReports([]); setActiveId(""); setCompareId(""); setError(""); setLimit(30); };
  const importFiles = async (files: FileList) => {
    if (reading.current || !files.length) return;
    setError("");
    const items = Array.from(files);
    if (items.length + reports.length > MAX_VOICE_EVALUATION_REPORTS) { setError(c.errors.count); return; }
    if (items.some(f => f.size > MAX_VOICE_EVALUATION_BYTES)) { setError(c.errors.size); return; }
    const request = ++generation.current;
    reading.current = true; setBusy(true);
    try {
      const imported = await Promise.all(items.map(async file => ({ filename: file.name.slice(0, 200), report: parseVoiceEvaluationReport(await file.text()) })));
      if (request !== generation.current) return;
      const combined = [...reports, ...imported];
      if (new Set(combined.map(item => item.report.runId)).size !== combined.length) { setError(c.errors.duplicate); return; }
      setReports(combined); if (!activeId) setActiveId(imported[0].report.runId);
    } catch (e) {
      if (request === generation.current) setError(e instanceof VoiceEvaluationImportError ? c.errors[e.code] : c.errors.read);
    } finally { if (request === generation.current) { reading.current = false; setBusy(false); } }
  };
  return <details className="evaluation-evidence voice-evaluation-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{c.title}</summary>
    {open ? <section className="voice-evaluation-reader" aria-labelledby={`${id}-title`}>
      <header className="evaluation-header"><div><h4 id={`${id}-title`}>{c.title}</h4><p className="muted small">{c.intro}</p></div>
        {reports.length ? <button className="btn btn-small" type="button" onClick={reset}>{c.reset}</button> : null}
      </header>
      {fallbackNotice ? <p className="evaluation-caveat" lang="en">{fallbackNotice}</p> : null}
      <div className="evaluation-import"><div><strong>{c.choose}</strong><p className="muted small">{c.importHint}</p></div>
        <label className={`btn btn-small evaluation-file${busy ? " is-busy" : ""}`}>{busy ? c.importing : c.choose}
          <input type="file" accept=".json,application/json" multiple disabled={busy} aria-label={c.choose} onChange={event => {
            if (event.currentTarget.files) void importFiles(event.currentTarget.files);
            event.currentTarget.value = "";
          }} />
        </label>
      </div>
      <p className="muted small">{c.localOnly}</p>
      <details className="evaluation-evidence voice-diagnostic-controls"><summary>{c.captureTitle}</summary>
        <p className="muted small">{c.captureIntro}</p>
        <p className="muted small">{c.capturePrivacy}</p>
        <p role="status">{trace.enabled ? c.captureActive : c.captureStopped} · {c.captureEvents}: {trace.events.length} · {c.dropped}: {trace.dropped}</p>
        <p className="muted small">{c.captureLimit}</p>
        <div className="voice-diagnostic-actions">
          <button type="button" className="btn btn-small" onClick={() => {
            if (getVoiceDiagnostics().enabled) {
              const stopped = getVoiceDiagnostics(); enableVoiceDiagnostics(false); setTrace({ ...stopped, enabled: false });
            } else { enableVoiceDiagnostics(true); setTrace(getVoiceDiagnostics()); }
          }}>{trace.enabled ? c.captureStop : c.captureStart}</button>
          <button type="button" className="btn btn-small" disabled={!trace.events.length && !trace.dropped} onClick={() => {
            enableVoiceDiagnostics(getVoiceDiagnostics().enabled); setTrace(getVoiceDiagnostics());
          }}>{c.captureClear}</button>
          <button type="button" className="btn btn-small" disabled={!trace.events.length && !trace.dropped} onClick={() => {
            const live = getVoiceDiagnostics(), snapshot = live.enabled ? live : trace;
            const body = { schemaVersion: 1, kind: "sklubot.voice-diagnostics", basis: "software-diagnostic", exportedAtUtc: new Date().toISOString(), clock: "performance.now-relative-to-enable", ...snapshot };
            const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
            const link = document.createElement("a"); link.href = url; link.download = "sklubot-voice-diagnostics.json";
            link.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
          }}>{c.captureExport}</button>
        </div>
        <p className="muted small">{c.captureResetNote}</p>
      </details>
      {error ? <p className="evaluation-error" role="alert">{error}</p> : null}
      {!report ? <div className="evaluation-empty"><h4>{c.empty}</h4><p className="muted">{c.emptyHint}</p></div> : null}
      {report && active ? <>
        <div className="evaluation-reports voice-evaluation-choices" aria-label={c.title}>{reports.map(item => <div className={`evaluation-report-choice${item === active ? " is-active" : ""}`} key={item.report.runId}>
          <button type="button" aria-pressed={item === active} onClick={() => { setActiveId(item.report.runId); setLimit(30); }}><strong>{item.report.runId}</strong><span className="muted small">{item.filename}</span></button>
          <button className="evaluation-remove" type="button" aria-label={`${c.remove} : ${item.report.runId}`} onClick={() => {
            generation.current++; reading.current = false; setBusy(false); setReports(items => items.filter(r => r !== item));
          }}>×</button>
        </div>)}</div>
        <div className="evaluation-run-head"><h4>{report.runId}</h4><span className="evaluation-badge">{c.imported}</span></div>
        <p className="evaluation-attestation muted small">{c.attestation}</p>
        <dl className="voice-evaluation-metadata">
          <div><dt>{c.declaredStatus}</dt><dd>{c.statuses[report.declaredStatus]}</dd></div>
          <div><dt>{c.mode}</dt><dd>{c.modes[report.evaluationMode]}</dd></div>
          <div><dt>{c.knownCost}</dt><dd data-voice-cost>{report.knownCost === null ? c.unknown : `${value(report.knownCost)} ${report.costCurrency ?? c.unknown}`}</dd></div>
        </dl>
        <p className="muted small">{c.costNote}</p>
        <div className="evaluation-caveat voice-evaluation-basis"><strong>{c.basis[report.measurementBasis]}</strong>
          {report.measurementWarnings.map(warning => <p key={warning}>{c.warnings[warning as keyof typeof c.warnings]}</p>)}
        </div>
        <h4>{c.cohorts}</h4><p className="muted small">{c.percentileNote}</p><p className="muted small">{c.countNote}</p>
        {report.evaluationMode !== "conversation" ? <p className="evaluation-caveat">{c.noLatency}</p> : null}
        <div className="voice-evaluation-cohorts">{report.cohorts.map(group => <Cohort key={group.cohort} group={group} copy={c} duration={duration} />)}</div>
        <details className="evaluation-evidence"><summary>{c.trials} ({report.turns.length})</summary>
          <div className="table-wrap"><table className="table voice-evaluation-table"><caption className="sr-only">{c.trials}</caption><thead><tr>
            <th scope="col">{c.trial}</th><th scope="col">{c.declaredStatus}</th><th scope="col">{c.reason}</th>
          </tr></thead><tbody>{report.turns.slice(0, limit).map(turn => <tr key={turn.trialId}>
            <th scope="row">{turn.caseId}<span className="evaluation-block muted small">{turn.trialId} · {cohortName(turn.cohort, c)}</span></th>
            <td>{c.statuses[turn.result]}</td><td>{turn.failureOrExclusionReason ?? c.noReason}
              {turn.timing.invalid ? <p>{c.invalidTiming}</p> : null}
              {report.evaluationMode === "conversation" && (turn.cohort === "barge-in" ? turn.timing.bargeInStopMs : turn.timing.usefulResponseMs) === null ? <p>{c.missingTiming}</p> : null}
              {turn.raw.oldAudioResumed === true ? <p>{c.resumed}</p> : null}
            </td></tr>)}</tbody></table></div>
          {report.turns.length > limit ? <button type="button" className="btn btn-small" onClick={() => setLimit(n => n + 30)}>{c.more}</button> : null}
        </details>
        {reports.length > 1 ? <section className="evaluation-comparison voice-evaluation-comparison" aria-labelledby={`${id}-compare`}>
          <h4 id={`${id}-compare`}>{c.compare}</h4><label className="evaluation-select"><span>{c.compareWith}</span><select className="input" value={compared?.runId ?? ""} onChange={e => setCompareId(e.target.value)}>
            <option value="">{c.noComparison}</option>{reports.filter(r => r !== active).map(r => <option value={r.report.runId} key={r.report.runId}>{r.report.runId}</option>)}
          </select></label>
          {compared && differences.length ? <div className="evaluation-caveat" role="status"><strong>{c.notComparable}</strong><ul>{differences.map(reason => <li key={reason}>{c.differences[reason]}</li>)}</ul></div> : null}
          {compared && !differences.length ? <><p className="muted small">{c.comparable}</p><div className="table-wrap"><table className="table voice-evaluation-table"><caption className="sr-only">{c.compare}</caption><thead><tr><th scope="col">{c.cohort} · {c.metric}</th><th scope="col">{report.runId}</th><th scope="col">{compared.runId}</th></tr></thead><tbody>
            {report.cohorts.flatMap(group => metrics.filter(key => group.metrics[key] !== null).map(key => <tr key={`${group.cohort}/${key}`}><th scope="row">{cohortName(group.cohort, c)} · {c.metrics[key]}</th>
              {[report, compared].map(r => { const stats = r.cohorts.find(g => g.cohort === group.cohort)!.metrics[key]!; return <td key={r.runId}>{c.p50}: {duration(stats.p50Ms)}<br />{c.p95}: {duration(stats.p95Ms)}<br />n = {stats.nValid}</td>; })}
            </tr>))}
            {report.cohorts.map(group => <tr key={`failures/${group.cohort}`}><th scope="row">{cohortName(group.cohort, c)} · {c.failures} / {c.missing}</th>{[report, compared].map(r => { const g = r.cohorts.find(item => item.cohort === group.cohort)!; return <td key={r.runId}>{g.nFailed} / {g.nMissing}</td>; })}</tr>)}
          </tbody></table></div></> : null}
        </section> : null}
        <details className="evaluation-evidence"><summary>{c.provenance}</summary><pre>{JSON.stringify({ benchmark: report.benchmark, evaluationMode: report.evaluationMode, provenance: report.provenance, run: report.run }, null, 2)}</pre><p className="muted small">{c.evidenceNotice}</p></details>
        <details className="evaluation-evidence"><summary>{c.evidence}</summary><pre>{JSON.stringify(report.turns.map(t => t.raw), null, 2)}</pre><p className="muted small">{c.evidenceNotice}</p></details>
        {report.diagnostics ? <details className="evaluation-evidence"><summary>{c.diagnostics} ({report.diagnostics.events.length})</summary><p>{c.dropped}: {report.diagnostics.dropped}</p><p className="muted small">{c.diagnosticsNote}</p><pre>{JSON.stringify(report.diagnostics, null, 2)}</pre></details> : null}
      </> : null}
    </section> : null}
  </details>;
}

function Cohort({ group, copy: c, duration }: { group: VoiceCohortSummary; copy: VoiceEvaluationCopy; duration: (ms: number | null) => string }) {
  return <article className="evaluation-mission voice-evaluation-cohort"><h5>{cohortName(group.cohort, c)}</h5>
    <dl className="voice-evaluation-counts">{([
      [c.recorded, group.nRecorded], [c.attempted, group.nAttempted], [c.valid, group.nValid], [c.failures, group.nFailed],
      [c.missing, group.nMissing], [c.blocked, group.nBlocked], [c.skipped, group.nSkipped], [c.notExecuted, group.nNotExecuted],
    ] as const).map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
    {metrics.some(key => group.metrics[key] !== null) ? <div className="table-wrap"><table className="table voice-evaluation-table"><caption className="sr-only">{cohortName(group.cohort, c)}</caption><thead><tr><th scope="col">{c.metric}</th><th scope="col">{c.p50}</th><th scope="col">{c.p95}</th><th scope="col">n</th></tr></thead><tbody>{metrics.flatMap(key => {
      const metric = group.metrics[key]; return metric === null ? [] : [<tr key={key}><th scope="row">{c.metrics[key]}</th><td>{duration(metric.p50Ms)}</td><td>{duration(metric.p95Ms)}</td><td>{metric.nValid}<span className="evaluation-block muted small">{c.missing}: {metric.nMissing}</span></td></tr>];
    })}</tbody></table></div> : null}
  </article>;
}
