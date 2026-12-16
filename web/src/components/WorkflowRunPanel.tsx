import { WorkflowReadableResult } from "./WorkflowReadableResult";
import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
/** Same shape as server/src/workflow-runner.ts (kept here so the web bundle does not type-check server modules). */
export type RunStep = { nodeId: string; label: string; kind: string; status: "ok" | "error" | "skipped" | "waiting"; startedAt: number; ms: number; attempts?: { attempt: number; status: number | null; ms: number; error: string | null }[]; output?: string; pinned?: boolean; partial?: boolean; ignored?: boolean; fields?: { path: string; type: string; sample: string }[]; error?: string; uncertain?: boolean; read?: boolean };
export type WorkflowRun = { id: string; draftId: string; revision: number; source: "manual" | "schedule" | "webhook" | "event"; status: "running" | "ok" | "error" | "awaiting_approval"; startedAt: number; endedAt: number | null; steps: RunStep[]; result: string | null; error: string; resultSha256: string | null };

type Props = { accountId: string; draftId: string; revision: number; dirty: boolean; disabled: boolean; blocks?: { id: string; label: string }[]; onRun: (run: WorkflowRun | null) => void };
const SOURCE: Record<WorkflowRun["source"], string> = { manual: "Manuel", schedule: "Programmé", webhook: "Adresse web", event: "Événement" };
const STEP: Record<RunStep["status"], string> = { ok: "Réussi", error: "Échec", skipped: "Ignoré", waiting: "En attente" };
const RUN_LABEL: Record<WorkflowRun["status"], string> = { ok: "Réussi", error: "Échec", running: "En cours", awaiting_approval: "En attente d’approbation" };
const duration = (ms: number) => ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;

function StepLog({ run }: { run: WorkflowRun }) {
  return <ol className="wf-run-steps">{run.steps.map((s) => <li key={s.nodeId} data-status={s.status}>
    <div className="wf-run-step-head"><strong>{s.label}</strong><span className="wf-rf-badge" data-state={s.uncertain ? "uncertain" : s.status}>{s.uncertain ? "Incertain" : s.ignored ? "Erreur ignorée" : s.pinned ? "Épinglé" : STEP[s.status]}</span>{s.read && <small>Lecture de connecteur</small>}{s.status !== "skipped" && <small>{duration(s.ms)}</small>}</div>
    {!!s.attempts?.length && <small className="wf-run-attempts">Essais : {s.attempts.map((a) => `${a.attempt} → ${a.status ?? a.error ?? "?"} (${duration(a.ms)})`).join(" · ")}</small>}
    {s.error && <p role="alert">{s.error}</p>}
    {s.output && <pre>{s.output}</pre>}
  </li>)}</ol>;
}

