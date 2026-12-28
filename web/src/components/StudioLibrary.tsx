import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import type { FileEntry } from "../types";
import { t as tr } from "../i18n";
import { duration, mediaUrl, validStory, type Story } from "../lib/studioStory";
import type { StudioLayer } from "../../../server/src/studiolayers";
import { studioLooks, studioTransitions } from "../../../server/src/studiopresets";
import { studioCaptionStyles } from "../../../server/src/studioproductionsettings";
import { TRANSITION_TYPE } from "./StudioTimeline";
import { Icon } from "./Icon";
import { studioWordLooks, type StudioWordLook } from "../../../server/src/studiowords";
import { drawWordCaptions } from "../lib/studioWordCaptions";
import { applyAnimatedCaptionLook, applyClassicCaptionLook, DEFAULT_WORD_STYLE } from "../lib/studioCaptionLook";

/** The eight tools of the rail, in the order of the maquette « Studio vidéo Ollobu — refonte premium ». */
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

type LayerDraft = Omit<StudioLayer, "id" | "start" | "length">;
const INK = "#f5f1ec";
/** Adds layers at the playhead (3 s, or what is left of the film), with fresh ids; nothing changes if the film would be invalid. */
function addLayers(story: Story, time: number, drafts: LayerDraft[], onChange: (story: Story) => void) {
  const total = duration(story), length = Math.round(Math.min(3, total) * 100) / 100;
  if (length < 0.5) return;
  const start = Math.round(Math.max(0, Math.min(time, total - length)) * 100) / 100;
  const layers = story.layers ?? [], used = new Set(layers.map(l => l.id));
  let n = 1;
  const fresh = () => { while (used.has("e" + n)) n++; used.add("e" + n); return "e" + n; };
  // Round shapes stay round whatever the format: their height follows the frame's proportions.
  const ratio = story.aspect === "wide" ? 16 / 9 : story.aspect === "square" ? 1 : story.aspect === "portrait" ? 4 / 5 : 9 / 16;
  const round = (d: LayerDraft) => d.kind === "shape" && ["ellipse", "ring", "star", "polygon"].includes(d.shape ?? "") && d.w !== undefined
    ? { ...d, h: Math.round(d.w * ratio * 1000) / 1000 } : d;
  const next = { ...story, layers: [...layers, ...drafts.map(d => ({ ...round(d), id: fresh(), start, length }) as StudioLayer)] };
  if (validStory(next)) onChange(next);
}

const TEXT_STYLES: { id: "title" | "subtitle" | "body" | "label" | "number" | "quote"; sample: string; draft: LayerDraft }[] = [
  { id: "title", sample: "Aa", draft: { kind: "text", text: "", font: "sans", weight: 700, size: 0.11, color: INK, align: "center", x: 0.5, y: 0.5, w: 0.84, h: 0.2 } },
  { id: "subtitle", sample: "Aa", draft: { kind: "text", text: "", font: "sans", weight: 500, size: 0.06, color: INK, align: "center", x: 0.5, y: 0.62, w: 0.8, h: 0.1 } },
  { id: "body", sample: "Aa", draft: { kind: "text", text: "", font: "sans", weight: 400, size: 0.045, color: "#bab4bf", align: "center", x: 0.5, y: 0.7, w: 0.8, h: 0.1 } },
  { id: "label", sample: "AA", draft: { kind: "text", text: "", font: "sans", weight: 600, size: 0.045, color: INK, align: "center", upper: true, x: 0.5, y: 0.2, w: 0.6, h: 0.08 } },
  { id: "number", sample: "12", draft: { kind: "text", text: "", font: "condensed", weight: 700, size: 0.14, color: INK, align: "center", x: 0.5, y: 0.45, w: 0.7, h: 0.22 } },
  { id: "quote", sample: "« »", draft: { kind: "text", text: "", font: "serif", weight: 500, size: 0.07, color: INK, align: "center", x: 0.5, y: 0.5, w: 0.84, h: 0.2 } },
];
/** « Texte › Styles »: ready text styles; a click puts one at the playhead, its words then edited in the inspector. */
export function StudioTextStyles({ story, time, editable, onChange }: { story: Story; time: number; editable: boolean; onChange: (story: Story) => void }) {
  return <div className="studio-lib-block">
    <h3 className="studio-lib-label">{tr("studio.lib.styles")}</h3>
    <div className="studio-lib-grid">
      {TEXT_STYLES.map(s => <button key={s.id} type="button" className="studio-lib-style" data-style={s.id} disabled={!editable}
        onClick={() => addLayers(story, time, [{ ...s.draft, text: tr(`studio.lib.style.${s.id}.text` as const) }], onChange)}>
        <span className="studio-lib-style-sample">{tr(`studio.lib.style.${s.id}.text` as const)}</span>
        <span className="studio-lib-style-name">{tr(`studio.lib.style.${s.id}` as const)}</span>
      </button>)}
    </div>
  </div>;
}

