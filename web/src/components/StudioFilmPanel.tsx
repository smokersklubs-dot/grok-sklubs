import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { studioLooks } from "../../../server/src/studiopresets";
import { MAX_PROJECT_SECONDS } from "../../../server/src/studioclips";
import { StudioPresetPicker } from "./StudioPresetPicker";
import { StudioLibraryAudio } from "./StudioLibraryAudio";
import { StudioSoundSettings } from "./StudioSoundSettings";
import { StudioCredits } from "./StudioCredits";

const formats = ["vertical", "square", "wide"] as const;

/** Settings of the whole film: format, colour look, music, sound, the « Généré par IA » mention and the credits. */
export function StudioFilmPanel({ bot, story, fr, editable, busy, solo, onSolo, onChange, onMusicFile }: {
  bot: string; story: Story; fr: boolean; editable: boolean; busy: boolean; solo: string;
  onSolo: (speaker: string) => void; onChange: (story: Story) => void; onMusicFile: (file: File) => void;
}) {
  const total = duration(story);
  const speakers = Array.from(new Set(story.scenes.flatMap(c => c.speech ? [c.speech.speaker] : [])));
  return <div className="studio-panel studio-film-panel">
    {editable && <fieldset className="studio-panel-group" disabled={busy}>
      <StudioPresetPicker group="format" label={tr("studio.preset.format")} value={story.aspect} options={formats}
        labelOf={id => tr(`studio.format.${id}`)} onChange={aspect => aspect && onChange({ ...story, aspect })} />
      <StudioPresetPicker group="look" label={tr("studio.preset.look")} value={story.look ?? "neutral"} options={studioLooks}
        labelOf={id => tr(`studio.preset.look.${id}`)}
        onChange={look => { const { look: _old, ...rest } = story; onChange(look && look !== "neutral" ? { ...rest, look } : rest); }} />
    </fieldset>}
    <fieldset className="studio-panel-group" disabled={busy || !editable}>
      <legend>{tr("studio.film.music")}</legend>
      {story.audio ? <p className="studio-music-name">♪ {story.audio.split("/").pop()!.replace(/\.[a-z0-9]{2,4}$/i, "")}</p>
        : <p className="studio-picker-hint">{tr("studio.film.noMusic")}</p>}
      {editable && <div className="studio-actions">
        <label className="btn btn-small studio-file-pick">
          {tr("studio.film.importMusic")}
          <input key={story.audio} type="file" accept=".mp3,.m4a,.ogg,.wav,.aac,.flac,.opus"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onMusicFile(f); }} />
        </label>
      </div>}
      {editable && <StudioLibraryAudio key={bot} bot={bot} value={story.audio} fr={fr} onPick={audio => onChange({ ...story, audio })} />}
      {story.audio && editable && <div className="studio-pair">
        <label>
          {tr("studio.soundtrackStartS")}
          <input className="input" type="number" min="0" max={total} step=".1" value={story.offset}
            onChange={e => { const v = e.target.valueAsNumber; if (v >= 0 && v <= MAX_PROJECT_SECONDS) onChange({ ...story, offset: v }); }} />
        </label>
        <label className="studio-check">
          <input type="checkbox" checked={story.muted} onChange={e => onChange({ ...story, muted: e.target.checked })} />
          {tr("studio.muteSoundtrack")}
        </label>
      </div>}
    </fieldset>
    {editable && <StudioSoundSettings mix={story.mix} disabled={busy} onChange={mix => onChange({ ...story, mix })} />}
    {speakers.length > 1 && <div className="studio-voice-solo">
      {speakers.map(speaker => <button type="button" className="btn btn-small" key={speaker} aria-pressed={solo === speaker}
        title={tr("studio.soloVoice")} onClick={() => onSolo(solo === speaker ? "" : speaker)}>{tr("studio.soloShort", { name: speaker })}</button>)}
    </div>}
    {editable && <label className="studio-check studio-ai-label">
      <input type="checkbox" checked={!!story.aiLabel} disabled={busy}
        onChange={e => { const { aiLabel: _drop, ...rest } = story; onChange(e.target.checked ? { ...rest, aiLabel: fr ? "fr" : "en" } : rest); }} />
      {tr("studio.showAiGeneratedVideo")}
    </label>}
    <StudioCredits />
  </div>;
}
