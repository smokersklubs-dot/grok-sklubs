import { useEffect, useState } from "react";
import { t as tr } from "../i18n";
import { api, enc, errText } from "../api";
import type { FileEntry } from "../types";
import { duration, mediaUrl, type Story } from "../lib/studioStory";
import { clock } from "../lib/studioClock";
import { ownMediaFor, placeCutaway, removeCutaway, saidBetween, shotList, togglePip } from "../../../server/src/studiocutaways";
import "./StudioCutaways.css";

const SHOWN = 12;
const isVideo = (name: string) => /\.(?:mp4|webm|mov)$/i.test(name);

/**
 * « Plans de coupe » (F9, server/src/studiocutaways.ts): the moments where one of the owner's own pictures or videos
 * covers the film while the voice goes on. Each moment shows what is said and what to show; « Choisir dans mes
 * fichiers » lists the bot's uploads, those named like the description first. The chosen file is placed silent on the
 * overlay track; it can be swapped, made small in a corner, or removed. Every change is an ordinary, undoable change.
 */
export function StudioCutaways({ bot, story, editable, time, onSeek, onChange }: {
  bot: string; story: Story; editable: boolean; time: number; onSeek: (time: number) => void; onChange: (story: Story) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState("");
  const [visual, setVisual] = useState("");
  const total = duration(story);
  const list = story.cutaways ?? [];
  useEffect(() => {
    if (!open || files || !bot) return;
    const request = new AbortController();
    api<{ entries: FileEntry[] }>("GET", "/bots/" + enc(bot) + "/files?path=uploads", undefined, request.signal)
      .then(r => { if (!request.signal.aborted) setFiles((Array.isArray(r?.entries) ? r.entries : []).filter(f => !f.dir)); })
      .catch(e => { if (!request.signal.aborted) setError(errText(e)); });
    return () => request.abort();
  }, [bot, open, files]);
  const place = (id: string, file: FileEntry) => {
    const next = placeCutaway(story, id, { path: "uploads/" + file.name, name: file.name, still: !isVideo(file.name) }, total);
    if (next) { onChange(next); setOpen(null); } else setError(tr("studio.cutaways.noFit"));
  };
  const add = () => {
    const text = visual.trim();
    if (!text) return;
    const said = saidBetween(story.words, time, time + 2.5);
    const next = shotList([{ at: time, visual: text, ...(said ? { said } : {}) }], total, list, i => "own" + Date.now().toString(36) + i);
    if (next.length === list.length) { setError(tr("studio.cutaways.noRoom")); return; }
    setVisual(""); onChange({ ...story, cutaways: next });
  };
  const choose = (id: string) => { setError(""); setFilter(""); if (open !== id) setFiles(null); setOpen(open === id ? null : id); };
  return <fieldset className="studio-panel-group studio-cutaways" disabled={!editable}>
    <legend>{tr("studio.cutaways.title")}</legend>
    <p className="studio-picker-hint">{tr("studio.cutaways.hint")}</p>
    {!list.length && <p className="studio-picker-hint">{tr("studio.cutaways.empty")}</p>}
    <ol className="studio-cutaways-list">
      {list.map(c => {
        const media = open === c.id && files ? ownMediaFor(files, filter.trim() || c.visual) : [];
        const shown = filter.trim() ? media.filter(f => f.name.toLowerCase().includes(filter.trim().toLowerCase())) : media;
        return <li key={c.id} className={"studio-cutaways-item" + (c.clip ? " is-placed" : "")}>
          <div className="studio-cutaways-head">
            <button type="button" className="btn btn-small" onClick={() => onSeek(Math.max(0, c.at - 1))} title={tr("studio.cutaways.see")}>{clock(c.at)}</button>
            <div>
              <p className="studio-cutaways-visual">{c.visual}</p>
              {c.said && <p className="studio-picker-hint">{tr("studio.cutaways.said", { words: c.said })}</p>}
              <p className="studio-cutaways-state">{c.clip ? tr("studio.cutaways.placed", { seconds: c.seconds.toFixed(1) }) : tr("studio.cutaways.needs")}</p>
            </div>
          </div>
          <div className="studio-actions">
            <button type="button" className="btn btn-small btn-primary" aria-expanded={open === c.id} onClick={() => choose(c.id)}>{tr(c.clip ? "studio.cutaways.swap" : "studio.cutaways.choose")}</button>
            {c.clip && <button type="button" className="btn btn-small" onClick={() => onChange(togglePip(story, c.id))}>{tr(c.pip ? "studio.cutaways.full" : "studio.cutaways.pip")}</button>}
            {c.clip && <button type="button" className="btn btn-small" onClick={() => onChange(removeCutaway(story, c.id))}>{tr("studio.cutaways.unplace")}</button>}
            <button type="button" className="btn btn-small" onClick={() => onChange(removeCutaway(story, c.id, true))}>{tr("studio.cutaways.delete")}</button>
          </div>
          {open === c.id && <div className="studio-cutaways-pick">
            {!files && <p className="studio-picker-hint" role="status">{tr("studio.cutaways.loading")}</p>}
            {files && !media.length && <p className="studio-picker-hint">{tr("studio.cutaways.noMedia")}</p>}
            {media.length > 0 && <input className="input" value={filter} maxLength={80} aria-label={tr("studio.cutaways.filter")} placeholder={tr("studio.cutaways.filter")}
              onChange={e => setFilter(e.target.value)} />}
            {media.length > 0 && !shown.length && <p className="studio-picker-hint">{tr("studio.cutaways.nothing")}</p>}
            {shown.length > 0 && <ul className="studio-cutaways-grid">
              {shown.slice(0, SHOWN).map(f => <li key={f.name}>
                <button type="button" className="studio-cutaways-choice" aria-label={tr("studio.cutaways.place", { name: f.name })} onClick={() => place(c.id, f)}>
                  {isVideo(f.name) ? <video src={mediaUrl(bot, "uploads/" + f.name) + "#t=0.5"} muted preload="metadata" aria-hidden="true" />
                    : <img src={mediaUrl(bot, "uploads/" + f.name)} alt="" loading="lazy" />}
                  <span>{f.name}</span>
                </button>
              </li>)}
            </ul>}
            {shown.length > SHOWN && <p className="studio-picker-hint">{tr("studio.cutaways.more")}</p>}
          </div>}
        </li>;
      })}
    </ol>
    <div className="studio-cutaways-row">
      <input className="input" value={visual} maxLength={160} placeholder={tr("studio.cutaways.addPlaceholder")} aria-label={tr("studio.cutaways.addLabel", { time: clock(time) })}
        onChange={e => setVisual(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
      <button type="button" className="btn btn-small" disabled={!visual.trim()} onClick={add}>{tr("studio.cutaways.add", { time: clock(time) })}</button>
    </div>
    {error && <p className="studio-cutaways-error" role="alert">{error}</p>}
  </fieldset>;
}
