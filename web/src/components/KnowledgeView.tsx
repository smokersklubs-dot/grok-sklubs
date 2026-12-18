import { useState } from "react";
import { tn, useT, type Key, type PluralKey } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import { nonEmpty, parseHits, parseSourcePage, parseSources, readMatrix, shownMemories, sourceGroups } from "../lib/appsKnowledge";
import { relTime } from "../lib/format";
import { useServerData } from "../lib/useServerData";
import { openRef, openSource, useWorkRoute } from "../lib/workRoute";
import type { KnowledgeHit, KnowledgeKind, KnowledgeSource } from "../../../server/src/knowledgetypes";
import { capabilityReason, CapabilityStateChip } from "./Capability";
import { BotAvatar } from "./Avatar";
import { Icon } from "./Icon";
import { AddDocument, KIND_ICON, KNOWLEDGE_EVENTS, KnowledgeSourcePage, sourceTitle, useDocAgents } from "./KnowledgeSource";
import { Empty, ErrorNote, IconButton, Loading } from "./ui";
import { X3dIcon, XCard, XHeader, XPage, XPill, type XIconName } from "./XField";
import "./AppsKnowledge.css";

/**
 * Connaissances (docs/experience/MISE-EN-OEUVRE.md, lots A and D): the sources the team can consult, as distinct from what
 * it produced (Créations) — each agent's memory, the document bases (collections), team notes, imported archives, the
 * agents' files and the team folder — with a search across them, who reads what, and each source's own page
 * (`?view=knowledge&source=<id>`, KnowledgeSource.tsx) where a note leads back to the message it was said in. Drawn after
 * the owner's mockup (docs/experience/XFIELD-PAGES.md): the agents' memories on soft Higgsfield waves with the lead agent's
 * last notes beside them, then one card per kind of source with its Higgsfield 3D icon.
 */
export function KnowledgeView() {
  const source = useWorkRoute((w) => w.source);
  return source ? <KnowledgeSourcePage key={source} id={source} /> : <KnowledgeHome />;
}


const GROUP_ICON: Record<KnowledgeKind, XIconName> = { memory: "knowledge", docs: "layers", team: "doc", archives: "archive", files: "apps", teamFolder: "apps" };

