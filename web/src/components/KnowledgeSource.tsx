import { useEffect, useState } from "react";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { fileHref, parseSourcePage } from "../lib/appsKnowledge";
import { relTime } from "../lib/format";
import { useServerData } from "../lib/useServerData";
import { openAgent, openRef, openSource } from "../lib/workRoute";
import type { KnowledgeItem, KnowledgeKind, KnowledgeSource } from "../../../server/src/knowledgetypes";
import { capabilityReason, CapabilityStateChip } from "./Capability";
import { Icon, type IconName } from "./Icon";
import { Empty, ErrorNote, IconButton, Loading } from "./ui";
import { DocForm } from "./MemoryPlaces";

/** The account's events after which the Connaissances pages read again. */
export const KNOWLEDGE_EVENTS = ["memories", "roster", "workspaces", "computer"] as const;
export const KIND_ICON: Record<KnowledgeKind, IconName> = { memory: "brain", archives: "history", files: "folder", docs: "book", team: "users", teamFolder: "folder" };

/** The kind of a source in words, with its owner (an agent, a project, a workspace). */
export function sourceTitle(s: Pick<KnowledgeSource, "kind" | "name">, t: (k: Key, p?: Record<string, string | number>) => string): string {
  if (s.kind === "teamFolder") return t("knowledge.teamFolder");
  return t(`knowledge.title.${s.kind}` as Key, { name: s.name });
}

/**
 * Lot D — one source's page (`?view=knowledge&source=<id>`): what it holds, page by page, with a search inside it, who
 * reads it, and where each note came from — « Voir le message d'origine » opens the exact message through the resolver;
 * an origin that was not kept says so. Files open folder by folder and download; the existing screens stay the place to
 * edit (an agent's memory settings, the import of archives).
 */
