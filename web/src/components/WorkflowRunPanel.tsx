import { WorkflowReadableResult } from "./WorkflowReadableResult";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { intlLocale, sideText, useLocale, useT, type t as T } from "../i18n";
/** Same shape as server/src/workflow-runner.ts (kept here so the web bundle does not type-check server modules). */
export type RunStep = { nodeId: string; label: string; kind: string; status: "ok" | "error" | "skipped" | "waiting"; startedAt: number; ms: number; attempts?: { attempt: number; status: number | null; ms: number; error: string | null }[]; output?: string; input?: string; simulated?: boolean; pinned?: boolean; partial?: boolean; ignored?: boolean; fields?: { path: string; type: string; sample: string }[]; error?: string; uncertain?: boolean; read?: boolean };
export type WorkflowRun = { id: string; draftId: string; revision: number; source: "manual" | "schedule" | "webhook" | "event" | "test"; status: "running" | "ok" | "error" | "awaiting_approval"; startedAt: number; endedAt: number | null; steps: RunStep[]; result: string | null; error: string; resultSha256: string | null };

/** `chantierOnly`: labels of the agent / human-approval blocks (workflow-draft.ts workflowExecutionMode), or null when the saved graph runs directly. */
type Props = { accountId: string; draftId: string; revision: number; dirty: boolean; disabled: boolean; blocks?: { id: string; label: string }[]; chantierOnly?: string[] | null; onPrepareChantier?: () => void; onRun: (run: WorkflowRun | null) => void };
export const SOURCE_KEYS = { manual: "workflow.source.manual", schedule: "workflow.source.schedule", webhook: "workflow.source.webhook", event: "workflow.source.event" } as const satisfies Record<Exclude<WorkflowRun["source"], "test">, string>;
const STEP = { ok: "workflow.status.ok", error: "workflow.status.error", skipped: "workflow.status.skipped", waiting: "workflow.status.waiting" } as const satisfies Record<RunStep["status"], string>;
const RUN_LABEL = { ok: "workflow.status.ok", error: "workflow.status.error", running: "workflow.status.running", awaiting_approval: "workflow.status.awaitingApproval" } as const satisfies Record<WorkflowRun["status"], string>;
const duration = (ms: number) => ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;

const TEXT = {
  fr: {
    button: "Tester sans envoi", label: "Test d'atelier", hint: "Teste la logique avec les données fournies et les réponses épinglées. Aucun appel de service, aucune demande de validation réelle. Les résultats restent dans cet aperçu.",
    live: "Exécution réelle", liveHint: "Les appels non épinglés seront réellement exécutés. Les validations restent actives.",
    input: "Entrée du bloc", output: "Sortie du bloc", simulated: "Validation simulée", outcome: "Résultat du test",
    target: "Le test s'arrête au bloc choisi, sans exécuter les suivants. Si une réponse manque, épingle un échantillon dans les paramètres du bloc.",
    close: "Fermer le test"
  },
  en: {
    button: "Test without sending", label: "Studio test", hint: "Test the logic with sample input and pinned responses. No service call or real approval request. Results stay in this preview.",
    live: "Live run", liveHint: "Unpinned calls will really run. Approvals remain active.",
    input: "Block input", output: "Block output", simulated: "Simulated approval", outcome: "Test result",
    target: "The test stops at the selected block without running later steps. If a response is missing, pin a sample in the block settings.",
    close: "Close test"
  }
};
function StepLog({ run, t }: { run: WorkflowRun; t: typeof T }) {
  const d = sideText("workflowTest", TEXT, useLocale());
  return <ol className="wf-run-steps">{run.steps.map((s) => <li key={s.nodeId} data-status={s.status}>
    <div className="wf-run-step-head"><strong>{s.label}</strong><span className="wf-rf-badge" data-state={s.uncertain ? "uncertain" : s.status}>{s.uncertain ? t("workflow.status.uncertain") : s.ignored ? t("workflow.run.ignoredError") : s.pinned ? t("workflow.run.pinned") : s.simulated ? d.simulated : t(STEP[s.status])}</span>{s.read && <small>{t("workflow.run.connectorRead")}</small>}{s.status !== "skipped" && <small>{duration(s.ms)}</small>}</div>
    {!!s.attempts?.length && <small className="wf-run-attempts">{t("workflow.run.attempts")} {s.attempts.map((a) => `${a.attempt} → ${a.status ?? a.error ?? "?"} (${duration(a.ms)})`).join(" · ")}</small>}
    {s.error && <p role="alert">{s.error}</p>}
    {s.input !== undefined && <details><summary>{d.input}</summary><pre>{s.input}</pre></details>}
    {s.output && <>{run.source === "test" && <small>{d.output}</small>}<pre>{s.output}</pre></>}
  </li>)}</ol>;
}