const SHAPES: { id: "circle" | "rounded" | "line" | "arrow" | "star" | "ring" | "hexagon" | "dot" | "bar"; d: string; filled?: boolean; draft: LayerDraft }[] = [
  { id: "circle", d: "M20 6a14 14 0 1 1 0 28a14 14 0 1 1 0-28z", draft: { kind: "shape", shape: "ellipse", fill: "none", stroke: INK, strokeWidth: 0.006, x: 0.5, y: 0.5, w: 0.3, h: 0.3 } },
  { id: "rounded", d: "M8 10h24a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3z", draft: { kind: "shape", shape: "rect", radius: 0.2, fill: "none", stroke: INK, strokeWidth: 0.006, x: 0.5, y: 0.5, w: 0.5, h: 0.28 } },
  { id: "line", d: "M6 20h28", draft: { kind: "shape", shape: "line", stroke: INK, strokeWidth: 0.006, x: 0.5, y: 0.5, w: 0.6, h: 0.01 } },
  { id: "arrow", d: "M6 20h26M24 12l8 8-8 8", draft: { kind: "shape", shape: "arrow", fill: INK, x: 0.5, y: 0.5, w: 0.3, h: 0.1 } },
  { id: "star", d: "M20 5l4.3 9.2 10 1.1-7.5 6.8 2.1 9.9L20 27l-8.9 5 2.1-9.9-7.5-6.8 10-1.1z", draft: { kind: "shape", shape: "star", fill: INK, x: 0.5, y: 0.5, w: 0.22, h: 0.22 } },
  { id: "ring", d: "M20 7a13 13 0 1 1 0 26a13 13 0 1 1 0-26zM20 13a7 7 0 1 1 0 14a7 7 0 1 1 0-14z", draft: { kind: "shape", shape: "ring", fill: INK, x: 0.5, y: 0.5, w: 0.24, h: 0.24 } },
  { id: "hexagon", d: "M20 6l12 7v14l-12 7-12-7V13z", draft: { kind: "shape", shape: "polygon", sides: 6, fill: "none", stroke: INK, strokeWidth: 0.006, x: 0.5, y: 0.5, w: 0.26, h: 0.26 } },
  { id: "dot", d: "M20 8a12 12 0 1 1 0 24a12 12 0 1 1 0-24z", filled: true, draft: { kind: "shape", shape: "ellipse", fill: INK, x: 0.5, y: 0.5, w: 0.12, h: 0.12 } },
  { id: "bar", d: "M6 18h28v4H6z", filled: true, draft: { kind: "shape", shape: "rect", radius: 0.5, fill: INK, x: 0.5, y: 0.82, w: 0.5, h: 0.012 } },
];
const BADGES: { id: "new" | "limited" | "delivery" | "minimum"; fill: string; ink: string; radius: number }[] = [
  { id: "new", fill: "#f2eeea", ink: "#1e1c22", radius: 0.5 },
  { id: "limited", fill: "#232127", ink: INK, radius: 0.15 },
  { id: "delivery", fill: "#1c2742", ink: "#9cc4f0", radius: 0.15 },
  { id: "minimum", fill: "#3a2a45", ink: "#cb9be4", radius: 0.15 },
];
/** « Éléments »: shapes and badges put at the playhead, and the brand's logo as a picture layer. */
export function StudioElements({ story, time, editable, busy, onChange, onLogo }: {
  story: Story; time: number; editable: boolean; busy: boolean; onChange: (story: Story) => void; onLogo: (file: File) => void;
}) {
  return <div className="studio-lib-section">
    <div className="studio-lib-grid is-three">
      {SHAPES.map(s => <button key={s.id} type="button" className="studio-lib-shape" disabled={!editable}
        aria-label={tr(`studio.lib.shape.${s.id}` as const)} title={tr(`studio.lib.shape.${s.id}` as const)} onClick={() => addLayers(story, time, [s.draft], onChange)}>
        <svg width="40" height="40" viewBox="0 0 40 40" fill={s.filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={s.d} /></svg>
      </button>)}
    </div>
    <h3 className="studio-lib-label">{tr("studio.lib.badges")}</h3>
    <div className="studio-lib-badges">
      {BADGES.map(b => <button key={b.id} type="button" className="studio-lib-badge" disabled={!editable}
        style={{ background: b.fill, color: b.ink, borderRadius: b.radius >= 0.5 ? 999 : 6, border: b.id === "limited" ? "1px solid #f5f1ec" : 0 }}
        onClick={() => addLayers(story, time, [
          { kind: "shape", shape: "rect", radius: b.radius, fill: b.fill, x: 0.5, y: 0.16, w: 0.36, h: 0.07, ...(b.id === "limited" ? { stroke: INK, strokeWidth: 0.003 } : {}) },
          { kind: "text", text: tr(`studio.lib.badge.${b.id}` as const), font: "sans", weight: 600, size: 0.035, color: b.ink, align: "center", x: 0.5, y: 0.16, w: 0.34, h: 0.06 },
        ], onChange)}>{tr(`studio.lib.badge.${b.id}` as const)}</button>)}
    </div>
    <h3 className="studio-lib-label">{tr("studio.lib.logo")}</h3>
    <label className={"studio-lib-logo" + (busy ? " is-busy" : "")}>
      <Icon name="upload" size={18} /><span>{tr("studio.lib.logoAdd")}</span>
      <input type="file" accept=".png,.svg,.webp" disabled={!editable || busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onLogo(f); }} />
    </label>
  </div>;
}