/** « Exécuter maintenant » on the saved version, and the log of every run (manual, schedule, web address, event). */
export function WorkflowRunPanel({ accountId, draftId, revision, dirty, disabled, blocks = [], onRun }: Props) {
  const [until, setUntil] = useState("");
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

  async function run() {
    if (busy || disabled || dirty) return;
    setBusy(true); setError("");
    try {
      let body: Record<string, unknown> = { expectedRevision: revision };
      if (until && blocks.some((b) => b.id === until)) body = { ...body, until };
      if (input.trim()) {
        if (input.length > 64000) throw Error("Données de test trop volumineuses.");
        try { body = { ...body, input: JSON.parse(input) }; } catch { throw Error("Les données de test ne sont pas un JSON valide."); }
      }
      const r = await api<{ run: WorkflowRun }>("POST", "/workflow-drafts/" + encodeURIComponent(draftId) + "/run", body, undefined, accountId);
      onRun(r.run); setOpen(r.run.id);
      setRuns((prev) => [r.run, ...(prev ?? []).filter((x) => x.id !== r.run.id)].slice(0, 50));
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  const last = runs?.[0];
  const visible = (runs ?? []).filter((r) => (filter === "all" || r.status === filter) && (source === "all" || (source === "manual" ? r.source === "manual" : r.source !== "manual")));
  return <section className="wf-runtime wf-run" aria-label="Exécutions">
    <div className="wf-panel-head">
      <h3>Exécution réelle</h3>
      <button type="button" className="btn btn-primary btn-small" disabled={busy || disabled || dirty} onClick={() => void run()}>{busy ? "Exécution…" : "Exécuter maintenant"}</button>
    </div>
    <p>Exécute la version enregistrée : les appels à un service partent vraiment, écritures comprises, car c’est toi qui lances. Dans une exécution programmée, par adresse web ou sur événement, une écriture attend ton approbation. Les blocs agent IA et validation humaine passent par un chantier.</p>
    {blocks.length > 1 && <label className="wf-run-until">Jusqu’où exécuter
      <select className="input" value={until} disabled={busy} onChange={(e) => setUntil(e.target.value)}>
        <option value="">Tout le workflow</option>
        {blocks.map((b) => <option key={b.id} value={b.id}>Jusqu’au bloc « {b.label} »</option>)}
      </select>
    </label>}
    {until && <p role="status">Test partiel : seuls ce bloc et ceux qui le précèdent s’exécutent, écritures comprises. Les blocs suivants sont sautés.</p>}
    {dirty && <p role="status">Enregistre les modifications avant d’exécuter.</p>}
    <details className="wf-run-input"><summary>Données de test (facultatif)</summary>
      <label>JSON remplaçant les données du déclencheur<textarea className="input" rows={3} maxLength={64000} spellCheck={false} placeholder='{"ville": "Lyon"}' value={input} onChange={(e) => setInput(e.target.value)}/></label>
    </details>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Exécution en cours : chaque bloc s’affichera avec son résultat.</p>}
    {runs === null && !error && <p role="status">Chargement…</p>}
    {runs?.length === 0 && <p>Aucune exécution pour l’instant.</p>}
    {!!runs?.length && <div className="wf-run-filters" role="group" aria-label="Filtrer l’historique">
      <label>Résultat<select className="input" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}><option value="all">Tous</option><option value="ok">Réussies</option><option value="error">En erreur</option><option value="awaiting_approval">En attente d’approbation</option></select></label>
      <label>Départ<select className="input" value={source} onChange={(e) => setSource(e.target.value as typeof source)}><option value="all">Tous</option><option value="manual">Manuel</option><option value="auto">Automatique</option></select></label>
      <small role="status">{visible.length} sur {runs.length}</small>
    </div>}
    {!!runs?.length && visible.length === 0 && <p>Aucune exécution ne correspond à ces filtres.</p>}
    {!!runs?.length && <ul className="wf-run-list">{visible.map((r) => <li key={r.id} data-status={r.status}>
      <button type="button" className="wf-run-row" aria-expanded={open === r.id} onClick={() => { setOpen(open === r.id ? "" : r.id); if (r.revision === revision) onRun(r); }}>
        <span className="wf-rf-badge" data-state={r.status}>{RUN_LABEL[r.status]}</span>
        <span>{new Date(r.startedAt).toLocaleString("fr-FR")} · {SOURCE[r.source]} · version {r.revision}{r.endedAt ? " · " + duration(r.endedAt - r.startedAt) : ""}</span>
      </button>
      {open === r.id && <div className="wf-run-detail">
        {r.error && <p role="alert">{r.error}</p>}
        {r.status === "awaiting_approval" && <p role="status">Une écriture attend ton approbation : rien n’a été envoyé. Réponds dans « Écritures à approuver ».</p>}
        <StepLog run={r}/>
        {r.result !== null && <><h4>Résultat</h4><WorkflowReadableResult result={r.result} limited={r.result.length >= 3800}/><details><summary>Voir le brut</summary><pre>{r.result}</pre></details></>}
      </div>}
    </li>)}</ul>}
    {last && last.revision !== revision && <p className="wf-http-note">La dernière exécution porte sur une version antérieure.</p>}
  </section>;
}