/** « Exécuter maintenant » on the saved version, and the log of every run (manual, schedule, web address, event). */
export function WorkflowRunPanel({ accountId, draftId, revision, dirty, disabled, blocks = [], chantierOnly = null, onPrepareChantier, onRun }: Props) {
  const [until, setUntil] = useState("");
  const t = useT();
  const d = sideText("workflowTest", TEXT, useLocale());
  const [simulation, setSimulation] = useState<WorkflowRun | null>(null);
  const activeRun = useRef<AbortController | null>(null);
  useEffect(() => { setSimulation(null); return () => { activeRun.current?.abort(); }; }, [accountId, draftId, revision]);
  const blocked = !!chantierOnly;
  const [runs, setRuns] = useState<WorkflowRun[] | null>(null);
  const [open, setOpen] = useState<string>("");
  const [filter, setFilter] = useState<"all" | "error" | "awaiting_approval" | "ok">("all");
  const [source, setSource] = useState<"all" | "manual" | "auto">("all");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const r = await api<{ runs: WorkflowRun[] }>("GET", "/workflow-drafts/" + encodeURIComponent(draftId) + "/runs?limit=50", undefined, signal, accountId);
    setRuns(r.runs);
    return r.runs;
  }, [accountId, draftId]);
  useEffect(() => {
    const c = new AbortController();
    load(c.signal).then((list) => { const last = list.find((r) => r.revision === revision) ?? null; onRun(last); if (last) setOpen(last.id); }).catch((e) => { if (!c.signal.aborted) setError(errText(e)); });
    return () => c.abort();
  }, [load, revision]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(mode: "live" | "test") {
    if (busy || disabled || dirty || blocked) return;
    const controller = new AbortController(); activeRun.current = controller;
    setBusy(true); setError("");
    if (mode === "live") setSimulation(null);
    try {
      let body: Record<string, unknown> = { expectedRevision: revision };
      if (until && blocks.some((b) => b.id === until)) body = { ...body, until };
      if (input.trim()) {
        if (input.length > 64000) throw Error(t("workflow.run.inputTooBig"));
        try { body = { ...body, input: JSON.parse(input) }; } catch { throw Error(t("workflow.run.inputInvalid")); }
      }
      const r = await api<{ run: WorkflowRun }>("POST", "/workflow-drafts/" + encodeURIComponent(draftId) + (mode === "test" ? "/test" : "/run"), body, controller.signal, accountId);
      if (controller.signal.aborted) return;
      onRun(r.run);
      if (mode === "test") { setSimulation(r.run); return; }
      setOpen(r.run.id);
      setRuns((prev) => [r.run, ...(prev ?? []).filter((x) => x.id !== r.run.id)].slice(0, 50));
    } catch (e) { if (!controller.signal.aborted) setError(errText(e)); } finally { if (activeRun.current === controller) { activeRun.current = null; setBusy(false); } }
  }
  const last = runs?.[0];
  const visible = (runs ?? []).filter((r) => (filter === "all" || r.status === filter) && (source === "all" || (source === "manual" ? r.source === "manual" : r.source !== "manual")));
  return <section className="wf-runtime wf-run" aria-label={t("workflow.run.aria")}>
    <div className="wf-panel-head">
      <h3>{t("workflow.run.title")}</h3>
      <div>
        <button type="button" className={"btn btn-small" + (blocked ? "" : " btn-primary")} disabled={busy || disabled || dirty || blocked} aria-describedby={blocked ? "wf-run-blocked" : undefined} onClick={() => void run("test")}>{busy ? t("workflow.run.running") : d.button}</button>{" "}
        <button type="button" className="btn btn-small" disabled={busy || disabled || dirty || blocked} onClick={() => void run("live")} title={d.live}>{t("workflow.run.now")}</button>
      </div>
    </div>
    {blocked && <div className="wf-ndv-warn wf-mode-note" id="wf-run-blocked" role="note">
      <p>{t("workflow.mode.explain")}</p>
      {!!chantierOnly?.length && <p>{t("workflow.mode.blocks", { list: chantierOnly.join(", ") })}</p>}
      {onPrepareChantier && <button type="button" className="btn btn-primary btn-small" disabled={busy || disabled || dirty} onClick={onPrepareChantier}>{t("workflow.studio.prepare")}</button>}
    </div>}
    <p>{d.hint}</p>
    <p className="wf-http-note">{d.liveHint}</p>
    {blocks.length > 1 && <label className="wf-run-until">{t("workflow.run.until")}
      <select className="input" value={until} disabled={busy} onChange={(e) => setUntil(e.target.value)}>
        <option value="">{t("workflow.run.untilAll")}</option>
        {blocks.map((b) => <option key={b.id} value={b.id}>{t("workflow.run.untilBlock", { label: b.label })}</option>)}
      </select>
    </label>}
    {until && <p role="status">{d.target}</p>}
    {dirty && <p role="status">{t("workflow.run.saveFirst")}</p>}
    <details className="wf-run-input"><summary>{t("workflow.run.testData")}</summary>
      <label>{t("workflow.run.testDataLabel")}<textarea className="input" rows={3} maxLength={64000} spellCheck={false} placeholder='{"ville": "Lyon"}' value={input} onChange={(e) => setInput(e.target.value)}/></label>
    </details>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">{t("workflow.run.inProgress")}</p>}
    {simulation && <section className="wf-run-detail" aria-label={d.label}>
      <div className="wf-panel-head"><h4>{d.label}</h4><span className="wf-rf-badge" data-state={simulation.status}>{t(RUN_LABEL[simulation.status])}</span>
        <button type="button" className="btn btn-small" onClick={()=>{setSimulation(null);onRun(runs?.find(r=>r.revision===revision)??null);}}>{d.close}</button>
      </div>
      {simulation.error && <p role="alert">{simulation.error}</p>}
      <StepLog run={simulation} t={t}/>
      {simulation.result !== null && <><h4>{d.outcome}</h4><WorkflowReadableResult result={simulation.result} limited={simulation.result.length>=3800}/><details><summary>{t("workflow.run.raw")}</summary><pre>{simulation.result}</pre></details></>}
    </section>}
    {runs === null && !error && <p role="status">{t("workflow.common.loading")}</p>}
    {runs?.length === 0 && <p>{t("workflow.run.none")}</p>}
    {!!runs?.length && <div className="wf-run-filters" role="group" aria-label={t("workflow.run.filterAria")}>
      <label>{t("workflow.run.filterResult")}<select className="input" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}><option value="all">{t("workflow.run.all")}</option><option value="ok">{t("workflow.run.filterOk")}</option><option value="error">{t("workflow.run.filterError")}</option><option value="awaiting_approval">{t("workflow.status.awaitingApproval")}</option></select></label>
      <label>{t("workflow.run.filterStart")}<select className="input" value={source} onChange={(e) => setSource(e.target.value as typeof source)}><option value="all">{t("workflow.run.all")}</option><option value="manual">{t("workflow.source.manual")}</option><option value="auto">{t("workflow.run.automatic")}</option></select></label>
      <small role="status">{t("workflow.run.count", { shown: visible.length, total: runs.length })}</small>
    </div>}
    {!!runs?.length && visible.length === 0 && <p>{t("workflow.run.noMatch")}</p>}
    {!!runs?.length && <ul className="wf-run-list">{visible.map((r) => <li key={r.id} data-status={r.status}>
      <button type="button" className="wf-run-row" aria-expanded={open === r.id} onClick={() => { setOpen(open === r.id ? "" : r.id); if (r.revision === revision) onRun(r); }}>
        <span className="wf-rf-badge" data-state={r.status}>{t(RUN_LABEL[r.status])}</span>
        <span>{new Date(r.startedAt).toLocaleString(intlLocale())} · {r.source === "test" ? d.label : t(SOURCE_KEYS[r.source])} · {t("workflow.common.version", { n: r.revision })}{r.endedAt ? " · " + duration(r.endedAt - r.startedAt) : ""}</span>
      </button>
      {open === r.id && <div className="wf-run-detail">
        {r.error && <p role="alert">{r.error}</p>}
        {r.status === "awaiting_approval" && <p role="status">{t("workflow.run.awaitingText")}</p>}
        <StepLog run={r} t={t}/>
        {r.result !== null && <><h4>{t("workflow.run.result")}</h4><WorkflowReadableResult result={r.result} limited={r.result.length >= 3800}/><details><summary>{t("workflow.run.raw")}</summary><pre>{r.result}</pre></details></>}
      </div>}
    </li>)}</ul>}
    {last && last.revision !== revision && <p className="wf-http-note">{t("workflow.run.olderVersion")}</p>}
  </section>;
}
