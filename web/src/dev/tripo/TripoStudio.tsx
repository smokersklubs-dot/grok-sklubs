// DEV only (?dev=tripo-studio): the owner's Tripo production board. Talks to the owner-only /api/tripo/* routes of the
// server (server/src/tripo/routes.ts); never sees the key. In simulation (the default) nothing is spent.
// French only on purpose: a development page for the owner (web/src/dev is not shipped, docs/TRIPO-PRODUCTION.md).
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { isLocale, setLocale } from "../../i18n";
import { BouleAnimLab } from "./BouleAnimLab";
import { SHAPES } from "../../components/plush/catalog.mjs";
import { PlushPortrait } from "../../components/plush/PlushPortrait";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { createGlbViewer, type GlbInfo } from "./glb-viewer.mjs";
import "./tripo-studio.css";

interface Status { mode: "simulation" | "real"; configured: boolean; label: string; caps: { perRun: number; total: number }; spentCredits: number; docs: Record<string, string> }
interface Task {
  id: string; character: string; attempt: number; mode: string; state: string; progress: number; params: Record<string, unknown>;
  estimateCredits: number | null; creditsConsumed: number | null; costAmount: number | null; tripoTaskId: string | null;
  errorMessage: string | null; remedy: string | null; files: { model?: string; render?: string }; createdAt: number;
}
interface Estimate { task: Task; confirmToken: string; estimate: { credits: number | null; usd: number | null; detail: string }; balance: { balance: number; simulated: boolean } | null }
interface Problem { error: string; remedy?: string }

/** boule-01, poire-02 … flamme-18 (accents removed): the folder name under tools/character-lab/tripo/. */
export const characterId = (name: string, id: string) => `${name.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[̀-ͯ]/g, "")}-${id}`;
const STATE_FR: Record<string, string> = {
  awaiting_confirmation: "en attente de confirmation", uploading: "envoi des vues", submitted: "lancée", queued: "en file", running: "en cours",
  success: "réussie", failed: "échec (non facturé)", cancelled: "annulée (non facturée)", banned: "refusée par Tripo", expired: "expirée",
  timeout: "suivi suspendu", interrupted: "interrompue (à vérifier)", error: "refusée avant lancement", confirmation_expired: "estimation expirée", unknown: "état inconnu",
};

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw Object.assign(new Error((data as Problem).error ?? `HTTP ${res.status}`), { remedy: (data as Problem).remedy ?? (res.status === 404 ? "Connecte-toi avec le compte propriétaire du serveur." : undefined) });
  return data as T;
}

