import { useEffect, useMemo, useState } from "react";
import { t as tr } from "../i18n";
import { api, errText } from "../api";
import { relTime } from "../lib/format";
import { mediaUrl, type Story } from "../lib/studioStory";
import { Icon } from "./Icon";
import "./StudioCompanion.css";

const PICKS = ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov";
const MAX_BRIEF = 1500;

/** One video project of the owner, as GET /video-studio/projects lists it (server/src/studioprojects.ts). */
export interface StudioProjectCard {
  token: string;
  title: string;
  botId: string;
  thumb?: string;
  seconds: number;
  aspect: string;
  updatedAt: number;
  exported: boolean;
}

/** What a « Commencer » card starts: an empty film, a format already chosen, or a rush to subtitle. */
export type StudioStart = { aspect?: Story["aspect"]; rush?: boolean };

const RATIO: Record<string, string> = { wide: "16:9", vertical: "9:16", square: "1:1" };
/** Each card shows its format as a picture (web/public/media/studio-start-<id>.webp). */
const STARTS: { id: "blank" | "vertical" | "wide" | "square" | "rush"; start: StudioStart }[] = [
  { id: "blank", start: {} },
  { id: "vertical", start: { aspect: "vertical" } },
  { id: "wide", start: { aspect: "wide" } },
  { id: "square", start: { aspect: "square" } },
  { id: "rush", start: { rush: true } },
];
type Tab = "all" | "drafts" | "exported";
const duration = (s: number) => Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");

/** The Studio's home: start a film from a format, or reopen one of « Mes montages ». */
export function StudioHome({ onStart, onOpen, busy, error: startError, canAsk, onBrief }: {
  onStart: (start: StudioStart) => void; onOpen: (project: StudioProjectCard) => void; busy?: boolean; error?: string;
  /** « C'est pour quoi ? »: the bot makes a first montage from a sentence and/or files. */
  canAsk?: boolean; onBrief?: (brief: string, files: File[]) => void;
}) {
  const [brief, setBrief] = useState(""), [files, setFiles] = useState<File[]>([]);
  const [projects, setProjects] = useState<StudioProjectCard[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<{ projects: StudioProjectCard[] }>("GET", "/video-studio/projects", undefined, controller.signal)
      .then(r => setProjects(r.projects), e => { if (!controller.signal.aborted) { setError(errText(e)); setProjects([]); } });
    return () => controller.abort();
  }, []);
  const shown = useMemo(() => {
    const words = query.trim().toLocaleLowerCase();
    return (projects ?? []).filter(p => (tab === "all" || (tab === "exported") === p.exported) &&
      (!words || p.title.toLocaleLowerCase().includes(words)));
  }, [projects, tab, query]);
  return <div className="studio-home">
    <div className="studio-home-bar">
      <label className="studio-home-search">
        <Icon name="search" size={15} />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={tr("studio.home.search")} aria-label={tr("studio.home.search")} />
      </label>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onStart({})}><Icon name="plus" size={15} />{tr("studio.home.new")}</button>
    </div>

    {canAsk && onBrief && <form className="studio-ask" aria-labelledby="studio-ask-title" onSubmit={e => { e.preventDefault(); if (!busy && (brief.trim() || files.length)) onBrief(brief, files); }}>
      <h2 id="studio-ask-title">{tr("studio.ask.title")}</h2>
      <div className="studio-ask-box">
        <textarea className="input" value={brief} maxLength={MAX_BRIEF} disabled={busy} rows={3}
          onChange={e => setBrief(e.target.value)} placeholder={tr("studio.ask.placeholder")} aria-label={tr("studio.ask.title")} />
        <div className="studio-ask-row">
          <label className="btn">
            <input type="file" multiple className="studio-ask-input" accept={PICKS} disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? []).slice(0, 60)); e.target.value = ""; }} />
            <Icon name="plus" size={15} />{tr("studio.ask.files")}
          </label>
          <span className="studio-ask-files" role="status">{files.length ? tr("studio.ask.picked", { count: files.length }) : ""}</span>
          <button type="submit" className="btn btn-primary" disabled={busy || (!brief.trim() && !files.length)}>
            <Icon name="sparkle" size={15} />{busy ? tr("studio.preparing") : tr("studio.ask.go")}</button>
        </div>
        <p className="studio-ask-hint">{tr("studio.ask.hint")}</p>
      </div>
    </form>}
    {startError && <p className="studio-home-note" role="alert">{startError}</p>}
    <section className="studio-home-section" aria-labelledby="studio-home-start" aria-busy={busy || undefined}>
      <div className="studio-home-head">
        <h2 id="studio-home-start">{tr("studio.home.start")}</h2>
        <span>{tr("studio.home.startLead")}</span>
      </div>
      <div className="studio-home-starts">
        {STARTS.map(s => <button type="button" key={s.id} className="studio-home-start" disabled={busy} onClick={() => onStart(s.start)}>
          <img className="studio-home-art" src={`/media/studio-start-${s.id}.webp`} alt="" width={640} height={480} />
          <span>
            <strong>{tr(`studio.home.${s.id}` as const)}</strong>
            <small>{tr(`studio.home.${s.id}Meta` as const)}</small>
          </span>
        </button>)}
      </div>
    </section>

    <section className="studio-home-section" aria-labelledby="studio-home-mine">
      <div className="studio-home-head">
        <h2 id="studio-home-mine">{tr("studio.home.mine")}</h2>
        <div role="tablist" className="studio-home-tabs" aria-label={tr("studio.home.mine")}>
          {(["all", "drafts", "exported"] as const).map(id => <button type="button" role="tab" key={id} aria-selected={tab === id}
            onClick={() => setTab(id)}>{tr(`studio.home.tab.${id}`)}</button>)}
        </div>
      </div>
      {projects === null ? <p className="studio-home-note" role="status">{tr("studio.home.loading")}</p>
        : error ? <p className="studio-home-note" role="alert">{tr("studio.home.error")}</p>
        : !projects.length ? <div className="studio-home-empty">
          <img src="/media/studio-empty-montages.webp" alt="" width={1200} height={800} />
          <p>{tr("studio.home.empty")}</p>
        </div>
        : !shown.length ? <p className="studio-home-note">{tr("studio.home.noMatch")}</p>
        : <ul className="studio-home-grid">
          {shown.map(p => <li key={p.token}>
            <button type="button" className="studio-home-card" onClick={() => onOpen(p)}>
              <span className="studio-home-thumb">
                {p.thumb ? <img src={mediaUrl(p.botId, p.thumb)} alt="" loading="lazy" /> : <span className="studio-home-none">{tr("studio.home.noPicture")}</span>}
                <span className="studio-home-ratio">{RATIO[p.aspect] ?? p.aspect}</span>
                <span className="studio-home-length">{duration(p.seconds)}</span>
              </span>
              <span className="studio-home-name">
                {p.exported && <span className="studio-home-dot" title={tr("studio.home.tab.exported")} />}
                <span>{p.title}</span>
              </span>
              <small>{tr(p.exported ? "studio.home.exportedMeta" : "studio.home.edited", { when: relTime(p.updatedAt) })}</small>
            </button>
          </li>)}
        </ul>}
    </section>
  </div>;
}
