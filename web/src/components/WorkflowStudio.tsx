import { DestinationHeader } from "./DestinationNav";
import { OwnerKpis } from "./OwnerOverview";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { WorkflowFlowCanvas, type RunMark } from "./WorkflowFlowCanvas";
import { WorkflowHttpEditor, NEW_HTTP_OPERATION, type WorkflowKey } from "./WorkflowHttpEditor";
import { WorkflowKeys } from "./WorkflowKeys";
import { WorkflowRunPanel, type WorkflowRun } from "./WorkflowRunPanel";
import { WorkflowWriteApprovals } from "./WorkflowWriteApprovals";
import { WorkflowTemplates } from "./WorkflowTemplates";
import { FlowPreview, RecentRuns } from "./WorkflowOverview";
import { WorkflowConditionEditor } from "./WorkflowConditionEditor";
import { WorkflowDataEditor } from "./WorkflowDataEditor";
import { WorkflowBlockSettings } from "./WorkflowBlockSettings";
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
  action: "Action", report: "Rapport",
};
const CREATE_KINDS: WorkflowNodeKind[] = ["condition", "agent", "approval", "action", "report"];
const HISTORY = 60;
const isRead = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "connector_read";
const settingsOf = (c?: Record<string, unknown>) => { const o: Record<string, unknown> = {}; if (c?.onError !== undefined) o.onError = c.onError; if (c?.each !== undefined) o.each = c.each; if (c?.pinned !== undefined) o.pinned = c.pinned; if (c?.disabled !== undefined) o.disabled = c.disabled; if (c?.note !== undefined) o.note = c.note; return o; };
const isSub = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "subworkflow";
const isHttp = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "http";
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
  const [past, setPast] = useState<WorkflowDraft[]>([]);
  const [future, setFuture] = useState<WorkflowDraft[]>([]);
  const [keys, setKeys] = useState<WorkflowKey[] | null>(null);
  const [lastRun, setLastRun] = useState<WorkflowRun | null>(null);
  const [runTick, setRunTick] = useState(0);
  const editedRef = useRef<WorkflowDraft | null>(null);
  editedRef.current = edited;
  const request = useCallback(<T,>(method: string, path: string, body?: unknown) =>
    api<T>(method, path, body, undefined, accountId), [accountId]);
  useEffect(()=>{
    let active=true;
    request<{ids:string[]}>("GET","/workflow-draft-agents").then(r=>{if(active)setEligibleIds(r.ids);}).catch(()=>{if(active)setEligibleIds([]);});
    return ()=>{active=false;};
  },[request,current?.revision]);
  useEffect(()=>{
    let active=true;
    request<{credentials:WorkflowKey[]}>("GET","/workflow-credentials").then(r=>{if(active)setKeys(r.credentials);}).catch(()=>{if(active)setKeys([]);});
    return ()=>{active=false;};
  },[request]);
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
    setPast([]); setFuture([]); setLastRun(null);
  };
  /** Every edit of the draft goes through here, so Ctrl+Z / Ctrl+Maj+Z can step back and forth. */
  function commit(next: WorkflowDraft) {
    const prev = editedRef.current;
    if (prev) setPast(list => [...list, prev].slice(-HISTORY));
    setFuture([]);
    setEdited(next); setDirty(true); setPreview(null); setNotice("");
  }
  function undo() {
    const prev = past[past.length - 1];
    if (!prev || !edited || busy) return;
    setPast(past.slice(0, -1)); setFuture(f => [edited, ...f].slice(0, HISTORY));
    setEdited(prev); setDirty(!current || JSON.stringify(prev) !== JSON.stringify(current.draft)); setPreview(null);
  }
  function redo() {
    const next = future[0];
    if (!next || !edited || busy) return;
    setFuture(future.slice(1)); setPast(p => [...p, edited].slice(-HISTORY));
    setEdited(next); setDirty(!current || JSON.stringify(next) !== JSON.stringify(current.draft)); setPreview(null);
  }
  const undoRef = useRef(undo), redoRef = useRef(redo);
  undoRef.current = undo; redoRef.current = redo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undoRef.current(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redoRef.current(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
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
  function adopt(item: Stored, message: string) {
    select(item);
    setDrafts(prev => [...(prev ?? []).filter(x => x.draft.id !== item.draft.id), item]);
    setNotice(message);
    void refresh().catch(e => setError(errText(e)));
  }
  function assignAgent(id:string,agentId:string){
    if(!edited||busy|| (agentId&&!eligibleBots.some(b=>b.id===agentId)))return;
    try{commit(assignDraftAgent(edited,id,agentId||null));}
    catch(e){setError(errText(e));}
  }
  function moveNode(id: string, position: WorkflowPosition) {
    if (!edited || busy) return;
    try { commit(moveDraftNode(edited,id,position)); }
    catch (e) { setError(errText(e)); }
  }
  function changeLabel(nodeId: string, label: string) {
    if (!edited || busy) return;
    commit({ ...edited, nodes: edited.nodes.map(n => n.id === nodeId ? { ...n, label } : n) });
  }
  function changeConfig(nodeId:string,config:Record<string,unknown>){
    if(!edited||busy)return;
    commit({...edited,nodes:edited.nodes.map(n=>n.id===nodeId?{...n,config}:n)});
  }
  function addNode(kind: WorkflowNodeKind, http = false) {
    if (!edited || !source || busy || edited.nodes.length >= 100 || edited.edges.length >= 300) return;
    const id = "node_" + uuid();
    const previous = source;
    const at = previous.position ?? { x: 24, y: 24 };
    const below = edited.edges.filter(e => e.source === previous.id).length;
    const position = { x: Math.min(4000, at.x + 240), y: Math.min(4000, at.y + below * 120) };
    commit({
      ...edited,
      nodes: [...edited.nodes, http
        ? { id, kind: "action", label: "Appel à un service", position, config: { operation: { ...NEW_HTTP_OPERATION } } }
        : kind === "action" ? { id, kind, label: "Traitement des données", position, config: { operation: { kind: "select", path: "" } } }
        : { id, kind, label: LABELS[kind], position }],
      edges: [...edited.edges, { id: "edge_" + uuid(), source: previous.id, target: id }],
    });
    setSourceId(id);
  }
  function connect(from: string, to: string) {
    if (!edited || busy) return;
    try { commit(addDraftConnection(edited, { id: "edge_" + uuid(), source: from, target: to })); setError(""); }
    catch (e) { setError(errText(e)); }
  }
  function removeEdges(ids: string[]) {
    if (!edited || busy) return;
    try { commit(ids.reduce((d, id) => d.edges.some(e => e.id === id) ? removeDraftConnection(d, id) : d, edited)); setError(""); }
    catch (e) { setError(errText(e)); }
  }
  function removeNodes(ids: string[]) {
    if (!edited || busy) return;
    const gone = new Set(ids.filter(id => edited.nodes.find(n => n.id === id)?.kind !== "trigger"));
    if (!gone.size) return;
    const nodes = edited.nodes.filter(n => !gone.has(n.id)).map(n => {
      const b = n.kind === "condition" ? n.config?.branches as Record<string, unknown> | undefined : undefined;
      if (n.kind === "condition" && Array.isArray(n.config?.cases) && ((n.config!.cases as Record<string, unknown>[]).some(c => gone.has(String(c.target))) || gone.has(String(n.config!.default)))) {
        // A removed output breaks the Switch: its cases are cleared (a condition without a test is refused at run, never half-run).
        const { cases: _c, default: _d, ...config } = n.config!;
        return { ...n, config: { ...config, test: { path: "", op: "exists" } } };
      }
      if (!b || (!gone.has(String(b.yes)) && !gone.has(String(b.no)))) return n;
      const { branches: _b, ...config } = n.config!;
      return { ...n, config };
    });
    commit({ ...edited, nodes, edges: edited.edges.filter(e => !gone.has(e.source) && !gone.has(e.target)) });
    if (gone.has(sourceId)) setSourceId("");
  }
  function changeConnection(edgeId?: string) {
    if (!edited || busy) return;
    try {
      const next = edgeId ? removeDraftConnection(edited, edgeId) : source && target
        ? addDraftConnection(edited, {id:"edge_" + uuid(), source:source.id, target:target.id}) : null;
      if (!next) return;
      commit(next); setError("");
    } catch (e) { setError(errText(e)); }
  }
  function removeLast() {
    if (!edited || busy || edited.nodes.length <= 1) return;
    const removed = edited.nodes[edited.nodes.length - 1]!;
    if (removed.kind === "trigger" || edited.edges.some(e => e.source === removed.id)) {
      setError("Retire d’abord les dépendances sortantes sans isoler les étapes."); return;
    }
    removeNodes([removed.id]);
  }
  async function save() {
    if (!current || !edited || !dirty || busy) return;
    setBusy(true); setError("");
    try {
      const result = await request<{ item: Stored }>("PUT", "/workflow-drafts/" + encodeURIComponent(current.draft.id), {
        draft: edited, expectedRevision: current.revision,
      });
      setCurrent(result.item); setEdited(structuredClone(result.item.draft)); setDirty(false); setPast([]); setFuture([]);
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
    <DestinationHeader titleId="wf-title" title="Automatisations" badge="Workflows" lead="Construis tes workflows avec tes agents : relie les blocs sur la carte, puis exécute-les maintenant, à heure fixe ou sur un événement. Rien d’externe ne part sans ton accord." actions={
      <button className="btn btn-primary" type="button" onClick={() => void create()} disabled={busy || dirty || !accountId}>
        <Icon name="plus" size={16}/> Nouveau workflow
      </button>} />
    <OwnerKpis page="workflows" items={[
      { icon: "hook", label: "Brouillons", value: drafts ? drafts.length : null, tone: "violet" },
      { icon: "layers", label: "Blocs au total", value: drafts ? drafts.reduce((n, d) => n + d.draft.nodes.length, 0) : null, tone: "neutral" },
      { icon: "clock", label: "Modifiés cette semaine", value: drafts ? drafts.filter((d) => Date.now() - d.updatedAt < 7 * 86_400_000).length : null, tone: "ok" },
    ]} />
    <div className="wf-actions wf-runtime-links">
      <WorkflowTemplates accountId={accountId} disabled={busy || dirty} current={!dirty && current ? current.draft : null} onCreated={adopt} onError={setError}/>
      <button type="button" className="btn" onClick={()=>openBoard("automations")}><Icon name="bolt" size={16}/>{t("board.tab.automations")}</button>
      <button type="button" className="btn" onClick={()=>openBoard("flows")}><Icon name="hook" size={16}/>{t("board.tab.flows")}</button>
    </div>
    {error && <div className="wf-alert" role="alert">{error}</div>}
    {!drafts && error && <button className="btn btn-small" type="button" disabled={busy} onClick={()=>{setBusy(true);setError("");void refresh().catch(e=>setError(errText(e))).finally(()=>setBusy(false));}}>{t("localTools.retry")}</button>}
    {notice && <div className="wf-success" role="status">{notice}</div>}
    <div className="wf-layout">
      <div className="wf-side">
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
        {!!drafts?.length && <RecentRuns accountId={accountId} drafts={drafts} onOpen={(id) => { const it = drafts.find((d) => d.draft.id === id); if (it && !dirty && !busy) select(it); }} />}
      </div>
      <div className="wf-editor wf-card">
        {!edited || !current ? <div className="wf-empty-state">
          <Icon name="hook" size={32}/><h2>Studio de workflows</h2>
          <p>Choisis un brouillon ou crée ton premier scénario d’automatisation.</p>
        </div> : <>
          <div className="wf-editor-head">
            <div><h2>Éditeur de scénario</h2><p>Version {current.revision}{dirty ? " · Modifications non enregistrées" : " · Enregistré"}</p></div>
            <div className="wf-actions">
              <button className="btn" type="button" onClick={undo} disabled={busy || !past.length} title="Ctrl+Z" aria-keyshortcuts="Control+Z">Annuler</button>
              <button className="btn" type="button" onClick={redo} disabled={busy || !future.length} title="Ctrl+Maj+Z" aria-keyshortcuts="Control+Shift+Z">Rétablir</button>
              <button className="btn" type="button" onClick={() => void history()} disabled={busy}>Versions</button>
              <button className="btn" type="button" onClick={() => void simulate()} disabled={dirty || busy}><Icon name="eye" size={16}/> Simuler</button>
              <button className="btn" type="button" onClick={()=>void prepareChantier()} disabled={dirty||busy}>Préparer un chantier</button>
              <button className="btn btn-primary" type="button" onClick={() => void save()} disabled={!dirty || busy}>Enregistrer</button>
              {dirty && <button className="btn" type="button" disabled={busy} onClick={() => select(current)}>Tout annuler</button>}
            </div>
          </div>
          <FlowPreview draft={edited} labels={LABELS} />
          <WorkflowFlowCanvas key={edited.id} draft={edited} selected={source?.id ?? ""} disabled={busy} labels={LABELS} agents={eligibleBots}
            runtime={!dirty&&runtime?.workflowId===edited.id&&runtime.revision===current.revision&&runtime.state==="linked"?runtime:null}
            marks={!dirty&&lastRun&&lastRun.revision===current.revision?Object.fromEntries(lastRun.steps.map(s=>[s.nodeId,(s.uncertain?"uncertain":s.status) as RunMark])):null}
            onSelect={setSourceId} onMove={moveNode} onConnect={connect} onRemoveEdges={removeEdges} onRemoveNodes={removeNodes}/>
          <div className="wf-add">
            <span>Ajouter après « {source?.label ?? "le bloc choisi"} » :</span>
            <button type="button" className="btn btn-small" onClick={() => addNode("action", true)} disabled={busy || edited.nodes.length >= 100 || edited.edges.length >= 300}>Appel à un service</button>
            {CREATE_KINDS.map(kind => <button key={kind} type="button" className="btn btn-small" onClick={() => addNode(kind)} disabled={busy || edited.nodes.length >= 100 || edited.edges.length >= 300}>{kind === "action" ? "Traitement des données" : LABELS[kind]}</button>)}
            <button type="button" className="btn btn-small" onClick={removeLast} disabled={busy || edited.nodes.length <= 1}>Retirer le dernier</button>
          </div>
          <WorkflowRunPanel key={accountId+":"+current.draft.id+":"+runTick} accountId={accountId} draftId={current.draft.id} revision={current.revision} dirty={dirty} disabled={busy} blocks={current.draft.nodes.map(n=>({id:n.id,label:n.label}))} onRun={setLastRun}/>
          <WorkflowWriteApprovals key={accountId+":"+current.draft.id+":approvals"} accountId={accountId} draftId={current.draft.id} disabled={busy} onDecided={()=>setRunTick(t=>t+1)}/>
          <WorkflowKeys accountId={accountId} keys={keys} disabled={busy} onChange={setKeys}/>
          <section className="wf-runtime" aria-label="Programmation native">
            <h3>Déclenchement automatique</h3>
            <p>Associe cette version à une routine de ton agent : à heure fixe, par une adresse web (les données reçues deviennent l’entrée du workflow) ou sur un événement de ton espace. La routine est créée en pause ; tu l’actives après vérification.</p>
            <label>Référence de la version enregistrée<input className="input" readOnly value={current.draft.id+"@"+current.revision} onFocus={e=>e.currentTarget.select()}/></label>
            <WorkflowRoutineBinding key={accountId+":"+current.draft.id+":"+current.revision} accountId={accountId} agentIds={eligibleBots.map(b=>b.id)} agentNames={Object.fromEntries(eligibleBots.map(b=>[b.id,b.name]))} reference={current.draft.id+"@"+current.revision} disabled={dirty||busy}/>
            <button type="button" className="btn btn-small" disabled={dirty||busy} onClick={()=>openBoard("automations")}>Configurer dans les automatisations natives</button>
            {dirty&&<p role="status">Enregistre les modifications avant de programmer cette version.</p>}
          </section>
          <WorkflowConnectorInspector key={"read:"+accountId+":"+current.draft.id} accountId={accountId} agents={eligibleBots.map(b=>({id:b.id,name:b.name}))} disabled={busy} actions={edited.nodes.filter(n=>n.kind==="action"&&!isHttp(n)).map(n=>({id:n.id,label:n.label}))} onBind={changeConfig}/>
          <p>Préparer un chantier importe tous les blocs : agents, actions, rapports, conditions et approbations. Une action ou un rapport sans agent revient à l’agent qui le précède. Une condition FAUSSE arrête ce qui la suit ; avec deux sorties, seule la branche choisie s’exécute. Complète et approuve les contrats dans le chantier natif ; aucun agent ne démarre ici.</p>
          {!dirty&&<section className="wf-runtime" aria-label="Suivi du chantier">
            <h3>Suivi natif</h3>
            <p>{runtimeError?"Suivi indisponible : aucune progression supposée.":!runtime?"Lecture de l’état…":runtime.state==="unlinked"?"Aucun chantier associé à cette version.":runtime.state==="plan-changed"?"Le plan natif a changé : la carte ne peut plus représenter ses tâches.":runtime.state==="unavailable"?"Chantier ou agent indisponible.":"État du chantier : "+runtime.chantierStatus+" · observation à "+new Date(runtime.observedAt).toLocaleTimeString()}</p>
            {runtime?.chantierId&&<button type="button" className="btn btn-small" onClick={()=>openChantiers({kind:"page",id:runtime.chantierId!})}>Ouvrir le chantier associé</button>}
            <button type="button" className="btn btn-small" onClick={()=>setMonitorEpoch(n=>n+1)}>Actualiser</button>
          </section>}
          {!dirty&&runtime?.workflowId===edited.id&&runtime.revision===current.revision&&runtime.state==="linked"&&runtime.chantierId&&<WorkflowResultHistory key={accountId+":"+edited.id+":"+current.revision+":"+runtime.chantierId} accountId={accountId} workflowId={edited.id} revision={current.revision} canEnable={runtime.chantierStatus==="proposed"}/>}
          <ol className="wf-steps" aria-label="Étapes du workflow">
            {edited.nodes.map((node, idx) => <li key={node.id} className="wf-step">
              <span className="wf-step-index" aria-hidden="true">{idx + 1}</span>
              <label>
                <span>{isHttp(node) ? "Appel à un service" : isRead(node) ? "Lecture de connecteur · épinglée (aucune écriture)" : isSub(node) ? "Réutiliser un workflow" : node.kind === "action" ? "Traitement des données" : LABELS[node.kind]}</span>
                <input className="input" aria-label={"Nom de l'étape " + (idx + 1)} value={node.label} maxLength={120} disabled={busy} onChange={e => changeLabel(node.id, e.target.value)}/>
              </label>
              <span className="wf-step-kind">{node.kind}</span>
              {isHttp(node)&&<WorkflowHttpEditor key={edited.id+":"+node.id+":"+current.revision+":"+past.length} config={node.config} keys={keys??[]} disabled={busy} onApply={config=>changeConfig(node.id,{...settingsOf(node.config),...config})}/>}
              {isRead(node)&&<fieldset className="wf-agent-picker wf-connections" disabled={busy}><legend>Lecture de connecteur · épinglée</legend><p>Capacité {String((node.config?.operation as Record<string,unknown>).capability_id).slice(0,12)}… Lecture seule : le contrat est revérifié avant chaque exécution, un contrat modifié l’arrête.</p><button type="button" className="btn btn-small" onClick={()=>changeConfig(node.id,{operation:{kind:"select",path:""}})}>Retirer la lecture</button></fieldset>}
              {isSub(node)&&<fieldset className="wf-agent-picker wf-connections" disabled={busy}><legend>Réutiliser un workflow</legend>
                <label className="wf-ndv-field">Workflow à exécuter
                  <select className="input" value={String((node.config?.operation as Record<string,unknown>).draftId??"")} onChange={e=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"subworkflow",draftId:e.target.value}})}>
                    <option value="">Choisir…</option>
                    {(drafts??[]).filter(d=>d.draft.id!==edited.id).map(d=>{const label=d.draft.nodes[0]?.label||d.draft.id;return <option key={d.draft.id} value={d.draft.id}>{label} · {d.draft.nodes.length} blocs</option>;})}
                  </select>
                </label>
                <p>Le workflow choisi reçoit les données de ce bloc et rend son résultat. Il ne peut contenir que du traitement de données : aucun appel à un service, aucune écriture, aucun autre sous-workflow. Il apparaît aussi dans son propre historique.</p>
                <button type="button" className="btn btn-small" onClick={()=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"select",path:""}})}>Retirer la réutilisation</button>
              </fieldset>}
              {node.kind==="action"&&!isHttp(node)&&!isRead(node)&&!isSub(node)&&<button type="button" className="btn btn-small" disabled={busy} onClick={()=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"subworkflow",draftId:""}})}>Réutiliser un autre workflow ici</button>}
              {(node.kind==="trigger"||(node.kind==="action"&&!isHttp(node)&&!isRead(node)&&!isSub(node)))&&<WorkflowDataEditor key={edited.id+":"+node.id+":"+current.revision} kind={node.kind} config={node.config} disabled={busy} accountId={accountId} upstream={edited.edges.filter(e=>e.target===node.id).flatMap(e=>{const st=lastRun?.steps.find(x=>x.nodeId===e.source);if(!st?.fields?.length)return [];let value:unknown;try{if(st.output)value=JSON.parse(st.output);}catch{/* truncated or prefixed preview: no live sample */}return [{label:st.label,fields:st.fields,value,partial:st.partial}];})} onApply={config=>changeConfig(node.id,{...settingsOf(node.config),...config})}/>}
              {node.kind==="condition"&&<WorkflowConditionEditor fields={edited.edges.filter(e=>e.target===node.id).flatMap(e=>lastRun?.steps.find(x=>x.nodeId===e.source)?.fields??[])} key={edited.id+":"+node.id+":"+current.revision} config={node.config} targets={edited.edges.filter(e=>e.source===node.id).flatMap(e=>edited.nodes.filter(n=>n.id===e.target))} disabled={busy} onApply={config=>changeConfig(node.id,config)}/>}
              {node.kind==="action"&&<WorkflowBlockSettings key={"set:"+edited.id+":"+node.id+":"+current.revision+":"+past.length} config={node.config} isHttp={isHttp(node)} disabled={busy} lastOutput={(()=>{const st=lastRun?.steps.find(x=>x.nodeId===node.id);if(!st?.output||st.partial||st.status!=="ok"||st.pinned)return undefined;try{JSON.parse(st.output);return st.output;}catch{return undefined;}})()} onChange={config=>changeConfig(node.id,config)}/>}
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
    <p className="wf-disclaimer"><Icon name="shield" size={16}/> Accès réservé à ton compte. Les clés des services restent chiffrées sur le serveur. Les routines exigent une activation explicite. Les blocs agent IA passent par un chantier que tu approuves.</p>
  </section>;
}
