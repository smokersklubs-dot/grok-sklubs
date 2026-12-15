import { DestinationHeader } from "./DestinationNav";
import { OwnerKpis } from "./OwnerOverview";
import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { WorkflowConditionEditor } from "./WorkflowConditionEditor";
import { WorkflowDataEditor } from "./WorkflowDataEditor";
import { WorkflowConnectorInspector } from "./WorkflowConnectorInspector";
import { WorkflowRoutineBinding } from "./WorkflowRoutineBinding";
import { WorkflowResultHistory } from "./WorkflowResultHistory";
import { openChantiers } from "../lib/chantiers";
import { openBoard } from "../lib/workboard";
import { useT } from "../i18n";
import { runtimeFor, preparedChantierId } from "../lib/workflowObservation";
import { addDraftConnection, removeDraftConnection, moveDraftNode, assignDraftAgent, type WorkflowPosition, type WorkflowDraft, type WorkflowNodeKind } from "../../../server/src/workflow-draft.js";
import type { WorkflowRuntimeStatus } from "../../../server/src/workflow-runtime-status.js";
import type { WorkflowPreview } from "../../../server/src/workflow-preview.js";
import "./WorkflowStudio.css";

type Stored = { draft: WorkflowDraft; revision: number; createdAt: number; updatedAt: number };
type Revision = { revision: number; savedAt: number; draft: WorkflowDraft };
const LABELS: Record<WorkflowNodeKind, string> = {
  trigger: "Déclencheur", condition: "Condition", agent: "Agent IA", approval: "Validation humaine",
  action: "Action externe", report: "Rapport",
};
const CREATE_KINDS: WorkflowNodeKind[] = ["condition", "agent", "approval", "action", "report"];
const uuid = () => crypto.randomUUID().replace(/-/g, "");
function newDraft(ownerId: string): WorkflowDraft {
  return {
    id: "wf_" + uuid(), ownerId, version: 1, status: "draft",
    nodes: [{ id: "start", kind: "trigger", label: "Démarrage manuel (brouillon)" }],
    edges: [],
  };
}
/** A genuine CRUD + server-side preview interface. No client-side publishing or execution endpoint exists. */
export function WorkflowStudio() {
  const accountId = useStore(s => s.user?.id || "");
  return accountId ? <AccountWorkflowStudio key={accountId} accountId={accountId}/> : null;
}
function AccountWorkflowStudio({ accountId }: { accountId: string }) {
  const t = useT();
  const roster=useStore(s=>s.bots);
  const [eligibleIds,setEligibleIds]=useState<string[]>([]);
  const [drafts, setDrafts] = useState<Stored[] | null>(null);
  const [current, setCurrent] = useState<Stored | null>(null);
  const [edited, setEdited] = useState<WorkflowDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<WorkflowPreview | null>(null);
  const [observation,setRuntime]=useState<WorkflowRuntimeStatus|null>(null);
  const [runtimeError,setRuntimeError]=useState(false);
  const [monitorEpoch,setMonitorEpoch]=useState(0);
  const [versions, setVersions] = useState<Revision[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const request = useCallback(<T,>(method: string, path: string, body?: unknown) =>
    api<T>(method, path, body, undefined, accountId), [accountId]);
  useEffect(()=>{
    let active=true;
    request<{ids:string[]}>("GET","/workflow-draft-agents").then(r=>{if(active)setEligibleIds(r.ids);}).catch(()=>{if(active)setEligibleIds([]);});
    return ()=>{active=false;};
  },[request,current?.revision]);
  const eligibleBots=eligibleIds.flatMap(id=>{const b=roster[id];return b&&b.kind==="agent"&&!b.access&&!b.listHidden?[b]:[];});
  const monitorId=current?.draft.id, monitorRevision=current?.revision;
  const runtime = !dirty && monitorId && monitorRevision ? runtimeFor(observation, monitorId, monitorRevision) : null;
  useEffect(()=>{
    setRuntime(null);setRuntimeError(false);
    if(!monitorId||!monitorRevision||dirty)return;
    const controller=new AbortController();let pending=false;
    const poll=async()=>{
      if(pending||controller.signal.aborted||document.visibilityState==="hidden")return;
      pending=true;
      try{
        const result=await api<WorkflowRuntimeStatus>("GET","/workflow-drafts/"+encodeURIComponent(monitorId)+"/runtime?revision="+monitorRevision,undefined,controller.signal,accountId);
        if(!controller.signal.aborted&&useStore.getState().user?.id===accountId){const scoped=runtimeFor(result,monitorId,monitorRevision);setRuntime(scoped);setRuntimeError(!scoped);}
      }catch{if(!controller.signal.aborted){setRuntime(null);setRuntimeError(true);}}
      finally{pending=false;}
    };
    void poll();const timer=window.setInterval(poll,5000);
    document.addEventListener("visibilitychange",poll);
    return()=>{controller.abort();window.clearInterval(timer);document.removeEventListener("visibilitychange",poll);};
  },[monitorId,monitorRevision,dirty,accountId,monitorEpoch]);
  const source = edited?.nodes.find(n => n.id === sourceId) ?? edited?.nodes[0];
  const target = edited?.nodes.find(n => n.id === targetId && n.kind !== "trigger" && n.id !== source?.id)
    ?? edited?.nodes.find(n => n.kind !== "trigger" && n.id !== source?.id);

  const refresh = useCallback(async () => {
    const data = await request<{ drafts: Stored[] }>("GET", "/workflow-drafts");
    setDrafts(data.drafts);
    return data.drafts;
  }, [request]);
  useEffect(() => {
    let active = true;
    request<{ drafts: Stored[] }>("GET", "/workflow-drafts").then(d => {
      if (!active) return;
      setDrafts(d.drafts);
    }).catch(e => { if (active) setError(errText(e)); });
    return () => { active = false; };
  }, [request]);
  const select = (item: Stored) => {
    setSourceId(""); setTargetId("");
    setCurrent(item);
    setEdited(structuredClone(item.draft));
    setDirty(false); setPreview(null); setVersions([]); setError(""); setNotice("");
  };
  async function create() {
    if (!accountId || busy || (dirty && !window.confirm("Abandonner les modifications non enregistrées ?"))) return;
    setBusy(true); setError("");
    try {
      const result = await request<{ item: Stored }>("POST", "/workflow-drafts", newDraft(accountId));
      select(result.item);
      setDrafts(prev => [...(prev ?? []).filter(x => x.draft.id !== result.item.draft.id), result.item]);
      setNotice("Brouillon créé et enregistré.");
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  function assignAgent(id:string,agentId:string){
    if(!edited||busy|| (agentId&&!eligibleBots.some(b=>b.id===agentId)))return;
    try{setEdited(assignDraftAgent(edited,id,agentId||null));setDirty(true);setPreview(null);setNotice("");}
    catch(e){setError(errText(e));}
  }
  function moveNode(id: string, position: WorkflowPosition) {
    if (!edited || busy) return;
    try { setEdited(moveDraftNode(edited,id,position)); setDirty(true); setPreview(null); setNotice(""); }
    catch (e) { setError(errText(e)); }
  }
  function changeLabel(nodeId: string, label: string) {
    if (!edited || busy) return;
    setEdited({ ...edited, nodes: edited.nodes.map(n => n.id === nodeId ? { ...n, label } : n) });
    setDirty(true); setPreview(null); setNotice("");
  }
  function changeConfig(nodeId:string,config:Record<string,unknown>){
    if(!edited||busy)return;
    setEdited({...edited,nodes:edited.nodes.map(n=>n.id===nodeId?{...n,config}:n)});
    setDirty(true);setPreview(null);setNotice("");
  }
  function addNode(kind: WorkflowNodeKind) {
    if (!edited || !source || busy || edited.nodes.length >= 100 || edited.edges.length >= 300) return;
    const id = "node_" + uuid();
    const previous = source;
    setEdited({
      ...edited,
      nodes: [...edited.nodes, { id, kind, label: LABELS[kind] }],
      edges: [...edited.edges, { id: "edge_" + uuid(), source: previous.id, target: id }],
    });
    setSourceId(id);
    setDirty(true); setPreview(null); setNotice("");
  }
  function changeConnection(edgeId?: string) {
    if (!edited || busy) return;
    try {
      const next = edgeId ? removeDraftConnection(edited, edgeId) : source && target
        ? addDraftConnection(edited, {id:"edge_" + uuid(), source:source.id, target:target.id}) : null;
      if (!next) return;
      setEdited(next); setDirty(true); setPreview(null); setNotice(""); setError("");
    } catch (e) { setError(errText(e)); }
  }
  function removeLast() {
    if (!edited || busy || edited.nodes.length <= 1) return;
    const removed = edited.nodes[edited.nodes.length - 1]!;
    if (removed.kind === "trigger" || edited.edges.some(e => e.source === removed.id)) {
      setError("Retire d’abord les dépendances sortantes sans isoler les étapes."); return;
    }
    setEdited({ ...edited, nodes: edited.nodes.slice(0, -1), edges: edited.edges.filter(e => e.target !== removed.id && e.source !== removed.id) });
    setDirty(true); setPreview(null); setNotice("");
  }
  async function save() {
    if (!current || !edited || !dirty || busy) return;
    setBusy(true); setError("");
    try {
      const result = await request<{ item: Stored }>("PUT", "/workflow-drafts/" + encodeURIComponent(current.draft.id), {
        draft: edited, expectedRevision: current.revision,
      });
      setCurrent(result.item); setEdited(structuredClone(result.item.draft)); setDirty(false);
      setVersions([]); setNotice("Brouillon enregistré : version " + result.item.revision);
      setDrafts(prev => (prev ?? []).map(x => x.draft.id === result.item.draft.id ? result.item : x));
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function prepareChantier(){
    if(!current||dirty||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      const result=await request<{chantierId:string;executionAuthorized:false}>("POST","/workflow-drafts/"+encodeURIComponent(current.draft.id)+"/chantier-proposal",{expectedRevision:current.revision});
      if(useStore.getState().user?.id!==accountId)return;
      const id=preparedChantierId(result);
      if(!id){setError(t("localTools.status.unavailable"));return;}
      setMonitorEpoch(n=>n+1);openChantiers({kind:"page",id});
    }catch(e){setError(errText(e));}finally{setBusy(false);}
  }
  async function simulate() {
    if (!current || dirty || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{ preview: WorkflowPreview; revision: number }>("POST", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "/preview");
      if (result.revision !== current.revision) { setError("Le brouillon a changé. Recharge-le avant de simuler."); return; }
      setPreview(result.preview);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function history() {
    if (!current || busy) return;
    setBusy(true); setError("");
    try {
      const r = await request<{ history: Revision[] }>("GET", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "/history");
      setVersions(r.history);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!current || busy || !window.confirm("Supprimer définitivement ce brouillon et son historique ?")) return;
    setBusy(true); setError("");
    try {
      await request("DELETE", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "?revision=" + current.revision);
      setCurrent(null); setEdited(null); setDirty(false); setPreview(null); setVersions([]);
      setDrafts(prev => (prev ?? []).filter(x => x.draft.id !== current.draft.id));
      setNotice("Brouillon supprimé.");
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  return <section className="main dest-page wf-studio" aria-labelledby="wf-title">
    <div className="wf-xfield" aria-hidden="true" />
    <DestinationHeader titleId="wf-title" title="Automatisations" badge="Workflows" lead="Construis des workflows avec tes agents. Enregistre, simule et programme les traitements JSON locaux. Pour lancer les actions externes, prépare un chantier : tes agents les exécutent avec leurs connecteurs, après ton accord." actions={
      <button className="btn btn-primary" type="button" onClick={() => void create()} disabled={busy || dirty || !accountId}>
        <Icon name="plus" size={16}/> Nouveau workflow
      </button>} />
    <OwnerKpis items={[
      { icon: "hook", label: "Brouillons", value: drafts ? drafts.length : null, tone: "violet" },
      { icon: "layers", label: "Blocs au total", value: drafts ? drafts.reduce((n, d) => n + d.draft.nodes.length, 0) : null, tone: "neutral" },
      { icon: "clock", label: "Modifiés cette semaine", value: drafts ? drafts.filter((d) => Date.now() - d.updatedAt < 7 * 86_400_000).length : null, tone: "ok" },
    ]} />
    <div className="wf-actions wf-runtime-links">
      <button type="button" className="btn" onClick={()=>openBoard("automations")}><Icon name="bolt" size={16}/>{t("board.tab.automations")}</button>
      <button type="button" className="btn" onClick={()=>openBoard("flows")}><Icon name="hook" size={16}/>{t("board.tab.flows")}</button>
    </div>
    {error && <div className="wf-alert" role="alert">{error}</div>}
    {!drafts && error && <button className="btn btn-small" type="button" disabled={busy} onClick={()=>{setBusy(true);setError("");void refresh().catch(e=>setError(errText(e))).finally(()=>setBusy(false));}}>{t("localTools.retry")}</button>}
    {notice && <div className="wf-success" role="status">{notice}</div>}
    <div className="wf-layout">
      <aside className="wf-list wf-card" aria-label="Mes workflows">
        <h2>Mes brouillons {drafts && <span>{drafts.length}</span>}</h2>
        {!drafts && !error && <p role="status">{t("common.loading")}</p>}
        {drafts?.length === 0 && <p className="wf-empty">Aucun workflow. Utilise « Nouveau workflow » pour commencer.</p>}
        {(drafts ?? []).map(item => <button key={item.draft.id} type="button"
          className={"wf-list-item" + (item.draft.id === current?.draft.id ? " is-active" : "")}
          onClick={() => select(item)} disabled={busy || dirty} aria-pressed={item.draft.id === current?.draft.id}>
          <Icon name="hook" size={18}/><span><strong>{item.draft.nodes[0]?.label || "Workflow"}</strong><small>Version {item.revision} · {item.draft.nodes.length} blocs</small></span>
        </button>)}
      </aside>
      <div className="wf-editor wf-card">
        {!edited || !current ? <div className="wf-empty-state">
          <Icon name="hook" size={32}/><h2>Studio de workflows</h2>
          <p>Choisis un brouillon ou crée ton premier scénario d’automatisation.</p>
        </div> : <>
          <div className="wf-editor-head">
            <div><h2>Éditeur de scénario</h2><p>Version {current.revision}{dirty ? " · Modifications non enregistrées" : " · Enregistré"}</p></div>
            <div className="wf-actions">
              <button className="btn" type="button" onClick={() => void history()} disabled={busy}>Versions</button>
              <button className="btn" type="button" onClick={() => void simulate()} disabled={dirty || busy}><Icon name="eye" size={16}/> Simuler</button>
              <button className="btn" type="button" onClick={()=>void prepareChantier()} disabled={dirty||busy}>Préparer un chantier</button>
              <button className="btn btn-primary" type="button" onClick={() => void save()} disabled={!dirty || busy}>Enregistrer</button>
              {dirty && <button className="btn" type="button" disabled={busy} onClick={() => select(current)}>Annuler les modifications</button>}
            </div>
          </div>
          <section className="wf-runtime" aria-label="Programmation native">
            <h3>Programmation horaire · Workflow JSON</h3>
            <p>Dans les automatisations natives, associe une routine horaire ou ponctuelle de ton agent au mode Workflow JSON. Le serveur vérifie la version et le graphe avant association. Les agents et actions externes ne sont pas pris en charge par ce mode.</p>
            <label>Référence de la version enregistrée<input className="input" readOnly value={current.draft.id+"@"+current.revision} onFocus={e=>e.currentTarget.select()}/></label>
            <WorkflowRoutineBinding key={accountId+":"+current.draft.id+":"+current.revision} accountId={accountId} agentIds={eligibleBots.map(b=>b.id)} reference={current.draft.id+"@"+current.revision} disabled={dirty||busy}/>
            <button type="button" className="btn btn-small" disabled={dirty||busy} onClick={()=>openBoard("automations")}>Configurer dans les automatisations natives</button>
            {dirty&&<p role="status">Enregistre les modifications avant de programmer cette version.</p>}
          </section>
          <WorkflowConnectorInspector key={accountId+":"+current.draft.id} accountId={accountId} agents={eligibleBots.map(b=>({id:b.id,name:b.name}))} disabled={busy}/>
          <p>Préparer un chantier importe tous les blocs : agents, actions, rapports, conditions et approbations. Une action ou un rapport sans agent revient à l’agent qui le précède. Une condition FAUSSE arrête ce qui la suit ; avec deux sorties, seule la branche choisie s’exécute. Complète et approuve les contrats dans le chantier natif ; aucun agent ne démarre ici.</p>
          {!dirty&&<section className="wf-runtime" aria-label="Suivi du chantier">
            <h3>Suivi natif</h3>
            <p>{runtimeError?"Suivi indisponible : aucune progression supposée.":!runtime?"Lecture de l’état…":runtime.state==="unlinked"?"Aucun chantier associé à cette version.":runtime.state==="plan-changed"?"Le plan natif a changé : la carte ne peut plus représenter ses tâches.":runtime.state==="unavailable"?"Chantier ou agent indisponible.":"État du chantier : "+runtime.chantierStatus+" · observation à "+new Date(runtime.observedAt).toLocaleTimeString()}</p>
            {runtime?.chantierId&&<button type="button" className="btn btn-small" onClick={()=>openChantiers({kind:"page",id:runtime.chantierId!})}>Ouvrir le chantier associé</button>}
            <button type="button" className="btn btn-small" onClick={()=>setMonitorEpoch(n=>n+1)}>Actualiser</button>
          </section>}
          {!dirty&&runtime?.workflowId===edited.id&&runtime.revision===current.revision&&runtime.state==="linked"&&runtime.chantierId&&<WorkflowResultHistory key={accountId+":"+edited.id+":"+current.revision+":"+runtime.chantierId} accountId={accountId} workflowId={edited.id} revision={current.revision} canEnable={runtime.chantierStatus==="proposed"}/>}
          <WorkflowCanvas key={edited.id} draft={edited} selected={source?.id ?? ""} disabled={busy} labels={LABELS} agents={eligibleBots} runtime={!dirty&&runtime?.workflowId===edited.id&&runtime.revision===current.revision&&runtime.state==="linked"?runtime:null} onSelect={setSourceId} onMove={moveNode}/>
          <ol className="wf-steps" aria-label="Étapes du workflow">
            {edited.nodes.map((node, idx) => <li key={node.id} className="wf-step">
              <span className="wf-step-index" aria-hidden="true">{idx + 1}</span>
              <label>
                <span>{LABELS[node.kind]} {node.kind === "action" ? "· Validation obligatoire" : ""}</span>
                <input className="input" aria-label={"Nom de l'étape " + (idx + 1)} value={node.label} maxLength={120} disabled={busy} onChange={e => changeLabel(node.id, e.target.value)}/>
              </label>
              <span className="wf-step-kind">{node.kind}</span>
              {(node.kind==="trigger"||node.kind==="action")&&<WorkflowDataEditor key={edited.id+":"+node.id+":"+current.revision} kind={node.kind} config={node.config} disabled={busy} onApply={config=>changeConfig(node.id,config)}/>}
              {node.kind==="condition"&&<WorkflowConditionEditor key={edited.id+":"+node.id+":"+current.revision} config={node.config} targets={edited.edges.filter(e=>e.source===node.id).flatMap(e=>edited.nodes.filter(n=>n.id===e.target))} disabled={busy} onApply={config=>changeConfig(node.id,config)}/>}
              {(node.kind==="agent"||node.kind==="action"||node.kind==="report")&&<label className="wf-agent-picker">Agent associé<select className="input" value={node.agentId??""} disabled={busy} onChange={e=>assignAgent(node.id,e.target.value)}><option value="">Non attribué</option>{node.agentId&&!eligibleBots.some(b=>b.id===node.agentId)&&<option value={node.agentId} disabled>Agent indisponible</option>}{eligibleBots.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
            </li>)}
          </ol>
          <section className="wf-connections" aria-label="Connexions du workflow">
            <h3>Connexions et branches</h3>
            <p>Choisis une étape source et relie-la à une autre étape. Le déclencheur ne reçoit aucune connexion.</p>
            <div className="wf-connection-controls">
              <label>Source / parent du prochain bloc<select className="input" value={source?.id ?? ""} disabled={busy} onChange={e => setSourceId(e.target.value)}>{edited.nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
              <label>Cible<select className="input" value={target?.id ?? ""} disabled={busy || !target} onChange={e => setTargetId(e.target.value)}>{!target && <option value="">Aucune cible</option>}{edited.nodes.filter(n => n.kind !== "trigger" && n.id !== source?.id).map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
              <button type="button" className="btn" disabled={busy || !source || !target || edited.edges.length >= 300} onClick={() => changeConnection()}>Relier les étapes</button>
            </div>
            <ul>{edited.edges.map(e => <li key={e.id}><span>{edited.nodes.find(n => n.id === e.source)?.label} → {edited.nodes.find(n => n.id === e.target)?.label}</span><button className="btn btn-small" type="button" disabled={busy} onClick={() => changeConnection(e.id)} aria-label={"Retirer la connexion " + e.id}>Retirer</button></li>)}</ul>
          </section>
          <div className="wf-add">
            <span>Ajouter un bloc à la source choisie :</span>
            {CREATE_KINDS.map(kind => <button key={kind} type="button" className="btn btn-small" onClick={() => addNode(kind)} disabled={busy || edited.nodes.length >= 100 || edited.edges.length >= 300}>{LABELS[kind]}</button>)}
            <button type="button" className="btn btn-small" onClick={removeLast} disabled={busy || edited.nodes.length <= 1}>Retirer le dernier</button>
          </div>
          {preview && <section className="wf-preview" aria-live="polite">
            <h3>Simulation sécurisée · {preview.steps.length} étapes</h3>
            <p>Aucune API, aucun message, aucun paiement et aucune publication n’ont été déclenchés.</p>
            <p>Groupes de dépendances théoriques : aucune exécution, condition ni disponibilité de machine évaluée.</p>
            <ol>{preview.waves.map((wave, index) => <li key={index}><strong>Groupe {index + 1} · {wave.length} étape(s)</strong><ul>{wave.map(id => { const s = preview.steps.find(step => step.nodeId === id)!; return <li key={id}><strong>{s.label}</strong> — {s.requiresOwnerApproval ? "Accord propriétaire requis" : "Prévu"} <small>{s.advisory}</small></li>; })}</ul></li>)}</ol>
          </section>}
          {versions.length > 0 && <section className="wf-history">
            <h3>Historique enregistré</h3>
            <ul>{versions.map(v => <li key={v.revision}>Version {v.revision} · {new Date(v.savedAt).toLocaleString("fr-FR")} · {v.draft.nodes.length} blocs</li>)}</ul>
          </section>}
          <button type="button" className="btn wf-danger" onClick={() => void remove()} disabled={busy}>Supprimer ce brouillon</button>
        </>}
      </div>
    </div>
    <p className="wf-disclaimer"><Icon name="shield" size={16}/> Accès réservé à ton compte. Les routines JSON exigent une activation explicite. Les actions externes passent par un chantier que tu approuves, avec les autorisations natives de tes agents.</p>
  </section>;
}
