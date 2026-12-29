import { useEffect, useState } from "react";
import { t as tr } from "../i18n";
import type { Story } from "../lib/studioStory";
import { lineAt } from "../lib/studioWordCaptions";
import { studioWordLooks, studioWordPlaces, wordsFromCaptions, type StudioWord, type StudioWordStyle } from "../../../server/src/studiowords";
import { StudioPresetPicker } from "./StudioPresetPicker";

import { DEFAULT_WORD_STYLE } from "../lib/studioCaptionLook";
const counts = ["1", "2", "3", "4"] as const;

/**
 * Word-by-word animated captions: the look, words per line, place and colours; the words of the line under the
 * playhead can be corrected (their timing stays), split into a new line or marked as important.
 */
export function StudioWordCaptions({ story, time, editable, onChange, onSeek }: {
  story: Story; time: number; editable: boolean; onChange: (story: Story, tag?: string) => void; onSeek: (time: number) => void;
}) {
  const [file, setFile] = useState("");
  const words = story.words ?? [];
  const estimated = !words.length && story.captions?.length ? wordsFromCaptions(story.captions) : [];
  const style = story.wordStyle;
  useEffect(() => {
    if (!words.length) { setFile(""); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify({ words: words.map(({ start, end, text }) => ({ start, end, text })) }, null, 1)], { type: "application/json" }));
    setFile(url);
    return () => URL.revokeObjectURL(url);
  }, [words]);
  const setStyle = (next: StudioWordStyle | undefined, tag = "words-style") => {
    const { wordStyle: _old, ...rest } = story;
    onChange(next ? { ...rest, wordStyle: next } : rest, tag);
  };
  const setWord = (index: number, patch: Partial<StudioWord>, tag: string) => {
    const next = words.map((w, i) => {
      if (i !== index) return w;
      const changed: StudioWord = { ...w, ...patch };
      for (const key of ["br", "em"] as const) if (!changed[key]) delete changed[key];
      return changed;
    });
    onChange({ ...story, words: next }, tag);
  };
  const line = words.length ? lineAt(words, !style ? 3 : style.look === "single" ? 1 : style.perLine, time) : null;
  return <fieldset className="studio-panel-group studio-feature" disabled={!editable}>
    <legend>{tr("studio.words.title")}</legend>
    {!words.length ? <>
      {!story.captions?.length && <p className="studio-picker-hint">{tr("studio.words.none")}</p>}
      {!!story.captions?.length && <><p className="studio-picker-hint">{tr("studio.words.fromCaptionsHint")}</p><div className="studio-feature-row"><button type="button" className="btn btn-small"
        disabled={!estimated.length} title={!estimated.length ? tr("studio.subtitleInvalid") : undefined}
        onClick={() => onChange({ ...story, words: estimated })}>{tr("studio.words.fromCaptions")}</button></div></>}
    </> : <>
      <label className="studio-check">
        <input type="checkbox" checked={!!style} onChange={e => setStyle(e.target.checked ? DEFAULT_WORD_STYLE : undefined)} />
        {tr("studio.words.on")}
      </label>
      {style && <>
        <StudioPresetPicker group="word-look" label={tr("studio.words.look")} value={style.look} options={studioWordLooks}
          labelOf={id => tr(`studio.words.look.${id}`)} onChange={look => look && setStyle({ ...style, look })} />
        {style.look !== "single" && <StudioPresetPicker group="word-count" label={tr("studio.words.perLine")} value={String(style.perLine) as typeof counts[number]}
          options={counts} labelOf={id => id} onChange={n => n && setStyle({ ...style, perLine: Number(n) })} />}
        <StudioPresetPicker group="word-place" label={tr("studio.words.place")} value={typeof style.place === "number" ? undefined : style.place}
          options={studioWordPlaces} labelOf={id => tr(`studio.words.place.${id}`)} onChange={place => place && setStyle({ ...style, place })} />
        <label className="studio-slider">{tr("studio.words.height")}
          <span><input type="range" min={0.05} max={0.95} step={0.01}
            value={typeof style.place === "number" ? style.place : style.place === "top" ? 0.15 : style.place === "middle" ? 0.5 : 0.8}
            aria-valuetext={Math.round((typeof style.place === "number" ? style.place : 0.5) * 100) + " %"}
            onChange={e => setStyle({ ...style, place: e.target.valueAsNumber }, "words-place")} />
          <output>{typeof style.place === "number" ? Math.round(style.place * 100) + " %" : "—"}</output></span>
        </label>
        <div className="studio-feature-row">
          <label className="studio-colour">{tr("studio.words.ink")}<input type="color" value={style.ink} onChange={e => setStyle({ ...style, ink: e.target.value }, "words-ink")} /></label>
          <label className="studio-colour">{tr("studio.words.accent")}<input type="color" value={style.accent} onChange={e => setStyle({ ...style, accent: e.target.value }, "words-accent")} /></label>
        </div>
        <div className="studio-feature-row">
          <label className="studio-check"><input type="checkbox" checked={!!style.caps}
            onChange={e => { const { caps: _c, ...rest } = style; setStyle(e.target.checked ? { ...rest, caps: true } : rest); }} />{tr("studio.words.caps")}</label>
          <label className="studio-check"><input type="checkbox" checked={!!style.emoji}
            onChange={e => { const { emoji: _e, ...rest } = style; setStyle(e.target.checked ? { ...rest, emoji: true } : rest); }} />{tr("studio.words.emoji")}</label>
        </div>
      </>}
      <div className="studio-word-edit">
        
        {line && <div className="studio-word-line">
          {line.map(i => <div key={i} className="studio-word-edit">
            <input className="input" maxLength={40} value={words[i].text} aria-label={tr("studio.words.word", { n: i + 1 })}
              onChange={e => e.target.value.trim() && setWord(i, { text: e.target.value }, "word:" + i)} />
            <div className="studio-feature-row">
              <button type="button" className="btn btn-small" aria-pressed={!!words[i].br} onClick={() => setWord(i, { br: words[i].br ? undefined : true }, "")}
                title={tr("studio.words.newLineHint")}>{tr("studio.words.newLine")}</button>
              <button type="button" className="btn btn-small" aria-pressed={!!words[i].em} onClick={() => setWord(i, { em: words[i].em ? undefined : true }, "")}>
                {tr("studio.words.important")}</button>
              <button type="button" className="btn btn-small" onClick={() => onSeek(words[i].start)}>{words[i].start.toFixed(2)} s</button>
            </div>
          </div>)}
        </div>}
      </div>
      {file && <div className="studio-feature-row"><a className="btn btn-small" href={file}
        download={(story.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "studio") + "-mots.json"}>{tr("studio.words.file")}</a></div>}
    </>}
  </fieldset>;
}
