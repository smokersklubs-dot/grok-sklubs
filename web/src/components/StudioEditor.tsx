import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { api, apiUpload, errText } from "../api";
import { duration, locate, validStory, type Scene, type Story } from "../lib/studioStory";
import { emptyHistory, FRAME, record, redo, removeItem, splitAt, undo, type History, type Selection } from "../lib/studioTimelineOps";
import { useStore } from "../store";
import type { Attachment } from "../types";
import { StudioMp4 } from "./StudioMp4";
import { StudioPlayback } from "./StudioPlayback";
import { StudioRoughCut } from "./StudioRoughCut";
import { roughSource, validRoughReview } from "../../../server/src/studioroughcut";
import { StudioTimeline } from "./StudioTimeline";
import { validCaptionStyle, validStudioMix } from "../../../server/src/studioproductionsettings";
import { StudioClips } from "./StudioClips";
import { validClips } from "../../../server/src/studioclips";
import { validCaptions } from "../../../server/src/studiocaptions";
import { StudioSubtitles } from "./StudioSubtitles";
import { StudioMotionEditor } from "./StudioMotionEditor";
import { StudioShotPanel } from "./StudioShotPanel";
import { StudioFilmPanel } from "./StudioFilmPanel";
import { validStudioMotion } from "../../../server/src/studiomotion";
import { ErrorNote, Loading } from "./ui";
import "./VideoStudio.css";
import "./Comfort.css";
import "./StudioWorkspace.css";

type Tab = "shot" | "text" | "layers" | "film";
const tabs: Tab[] = ["shot", "text", "layers", "film"];
const tabKey = { shot: "studio.panel.shot", text: "studio.panel.text", layers: "studio.panel.layers", film: "studio.panel.film" } as const;
const readSnap = () => { try { return localStorage.getItem("studio.snap") !== "0"; } catch { return true; } };
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/**
 * The video editor of a studio project: preview, multi-track timeline with undo/redo and keyboard shortcuts, and
 * the settings of the selected shot, texts, layers and film. Saving writes a new version of the same project format.
 */
