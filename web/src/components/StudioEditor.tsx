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
import { StudioRoughCut } from "./StudioRoughCut";
import { roughSource, validRoughReview } from "../../../server/src/studioroughcut";
import { StudioTimeline } from "./StudioTimeline";
import { StudioSoundSettings } from "./StudioSoundSettings";
import { validCaptionStyle, validStudioMix } from "../../../server/src/studioproductionsettings";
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
import "./StudioWorkspace.css";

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
  const [beforeCut, setBeforeCut] = useState<{ story: Story; dirty: boolean } | null>(null);
  const [seekRevision, setSeekRevision] = useState(0);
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
    setBeforeCut(null);
    setTime(0);
    setStory(null);
    setSavedVersion(version);
    fetch(preview + "studio.json", { credentials: "same-origin", signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error("Studio " + r.status);
        const s = await r.json();
        if (!validClips(s?.clips) || !validStory(s) || !validCaptions(s.captions, duration(s)) ||
          (s.roughCut !== undefined && !validRoughReview(s.roughCut, duration(s))) ||
          !validStudioMotion(s.motion, duration(s)) || !validStudioMix(s.mix) || !validCaptionStyle(s.captionStyle))
          throw Error(tr("studio.invalidProject"));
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
    setBeforeCut(null);
    setStory(next);
    setDirty(true);
    setTime((t) => Math.min(duration(next), t));
  };
  const previewAt = (seconds: number) => {
    setSeekRevision(revision => revision + 1);
    setTime(seconds);
  };
  const changeFraming = (aspect: Story["aspect"]) => update({
    ...model, aspect,
    clips: model.clips?.map(clip => clip.kind === "visual" && /^(?:rush-video|rough-visual-\d+)$/.test(clip.id)
      ? { ...clip, fit: "cover" } : clip),
  });
  const patch = (patch: Partial<Scene>) =>
    update({ ...model, scenes: model.scenes.map((v, i) => (i === shot.index ? { ...v, ...patch } : v)) });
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
      setError(tr("studio.subtitleInvalid"));
      return;
    }
    if (!validStudioMotion(model.motion, total)) {
      setError(tr("studio.motionInvalid"));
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
      setBeforeCut(null);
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
    <section className="studio-editor studio-workspace" aria-label={tr("studio.workspaceLabel")}>
      <StudioPlayback solo={speakers.includes(solo) ? solo : ""} story={story} bot={bot} time={time} onTime={setTime} seekRevision={seekRevision} browserExport={!mp4} />
      {(editable || mp4) && <div className="studio-workspace-actions">
        {editable && <button className={dirty ? "btn btn-primary" : "btn"} type="button"
          disabled={!dirty || busy} onClick={() => void save()}>
          {tr("studio.saveShort")}
        </button>}
        {beforeCut && <button className="btn btn-small" type="button" disabled={busy} onClick={() => {
          setStory(beforeCut.story);
          setDirty(beforeCut.dirty);
          setBeforeCut(null);
          previewAt(0);
        }}>{tr("studio.roughUndo")}</button>}
        {mp4 && <StudioMp4 key={name + "/" + savedVersion} bot={bot} name={name} version={savedVersion}
          dirty={dirty || busy} canNarrate={model.scenes.some(scene => scene.text.trim())} thread={thread} />}
      </div>}
      <StudioTimeline story={model} time={time} activeShot={shot.index} onSeek={previewAt} />
      {editable && mp4 && roughSource(model) && <StudioRoughCut key={name+"/"+savedVersion}
        story={model} bot={bot} project={name.slice("artifact-video-".length)} version={savedVersion}
        busy={busy} dirty={dirty} onSeek={previewAt} onApply={next => {
          update(next);
          setBeforeCut({story: model, dirty});
          previewAt(0);
        }} />}
      <div className="studio-workspace-tools">
        <StudioSubtitles story={story} onSeek={setTime}
          onStyle={editable && !busy ? captionStyle => update({ ...model, captionStyle }) : undefined}
          onEdit={editable && !busy ? captions => update({ ...model, captions }) : undefined} />
        {speakers.length > 1 && <div className="studio-voice-solo">
          {speakers.map(speaker => <button type="button" className="btn btn-small" key={speaker}
            aria-pressed={solo === speaker} title={tr("studio.soloVoice")}
            onClick={() => setSolo(solo === speaker ? "" : speaker)}>{speaker} · Solo</button>)}
        </div>}
      {mp4 && <StudioMotionEditor motion={story.motion} length={total} time={time} onSeek={setTime}
        onEdit={editable && !busy ? motion => update({ ...model, motion }) : undefined} />}
      </div>
      <StudioClips bot={bot} story={model} time={time} fr={fr} editable={editable} busy={busy}
        onBusy={setBusy} onSeek={setTime} onChange={clips => update({...model, clips})} />
      {editable && <StudioSoundSettings mix={model.mix} disabled={busy} onChange={mix => update({ ...model, mix })} />}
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
            setBeforeCut(null);
            setStory(current=>current && ({...current,scenes:current.scenes.map((scene,i)=>i===shot.index?{...scene,speech}:scene)}));
            setDirty(true);
          }}/>
          <div className="studio-pair">
            <label>{tr("studio.outputFormat")}
              <select className="input" value={model.aspect} onChange={event => changeFraming(event.target.value as Story["aspect"])}>
                <option value="wide">16:9</option>
                <option value="vertical">9:16</option>
                <option value="square">1:1</option>
              </select>
            </label>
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
        </fieldset>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
