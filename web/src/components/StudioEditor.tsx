import { useEffect, useState } from "react";
import { t as tr, intlLocale } from "../i18n";
import { api, apiUpload, errText } from "../api";
import { duration, locate, shotDuration, styles, validStory, type Scene, type Story } from "../lib/studioStory";
import { techniqueLabels } from "../lib/studioTechniques";
import { studioTechniques } from "../../../server/src/studiotechniques";
import { useStore } from "../store";
import type { Attachment } from "../types";
import { StudioMp4 } from "./StudioMp4";
import { StudioSpeech } from "./StudioSpeech";
import { StudioPlayback } from "./StudioPlayback";
import { StudioClips } from "./StudioClips";
import { MAX_PROJECT_SECONDS, MAX_SHOTS, validClips } from "../../../server/src/studioclips";
import { validCaptions } from "../../../server/src/studiocaptions";
import { StudioLibraryAudio } from "./StudioLibraryAudio";
import { StudioSubtitles } from "./StudioSubtitles";
import { StudioMotionEditor } from "./StudioMotionEditor";
import { validStudioMotion } from "../../../server/src/studiomotion";
import { ErrorNote, Loading } from "./ui";
import "./VideoStudio.css";
import "./Comfort.css";

export function StudioEditor({
  bot,
  name,
  preview,
  version,
  editable, mp4, thread, onSaved,
}: {
  bot: string;
  name: string;
  preview: string;
  version: number;
  editable: boolean; mp4?: boolean; thread?: number;
  onSaved?: () => void;
}) {
  const fr = useStore((s) => s.locale === "fr");
  const [solo,setSolo]=useState("");
  const [story, setStory] = useState<Story | null>(null),
    [time, setTime] = useState(0),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [savedVersion, setSavedVersion] = useState(version),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    setError("");
    setDirty(false);
    setTime(0);
    setStory(null);
    setSavedVersion(version);
    fetch(preview + "studio.json", { credentials: "same-origin", signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error("Studio " + r.status);
        const s = await r.json();
        if (!validClips(s?.clips) || !validStory(s) || !validCaptions(s.captions, duration(s)) || !validStudioMotion(s.motion, duration(s))) throw Error(tr("studio.invalidProject"));
        if (active) setStory(s);
      })
      .catch((e) => {
        if (active) setError(errText(e));
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [preview, version, fr]);
  if (!story) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const model = story,
    total = duration(story),
    baseSeconds = shotDuration(story),
    shot = locate(story, time),
    s = shot.scene;
  const cast=model.scenes.flatMap(c=>c.speech ? [c.speech] : []);
  const speakers=Array.from(new Set(cast.map(c=>c.speaker)));
  const update = (next: Story) => {
    setStory(next);
    setDirty(true);
    setTime((t) => Math.min(duration(next), t));
  };
  const patch = (patch: Partial<Scene>) =>
    update({ ...model, scenes: model.scenes.map((v, i) => (i === shot.index ? { ...v, ...patch } : v)) });
  const seek = (i: number) => setTime(model.scenes.slice(0, i).reduce((n, c) => n + c.seconds, 0));
  const move = (delta: number) => {
    const list = [...model.scenes],
      i = shot.index,
      j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ ...model, scenes: list });
    setTime(list.slice(0, j).reduce((n, c) => n + c.seconds, 0));
  };
  const save = async () => {
    if (!validClips(model.clips) || !validStory(model)) {
      setError(tr("studio.checkShotsTimings"));
      return;
    }
    if (!validCaptions(model.captions, total)) {
      setError(fr ? "Vérifie le texte et les repères des sous-titres. Ils doivent suivre l’ordre du montage sans se chevaucher." :
        "Check the subtitle text and timing. Cues must be in order and must not overlap.");
      return;
    }
    if (!validStudioMotion(model.motion, total)) {
      setError(fr ? "Vérifie le titre, les étapes et les repères de la frise. Elle doit durer entre 0,5 et 30 secondes et tenir dans la vidéo." :
        "Check the timeline title, steps and timing. It must last 0.5 to 30 seconds and fit within the video.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const saved = await api<{ version: number }>("POST", "/bots/" + bot + "/video-studio", {
        key: name.slice("artifact-video-".length),
        version: savedVersion,
        story: model,
      });
      setSavedVersion(saved.version);
      setDirty(false);
      onSaved?.();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  async function replace(file: File, audio: boolean) {
    setBusy(true);
    setError("");
    try {
      const r = await apiUpload<{ attachment: Attachment }>("/bots/" + bot + "/uploads", file);
      if (audio) update({ ...model, audio: r.attachment.path });
      else patch({ media: r.attachment.path });
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  const labels = (["editorial", "product", "drawing", "diagram", "kinetic"] as const).map((k) => tr(`studio.style.${k}`));
  return (
    <section className="studio-editor">
      <StudioPlayback solo={speakers.includes(solo) ? solo : ""} story={story} bot={bot} time={time} onTime={setTime} fr={fr} />
      <StudioSubtitles story={story} fr={fr} onSeek={setTime} onEdit={editable && !busy ? captions => update({ ...model, captions }) : undefined} />
      {mp4 && <StudioMotionEditor motion={story.motion} length={total} time={time} fr={fr} onSeek={setTime}
        onEdit={editable && !busy ? motion => update({ ...model, motion }) : undefined} />}
      {mp4 && <StudioMp4 key={name + "/" + savedVersion} bot={bot} name={name} version={savedVersion} dirty={dirty || busy} fr={fr} thread={thread} />}
      <div className="studio-tracks" aria-label={tr("studio.timelineTracks")}>
        {(["Image", tr("studio.titles"), "Audio"] as const).map((label, i) => (
          <div className="studio-track" key={label}>
            <strong>{label}</strong>
            <div className={"studio-clips track-" + i}>
              {i < 2 ? (
                model.scenes.map((c, j) => (
                  <button
                    key={j}
                    type="button"
                    style={{ flex: c.seconds }}
                    aria-pressed={j === shot.index}
                    title={i === 0 ? c.media || labels[styles.indexOf(c.style)] : c.text}
                    onClick={() => seek(j)}
                  >
                    {i === 0 ? c.media.split("/").pop() || labels[styles.indexOf(c.style)] : c.text || "—"}
                  </button>
                ))
              ) : (
                <span style={{ marginLeft: Math.min(85, (100 * model.offset) / total) + "%" }}>
                  {model.audio
                    ? (model.muted ? "◦ " : "♫ ") + model.audio.split("/").pop()
                    : tr("studio.noSoundtrack")}
                </span>
              )}
              {i < 2 && total > baseSeconds && <span aria-hidden="true" style={{flex: total-baseSeconds,visibility:"hidden"}} />}
            </div>
          </div>
        ))}
        {speakers.map(speaker=><div className="studio-track" key={speaker}>
          <button type="button" className="btn btn-small" aria-pressed={solo===speaker} title={tr("studio.soloVoice")} onClick={()=>setSolo(solo===speaker?"":speaker)}>{speaker} · Solo</button>
          <div className="studio-clips track-1">{model.scenes.map((c,i)=>c.speech?.speaker===speaker ?
            <button type="button" key={i} style={{flex:c.seconds}} onClick={()=>seek(i)}>{c.speech.text || speaker}</button> :
            <span key={i} aria-hidden="true" style={{flex:c.seconds,visibility:"hidden"}}/>)}
            {total > baseSeconds && <span aria-hidden="true" style={{flex: total-baseSeconds,visibility:"hidden"}} />}</div></div>)}
      </div>
      <StudioClips bot={bot} story={model} time={time} fr={fr} editable={editable} busy={busy}
        onBusy={setBusy} onSeek={setTime} onChange={clips => update({...model, clips})} />
      {editable && (
        <fieldset className="studio-controls" disabled={busy}>
          <legend>
            {tr("studio.shot")} {shot.index + 1} / {model.scenes.length}
          </legend>
          <label>
            {tr("studio.caption")}
            <input
              className="input"
              maxLength={300}
              value={s.text}
              onChange={(e) => patch({ text: e.target.value })}
            />
          </label>
          <StudioSpeech key={bot+"/"+shot.index+"/"+version+"/"+(s.speech?.path ?? "")} bot={bot} fr={fr} scene={s} cast={cast} onChange={speech=>{
            setStory(current=>current && ({...current,scenes:current.scenes.map((scene,i)=>i===shot.index?{...scene,speech}:scene)}));
            setDirty(true);
          }}/>
          <div className="studio-pair">
            <label>
              {tr("studio.durationS")}
              <input
                className="input"
                type="number"
                min=".5"
                max="60"
                step=".1"
                value={s.seconds}
                onChange={(e) => {
                  const v = e.target.valueAsNumber;
                  if (v >= 0.5 && v <= 60 && baseSeconds - s.seconds + v <= MAX_PROJECT_SECONDS) patch({ seconds: v });
                }}
              />
            </label>
            <label>
              Style
              <select
                className="input"
                disabled={!!s.technique}
                value={s.style}
                onChange={(e) => patch({ style: e.target.value as Scene["style"] })}
              >
                {styles.map((v, i) => (
                  <option key={v} value={v}>
                    {labels[i]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            {tr("studio.shotAnimation")}
            <select className="input" value={s.technique ?? ""}
              onChange={e => patch({technique: (e.target.value || undefined) as Scene["technique"]})}>
              <option value="">{tr("studio.useShotStyle")}</option>
              {studioTechniques.map(id => <option key={id} value={id}>{tr(techniqueLabels[id])}</option>)}
            </select>
          </label>
          <div className="studio-actions">
            <button className="btn btn-small" disabled={!shot.index} onClick={() => move(-1)}>
              ← {tr("studio.earlier")}
            </button>
            <button
              className="btn btn-small"
              disabled={shot.index === model.scenes.length - 1}
              onClick={() => move(1)}
            >
              {tr("studio.later")} →
            </button>
            <button
              className="btn btn-small"
              disabled={model.scenes.length >= MAX_SHOTS || baseSeconds + 4 > MAX_PROJECT_SECONDS}
              onClick={() => {
                update({
                  ...model,
                  scenes: [...model.scenes, { text: "", seconds: 4, media: "", style: "editorial" }],
                });
                setTime(total);
              }}
            >
              {tr("studio.addShot")}
            </button>
            <button
              className="btn btn-small"
              disabled={model.scenes.length === 1}
              onClick={() => update({ ...model, scenes: model.scenes.filter((_, i) => i !== shot.index) })}
            >
              {tr("studio.removeShot")}
            </button>
          </div>
          <div className="studio-pair">
            <label>
              {tr("studio.shotMedia")}
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.gif,.webp,.mp4,.webm,.mov"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void replace(f, false);
                }}
              />
            </label>
            <label>
              {tr("studio.soundtrack")}
              <input
                key={model.audio}
                type="file"
                accept=".mp3,.m4a,.ogg,.wav,.aac,.flac,.opus"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void replace(f, true);
                }}
              />
            </label>
          </div>
          <StudioLibraryAudio key={bot} bot={bot} value={model.audio} fr={fr} onPick={audio => update({ ...model, audio })} />
          <label className="studio-ai-label">
            <input
              type="checkbox"
              checked={!!model.aiLabel}
              onChange={(e) => {
                const { aiLabel: _drop, ...rest } = model;
                update(e.target.checked ? { ...rest, aiLabel: fr ? "fr" : "en" } : rest);
              }}
            />
            {tr("studio.showAiGeneratedVideo")}
          </label>
          {model.audio && (
            <div className="studio-pair">
              <label>
                {tr("studio.soundtrackStartS")}
                <input
                  className="input"
                  type="number"
                  min="0"
                  max={total}
                  step=".1"
                  value={model.offset}
                  onChange={(e) => {
                    const v = e.target.valueAsNumber;
                    if (v >= 0 && v <= MAX_PROJECT_SECONDS) update({ ...model, offset: v });
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={model.muted}
                  onChange={(e) => update({ ...model, muted: e.target.checked })}
                />
                {tr("studio.muteSoundtrack")}
              </label>
            </div>
          )}
          <button className="btn btn-primary" disabled={!dirty} onClick={() => void save()}>
            {tr("studio.saveVersion")}
          </button>
        </fieldset>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
