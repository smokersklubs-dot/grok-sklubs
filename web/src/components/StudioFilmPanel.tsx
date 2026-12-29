import { Icon } from "./Icon";
import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { studioLooks } from "../../../server/src/studiopresets";
import { MAX_PROJECT_SECONDS } from "../../../server/src/studioclips";
import { StudioPresetPicker } from "./StudioPresetPicker";
import { StudioScore, type ScoreProject } from "./StudioScore";
import { StudioLibraryAudio } from "./StudioLibraryAudio";
import { StudioSoundSettings } from "./StudioSoundSettings";
import { StudioCredits } from "./StudioCredits";
import { platformSpecs } from "../../../server/src/studioplatforms";
import { StudioExportPreset } from "./StudioExportPreset";
import { StudioDucking } from "./StudioDucking";
import { StudioQualityCheck } from "./StudioQualityCheck";
import { StudioCutaways } from "./StudioCutaways";
import { StudioPacing } from "./StudioPacing";
import { StudioMultiExport } from "./StudioMultiExport";
import type { PlayerControl } from "./StudioPlayback";

const formats = ["vertical", "square", "wide", "portrait"] as const;

/** Settings of the whole film: format, colour look, music, sound, the « Généré par IA » mention and the credits. */
export function StudioFilmPanel({ bot, story, fr, editable, busy, solo, onSolo, onChange, onMusicFile, player, time, onSeek, exportTo, scoreProject, part = "all" }: {
  /** « music »: the soundtrack only (Audio › Musique); « look »: the film's look only (Couleur); « settings »: the rest. */
  part?: "all" | "music" | "look" | "settings";
  bot: string; story: Story; fr: boolean; editable: boolean; busy: boolean; solo: string;
  /** The saved project, for « Toutes les plateformes » (MP4 exports on the bot's desktop). */
  scoreProject?: ScoreProject;
  exportTo?: { name: string; version: number; thread?: number; dirty: boolean };
  onSolo: (speaker: string) => void; onChange: (story: Story) => void; onMusicFile: (file: File) => void;
  player: { current: PlayerControl | null }; time: number; onSeek: (time: number) => void;
}) {
  const cover = async (width: number, height: number) => {
    const blob = await player.current?.cover?.(time, width, height);
    if (!blob) throw Error("cover");
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = (story.title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 72) || "montage") + " - cover.jpg";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const total = duration(story);
  const speakers = Array.from(new Set(story.scenes.flatMap(c => c.speech ? [c.speech.speaker] : [])));
  const all = part === "all", music = all || part === "music", settings = all || part === "settings";
  if (part === "look") return <div className="studio-panel studio-film-panel">
    {editable && <fieldset className="studio-panel-group" disabled={busy}>
      <StudioPresetPicker group="look" label={tr("studio.preset.look")} value={story.look ?? "neutral"} options={studioLooks}
        labelOf={id => tr(`studio.preset.look.${id}`)}
        onChange={look => { const { look: _old, ...rest } = story; onChange(look && look !== "neutral" ? { ...rest, look } : rest); }} />
    </fieldset>}
  </div>;
  return <div className="studio-panel studio-film-panel">
    {settings && <>
    <StudioExportPreset story={story} editable={editable && !busy} onChange={onChange} onCover={cover} />
    {exportTo && <StudioMultiExport key={exportTo.name + "/" + exportTo.version} bot={bot} {...exportTo} story={story} player={player} time={time} />}
    {editable && <fieldset className="studio-panel-group" disabled={busy}>
      <StudioPresetPicker group="format" label={tr("studio.preset.format")} value={story.aspect} options={formats}
        labelOf={id => id === "portrait" ? tr("studio.format.vertical").replace("9:16", "4:5") : tr(`studio.format.${id}`)} onChange={aspect => {
          if (!aspect) return;
          const { platform, ...rest } = story;
          onChange(platform && platformSpecs[platform].aspect !== aspect ? { ...rest, aspect } : { ...story, aspect });
        }} />
      
      {all && <StudioPresetPicker group="look" label={tr("studio.preset.look")} value={story.look ?? "neutral"} options={studioLooks}
        labelOf={id => tr(`studio.preset.look.${id}`)}
        onChange={look => { const { look: _old, ...rest } = story; onChange(look && look !== "neutral" ? { ...rest, look } : rest); }} />}
    </fieldset>}
    </>}
    {music && <>
    <fieldset className="studio-panel-group studio-music" disabled={busy || !editable}>
      <legend>{tr("studio.film.music")}</legend>
      {story.audio ? <p className="studio-music-name"><Icon name="music" size={14} /> {story.audio.split("/").pop()!.replace(/\.[a-z0-9]{2,4}$/i, "")}</p>
        : !editable && <p className="studio-picker-hint">{tr("studio.film.noMusic")}</p>}
      {editable && <div className="studio-actions">
        <label className="btn btn-small studio-file-pick">
          {tr("studio.film.importMusic")}
          <input key={story.audio} type="file" accept=".mp3,.m4a,.ogg,.wav,.aac,.flac,.opus"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onMusicFile(f); }} />
        </label>
      </div>}
      {editable && scoreProject && <StudioScore key={bot + scoreProject.name + scoreProject.version} bot={bot}
        project={scoreProject} story={story} onChange={onChange} />}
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
    {editable && <StudioDucking story={story} onChange={onChange} />}
    {editable && <StudioSoundSettings mix={story.mix} disabled={busy} onChange={mix => onChange({ ...story, mix })} />}
    </>}
    {settings && <>
    <StudioQualityCheck story={story} player={player} editable={editable && !busy} onSeek={onSeek} onChange={onChange} />
    {editable && <StudioCutaways bot={bot} story={story} editable={!busy} time={time} onSeek={onSeek} onChange={onChange} />}
    {(editable || story.pace) && <StudioPacing bot={bot} story={story} editable={editable && !busy} onChange={onChange} />}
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
    </>}
  </div>;
}
