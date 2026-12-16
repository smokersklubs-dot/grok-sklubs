import { useState } from "react";
import { tn, useT, type Key, type PluralKey } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import { parseHits, parseSources, parseSourcePage, nonEmpty, readMatrix, shownMemories, sourceGroups } from "../lib/appsKnowledge";
import { relTime } from "../lib/format";
import { useServerData } from "../lib/useServerData";
import { openRef, openSource, useWorkRoute } from "../lib/workRoute";
import type { KnowledgeHit, KnowledgeKind, KnowledgeSource } from "../../../server/src/knowledgetypes";
import { capabilityReason, CapabilityStateChip } from "./Capability";
import { OwnerPanel } from "./OwnerOverview";
import { BotAvatar } from "./Avatar";
import { DestinationHeader } from "./DestinationNav";
import { Icon } from "./Icon";
import { AddDocument, KIND_ICON, KNOWLEDGE_EVENTS, KnowledgeSourcePage, sourceTitle, useDocAgents } from "./KnowledgeSource";
import { Empty, ErrorNote, IconButton, Loading } from "./ui";
import "./AppsKnowledge.css";

/**
 * Connaissances (docs/experience/MISE-EN-OEUVRE.md, lots A and D): the sources the team can consult, as distinct from what
 * it produced (Créations) — each agent's memory, the document bases (collections), team notes, imported archives, the
 * agents' files and the team folder — with a search across them, who reads what, and each source's own page
 * (`?view=knowledge&source=<id>`, KnowledgeSource.tsx) where a note leads back to the message it was said in.
 */
export function KnowledgeView() {
  const source = useWorkRoute((w) => w.source);
  return source ? <KnowledgeSourcePage key={source} id={source} /> : <KnowledgeHome />;
}