const CAPTION_LOOK: Record<(typeof studioCaptionStyles)[number], { box: string; ink: string; hl?: boolean }> = {
  classic: { box: "rgba(18,17,21,.85)", ink: "#f5f1ec" },
  editorial: { box: "transparent", ink: "#f5f1ec", hl: true },
  contrast: { box: "#f2eeea", ink: "#1e1c22" },
  amber: { box: "transparent", ink: "#f6cd58" },
};
const at = (t: number) => String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(Math.floor(t % 60)).padStart(2, "0") + "," + Math.floor((t % 1) * 10);
/** A small real renderer preview of each look: no simulated timing or new drawing engine. */
function WordLookThumb({ look }: { look: StudioWordLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sample = tr("studio.lib.captionSample");
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const tokens = sample.trim().split(/\s+/).filter(Boolean);
    const words = (tokens.length > 1 ? tokens : [...sample].filter(c => c.trim())).slice(0, 3)
      .map((text, i) => ({ text, start: i * 0.6, end: (i + 1) * 0.6 }));
    const paint = (time: number) => {
      ctx.fillStyle = "#24232a"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawWordCaptions(ctx, words, { ...DEFAULT_WORD_STYLE, look, place: "middle" }, undefined, time, canvas.width, canvas.height);
    };
    paint(0.85);
    let frame = 0, start = 0;
    const preview = (now: number) => { if (!start) start = now; paint(((now - start) / 1000) % 1.8); frame = requestAnimationFrame(preview); };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; start = 0; paint(0.85); };
    const begin = () => { if (!frame && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) frame = requestAnimationFrame(preview); };
    const card = canvas.parentElement;
    card?.addEventListener("pointerenter", begin); card?.addEventListener("pointerleave", stop);
    card?.addEventListener("focus", begin); card?.addEventListener("blur", stop);
    return () => { stop(); card?.removeEventListener("pointerenter", begin); card?.removeEventListener("pointerleave", stop); card?.removeEventListener("focus", begin); card?.removeEventListener("blur", stop); };
  }, [look, sample]);
  return <canvas ref={ref} className="studio-lib-word-preview" width={220} height={108} aria-hidden="true" />;
}

