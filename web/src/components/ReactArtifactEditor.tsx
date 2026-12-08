import { ArtifactProjectTools } from "./ArtifactProjectTools";
import { useEffect, useId, useRef, useState } from "react";
import { askConfirm } from "./AskDialog";
import { api, ApiError, errText } from "../api";
import { useT } from "../i18n";
import { isReactArtifactProject, registerArtifactChangeGuard, sourceChanged, sourceDiagnostics, type ArtifactDiagnostic, type ReactArtifactProject } from "../lib/reactArtifact";
import { ErrorNote, Loading } from "./ui";
import "./ReactArtifactEditor.css";

interface DraftCheck { versionId: number; compiled: true; saved: false; durationMs: number; sourceFiles: number; sourceBytes: number; htmlBytes: number; assetBytes: number }
interface LoadedProject { project: ReactArtifactProject; versionId: number }
interface Draft extends LoadedProject { original: ReactArtifactProject; context: string }
interface Props {
  token: string;
  versionId: number;
  editable: boolean;
  newerVersion: boolean;
  onDirtyChange(dirty: boolean): void;
  onSaved(versionId: number): void;
  onCurrent(): void;
}

export function ReactArtifactEditor({ token, versionId, editable, newerVersion, onDirtyChange, onSaved, onCurrent }: Props) {
  const t = useT(), inputId = useId(), statusId = useId();
  const [loaded, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState("");
  const [error, setError] = useState("");
  const [diagnostics, setDiagnostics] = useState<ArtifactDiagnostic[]>([]);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [compileFailed, setCompileFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const [checkResult, setCheckResult] = useState<{ project: ReactArtifactProject; report: DraftCheck } | null>(null);
  const checkAbort = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  const context = `${token}:${versionId}`;
  const draft = loaded?.context === context ? loaded : null;
  const activeContext = useRef(context);
  activeContext.current = context;
  const mounted = useRef(true);
  const loadGeneration = useRef(0);
  const dirty = !!draft && sourceChanged(draft.project, draft.original);
  const leaving = useRef({ dirty, busy: busy || checking, t });
  leaving.current = { dirty, busy: busy || checking, t };
  const onDirty = useRef(onDirtyChange);
  onDirty.current = onDirtyChange;
  const selected = draft?.project.files.find((f) => f.path === file) ?? draft?.project.files[0];
  const canWrite = editable && draft?.versionId === versionId;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Audit 8: the app's own question, not window.confirm (lib/reactArtifact.ts: ask, then retry once released).
  const released = useRef(false);
  useEffect(() => registerArtifactChangeGuard(token, {
    ask: () => {
      const state = leaving.current;
      if (released.current) { released.current = false; return null; }
      return !state.dirty && !state.busy ? null : state.t(state.busy ? "reactArtifact.leaveCompiling" : "reactArtifact.discardConfirm");
    },
    release: () => { released.current = true; },
  }), [token]);
  useEffect(() => {
    if (!dirty && !busy && !checking) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy, checking]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    loadGeneration.current += 1;
    checkAbort.current?.abort(); checkAbort.current = null; setChecking(false); setCheckResult(null);
    setDraft(null); setError(""); setDiagnostics([]); setBusy(false); setConflict(false); setCompileFailed(false); setSaved(false);
    onDirty.current(false);
    api<LoadedProject>("GET", `/pages/${encodeURIComponent(token)}/react-project?version=${versionId}`, undefined, controller.signal).then((data) => {
      if (!active) return;
      if (!isReactArtifactProject(data?.project) || data.versionId !== versionId) throw new Error(t("reactArtifact.invalidProject"));
      setDraft({ ...data, original: data.project, context });
      setFile(data.project.entry);
    }).catch((e: unknown) => { if (active) setError(errText(e)); });
    return () => { active = false; loadGeneration.current += 1; controller.abort(); checkAbort.current?.abort(); checkAbort.current = null; };
  }, [token, versionId, reload]);

  const change = (content: string) => {
    if (!draft || !selected || !canWrite || busy || checking) return;
    const project = { ...draft.project, files: draft.project.files.map((f) => f.path === selected.path ? { ...f, content } : f) };
    setDraft({ ...draft, project }); setSaved(false); setCheckResult(null); setDiagnostics([]); setError(""); setCompileFailed(false);
    onDirtyChange(sourceChanged(project, draft.original));
  };
  const checkDraft = async () => {
    if (!draft || !canWrite || busy || checking || checkAbort.current) return;
    const controller = new AbortController();
    checkAbort.current = controller;
    const ticket = context, generation = loadGeneration.current, submitted = draft.project;
    const isCurrent = () => mounted.current && activeContext.current === ticket && loadGeneration.current === generation && checkAbort.current === controller;
    setChecking(true); setCheckResult(null); setError(""); setDiagnostics([]); setConflict(false); setCompileFailed(false);
    try {
      const report = await api<DraftCheck>("POST", `/pages/${encodeURIComponent(token)}/react-project/check`, { expectedVersionId: draft.versionId, project: submitted }, controller.signal);
      if (!isCurrent()) return;
      if (!report || report.versionId !== draft.versionId || report.compiled !== true || report.saved !== false || ![report.durationMs,report.sourceFiles,report.sourceBytes,report.htmlBytes,report.assetBytes].every(n=>Number.isSafeInteger(n)&&n>=0)) throw new Error("Invalid check report");
      setCheckResult({ project: submitted, report });
    } catch (e) {
      if (!isCurrent() || controller.signal.aborted) return;
      setConflict(e instanceof ApiError && e.status === 409);
      setCompileFailed(e instanceof ApiError && e.status === 422);
      setError(errText(e)); setDiagnostics(e instanceof ApiError ? sourceDiagnostics(e.details) : []);
    } finally { if (isCurrent()) { checkAbort.current = null; setChecking(false); } }
  };
  const save = async () => {
    if (!draft || !canWrite || !dirty || busy || checking) return;
    const ticket = context, generation = loadGeneration.current, submitted = draft.project;
    const isCurrent = () => mounted.current && activeContext.current === ticket && loadGeneration.current === generation;
    setBusy(true); setCheckResult(null); setError(""); setDiagnostics([]); setSaved(false); setConflict(false); setCompileFailed(false);
    try {
      const result = await api<{ versionId: number }>("PUT", `/pages/${encodeURIComponent(token)}/react-project`, { expectedVersionId: draft.versionId, project: submitted });
      if (!isCurrent()) return;
      if (!Number.isSafeInteger(result?.versionId) || result.versionId <= 0) throw new Error(t("reactArtifact.invalidProject"));
      setDraft({ project: submitted, original: submitted, versionId: result.versionId, context: ticket });
      setSaved(true); onDirtyChange(false); onSaved(result.versionId);
    } catch (e) {
      if (!isCurrent()) return;
      setError(errText(e));
      setConflict(e instanceof ApiError && e.status === 409);
      setCompileFailed(e instanceof ApiError && e.status === 422);
      setDiagnostics(e instanceof ApiError ? sourceDiagnostics(e.details) : []);
    } finally {
      if (isCurrent()) setBusy(false);
    }
  };
  const refresh = async () => {
    if (busy || checking || (dirty && !(await askConfirm(t("reactArtifact.discardConfirm"), { danger: true })))) return;
    onDirtyChange(false); onCurrent(); setReload((n) => n + 1);
  };
  const download = () => {
    if (!draft) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft.project, null, 2) + "\n"], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "artifact-project.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!draft) return <section className="react-artifact-editor" aria-label={t("reactArtifact.editor")}>
    {error ? <><ErrorNote>{error}</ErrorNote><button className="btn" onClick={() => setReload((n) => n + 1)}>{t("common.tryAgain")}</button></> : <Loading />}
  </section>;

  return <section className="react-artifact-editor" aria-label={t("reactArtifact.editor")}>
    <div className="react-artifact-actions">
      <span id={statusId} role="status" className="react-artifact-status">
        {busy ? t("reactArtifact.compiling") : dirty ? t("reactArtifact.unsaved") : saved ? t("reactArtifact.saved") : editable ? t("reactArtifact.ready") : t("reactArtifact.readOnly")}
      </span>
      <button type="button" className="btn btn-small" onClick={download}>{t("reactArtifact.download")}</button>
      {editable && <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy || checking || !dirty || !canWrite}>{t("reactArtifact.save")}</button>}
      {canWrite && <button type="button" className="btn btn-small" disabled={busy || checking} onClick={() => void checkDraft()}>Vérifier sans enregistrer</button>}
      {checking && <button type="button" className="btn btn-small" onClick={()=>checkAbort.current?.abort()}>Annuler la vérification</button>}
    </div>
    {checking && <p role="status">Compilation temporaire…</p>}
    {checkResult && checkResult.project === draft.project && <section aria-label="Compilation diagnostics"><p role="status">Compilation réussie, aucune version enregistrée. Comportement navigateur non testé.</p><p>{checkResult.report.durationMs} ms · {checkResult.report.sourceFiles} fichiers · {checkResult.report.sourceBytes} octets source · {checkResult.report.htmlBytes} octets HTML · {checkResult.report.assetBytes} octets annexes</p></section>}
    {(conflict || newerVersion) && <div className="react-artifact-conflict" role="alert">
      <p>{t("reactArtifact.conflict")}</p>
      <button type="button" className="btn btn-small" onClick={refresh} disabled={busy}>{t("reactArtifact.loadCurrent")}</button>
    </div>}
    <nav className="react-artifact-files" aria-label={t("reactArtifact.files")}>
      {draft.project.files.map((f) => <button type="button" className="btn btn-small" aria-pressed={f.path === selected?.path} key={f.path} onClick={() => setFile(f.path)}>{f.path}</button>)}
    </nav>
    <ArtifactProjectTools key={context} project={draft.project} original={draft.original} selected={selected?.path ?? ""} editable={!!canWrite && !busy && !checking} onChange={(project) => {
      if (!canWrite || busy || checking) return;
      setDraft({ ...draft, project }); setSaved(false); setCheckResult(null); setDiagnostics([]); setError(""); setCompileFailed(false);
      if (!project.files.some((f) => f.path === file)) setFile(project.entry);
      onDirtyChange(sourceChanged(project, draft.original));
    }} />
    <label className="react-artifact-label" htmlFor={inputId}>{t("reactArtifact.source", { file: selected?.path ?? "" })}</label>
    <textarea id={inputId} className="input react-artifact-source" value={selected?.content ?? ""} onChange={(e) => change(e.target.value)} readOnly={!canWrite || busy || checking} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby={statusId} />
    <ErrorNote>{error}</ErrorNote>
    {diagnostics.length > 0 && <ul className="react-artifact-diagnostics" aria-label={t("reactArtifact.diagnostics")}>
      {diagnostics.map((d, i) => <li key={i}>{d.file && <strong>{d.file}{d.line !== undefined ? `:${d.line}` : ""}{d.column !== undefined ? `:${d.column}` : ""} — </strong>}{d.message}</li>)}
    </ul>}
    {error && <p className="react-artifact-note">{t(compileFailed ? "reactArtifact.previewKept" : "reactArtifact.draftKept")}</p>}
  </section>;
}