function KnowledgeHome() {
  const t = useT();
  const caps = useCapabilities();
  const online = useStore((s) => s.online);
  const res = useServerData("/knowledge", parseSources, KNOWLEDGE_EVENTS);
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const later = caps.options.filter((c) => c.state === "not_delivered" && c.params?.destination === "knowledge");
  const sources = res.data ?? [];
  const [previewId,setPreviewId]=useState<string|null>(null);
  const [adding, setAdding] = useState(false);
  const docAgents = useDocAgents();
  const memories=shownMemories(sources);
  const selected=memories.find(s=>s.id===previewId)??memories[0];
  return (
    <section className="main dest-page knowledge-view" aria-labelledby="knowledge-title">
      <DestinationHeader titleId="knowledge-title" title={t("dest.knowledge")} badge={t("ownerUI.summary")} lead={t("knowledge.lead")} actions={<IconButton icon="refresh" label={t("cap.action.retry")} onClick={res.reload} />} />
      <div className="dest-body owner-knowledge-grid">
        {!online && <p className="home-offline" role="status"><Icon name="alert" size={14} />{t("apps.offline")}</p>}
        <form role="search" className="knowledge-search" onSubmit={(e) => { e.preventDefault(); setAsked(query.trim()); }}>
          <label htmlFor="knowledge-q" className="sr-only">{t("knowledge.search")}</label>
          <Icon name="search" size={16} />
          <input id="knowledge-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("knowledge.searchPlaceholder")} />
          <button type="submit" className="btn btn-small btn-primary" disabled={query.trim().length < 2}>{t("knowledge.search")}</button>
        </form>
        {asked.length >= 2 && <SearchResults q={asked} onClear={() => { setAsked(""); setQuery(""); }} />}
        {res.error && !res.data ? <div className="home-error"><ErrorNote>{res.error}</ErrorNote><button type="button" className="btn btn-small" onClick={res.reload}>{t("cap.action.retry")}</button></div>
          : !res.data ? <Loading label={t("knowledge.loading")} />
          : !sources.length ? <Empty icon="brain" title={t("knowledge.empty")}>{t("knowledge.needsBot")}</Empty>
          : (
            <>
              <div className="owner-knowledge-top">{sourceGroups(sources).filter(g=>g.kind==="memory").map(g=><SourceGroup key={g.kind} group={{...g,sources:memories}} onPreview={setPreviewId}/>)}{selected&&<MemoryPreview key={selected.id} source={selected}/>}</div>
              <div className="owner-knowledge-sources">{sourceGroups(sources).filter(g=>g.kind!=="memory").map(g=><SourceGroup key={g.kind} group={{...g,sources:nonEmpty(g.sources)}}/>)}</div>
              <ReadersTable sources={sources} />
            </>
          )}
        <section className="home-section" aria-labelledby="k-manage">
          <header className="home-section-head"><h2 id="k-manage">{t("knowledge.manage")}</h2></header>
          <div className="knowledge-links">
            {docAgents.length > 0 && <button type="button" className="btn btn-small" aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Icon name="plus" size={15} />{t("knowledge.addDoc")}</button>}
            <button type="button" className="btn btn-small" onClick={() => useStore.getState().openAppSettings("memory")}><Icon name="brain" size={15} />{t("knowledge.memory.title")}</button>
            <ImportLink />
          </div>
          {adding && <AddDocument onAdded={res.reload} onClose={() => setAdding(false)} />}
          {later.length > 0 && (
            <ul className="option-list">
              {later.map((c) => <li key={c.id} className="option-row"><span className="option-name">{t(`opt.${c.id.slice(4)}` as Key)}</span><span className="option-meta"><CapabilityStateChip state={c.state} /></span></li>)}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}

function ImportLink() {
  const t = useT();
  const botId = useStore((s) => Object.values(s.bots).find((b) => b.primary && !b.access && b.kind === "agent")?.id ?? Object.values(s.bots).find((b) => !b.access && b.kind === "agent")?.id ?? null);
  if (!botId) return null;
  return <button type="button" className="btn btn-small" onClick={() => useStore.getState().openBotSettings(botId, "memories")}><Icon name="upload" size={15} />{t("knowledge.import")}</button>;
}

function SourceCard({ source,onPreview }: { source: KnowledgeSource;onPreview?:()=>void }) {
  const t = useT();
  const title = sourceTitle(source, t);
  const bot=useStore(s=>source.botId?s.bots[source.botId]:undefined);
  const readers = source.readers.filter((r) => r.reads === "always" || r.reads === "onRequest");
  return (
    <li className={`app-card is-${source.capability.state} owner-source-card ${source.kind==="memory"?"is-memory":""}`}>
      <div className="app-card-head">
        <span className="app-card-icon" aria-hidden="true">{bot&&source.kind==="memory"?<BotAvatar bot={bot} size={39}/>:<Icon name={KIND_ICON[source.kind]} size={20}/>}</span>
        <div className="app-card-id">
          <h3 className="app-card-name">{onPreview?<button type="button" className="owner-memory-select" onClick={onPreview} aria-label={t("ownerUI.preview")+" — "+title}>{title}</button>:title}</h3>
          {source.capability.state !== "available" && <CapabilityStateChip state={source.capability.state} />}
        </div>
      </div>
      {source.count !== null && <p className="app-card-line"><Icon name="layers" size={13} /><span>{tn(`knowledge.count.${source.kind === "teamFolder" ? "files" : source.kind}` as PluralKey, source.count)}</span></p>}
      {source.updatedAt && <p className="app-card-line"><Icon name="clock" size={13} /><span>{t("knowledge.updated", { when: relTime(source.updatedAt) })}</span></p>}
      <p className="app-card-line"><Icon name="users" size={13} /><span>{readers.length ? t("knowledge.readBy", { names: readers.map((r) => r.name).join(", ") }) : t("knowledge.readByNone")}</span></p>
      {source.capability.state !== "available" && <p className="app-card-why">{capabilityReason(source.capability, t)}</p>}
      <div className="owner-app-actions"><button type="button" className="btn btn-small" onClick={()=>openSource(source.id)}>{t("knowledge.open")}<span className="sr-only"> — {title}</span></button></div>
    </li>
  );
}

const READ_COLS: KnowledgeKind[] = ["memory", "docs", "team", "archives", "files"];
const READ_ICON = { always: "check", onRequest: "hand", off: "lock", no: "close" } as const;

/** Who reads what: a real table (rows: agents; columns: kinds of sources), each cell in a word and an icon. */
function ReadersTable({ sources }: { sources: KnowledgeSource[] }) {
  const t = useT();
  const rows = readMatrix(sources);
  if (!rows.length) return null;
  return (
    <section className="home-section" aria-labelledby="k-readers">
      <header className="home-section-head"><h2 id="k-readers">{t("knowledge.readers")}</h2></header>
      <p className="dest-lead">{t("knowledge.readersLead")}</p>
      <div className="readers-scroll" role="region" aria-labelledby="k-readers" tabIndex={0}>
        <table className="readers-table">
          <thead><tr><th scope="col">{t("knowledge.agent")}</th>{READ_COLS.map((k) => <th key={k} scope="col">{t(`knowledge.kind.${k}` as Key)}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.botId}>
                <th scope="row">{r.name}</th>
                {READ_COLS.map((k) => { const v = r.cells[k] ?? "no"; return <td key={k} className={`reads-${v}`}><Icon name={READ_ICON[v]} size={13} /><span>{t(`knowledge.reads.${v}` as Key)}</span></td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SearchResults({ q, onClear }: { q: string; onClear: () => void }) {
  const t = useT();
  const res = useServerData(`/knowledge/search?q=${encodeURIComponent(q)}`, parseHits);
  return (
    <section className="home-section" aria-labelledby="k-results" aria-live="polite">
      <header className="home-section-head"><h2 id="k-results">{t("knowledge.results", { q })}</h2><button type="button" className="btn btn-small btn-ghost" onClick={onClear}>{t("knowledge.clear")}</button></header>
      {res.error ? <ErrorNote>{res.error}</ErrorNote> : !res.data ? <Loading /> : !res.data.length ? <p className="muted">{t("knowledge.noResult")}</p> : (
        <ul className="hit-list">{res.data.map((h, i) => <HitRow key={i} hit={h} />)}</ul>
      )}
    </section>
  );
}

function HitRow({ hit }: { hit: KnowledgeHit }) {
  const t = useT();
  return (
    <li className="hit-row">
      <span className="hit-source"><Icon name={KIND_ICON[hit.kind]} size={14} />{t(`knowledge.title.${hit.kind === "teamFolder" ? "files" : hit.kind}` as Key, { name: hit.sourceName })}</span>
      {hit.title && <strong className="hit-title" dir="auto">{hit.title}</strong>}
      {hit.excerpt && <p className="hit-excerpt" dir="auto">{hit.excerpt}</p>}
      <span className="hit-actions">
        {hit.provenance?.ref && <button type="button" className="btn btn-small btn-ghost" onClick={() => void openRef(hit.provenance!.ref!)}><Icon name="chat" size={14} />{t("knowledge.origin.open")}</button>}
        <button type="button" className="btn btn-small btn-ghost" onClick={() => openSource(hit.sourceId)}>{t("knowledge.openSource")}</button>
      </span>
    </li>
  );
}

function SourceGroup({group:g,onPreview}:{group:ReturnType<typeof sourceGroups>[number];onPreview?:(id:string)=>void}){
 const t=useT();return <section className={"home-section owner-source-"+g.kind} aria-labelledby={"k-"+g.kind}><header className="home-section-head"><h2 id={"k-"+g.kind}><Icon name={KIND_ICON[g.kind]} size={18}/>{t(("knowledge.kind."+g.kind) as Key)}</h2><span className="home-count">{g.sources.length}</span></header><p className="dest-lead">{t(("knowledge.kindLead."+g.kind) as Key)}</p><ul className={g.kind==="files"?"owner-memory-notes":"app-grid"}>{g.sources.map(s=>g.kind==="files"?<SourceFileRow key={s.id} source={s}/>:<SourceCard key={s.id} source={s} onPreview={onPreview?()=>onPreview(s.id):undefined}/>)}</ul></section>;
}
function MemoryPreview({source}:{source:KnowledgeSource}){
 const t=useT();const res=useServerData("/knowledge/sources/"+encodeURIComponent(source.id)+"?limit=3",parseSourcePage,KNOWLEDGE_EVENTS);
 return <OwnerPanel className="owner-memory-preview" icon="bolt" title={sourceTitle(source,t)} action={<span className="owner-badge">{t("ownerUI.preview")}</span>}><p className="dest-lead">{t("ownerUI.memoryLead")}</p>{res.error?<ErrorNote>{res.error}</ErrorNote>:!res.data?<Loading/>:res.data.items.length?<ul className="owner-memory-notes">{res.data.items.slice(0,3).map(item=><li key={item.id}><button type="button" className="owner-note-row" onClick={()=>{if(item.provenance?.ref)void openRef(item.provenance.ref);else openSource(source.id);}}><Icon name="file" size={16}/><span><strong>{item.title||item.text}</strong><small>{[item.tag?t(("knowledge.tag."+item.tag) as Key):"",item.at?relTime(item.at):""].filter(Boolean).join(" · ")}</small></span><Icon name="chevronRight" size={15}/></button></li>)}</ul>:<p className="muted small">{t("ownerUI.noNotes")}</p>}</OwnerPanel>;
}

function SourceFileRow({source}:{source:KnowledgeSource}){const t=useT();return <li><button type="button" className="owner-note-row owner-file-row" onClick={()=>openSource(source.id)}><Icon name="folder" size={18}/><span><strong>{sourceTitle(source,t)}</strong><small>{source.count!==null?tn("knowledge.count.files",source.count):source.updatedAt?t("knowledge.updated",{when:relTime(source.updatedAt)}):""}</small>{source.capability.state!=="available"&&<CapabilityStateChip state={source.capability.state}/>}</span><Icon name="chevronRight" size={14}/></button></li>;}