/** « Légendes »: direct access to every native word look, classic style, and timeline line. */
export function StudioCaptionsLibrary({ story, editable, onChange, onSeek }: {
  story: Story; editable: boolean; onChange: (story: Story) => void; onSeek: (time: number) => void;
}) {
  const captions = story.captions ?? [];
  const current = story.captionStyle ?? "classic";
  const animated = story.wordStyle?.look;
  const canAnimate = editable && !!applyAnimatedCaptionLook(story, animated ?? "highlight");
  return <div className="studio-lib-block">
    <h3 className="studio-lib-label">{tr("studio.words.title")}</h3>
    {!story.words?.length && !!captions.length && <p className="studio-lib-hint">{tr("studio.words.fromCaptionsHint")}</p>}
    {!story.words?.length && !captions.length && <p className="studio-lib-hint">{tr("studio.words.none")}</p>}
    <div className="studio-lib-grid">
      {studioWordLooks.map(look => <button key={look} type="button" className="studio-lib-style" data-word-look={look}
        aria-pressed={animated === look} disabled={!canAnimate} onClick={() => {
          const next = applyAnimatedCaptionLook(story, look);
          if (next) onChange(next);
        }}>
        <WordLookThumb look={look} /><span className="studio-lib-style-name">{tr(`studio.words.look.${look}`)}</span>
      </button>)}
    </div>
    <h3 className="studio-lib-label">{tr("studio.lib.styles")}</h3>
    <div className="studio-lib-grid">
      {studioCaptionStyles.map(id => { const look = CAPTION_LOOK[id]; return <button key={id} type="button" className="studio-lib-style" aria-pressed={!animated && current === id}
        disabled={!editable || !captions.length} onClick={() => onChange(applyClassicCaptionLook(story, id))}>
        <span className="studio-lib-caption" style={{ background: look.box, color: look.ink }}>{tr("studio.lib.captionSample")}</span>
        <span className="studio-lib-style-name">{tr(`studio.subtitleStyle.${id}`)}</span>
      </button>; })}
    </div>
    <h3 className="studio-lib-label">{tr("studio.lib.lines")}</h3>
    {captions.length ? <ol className="studio-lib-lines">
      {captions.map((c, i) => <li key={i}><button type="button" onClick={() => onSeek(c.start)}>
        <span className="studio-lib-time">{at(c.start)}</span><span>{c.text}</span>
      </button></li>)}
    </ol> : <p className="studio-lib-hint">{tr("studio.lib.noLines")}</p>}
  </div>;
}

/** « Audio › Musique »: the tracks of the bot's library (audio/ and the sounds sent to it), to listen to and use. */
export function StudioMusicLibrary({ bot, story, editable, onUse }: { bot: string; story: Story; editable: boolean; onUse: (path: string) => void }) {
  const [tracks, setTracks] = useState<string[] | null>(null);
  const [playing, setPlaying] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const request = new AbortController();
    const list = (folder: string) => api<{ entries: FileEntry[] }>("GET", "/bots/" + encodeURIComponent(bot) + "/files?path=" + folder, undefined, request.signal)
      .then(r => r.entries.filter(f => !f.dir && /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(f.name)).sort((a, b) => b.modifiedAt - a.modifiedAt).map(f => folder + "/" + f.name))
      .catch(() => [] as string[]);
    void Promise.all([list("audio"), list("uploads")]).then(([a, u]) => { if (!request.signal.aborted) setTracks([...new Set([...a, ...u])].slice(0, 40)); });
    return () => { request.abort(); player.current?.pause(); };
  }, [bot]);
  const listen = (path: string) => {
    player.current?.pause();
    if (playing === path) { setPlaying(""); return; }
    const audio = new Audio(mediaUrl(bot, path));
    audio.onended = () => setPlaying("");
    player.current = audio; setPlaying(path); void audio.play().catch(() => setPlaying(""));
  };
  const nameOf = (p: string) => (p.split("/").pop() ?? p).replace(/\.[a-z0-9]{2,4}$/i, "");
  if (tracks === null) return <p className="studio-lib-hint" role="status">{tr("common.loading")}</p>;
  if (!tracks.length) return null;
  return <ul className="studio-lib-tracks">
    {tracks.map(path => <li key={path} className={story.audio === path ? "is-used" : undefined}>
      <button type="button" className="studio-lib-listen" aria-pressed={playing === path} aria-label={tr("studio.lib.listen", { name: nameOf(path) })} onClick={() => listen(path)}>
        <Icon name={playing === path ? "pause" : "play"} size={12} /></button>
      <span className="studio-lib-track-name">{nameOf(path)}</span>
      <button type="button" className="studio-lib-use" disabled={!editable || story.audio === path} aria-label={tr("studio.lib.useMusic", { name: nameOf(path) })}
        onClick={() => onUse(path)}><Icon name={story.audio === path ? "check" : "plus"} size={14} /></button>
    </li>)}
  </ul>;
}