export function StudioEditor({ bot, name, preview, version, editable, mp4, thread, onSaved }: {
  bot: string; name: string; preview: string; version: number;
  editable: boolean; mp4?: boolean; thread?: number; onSaved?: () => void;
}) {
  const fr = useStore((s) => s.locale === "fr");
  const [solo, setSolo] = useState("");
  const [beforeCut, setBeforeCut] = useState<{ story: Story; dirty: boolean } | null>(null);
  const [seekRevision, setSeekRevision] = useState(0);
  const [story, setStory] = useState<Story | null>(null),
    [time, setTime] = useState(0),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [savedVersion, setSavedVersion] = useState(version),
    [error, setError] = useState(""),
    [selection, setSelection] = useState<Selection | null>(null),
    [history, setHistory] = useState<History>(emptyHistory),
    [snapOn, setSnapOn] = useState(readSnap),
    [tab, setTab] = useState<Tab>("shot");
  const root = useRef<HTMLElement>(null);
  const player = useRef<{ toggle: () => void; stop: () => void } | null>(null);
  const lastEdit = useRef({ tag: "", at: 0 });
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    setError(""); setDirty(false); setBeforeCut(null); setTime(0); setStory(null); setSelection(null); setHistory(emptyHistory()); setSavedVersion(version);
    fetch(preview + "studio.json", { credentials: "same-origin", signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error(tr("studio.invalidProject"));
        const s = await r.json();
        if (!validClips(s?.clips) || !validStory(s) || !validCaptions(s.captions, duration(s)) ||
          (s.roughCut !== undefined && !validRoughReview(s.roughCut, duration(s))) ||
          !validStudioMotion(s.motion, duration(s)) || !validStudioMix(s.mix) || !validCaptionStyle(s.captionStyle))
          throw Error(tr("studio.invalidProject"));
        if (active) setStory(s);
      })
      .catch((e) => { if (active && e?.name !== "AbortError") setError(e instanceof TypeError ? tr("studio.invalidProject") : errText(e)); });
    return () => { active = false; abort.abort(); };
  }, [preview, version, fr]);

  const model = story;
  const total = model ? duration(model) : 0;
  const shot = model ? locate(model, time) : null;
  // A selected shot follows the playhead, so the preview, the timeline and the shot settings always agree.
  const current: Selection | null = selection?.kind === "shot" && shot ? { kind: "shot", index: shot.index } : selection;

  /** A change from a settings panel: one undo step (typing in the same field within a second stays one step). */
  const update = (next: Story, tag = "") => {
    if (!model) return;
    const now = Date.now();
    if (!tag || tag !== lastEdit.current.tag || now - lastEdit.current.at > 1000) setHistory(h => record(h, model));
    lastEdit.current = { tag, at: now };
    setBeforeCut(null); setStory(next); setDirty(true);
    setTime(t => Math.min(duration(next), t));
  };
  const commit = (next: Story, before: Story) => {
    setHistory(h => record(h, before)); lastEdit.current = { tag: "", at: 0 };
    setBeforeCut(null); setStory(next); setDirty(true); setTime(t => Math.min(duration(next), t));
  };
  const step = (fn: typeof undo) => {
    if (!model) return;
    const r = fn(history, model);
    if (!r) return;
    setHistory(r.history); setBeforeCut(null); setStory(r.story); setDirty(true); lastEdit.current = { tag: "", at: 0 };
    setTime(t => Math.min(duration(r.story), t));
  };
  /** Moves the playhead from outside the preview (timeline, rough-cut list): stops playback and redraws the frame. */
  const previewAt = (seconds: number) => {
    player.current?.stop();
    setSeekRevision(revision => revision + 1);
    setTime(seconds);
  };
  /** A new output format: rush clips fill the new frame instead of leaving bars. */
  const changeFraming = (next: Story): Story => !model || next.aspect === model.aspect ? next : {
    ...next,
    clips: next.clips?.map(clip => clip.kind === "visual" && /^(?:rush-video|rough-visual-\d+)$/.test(clip.id)
      ? { ...clip, fit: "cover" } : clip),
  };
  const select = (sel: Selection) => {
    setSelection(sel);
    setTab(sel.kind === "shot" ? "shot" : sel.kind === "clip" ? "layers" : sel.kind === "music" ? "film" : "text");
  };
  const split = () => {
    if (!model || !current) return;
    const r = splitAt(model, current, time);
    if (r) { commit(r.story, model); setSelection(r.selection); }
  };
  const remove = () => {
    if (!model || !current) return;
    const next = removeItem(model, current);
    if (next) { commit(next, model); setSelection(null); }
  };
  // Keyboard: Space plays, arrows step one frame (Shift: one second), Ctrl+Z / Ctrl+Shift+Z, Delete, S splits.
  // Only while the focus is in the editor (or nowhere), and never while typing in a field.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!model || typing(e.target)) return;
    const active = document.activeElement;
    if (active && active !== document.body && !root.current?.contains(active)) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === "z" && editable) { e.preventDefault(); step(e.shiftKey ? redo : undo); }
    else if (mod && key === "y" && editable) { e.preventDefault(); step(redo); }
    else if (mod || e.altKey) return;
    else if (e.key === " " && !(active instanceof HTMLButtonElement)) { e.preventDefault(); player.current?.toggle(); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (active instanceof HTMLInputElement) return;
      e.preventDefault(); player.current?.stop();
      const delta = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : FRAME);
      setTime(t => Math.max(0, Math.min(total, Math.round((t + delta) / FRAME) * FRAME)));
    } else if ((e.key === "Delete" || e.key === "Backspace") && editable && current) { e.preventDefault(); remove(); }
    else if (key === "s" && editable && current) { e.preventDefault(); split(); }
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  if (!model || !shot) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const patch = (p: Partial<Scene>, tag = "") => {
    const scenes = model.scenes.map((v, i) => {
      if (i !== shot.index) return v;
      const next: Scene = { ...v, ...p };
      for (const key of Object.keys(p) as (keyof Scene)[]) if (next[key] === undefined) delete next[key];
      return next;
    });
    update({ ...model, scenes }, tag && tag + ":" + shot.index);
  };
  const save = async () => {
    if (!validClips(model.clips) || !validStory(model)) { setError(tr("studio.checkShotsTimings")); return; }
    if (!validCaptions(model.captions, total)) { setError(tr("studio.subtitleInvalid")); return; }
    if (!validStudioMotion(model.motion, total)) { setError(tr("studio.motionInvalid")); return; }
    setError(""); setBusy(true);
    try {
      const saved = await api<{ version: number }>("POST", "/bots/" + bot + "/video-studio", {
        key: name.slice("artifact-video-".length), version: savedVersion, story: model,
      });
      setSavedVersion(saved.version); setBeforeCut(null); setDirty(false); onSaved?.();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  async function upload(file: File, use: (path: string) => void) {
    setBusy(true); setError("");
    try { use((await apiUpload<{ attachment: Attachment }>("/bots/" + bot + "/uploads", file)).attachment.path); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  const moveShot = (delta: number) => {
    const list = [...model.scenes], i = shot.index, j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ ...model, scenes: list });
    setTime(list.slice(0, j).reduce((n, c) => n + c.seconds, 0));
  };
  return (
    <section className="studio-editor studio-workspace" aria-label={tr("studio.workspaceLabel")} ref={root}>
      <div className="studio-grid">
      <div className="studio-stage-column">
        <StudioPlayback solo={model.scenes.some(c => c.speech?.speaker === solo) ? solo : ""} story={model} bot={bot} time={time} onTime={setTime}
          seekRevision={seekRevision} browserExport={!mp4} control={player} />
        {(editable || mp4) && <div className="studio-workspace-actions">
          {editable && <span className={"studio-save-state" + (dirty ? " is-dirty" : "")} role="status">{tr(dirty ? "studio.unsaved" : "studio.saved")}</span>}
          {editable && <button className={dirty ? "btn btn-primary" : "btn"} type="button" disabled={!dirty || busy} onClick={() => void save()}>
            {tr("studio.saveShort")}
          </button>}
          {beforeCut && <button className="btn btn-small" type="button" disabled={busy} onClick={() => {
            const { story: restored, dirty: wasDirty } = beforeCut;
            commit(restored, model); setDirty(wasDirty); previewAt(0);
          }}>{tr("studio.roughUndo")}</button>}
          {mp4 && <StudioMp4 key={name + "/" + savedVersion} bot={bot} name={name} version={savedVersion}
            dirty={dirty || busy} canNarrate={model.scenes.some(scene => scene.text.trim())} thread={thread} />}
        </div>}
        <ErrorNote>{error}</ErrorNote>
        {editable && mp4 && roughSource(model) && <StudioRoughCut key={name + "/" + savedVersion}
          story={model} bot={bot} project={name.slice("artifact-video-".length)} version={savedVersion}
          busy={busy} dirty={dirty} onSeek={previewAt} onApply={next => {
            // Applying the selected cuts is one undo step; « Annuler les coupes » stays available until the next change.
            commit(next, model); setSelection(null); setBeforeCut({ story: model, dirty }); previewAt(0);
          }} />}
      </div>
      <StudioTimeline story={model} bot={bot} time={time} selection={current} editable={editable && !busy}
        canUndo={history.past.length > 0} canRedo={history.future.length > 0} snapOn={snapOn}
        onSeek={previewAt} onSelect={select}
        onPreview={next => { setStory(next); setDirty(true); }} onCommit={commit}
        onUndo={() => step(undo)} onRedo={() => step(redo)} onSplit={split} onDelete={remove}
        onSnap={on => { setSnapOn(on); try { localStorage.setItem("studio.snap", on ? "1" : "0"); } catch { /* private mode */ } }} />
      <div className="studio-inspector">
        <div className="studio-tabs" role="tablist" aria-label={tr("studio.panel.tabs")}>
          {tabs.map(id => <button key={id} type="button" role="tab" id={"studio-tab-" + id} aria-selected={tab === id}
            aria-controls={"studio-pane-" + id} onClick={() => setTab(id)}>{tr(tabKey[id])}</button>)}
        </div>
        <div className="studio-pane" role="tabpanel" id={"studio-pane-" + tab} aria-labelledby={"studio-tab-" + tab}>
          {tab === "shot" && (editable
            ? <StudioShotPanel bot={bot} story={model} index={shot.index} fr={fr} version={version} busy={busy}
              onPatch={p => patch(p, Object.keys(p).join(","))} onReplace={f => void upload(f, media => patch({ media }))}
              onSpeech={speech => {
                // A take arrives after its recording: apply it to the montage as it is now, not as it was.
                const index = shot.index;
                setHistory(h => record(h, model)); setBeforeCut(null);
                setStory(cur => cur && { ...cur, scenes: cur.scenes.map((sc, i) => {
                  if (i !== index) return sc;
                  const { speech: _old, ...rest } = sc;
                  return speech ? { ...rest, speech } : rest;
                }) });
                setDirty(true);
              }} onMove={moveShot}
              onAdd={() => { update({ ...model, scenes: [...model.scenes, { text: "", seconds: 4, media: "", style: "editorial" }] }); setTime(total); }}
              onRemove={() => update({ ...model, scenes: model.scenes.filter((_, i) => i !== shot.index) })} />
            : <p className="studio-picker-hint">{tr("studio.shot.heading", { n: shot.index + 1, count: model.scenes.length })} · {shot.scene.text}</p>)}
          {tab === "text" && <div className="studio-panel">
            <StudioSubtitles story={model} onSeek={setTime}
              onStyle={editable && !busy ? captionStyle => update({ ...model, captionStyle }) : undefined}
              onEdit={editable && !busy ? captions => update({ ...model, captions }, "captions") : undefined} />
            {mp4 && <StudioMotionEditor motion={model.motion} length={total} time={time} onSeek={setTime}
              onEdit={editable && !busy ? motion => update(motion ? { ...model, motion } : (({ motion: _m, ...rest }) => rest)(model), "motion") : undefined} />}
          </div>}
          {tab === "layers" && <StudioClips bot={bot} story={model} time={time} fr={fr} editable={editable} busy={busy}
            selected={current?.kind === "clip" ? current.id : ""} onSelect={id => setSelection(id ? { kind: "clip", id } : null)}
            onBusy={setBusy} onSeek={setTime} onChange={clips => update(clips.length ? { ...model, clips } : (({ clips: _c, ...rest }) => rest)(model), "clips")} />}
          {tab === "film" && <StudioFilmPanel bot={bot} story={model} fr={fr} editable={editable} busy={busy} solo={solo} onSolo={setSolo}
            onChange={next => update(changeFraming(next), "film")} onMusicFile={f => void upload(f, audio => update({ ...model, audio }))} />}
        </div>
      </div>
      </div>
    </section>
  );
}