function KnowledgeHome() {
  const t = useT();
  const caps = useCapabilities();
  const online = useStore((s) => s.online);
  const res = useServerData("/knowledge", parseSources, KNOWLEDGE_EVENTS);
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const later = caps.options.filter((c) => c.state === "not_delivered" && c.params?.destination === "knowledge");
  const sources = res.data ?? [];
  const groups = sourceGroups(sources);
  // The memories with notes (all of them while every one is empty); the other groups without their empty sources.
  const memories = shownMemories(sources);
  const memory = memories.length ? { kind: "memory" as const, sources: memories } : undefined;
  const others = groups.filter((g) => g.kind !== "memory" && g.sources.length).map((g) => ({ ...g, sources: nonEmpty(g.sources) }));
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const docAgents = useDocAgents();
  const primary = memories.find((s) => s.id === previewId) ?? memories.find((s) => s.botId && useStore.getState().bots[s.botId]?.primary) ?? memories[0] ?? null;
  return (
    <XPage className="knowledge-view" labelledBy="knowledge-title">
      <XHeader titleId="knowledge-title" title={t("dest.knowledge")} badge={t("dest.tab.home")} lead={t("knowledge.lead")} actions={<IconButton icon="refresh" label={t("cap.action.retry")} onClick={res.reload} className="xf-icon-soft" />} />
      <div className="dest-body">
        {!online && <p className="home-offline" role="status"><Icon name="alert" size={14} />{t("apps.offline")}</p>}
        <form role="search" className="knowledge-search xf-search" onSubmit={(e) => { e.preventDefault(); setAsked(query.trim()); }}>
          <label htmlFor="knowledge-q" className="sr-only">{t("knowledge.search")}</label>
          <Icon name="search" size={20} />
          <input id="knowledge-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("knowledge.searchPlaceholder")} />
          <button type="submit" className="btn btn-primary" disabled={query.trim().length < 2}>{t("knowledge.search")}</button>
        </form>
        {asked.length >= 2 && <SearchResults q={asked} onClear={() => { setAsked(""); setQuery(""); }} />}
        {res.error && !res.data ? <div className="home-error"><ErrorNote>{res.error}</ErrorNote><button type="button" className="btn btn-small" onClick={res.reload}>{t("cap.action.retry")}</button></div>
          : !res.data ? <Loading label={t("knowledge.loading")} />
          : !sources.length ? <div className="xf-empty"><X3dIcon name="knowledge" size={96} /><Empty title={t("knowledge.empty")}>{t("knowledge.needsBot")}</Empty></div>
          : (
            <>
              {memory && (
                <div className="xf-grid-main-aside is-wide-aside">
                  <XCard id="k-memory" icon="brain" title={t("knowledge.kind.memory")} sub={t("knowledge.kindLead.memory")} index={0}
                    extra={<XPill tone="neutral">{tn("xf.knowledge.sources", memory.sources.length)}</XPill>}>
                    <ul className="xf-memory-grid">{memory.sources.map((s, i) => <MemoryCard key={s.id} source={s} index={i} shown={s.id === primary?.id} onPreview={() => setPreviewId(s.id)} />)}</ul>
                  </XCard>
                  {primary && <RecentNotes key={primary.id} source={primary} />}
                </div>
              )}
              {others.length > 0 && (
                <div className="xf-k-groups">
                  {others.map((g, i) => (
                    <XCard key={g.kind} id={`k-${g.kind}`} icon={KIND_ICON[g.kind]} title={t(`knowledge.kind.${g.kind}` as Key)} count={g.sources.length} sub={t(`knowledge.kindLead.${g.kind}` as Key)} index={i + 2} className="is-quiet">
                      {g.kind === "files"
                        ? <ul className="xf-rows">{g.sources.map((s) => <FileRow key={s.id} source={s} />)}</ul>
                        : <ul className="xf-k-cards">{g.sources.map((s) => <SourceCard key={s.id} source={s} icon={GROUP_ICON[g.kind]} />)}</ul>}
                    </XCard>
                  ))}
                </div>
              )}
            </>
          )}
        <div className="xf-grid-main-aside is-wide-aside">
          {sources.length > 0 ? <ReadersTable sources={sources} /> : <span />}
          <XCard id="k-manage" icon="settings" title={t("knowledge.manage")} index={8}>
            <div className="knowledge-links xf-k-links">
              {docAgents.length > 0 && <button type="button" className="btn xf-btn-soft" aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Icon name="plus" size={17} />{t("knowledge.addDoc")}</button>}
              <button type="button" className="btn xf-btn-soft" onClick={() => useStore.getState().openAppSettings("memory")}><Icon name="book" size={17} />{t("knowledge.memory.title")}</button>
              <ImportLink />
            </div>
            {adding && <AddDocument onAdded={res.reload} onClose={() => setAdding(false)} />}
            {later.length > 0 && (
              <ul className="option-list xf-k-later">
                {later.map((c) => <li key={c.id} className="option-row"><span className="option-name">{t(`opt.${c.id.slice(4)}` as Key)}</span><span className="option-meta"><CapabilityStateChip state={c.state} /></span></li>)}
              </ul>
            )}
          </XCard>
        </div>
      </div>
    </XPage>
  );
}

function ImportLink() {
  const t = useT();
  const botId = useStore((s) => Object.values(s.bots).find((b) => b.primary && !b.access && b.kind === "agent")?.id ?? Object.values(s.bots).find((b) => !b.access && b.kind === "agent")?.id ?? null);
  if (!botId) return null;
  return <button type="button" className="btn xf-btn-soft" onClick={() => useStore.getState().openBotSettings(botId, "memories")}><Icon name="upload" size={17} />{t("knowledge.import")}</button>;
}