export function KnowledgeSourcePage({ id }: { id: string }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [path, setPath] = useState("");
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  useEffect(() => { setQ(""); setAsked(""); setPath(""); setOffset(0); setAdding(false); document.getElementById("source-title")?.focus({ preventScroll: true }); }, [id]);
  const qs = new URLSearchParams({ ...(asked ? { q: asked } : {}), ...(path ? { path } : {}), ...(offset ? { offset: String(offset) } : {}) }).toString();
  const res = useServerData(`/knowledge/sources/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`, parseSourcePage, KNOWLEDGE_EVENTS);
  const page = res.data;
  const source = page?.source ?? null;
  const title = source ? sourceTitle(source, t) : t("dest.knowledge");
  return (
    <section className="main dest-page knowledge-source" aria-labelledby="source-title">
      <header className="work-page-head">
        <IconButton icon="arrowLeft" label={t("knowledge.back")} className="work-back" onClick={() => openSource(null)} />
        {source && <span className="app-card-icon" aria-hidden="true"><Icon name={KIND_ICON[source.kind]} size={22} /></span>}
        <div className="work-page-title">
          <h1 id="source-title" tabIndex={-1}>{title}</h1>
          {source && <p className="muted">{t(`knowledge.kindLead.${source.kind === "teamFolder" ? "files" : source.kind}` as Key)}</p>}
        </div>
        {source && <SourceActions source={source} onAddDoc={() => setAdding((v) => !v)} />}
      </header>
      <div className="dest-body">
        {res.notFound ? <Empty icon="brain" title={t("knowledge.goneTitle")}>{t("knowledge.goneText")}</Empty>
          : res.error && !page ? <div className="home-error"><ErrorNote>{res.error}</ErrorNote><button type="button" className="btn btn-small" onClick={res.reload}>{t("cap.action.retry")}</button></div>
          : !page || !source ? <Loading label={t("knowledge.loading")} />
          : (
            <>
              {source.capability.state !== "available" && (
                <p className="cap-row-reason"><CapabilityStateChip state={source.capability.state} /> {capabilityReason(source.capability, t)}</p>
              )}
              {adding && source.kind === "docs" && source.botId && <AddDocument botId={source.botId} onAdded={res.reload} onClose={() => setAdding(false)} />}
              <section className="home-section" aria-labelledby="source-readers">
                <header className="home-section-head"><h2 id="source-readers">{t("knowledge.whoReads")}</h2></header>
                {source.readers.length ? (
                  <ul className="reader-chips">
                    {source.readers.map((r) => (
                      <li key={r.botId}><button type="button" className={`chip reader-chip reads-${r.reads}`} onClick={() => openAgent(r.botId)}>{r.name} · {t(`knowledge.reads.${r.reads}` as Key)}</button></li>
                    ))}
                  </ul>
                ) : <p className="muted">{t("knowledge.readByNone")}</p>}
              </section>
              <section className="home-section" aria-labelledby="source-items">
                <header className="home-section-head"><h2 id="source-items">{t(`knowledge.items.${source.kind}` as Key)}</h2><span className="home-count">{page.total}</span></header>
                <form role="search" className="knowledge-search is-inline" onSubmit={(e) => { e.preventDefault(); setOffset(0); setAsked(q.trim()); }}>
                  <label htmlFor="source-q" className="sr-only">{t("knowledge.searchIn")}</label>
                  <Icon name="search" size={15} />
                  <input id="source-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("knowledge.searchIn")} />
                  <button type="submit" className="btn btn-small">{t("knowledge.search")}</button>
                </form>
                {(source.kind === "files" || source.kind === "teamFolder") && path && (
                  <nav className="file-crumbs" aria-label={t("knowledge.folder")}>
                    <button type="button" className="link-btn" onClick={() => { setPath(""); setOffset(0); }}>{t("knowledge.root")}</button>
                    {path.split("/").map((part, i, all) => <span key={i}> / <button type="button" className="link-btn" onClick={() => { setPath(all.slice(0, i + 1).join("/")); setOffset(0); }} dir="auto">{part}</button></span>)}
                  </nav>
                )}
                {!page.items.length ? <p className="muted">{t(asked ? "knowledge.noResult" : "knowledge.noItem")}</p> : (
                  <ul className="k-items">{page.items.map((i) => <ItemRow key={i.id} item={i} source={source} onFolder={(p) => { setPath(p); setOffset(0); }} />)}</ul>
                )}
                {page.total > offset + page.items.length && <button type="button" className="btn btn-small" onClick={() => setOffset(offset + page.limit)}>{t("knowledge.more")}</button>}
                {offset > 0 && <button type="button" className="btn btn-small btn-ghost" onClick={() => setOffset(Math.max(0, offset - page.limit))}>{t("knowledge.previous")}</button>}
              </section>
            </>
          )}
      </div>
    </section>
  );
}

function SourceActions({ source, onAddDoc }: { source: KnowledgeSource; onAddDoc: () => void }) {
  const t = useT();
  const s = useStore.getState();
  if (source.kind === "docs" && source.botId && s.bots[source.botId] && !s.bots[source.botId].access)
    return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={onAddDoc}><Icon name="plus" size={15} />{t("knowledge.addDoc")}</button></div>;
  if ((source.kind === "memory" || source.kind === "archives") && source.botId && s.bots[source.botId] && !s.bots[source.botId].access)
    return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={() => s.openBotSettings(source.botId!, "memories")}>{t("knowledge.edit")}</button></div>;
  if (source.kind === "files" && source.botId) return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={() => { s.selectBot(source.botId!); s.toggleDetails(true); }}>{t("knowledge.openLibrary")}</button></div>;
  if (source.kind === "teamFolder" && source.capability.action) return <div className="dest-head-actions"><button type="button" className="btn btn-small" onClick={() => s.openAppSettings("computer")}>{t("cap.action.setup")}</button></div>;
  return null;
}

