import { useState } from "react";
import { t as tr, useLocale } from "../i18n";
import { MAX_CLIPS, MAX_PROJECT_SECONDS, validClips, type StudioClip } from "../../../server/src/studioclips";
import { apiUpload, errText } from "../api";
import { duration, mediaUrl, type Story } from "../lib/studioStory";
import type { Attachment } from "../types";
import { newUuid } from "../lib/uuid";

type Props = { bot: string; story: Story; time: number; fr: boolean; editable: boolean; busy: boolean;
  onSeek: (time: number) => void; onChange: (clips: StudioClip[]) => void; onBusy: (busy: boolean) => void;
  /** The layer chosen on the timeline (StudioTimeline): this panel shows its settings. */
  selected?: string; onSelect?: (id: string) => void };
const rounded = (n: number) => Math.round(n * 1000) / 1000;
/** Balance is a channel balance, not a stereo panner: center keeps both original channels. */
const BALANCE_WORDS:Record<string,[string,string,string,string]> = {
  fr:["Balance stéréo","Gauche","Centre","Droite"],en:["Stereo balance","Left","Center","Right"],
  es:["Balance estéreo","Izquierda","Centro","Derecha"],de:["Stereo-Balance","Links","Mitte","Rechts"],
  it:["Bilanciamento stereo","Sinistra","Centro","Destra"],pt:["Balanço estéreo","Esquerda","Centro","Direita"],
  zh:["立体声平衡","左","居中","右"],ja:["ステレオバランス","左","中央","右"],
  ar:["توازن الصوت","يسار","وسط","يمين"],hi:["स्टीरियो संतुलन","बायाँ","मध्य","दायाँ"],
};
/** How long a picture (4 s), a video or a sound lasts, read from the file itself. */
export async function sourceSeconds(bot: string, path: string): Promise<number> {
  if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return 4;
  const el = document.createElement(/\.(mp4|webm|mov)$/i.test(path) ? "video" : "audio");
  try {
    return await new Promise<number>((resolve,reject) => {
      const timeout = window.setTimeout(() => reject(Error("Media metadata unavailable")), 12000);
      el.onloadedmetadata = () => { clearTimeout(timeout); resolve(Number.isFinite(el.duration) ? el.duration : 4); };
      el.onerror = () => { clearTimeout(timeout); reject(Error("Media unreadable")); };
      el.preload = "metadata"; el.src = mediaUrl(bot, path);
    });
  } finally { el.onloadedmetadata=null; el.onerror=null; el.removeAttribute("src"); el.load(); }
}