/** An agent's memory: its companion on a soft Higgsfield wave, how many notes, when it changed, who reads it. */
function MemoryCard({ source, index, shown, onPreview }: { source: KnowledgeSource; index: number; shown: boolean; onPreview: () => void }) {
  const t = useT();
  const bot = useStore((s) => (source.botId ? s.bots[source.botId] : undefined));
  const title = sourceTitle(source, t);
  const readers = source.readers.filter((r) => r.reads === "always" || r.reads === "onRequest");
  return (
    <li className={`xf-memory-card is-${index % 2 ? "mint" : "lavender"} is-${source.capability.state}`}>
      <span className="xf-memory-head">{bot && <BotAvatar bot={bot} size={40} interactive />}<h3 className="xf-memory-title">{title}</h3></span>
      {source.capability.state !== "available" && <CapabilityStateChip state={source.capability.state} />}
      {source.count !== null && <p className="app-card-line"><Icon name="file" size={15} /><span>{tn("knowledge.count.memory", source.count)}</span></p>}
      {source.updatedAt && <p className="app-card-line"><Icon name="clock" size={15} /><span>{t("knowledge.updated", { when: relTime(source.updatedAt) })}</span></p>}
      <p className="app-card-line"><Icon name="user" size={15} /><span>{readers.length ? t("knowledge.readBy", { names: readers.map((r) => r.name).join(", ") }) : t("knowledge.readByNone")}</span></p>
      <span className="xf-memory-actions">
        <button type="button" className="btn btn-small xf-btn-soft" onClick={() => openSource(source.id)}>{t("knowledge.open")}<span className="sr-only"> — {title}</span></button>
        <button type="button" className="btn btn-small btn-ghost" aria-pressed={shown} onClick={onPreview}>{t("ownerUI.preview")}<span className="sr-only"> — {title}</span></button>
      </span>
    </li>
  );
}