function Viewer({ task, onClose }: { task: Task; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [info, setInfo] = useState<GlbInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const viewer = useRef<ReturnType<typeof createGlbViewer> | null>(null);
  useEffect(() => {
    if (!host.current) return;
    viewer.current = createGlbViewer(host.current, { url: `/api/tripo/file?id=${encodeURIComponent(task.id)}&kind=model`, reducedMotion: reduced, onInfo: setInfo, onError: (e) => setError(e.message) });
    return () => { viewer.current?.dispose(); viewer.current = null; };
  }, [task.id, reduced]);
  return <section className="tripo-viewer" aria-label="Candidat 3D">
    <header><strong>{task.character} — tentative {task.attempt}</strong>{task.mode === "simulation" && <span className="tripo-badge">GLB de remplacement (simulation)</span>}<button onClick={onClose}>Fermer</button></header>
    <div className="tripo-viewer-canvas" ref={host} data-testid="tripo-glb-viewer" />
    <label>Rotation <input type="range" min={0} max={628} defaultValue={0} onChange={(e) => viewer.current?.setYaw(Number(e.target.value) / 100)} /></label>
    {info && <p>{info.meshes} maillage(s), {info.triangles.toLocaleString("fr-FR")} triangles, taille {info.size.join(" × ")}</p>}
    {error && <p role="alert">Lecture impossible : {error}</p>}
  </section>;
}

function TripoStudio() {
  const [status, setStatus] = useState<Status | null>(null);
  const [views, setViews] = useState<Record<string, string[]>>({});
  const [tasks, setTasks] = useState<Task[]>([]);
  const [problem, setProblem] = useState<{ error: string; remedy?: string } | null>(null);
  const [pending, setPending] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Task | null>(null);
  const report = (e: unknown) => setProblem({ error: (e as Error).message, remedy: (e as { remedy?: string }).remedy });
  const load = useCallback(async () => {
    try {
      const [s, c, t] = await Promise.all([call<Status>("GET", "/api/tripo/status"), call<{ characters: { id: string; views: string[] }[] }>("GET", "/api/tripo/characters"), call<{ tasks: Task[] }>("GET", "/api/tripo/tasks")]);
      setStatus(s); setViews(Object.fromEntries(c.characters.map((x) => [x.id, x.views]))); setTasks(t.tasks); setProblem(null);
    } catch (e) { report(e); }
  }, []);
  useEffect(() => { void load(); const id = setInterval(() => void load(), 8000); return () => clearInterval(id); }, [load]);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } catch (e) { report(e); } finally { setBusy(false); void load(); } };
  const estimate = (character: string, retry = false) => act(async () => { setPending(await call<Estimate>("POST", "/api/tripo/estimate", { character, retry })); });
  const confirm = () => pending && act(async () => { await call("POST", "/api/tripo/confirm", { id: pending.task.id, token: pending.confirmToken }); setPending(null); });

  return <main className="tripo-studio">
    <h1>Tripo — studio de production 3D</h1>
    <p><a href="?dev=tripo-studio&view=anim" data-testid="tripo-open-anim">Voir Boule 01 animé (GLB optimisé)</a></p>
    {status && <p className={`tripo-mode is-${status.mode}`} data-testid="tripo-mode">
      <strong>{status.mode === "simulation" ? "SIMULATION" : "MODE RÉEL"}</strong> — {status.label} Crédits engagés : {status.spentCredits} / {status.caps.total} (plafond par génération : {status.caps.perRun}).
    </p>}
    {problem && <p className="tripo-problem" role="alert">{problem.error}{problem.remedy && <><br />À faire : {problem.remedy}</>}</p>}
    {pending && <section className="tripo-confirm" aria-label="Confirmation">
      <p><strong>{pending.task.character}</strong> : {pending.estimate.detail} ({pending.estimate.usd ?? "?"} $).{pending.balance && <> Solde{pending.balance.simulated ? " simulé" : ""} : {pending.balance.balance} crédits.</>}</p>
      <button disabled={busy} onClick={() => void confirm()} data-testid="tripo-confirm">Confirmer et lancer ({pending.estimate.credits ?? "?"} crédits{status?.mode === "simulation" ? ", simulés" : ""})</button>
      <button onClick={() => setPending(null)}>Annuler</button>
    </section>}
    <ol className="tripo-list">
      {SHAPES.map((shape) => {
        const id = characterId(shape.name, shape.id);
        const mine = tasks.filter((t) => t.character === id);
        const v = views[id] ?? [];
        return <li key={id} className={shape.id === "01" ? "is-first" : ""} data-testid={`tripo-character-${id}`}>
          <div className="tripo-portrait"><PlushPortrait selection={{ shapeId: shape.id, colorId: "violet" }} decorative reducedMotion /></div>
          <div className="tripo-body">
            <h2>{shape.id} — {shape.name}</h2>
            <p>Vues : {v.length ? v.join(", ") : "aucune (à préparer)"}{v.length >= 2 && v.includes("front") ? "" : " — génération impossible pour l'instant"}</p>
            {v.length >= 2 && v.includes("front") && <p className="tripo-actions">
              <button disabled={busy} onClick={() => void estimate(id)}>Estimer</button>
              {mine.length > 0 && <button disabled={busy} onClick={() => void estimate(id, true)} title="Paye une nouvelle version même si une tâche identique existe">Nouvelle tentative</button>}
            </p>}
            {mine.length > 0 && <ul className="tripo-tasks">{mine.map((t) => <li key={t.id}>
              <span>#{t.attempt} {STATE_FR[t.state] ?? t.state}{t.progress ? ` ${t.progress} %` : ""} · {String(t.params.model)} {String(t.params.geometry_quality ?? "")}/{String(t.params.texture_quality ?? "")} · {t.creditsConsumed ?? t.estimateCredits ?? "?"} crédits{t.mode === "simulation" ? " (simulés)" : ""}</span>
              {t.tripoTaskId && !["success", "failed", "cancelled", "banned", "expired"].includes(t.state) && <button disabled={busy} onClick={() => void act(() => call("POST", "/api/tripo/refresh", { id: t.id }))}>Vérifier</button>}
              {t.files.model && <button onClick={() => setOpen(t)}>Voir en 3D</button>}
              {t.remedy && <small>{t.remedy}</small>}
            </li>)}</ul>}
          </div>
        </li>;
      })}
    </ol>
    {open && <Viewer task={open} onClose={() => setOpen(null)} />}
    {status && <p className="tripo-docs">Documentation officielle : <a href={status.docs.multiview} target="_blank" rel="noreferrer">multiview-to-model</a> · <a href={status.docs.h35} target="_blank" rel="noreferrer">tarifs H3.5</a> · <a href={status.docs.taskQuery} target="_blank" rel="noreferrer">suivi des tâches</a></p>}
  </main>;
}

export function mountTripoStudio(root: HTMLElement): void {
  const params = new URLSearchParams(location.search), lang = params.get("lang");
  // The animation lab (?view=anim) uses the i18n system; the production board stays French (owner only).
  const anim = params.get("view") === "anim";
  void setLocale(anim && isLocale(lang) ? lang : "fr").then(() => createRoot(root).render(anim ? <BouleAnimLab /> : <TripoStudio />));
}