export function StudioClips({ bot, story, time, editable, busy, onSeek, onChange, onBusy, selected: chosen, onSelect }: Props) {
  const [own, setOwn] = useState(""), [error, setError] = useState("");
  const [balanceLabel,leftLabel,centerLabel,rightLabel]=BALANCE_WORDS[useLocale()]??BALANCE_WORDS.en;
  const selected = chosen ?? own;
  const select = (id: string) => { setOwn(id); onSelect?.(id); };
  const clips = story.clips ?? [], current = clips.find(c => c.id === selected), total = duration(story);
  const sources = [...new Set([...story.scenes.flatMap(s => [s.media, s.speech?.path]), story.audio, ...clips.map(c => c.path)].filter((p): p is string => !!p))];
  const apply = (next: StudioClip[]) => {
    if (!validClips(next)) {
      setError(tr("studio.checkPlacementSourcePoints"));
      return false;
    }
    setError(""); onChange(next); return true;
  };
  const add = async (path: string) => {
    const kind = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path) ? "audio" : "visual";
    const start = Math.min(rounded(time), MAX_PROJECT_SECONDS - .04);
    const clip: StudioClip = { id: newUuid(), kind, name: path.split("/").pop()!.slice(0,100), path,
      start, inPoint: 0, outPoint: Math.max(.04, Math.min(rounded(await sourceSeconds(bot,path)), rounded(MAX_PROJECT_SECONDS - start))) };
    if (apply([...clips, clip])) select(clip.id);
  };
  async function upload(file: File) {
    onBusy(true); setError("");
    try { const { attachment } = await apiUpload<{ attachment: Attachment }>("/bots/" + bot + "/uploads", file); await add(attachment.path); }
    catch (err) { setError(errText(err)); }
    finally { onBusy(false); }
  }
  async function reuse(path: string) {
    onBusy(true); setError("");
    try { await add(path); } catch { setError(tr("studio.couldNotReadDuration")); }
    finally { onBusy(false); }
  }
  const edit = (patch: Partial<StudioClip>) => apply(clips.map(c => c.id === selected ? {...c, ...patch} : c));
  const split = () => {
    if (!current) return;
    const cut = rounded(current.inPoint + (time - current.start) * (current.speed ?? 1));
    const second = { ...current, id: newUuid(), inPoint: cut, start: rounded(time) };
    if (apply(clips.flatMap(c => c.id === selected ? [{ ...c, outPoint: cut }, second] : [c]))) select(second.id);
  };
  const reorder = (delta: number) => {
    const next = [...clips], i = next.findIndex(c => c.id === selected), j = i + delta;
    if (i < 0 || j < 0 || j >= clips.length) return;
    [next[i], next[j]] = [next[j], next[i]]; apply(next);
  };
  const number = (key: "start" | "inPoint" | "outPoint" | "volume" | "opacity" | "scale" | "x" | "y",
    label: string, fallback: number, max: number, min = 0) => {
    if (!current) return null;
    const value = current[key] ?? fallback;
    return <label key={key}>{label}<input className="input" type="number" key={current.id + ":" + value}
      min={min} max={max} step=".01" defaultValue={value} onBlur={e => {
        const field = e.currentTarget, n = field.valueAsNumber;
        if (n === value) return;
        const patch: Partial<StudioClip> = { [key]: n };
        if (key === "inPoint" && n >= current.outPoint)
          patch.outPoint = rounded(n + current.outPoint - current.inPoint);
        if (!edit(patch)) field.value = String(value);
      }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>;
  };
  /** A 0–1 setting as a slider showing a percentage (position, size, opacity, volume). */
  const slider = (key: "volume" | "opacity" | "scale" | "x" | "y", label: string, fallback: number, min = 0) => {
    if (!current) return null;
    const value = current[key] ?? fallback;
    return <label key={key} className="studio-slider">{label}
      <span><input type="range" min={min} max={1} step=".01" value={value} aria-valuetext={Math.round(value * 100) + " %"}
        onChange={e => edit({ [key]: e.target.valueAsNumber })} /><output>{Math.round(value * 100)} %</output></span></label>;
  };
  const balanceSlider = () => {
    if (!current || current.kind !== "audio") return null;
    const value=current.balance??0;
    const words=value===0?centerLabel:`${value<0?leftLabel:rightLabel} ${Math.round(Math.abs(value)*100)} %`;
    return <label className="studio-slider">{balanceLabel}
      <span><input type="range" dir="ltr" min={-1} max={1} step=".01" value={value} aria-valuetext={words}
        onChange={e=>edit({balance:e.target.valueAsNumber})}/><output>{words}</output></span></label>;
  };
  if (!editable && !clips.length) return null;
  return <section className="studio-free-clips" aria-label={tr("studio.independentTracks")}>
    <h4>{tr("studio.independentTracks")}</h4>
    {!!clips.length && !current && <div className="studio-layer-list">
      
      {clips.map(c => <button type="button" key={c.id} className="btn btn-small" onClick={() => { select(c.id); onSeek(Math.min(c.start, total)); }}>
        {c.kind === "audio" ? "♫" : "▣"} {c.name}</button>)}
    </div>}
    {editable && <fieldset disabled={busy} className="studio-free-fields">
      <div className="studio-layer-actions">
        <label className="btn btn-small">{tr("studio.importClip")}
          <input type="file" disabled={clips.length >= MAX_CLIPS} accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus"
            onChange={e => { const file=e.target.files?.[0]; e.target.value=""; if (file) void upload(file); }} /></label>
        {sources.length > 0 && <select className="input" aria-label={tr("studio.reuseMedia")} value="" disabled={clips.length >= MAX_CLIPS}
          onChange={e => { if (e.target.value) void reuse(e.target.value); }}><option value="">{tr("studio.reuseMedia2")}</option>
          {sources.map(p => <option key={p} value={p}>{p.split("/").pop()}</option>)}</select>}
      </div>
      {current && <div>
        <label>{tr("studio.trackName")}<input className="input" key={current.id + current.name} defaultValue={current.name} maxLength={100}
          onBlur={e => { if (e.target.value !== current.name && !edit({name: e.target.value.trim()})) e.target.value=current.name; }} /></label>
        <div className="studio-layer-fields">
          {number("start", tr("studio.timelineStartS"), 0, MAX_PROJECT_SECONDS)}
          {number("inPoint", tr("studio.sourceS"), 0, 86400)}
          {number("outPoint", tr("studio.sourceOutS"), 4, 86400)}
          {current.kind === "audio" ? <>{slider("volume", tr("studio.layer.volume"), 1)}{balanceSlider()}</> : current.keys?.length
            ? <p className="studio-picker-hint">{tr("studio.keys.inSteps")}</p> : <>
            {slider("x", tr("studio.layer.horizontal"), .5)}
            {slider("y", tr("studio.layer.vertical"), .5)}
            {slider("scale", tr("studio.layer.size"), .5, .02)}
            {slider("opacity", tr("studio.layer.opacity"), 1)}</>}
        </div>
        <div className="studio-layer-actions">
          <button type="button" className="btn btn-small" disabled={clips.length >= MAX_CLIPS || time - current.start < .04 || current.start + (current.outPoint - current.inPoint) / (current.speed ?? 1) - time < .04}
            onClick={split}>{tr("studio.splitAtPlayhead")}</button>
          {current.kind === "visual" && <>
            <button type="button" className="btn btn-small" disabled={clips.indexOf(current) === 0} onClick={() => reorder(-1)}>{tr("studio.moveBack")}</button>
            <button type="button" className="btn btn-small" disabled={clips.indexOf(current) === clips.length-1} onClick={() => reorder(1)}>{tr("studio.moveForward")}</button></>}
          <button type="button" className="btn btn-small" onClick={() => { apply(clips.filter(c => c.id !== selected)); select(""); }}>{tr("studio.removeClip")}</button>
        </div>
      </div>}
    </fieldset>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