/** The last notes of the lead agent's memory, each with where it came from; opens the source's page. */
function RecentNotes({ source }: { source: KnowledgeSource }) {
  const t = useT();
  const res = useServerData(`/knowledge/sources/${encodeURIComponent(source.id)}?limit=3`, parseSourcePage, KNOWLEDGE_EVENTS);
  const items = (res.data?.items ?? []).slice().sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 3);
  return (
    <XCard id="k-recent" icon="bolt" title={sourceTitle(source, t)} sub={t("xf.knowledge.recentLead")} index={1}
      extra={<button type="button" className="xf-badge xf-badge-btn" onClick={() => openSource(source.id)}>{t("xf.knowledge.preview")}</button>}>
      {res.error && !res.data ? <ErrorNote>{res.error}</ErrorNote> : !res.data ? <Loading /> : !items.length ? <p className="muted">{t("knowledge.noItem")}</p> : (
        <ul className="xf-rows">
          {items.map((it) => (
            <li key={it.id}>
              <button type="button" className="xf-row xf-note" onClick={() => it.provenance?.ref ? void openRef(it.provenance.ref) : openSource(source.id)}>
                <span className="xf-row-icon" aria-hidden="true"><Icon name="file" size={17} /></span>
                <span className="xf-row-text">
                  <span className="xf-row-title xf-clamp" dir="auto">{it.title || it.text}</span>
                  <span className="xf-row-meta">{it.tag && <span className="xf-note-tag">{t(`knowledge.tag.${it.tag}` as Key)}</span>}{it.at && relTime(it.at)}</span>
                </span>
                <Icon name="chevronRight" size={18} className="xf-row-go" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </XCard>
  );
}

/** A collection, a team's notes, an archive: its Higgsfield 3D icon, count, last change, readers, « Ouvrir ». */
function SourceCard({ source, icon }: { source: KnowledgeSource; icon: XIconName }) {
  const t = useT();
  const title = sourceTitle(source, t);
  const readers = source.readers.filter((r) => r.reads === "always" || r.reads === "onRequest");
  return (
    <li className={`app-card xf-k-card is-${source.capability.state}`}>
      <X3dIcon name={icon} size={72} className="xf-k-card-art" />
      <div className="app-card-head">
        <span className="app-card-icon" aria-hidden="true"><Icon name={KIND_ICON[source.kind]} size={18} /></span>
        <div className="app-card-id">
          <h3 className="app-card-name">{title}</h3>
          {source.capability.state !== "available" && <CapabilityStateChip state={source.capability.state} />}
        </div>
      </div>
      {source.count !== null && <p className="app-card-line"><Icon name="layers" size={13} /><span>{tn(`knowledge.count.${source.kind === "teamFolder" ? "files" : source.kind}` as PluralKey, source.count)}</span></p>}
      {source.updatedAt && <p className="app-card-line"><Icon name="clock" size={13} /><span>{t("knowledge.updated", { when: relTime(source.updatedAt) })}</span></p>}
      {source.kind !== "docs" && <p className="app-card-line"><Icon name="users" size={13} /><span>{readers.length ? t("knowledge.readBy", { names: readers.map((r) => r.name).join(", ") }) : t("knowledge.readByNone")}</span></p>}
      {source.capability.state !== "available" && <p className="app-card-why xf-clamp">{capabilityReason(source.capability, t)}</p>}
      <button type="button" className="btn btn-small xf-btn-soft" onClick={() => openSource(source.id)}>{t("knowledge.open")}<Icon name="chevronRight" size={14} /><span className="sr-only"> — {title}</span></button>
    </li>
  );
}

/** A files source as a row (the agents' libraries and the team folder). */
function FileRow({ source }: { source: KnowledgeSource }) {
  const t = useT();
  const title = sourceTitle(source, t);
  const meta = source.count !== null ? tn("knowledge.count.files", source.count) : source.updatedAt ? t("knowledge.updated", { when: relTime(source.updatedAt) }) : "";
  return (
    <li>
      <button type="button" className="xf-row xf-file-row" onClick={() => openSource(source.id)}>
        <span className="xf-row-icon is-violet" aria-hidden="true"><Icon name="folder" size={18} /></span>
        <span className="xf-row-text"><span className="xf-row-title">{title}</span>{meta && <span className="xf-row-meta">{meta}</span>}</span>
        {source.capability.state !== "available" && <CapabilityStateChip state={source.capability.state} />}
        <Icon name="chevronRight" size={18} className="xf-row-go" />
      </button>
    </li>
  );
}

const READ_COLS: KnowledgeKind[] = ["memory", "docs", "team", "archives", "files"];
const READ_ICON = { always: "check", onRequest: "hand", off: "lock", no: "close" } as const;

/** Who reads what: a real table (rows: agents with their companion; columns: kinds of sources), each cell in a word and an icon. */
function ReadersTable({ sources }: { sources: KnowledgeSource[] }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const rows = readMatrix(sources);
  if (!rows.length) return <span />;
  return (
    <XCard id="k-readers" icon="users" title={t("knowledge.readers")} sub={t("knowledge.readersLead")} index={7}>
      <div className="readers-scroll" role="region" aria-labelledby="xf-k-readers" tabIndex={0}>
        <table className="readers-table xf-readers">
          <thead><tr><th scope="col">{t("knowledge.agent")}</th>{READ_COLS.map((k) => <th key={k} scope="col">{t(`knowledge.kind.${k}` as Key)}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.botId}>
                <th scope="row"><span className="xf-reader">{bots[r.botId] && <BotAvatar bot={bots[r.botId]} size={24} named />}{r.name}</span></th>
                {READ_COLS.map((k) => { const v = r.cells[k] ?? "no"; return <td key={k} className={`reads-${v}`}><Icon name={READ_ICON[v]} size={13} /><span>{t(`knowledge.reads.${v}` as Key)}</span></td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </XCard>
  );
}

function SearchResults({ q, onClear }: { q: string; onClear: () => void }) {
  const t = useT();
  const res = useServerData(`/knowledge/search?q=${encodeURIComponent(q)}`, parseHits);
  return (
    <section className="home-section xf-card" aria-labelledby="k-results" aria-live="polite">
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
