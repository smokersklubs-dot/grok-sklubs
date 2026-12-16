import { useState, type ReactNode } from "react";
import { t as tr } from "../i18n";
import { mediaUrl, type Story } from "../lib/studioStory";
import { studioLooks, studioTransitions } from "../../../server/src/studiopresets";
import { TRANSITION_TYPE } from "./StudioTimeline";
import { Icon } from "./Icon";

/** The eight tools of the rail, in the order of the maquette « Studio vidéo Sklubot — refonte premium ». */
export const railTools = ["media", "audio", "text", "elements", "effects", "transitions", "color", "captions"] as const;
export type RailTool = (typeof railTools)[number];

/** Line icons of the rail (24 × 24, stroked), as drawn in the maquette. */
const RAIL_ICON: Record<RailTool, string> = {
  media: "M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6",
  audio: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  text: "M4 6V4h16v2M12 4v16M9 20h6",
  elements: "M4 4h7v7H4zM13 13h7v7h-7zM17.5 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM4 20l3.5-6 3.5 6z",
  effects: "M4 20 20 4M14 4h6v6M5 9V5h4",
  transitions: "M3 6h8v12H3zM13 6h8v12h-8zM9 12h6",
  color: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 12h9",
  captions: "M3 5h18v14H3zM7 13h4M13 13h4M7 16h10",
};

/** The rail on the left edge: one button per tool; the chosen one shows its panel (the library) beside it. */
export function StudioRail({ tool, onTool }: { tool: RailTool | null; onTool: (tool: RailTool) => void }) {
  return <nav className="studio-rail" aria-label={tr("studio.rail.label")}>
    {railTools.map(id => <button key={id} type="button" className="studio-rail-btn" aria-pressed={tool === id} data-tool={id} onClick={() => onTool(id)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={RAIL_ICON[id]} /></svg>
      <span>{tr(`studio.rail.${id}`)}</span>
    </button>)}
  </nav>;
}

/** The library panel of a tool: its title, optional sub-tabs, then its content. */
export function StudioLibrary({ tool, tabs, tab, onTab, children }: {
  tool: RailTool; tabs?: { id: string; label: string }[]; tab?: string; onTab?: (id: string) => void; children: ReactNode;
}) {
  return <aside className="studio-library" aria-label={tr(`studio.rail.${tool}`)} data-tool={tool}>
    <header className="studio-library-head"><h2>{tr(`studio.rail.${tool}`)}</h2></header>
    {tabs && <div className="studio-library-tabs" role="tablist" aria-label={tr(`studio.rail.${tool}`)}>
      {tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => onTab?.(t.id)}>{t.label}</button>)}
    </div>}
    <div className="studio-library-body">{children}</div>
  </aside>;
}

const pictureOf = (story: Story, from = 0) => story.scenes.slice(from).find(s => /\.(png|jpe?g|webp|gif)$/i.test(s.media))?.media
  ?? story.scenes.find(s => /\.(png|jpe?g|webp|gif)$/i.test(s.media))?.media;

/**
 * « Transitions »: a card per transition between two pictures of the film. A click sets it on the cut nearest the
 * playhead; with a mouse it can also be dragged onto any cut of the timeline.
 */
export function StudioTransitionsLibrary({ bot, story, time, editable, onApply }: {
  bot: string; story: Story; time: number; editable: boolean; onApply: (index: number, transition: string) => void;
}) {
  const [query, setQuery] = useState("");
  const starts = story.scenes.map((_, i) => story.scenes.slice(0, i).reduce((n, s) => n + s.seconds, 0));
  let index = -1, gap = Infinity;
  starts.forEach((s, i) => { if (i > 0 && Math.abs(s - time) < gap) { index = i; gap = Math.abs(s - time); } });
  const current = index > 0 ? story.scenes[index].transition : undefined;
  const a = pictureOf(story, Math.max(0, index - 1)), b = pictureOf(story, Math.max(0, index));
  const words = query.trim().toLocaleLowerCase();
  const shown = studioTransitions.filter(id => !words || tr(`studio.preset.transition.${id}`).toLocaleLowerCase().includes(words));
  return <div className="studio-lib-section">
    <label className="studio-library-search"><Icon name="search" size={14} />
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={tr("studio.lib.searchTransition")} aria-label={tr("studio.lib.searchTransition")} /></label>
    {index < 1 && <p className="studio-lib-hint">{tr("studio.lib.transitionsNone")}</p>}
    <div className="studio-lib-grid">
      {shown.map(id => <button key={id} type="button" className="studio-lib-card" aria-pressed={current === id} disabled={!editable || index < 1}
        draggable={editable} onDragStart={e => { e.dataTransfer.setData(TRANSITION_TYPE, id); e.dataTransfer.setData("text/plain", tr(`studio.preset.transition.${id}`)); e.dataTransfer.effectAllowed = "copy"; }}
        onClick={() => onApply(index, id)}>
        <span className="studio-lib-thumb is-pair" aria-hidden="true">
          {a ? <img src={mediaUrl(bot, a)} alt="" /> : <i />}{b ? <img src={mediaUrl(bot, b)} alt="" /> : <i />}
          <span className="studio-chip-art" data-preset={id}><i /></span>
        </span>
        <span className="studio-lib-name">{tr(`studio.preset.transition.${id}`)}</span>
      </button>)}
    </div>
  </div>;
}

const LOOK_FILTER: Record<(typeof studioLooks)[number], string> = {
  neutral: "none", warm: "sepia(.3) saturate(1.2)", cine: "contrast(1.3) saturate(.85)", "soft-bw": "grayscale(1) contrast(.9)",
};
/** « Couleur »: the ready-made looks of the film, each shown on a picture of the film; the fine settings are on the right. */
export function StudioLooksLibrary({ bot, story, editable, onChange }: { bot: string; story: Story; editable: boolean; onChange: (story: Story) => void }) {
  const picture = pictureOf(story);
  const current = story.look ?? "neutral";
  return <div className="studio-lib-section">
    
    <div className="studio-lib-grid">
      {studioLooks.map(id => <button key={id} type="button" className="studio-lib-card" aria-pressed={current === id} disabled={!editable}
        onClick={() => { const { look: _old, ...rest } = story; onChange(id === "neutral" ? rest : { ...rest, look: id }); }}>
        <span className="studio-lib-thumb" aria-hidden="true">{picture ? <img src={mediaUrl(bot, picture)} alt="" style={{ filter: LOOK_FILTER[id] }} /> : <i />}</span>
        <span className="studio-lib-name">{tr(`studio.preset.look.${id}`)}</span>
      </button>)}
    </div>
  </div>;
}