function ItemRow({ item, source, onFolder }: { item: KnowledgeItem; source: KnowledgeSource; onFolder: (path: string) => void }) {
  const t = useT();
  if (source.kind === "files" || source.kind === "teamFolder") {
    const href = item.path && item.tag !== "dir" ? fileHref(source, item.path) : null;
    return (
      <li className="k-item is-file">
        <Icon name={item.tag === "dir" ? "folder" : "file"} size={16} />
        {item.tag === "dir" ? <button type="button" className="link-btn" onClick={() => onFolder(item.path ?? item.title)} dir="auto">{item.title}</button>
          : href ? <a href={href} className="link-btn" download dir="auto">{item.title}</a> : <span dir="auto">{item.title}</span>}
        <span className="muted k-item-meta">{item.bytes != null && item.tag !== "dir" ? `${t("knowledge.kb", { n: Math.max(1, Math.round(item.bytes / 1024)) })} · ` : ""}{item.at ? relTime(item.at) : ""}</span>
      </li>
    );
  }
  return (
    <li className="k-item">
      {item.title && <strong dir="auto">{item.title}</strong>}
      {item.text && <p dir="auto" className="k-item-text">{source.kind === "archives" && !item.title.includes(item.text) && /^\d+$/.test(item.text) ? tn("knowledge.messages", Number(item.text)) : item.text}</p>}
      <span className="k-item-meta muted">
        {item.tag && <span className="chip">{t(`knowledge.tag.${item.tag}` as Key)}</span>}
        {item.at ? <time dateTime={new Date(item.at).toISOString()}>{relTime(item.at)}</time> : null}
      </span>
      {item.provenance && (
        <p className="k-origin">
          {item.provenance.ref
            ? <button type="button" className="btn btn-small btn-ghost" onClick={() => void openRef(item.provenance!.ref!)}><Icon name="chat" size={14} />{t("knowledge.origin.open")}</button>
            : <span className="muted"><Icon name="info" size={13} />{t(`knowledge.origin.${item.provenance.kind}` as Key)}</span>}
          {item.provenance.quote && <q dir="auto" className="k-quote">{item.provenance.quote}</q>}
        </p>
      )}
    </li>
  );
}

/** The agents of the account a document can be given to (its own agents, not the ones shared with it). */
export function useDocAgents(): { id: string; name: string }[] {
  const bots = useStore((s) => s.bots);
  return Object.values(bots).filter((b) => b.kind === "agent" && !b.access).sort((a, b) => Number(!!b.primary) - Number(!!a.primary) || a.name.localeCompare(b.name)).map((b) => ({ id: b.id, name: b.name }));
}

/**
 * « Ajouter un document » from Connaissances: the same form and the same call as an agent's memory settings (MemoryPlaces,
 * POST /docbase), with the agent to give it to when the account has several and none is set by the page.
 */
export function AddDocument({ botId, onAdded, onClose }: { botId?: string; onAdded: () => void; onClose: () => void }) {
  const t = useT();
  const agents = useDocAgents();
  const [chosen, setChosen] = useState(botId ?? agents[0]?.id ?? "");
  const [done, setDone] = useState(false);
  const target = botId ?? (agents.some((a) => a.id === chosen) ? chosen : agents[0]?.id ?? "");
  return (
    <section className="home-section" aria-labelledby="k-add-doc">
      <header className="home-section-head">
        <h2 id="k-add-doc">{t("knowledge.addDoc")}</h2>
        <IconButton icon="close" label={t("knowledge.addDocClose")} onClick={onClose} />
      </header>
      <p className="dest-lead">{t("knowledge.addDocLead")}</p>
      {!target ? <p className="muted">{t("knowledge.needsBot")}</p> : (
        <>
          {!botId && agents.length > 1 && (
            <label className="field">
              <span className="field-label">{t("knowledge.addDocAgent")}</span>
              <select className="input" value={target} onChange={(e) => { setChosen(e.target.value); setDone(false); }}>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          <DocForm key={target} botId={target} onAdded={() => { setDone(true); onAdded(); }} />
          {done && <p className="muted" role="status"><Icon name="check" size={14} /> {t("knowledge.addDocDone", { name: agents.find((a) => a.id === target)?.name ?? "" })}</p>}
        </>
      )}
    </section>
  );
}
