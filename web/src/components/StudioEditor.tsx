import { registerArtifactChangeGuard } from "../lib/reactArtifact";
import { createVideoLeaveGuard,registerVideoActivity } from "../lib/videoLeaveGuard";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t as tr } from "../i18n";
import { apiUpload, errText } from "../api";
import { duration, fitWords, locate, validStory, type Scene, type Story } from "../lib/studioStory";
import { emptyHistory, FRAME, record, redo, span, splitAt, trimItem, undo, type History, type Selection } from "../lib/studioTimelineOps";
import { copyItems, duplicateItems, laneOf, nextStop, pasteItems, removeMany, setClipOff, extractSound, toggleMarker, allItems, type Board } from "../lib/studioTimelineEdit";
import { useStore } from "../store";
import type { Attachment } from "../types";
import { StudioMp4 } from "./StudioMp4";
import { StudioShare } from "./StudioShare";
import { StudioPlayback, type PlayerControl } from "./StudioPlayback";
import { StudioRoughCut } from "./StudioRoughCut";
import { roughSource, validRoughReview } from "../../../server/src/studioroughcut";
import { StudioTimeline, type QuickAdd, type Tool } from "./StudioTimeline";
import { StudioTopBar } from "./StudioTopBar";
import { Icon } from "./Icon";
import { StudioShortcuts } from "./StudioShortcuts";
import { StudioKeepVersion } from "./StudioKeepVersion";
import { StudioPhoneBar, StudioSheet, type BarAction } from "./StudioPhoneBar";
import { useStudioAutosave } from "./useStudioAutosave";
import { captionAt } from "../lib/studioQuickAdd";
import type { MenuItem } from "./StudioMenu";
import { validCaptionStyle, validStudioMix } from "../../../server/src/studioproductionsettings";
import { sourceSeconds, StudioClips } from "./StudioClips";
import { MAX_CLIPS, MAX_PROJECT_SECONDS, MAX_SHOTS, validClips, type StudioClip } from "../../../server/src/studioclips";
import { validCaptions } from "../../../server/src/studiocaptions";
import { StudioSubtitles } from "./StudioSubtitles";
import { StudioCaptionTranslation } from "./StudioCaptionTranslation";
import { StudioMotionEditor } from "./StudioMotionEditor";
import { StudioShotPanel } from "./StudioShotPanel";
import { StudioFilmPanel } from "./StudioFilmPanel";
import { studioTransitions } from "../../../server/src/studiopresets";
import { platformSpecs } from "../../../server/src/studioplatforms";
import { StudioCaptionsLibrary, StudioElements, StudioMusicLibrary, StudioLibrary, StudioLooksLibrary, StudioRail, StudioTextStyles, StudioTransitionsLibrary, type RailTool } from "./StudioLibrary";
import { StudioMediaBin, kindOf, type StudioUpload } from "./StudioMediaBin";
import { StudioKeyframes } from "./StudioKeyframes";
import { StudioWordCaptions } from "./StudioWordCaptions";
import { StudioClipTools } from "./StudioClipTools";
import { StudioGraphics, type GraphicsPart } from "./StudioGraphics";
import type { PresetCategory } from "../../../server/src/studiomotionpresets";
import { StudioPlanBoard } from "./StudioPlanBoard";
import { checkMontage } from "../lib/studioQuality";
import "./StudioFeatures.css";
import { StudioSplitter } from "./StudioSplitter";
import { useStudioLayout } from "./useStudioLayout";
import { validStudioMotion } from "../../../server/src/studiomotion";
import { ErrorNote, Loading } from "./ui";
import "./VideoStudio.css";
import "./Comfort.css";
import "./StudioWorkspace.css";
import "./StudioRoom.css";
import "./StudioControls.css";

type Tab = "plan" | "media" | "cuts" | "shot" | "text" | "layers" | "graphics" | "film";
import { newUuid } from "../lib/uuid";
const tabKey = { plan: "studio.panel.plan", media: "studio.panel.media", cuts: "studio.panel.cuts", shot: "studio.panel.shot", text: "studio.panel.text", layers: "studio.panel.layers", graphics: "studio.panel.graphics", film: "studio.panel.film" } as const;
const AUDIO = ".mp3,.wav,.m4a,.aac,.ogg,.flac,.opus", PICTURES = ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov";
const stored = (key: string, fallback: boolean) => { try { const v = localStorage.getItem(key); return v === null ? fallback : v === "1"; } catch { return fallback; } };
const keep = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? "1" : "0"); } catch { /* private mode */ } };
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const rounded = (n: number) => Math.round(n * 1000) / 1000;
/** What Ctrl+C copied, kept while the page is open (so it can be pasted into another montage too). */
let clipboard: Board | null = null;

/**
 * The video editor of a studio project, laid out like a desktop editing room: media bin (left), viewer (centre),
 * inspector (right) and a full-width multi-track timeline below, with bars to resize them; on a phone, the viewer,
 * the timeline and a bottom bar of tools. Undo/redo, keyboard shortcuts, markers and layer animation included.
 * It saves by itself (useStudioAutosave.ts) in the same project format, so the preview and the export stay identical.
 */
export function StudioEditor({ bot, name, preview, version, editable, mp4, thread, onSaved,artifactToken }: {
  bot: string; name: string; preview: string; version: number;
  editable: boolean; mp4?: boolean; thread?: number; onSaved?: () => void; artifactToken?:string;
}) {
  const fr = useStore((s) => s.locale === "fr");
  const [solo, setSolo] = useState("");
  const [beforeCut, setBeforeCut] = useState<Story | null>(null);
  const [seekRevision, setSeekRevision] = useState(0);
  const [story, setStory] = useState<Story | null>(null),
    [time, setTime] = useState(0),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [savedVersion, setSavedVersion] = useState(version),
    [exportOpen, setExportOpen] = useState(false),
    // The redesigned desktop (maquette « refonte premium »): the rail's tool, its sub-tab, and the inspector's tab.
    [railTool, setRailTool] = useState<RailTool | null>("media"),
    [libTab, setLibTab] = useState("music"),
    [inspTab, setInspTab] = useState(""),
    [baseVersion, setBaseVersion] = useState(version),
    [help, setHelp] = useState(false),
    [keeping, setKeeping] = useState(false),
    [sheet, setSheet] = useState<Tab | null>(null),
    // On a phone, « Texte » and « Son » open a sheet with their tools on top (CapCut-like) over the shot or film settings.
    [sheetTools, setSheetTools] = useState<"text" | "sound" | "effects" | null>(null),
    [recording, setRecording] = useState(false),
    [group, setGroup] = useState<"sound" | "text" | null>(null),
    [error, setError] = useState(""),
    [selection, setSelection] = useState<Selection[]>([]),
    [history, setHistory] = useState<History>(emptyHistory),
    [snapOn, setSnapOn] = useState(() => stored("studio.snap", true)),
    [ripple, setRipple] = useState(() => stored("studio.ripple", true)),
    [tool, setTool] = useState<Tool>("select"),
    [locked, setLocked] = useState<string[]>([]),
    [imported, setImported] = useState<string[]>([]),
    [uploads, setUploads] = useState<StudioUpload[]>([]),
    [playing, setPlaying] = useState(false),
    // On a computer the editor opens over the whole window (the full room: media, viewer, inspector, timeline), as
    // desktop editors do; the choice made with « Agrandir / Réduire » is remembered on this device.
    [maximized, setMaximized] = useState(() => stored("studio.room.max", typeof window !== "undefined" && window.innerWidth >= 1180
      && !!window.matchMedia?.("(pointer: fine)").matches)),
    [tab, setTab] = useState<Tab>("shot"),
    [binTab, setBinTab] = useState<"media" | "cuts">("media");
  const leaving=useRef({story,dirty,busy,recording});leaving.current={story,dirty,busy,recording};
  useEffect(()=>{if(!artifactToken)return;const read=()=>leaving.current;
    const off=registerArtifactChangeGuard(artifactToken,createVideoLeaveGuard(read,()=>tr("workflow.studio.discardConfirm"))),activityOff=registerVideoActivity(artifactToken,read);
    return ()=>{off();activityOff();};
  },[artifactToken]);
  const root = useRef<HTMLElement>(null);
  const player = useRef<PlayerControl | null>(null);
  const lastEdit = useRef({ tag: "", at: 0 });
  const shuttle = useRef<{ rate: number; frame: number; last: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null), picking = useRef<QuickAdd>("media");
  /** Versions this editor saved itself: when the page hands one back, the montage on screen is already it. */
  const ownSaves = useRef(new Set<number>());
  const loaded = useRef(false), unsaved = useRef(false);
  /** The montage on screen, kept in the undo history when another version (the bot's) replaces it. */
  const shown = useRef<{ at: string; story: Story } | null>(null);
  const { mode: layout, landscape, sizes: layoutSizes, resize, style: sizesStyle } = useStudioLayout(root);
  useEffect(() => {
    // Our own save coming back, or another version arriving while edits are not written yet: keep the montage on
    // screen (never drop work; its autosave then says that another version was saved, with a way to retry).
    if (loaded.current && (ownSaves.current.has(version) || unsaved.current)) return;
    let active = true;
    const abort = new AbortController();
    loaded.current = false;
    const previous = shown.current?.at === preview ? shown.current.story : null;
    setError(""); setDirty(false); setBeforeCut(null); setStory(null); setSelection([]); setHistory(emptyHistory()); setSavedVersion(version); setBaseVersion(version);
    if (!previous) setTime(0);
    fetch(preview + "studio.json", { credentials: "same-origin", signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error(tr("studio.invalidProject"));
        const s = await r.json();
        if (!validClips(s?.clips) || !validStory(s) || !validCaptions(s.captions, duration(s)) ||
          (s.roughCut !== undefined && !validRoughReview(s.roughCut, duration(s))) ||
          !validStudioMotion(s.motion, duration(s)) || !validStudioMix(s.mix) || !validCaptionStyle(s.captionStyle))
          throw Error(tr("studio.invalidProject"));
        if (!active) return;
        loaded.current = true; setStory(s);
        if (s.plan && !previous) setTab("plan"); // a draft made from a plan opens on its storyboard
        // Another version arrived (the bot edited the montage): « Annuler » brings back the one that was on screen.
        if (previous && JSON.stringify(previous) !== JSON.stringify(s)) setHistory(record(emptyHistory(), previous));
        setTime(t => Math.min(duration(s), t));
      })
      .catch((e) => { if (active && e?.name !== "AbortError") setError(e instanceof TypeError ? tr("studio.invalidProject") : errText(e)); });
    return () => { active = false; abort.abort(); };
  }, [preview, version, fr]);
  useEffect(() => () => { if (shuttle.current) cancelAnimationFrame(shuttle.current.frame); }, []);

  unsaved.current = dirty;
  if (story) shown.current = { at: preview, story };
  const model = story;
  const total = model ? duration(model) : 0;
  const shot = model ? locate(model, time) : null;
  // A selected shot follows the playhead, so the preview, the timeline and the shot settings always agree.
  const primary = selection.at(-1) ?? null;
  const current: Selection | null = primary?.kind === "shot" && shot && selection.length === 1 ? { kind: "shot", index: shot.index } : primary;
  const chosen: Selection[] = current && selection.length === 1 ? [current] : selection;
  const rough = !!(editable && mp4 && model && roughSource(model));
  const free = (list: Selection[]) => list.filter(s => !locked.includes(laneOf(s)));

  /** A change from a settings panel: one undo step (typing in the same field within a second stays one step). */
  const update = (next: Story, tag = "") => {
    if (!model) return;
    const now = Date.now();
    if (!tag || tag !== lastEdit.current.tag || now - lastEdit.current.at > 1000) setHistory(h => record(h, model));
    lastEdit.current = { tag, at: now };
    setBeforeCut(null); setStory(fitWords(next)); setDirty(true);
    setTime(t => Math.min(duration(next), t));
  };
  const commit = (next: Story, before: Story) => {
    setHistory(h => record(h, before)); lastEdit.current = { tag: "", at: 0 };
    setBeforeCut(null); setStory(fitWords(next)); setDirty(true); setTime(t => Math.min(duration(next), t));
  };
  const step = (fn: typeof undo) => {
    if (!model) return;
    const r = fn(history, model);
    if (!r) return;
    setHistory(r.history); setBeforeCut(null); setStory(r.story); setDirty(true); lastEdit.current = { tag: "", at: 0 };
    setSelection([]); setTime(t => Math.min(duration(r.story), t));
  };
  const stopShuttle = () => { if (shuttle.current) { cancelAnimationFrame(shuttle.current.frame); shuttle.current = null; } };
  /** Moves the playhead from outside the preview (timeline, rough-cut list): stops playback and redraws the frame. */
  const previewAt = (seconds: number) => {
    stopShuttle(); player.current?.stop();
    setSeekRevision(revision => revision + 1);
    setTime(Math.max(0, Math.min(total, seconds)));
  };
  /** J / L: play the picture backwards or fast forwards (without sound), each press doubling the speed. */
  const runShuttle = (rate: number) => {
    stopShuttle(); player.current?.stop();
    const run = { rate, frame: 0, last: performance.now() };
    shuttle.current = run;
    const tick = (now: number) => {
      // The first frame's time can be slightly older than the start: never step backwards in time.
      const dt = Math.max(0, now - run.last) / 1000;
      run.last = Math.max(run.last, now);
      setTime(t => {
        const n = Math.max(0, Math.min(total, t + run.rate * dt));
        if ((run.rate < 0 && n <= 0) || (run.rate > 0 && n >= total)) stopShuttle();
        return n;
      });
      if (shuttle.current === run) run.frame = requestAnimationFrame(tick);
    };
    run.frame = requestAnimationFrame(tick);
  };
  /** A new output format: rush clips fill the new frame instead of leaving bars. */
  const changeFraming = (next: Story): Story => !model || next.aspect === model.aspect ? next : {
    ...next,
    clips: next.clips?.map(clip => clip.kind === "visual" && /^(?:rush-video|rough-visual-\d+)$/.test(clip.id)
      ? { ...clip, fit: "cover" } : clip),
  };
  const select = (list: Selection[]) => {
    setSelection(list);
    if (list.length) setGroup(null);
    const sel = list.at(-1);
    if (!sel || list.length > 1) return;
    const next: Tab = sel.kind === "shot" ? "shot" : sel.kind === "clip" ? "layers" : sel.kind === "music" ? "film" : "text";
    if (layout !== "phone" || tab !== "media") setTab(next);
  };
  const autosave = useStudioAutosave({
    bot, name, story: model, dirty, editable, version: baseVersion,
    check: s => !validClips(s.clips) || !validStory(s) ? tr("studio.checkShotsTimings")
      : !validCaptions(s.captions, duration(s)) ? tr("studio.subtitleInvalid")
        : !validStudioMotion(s.motion, duration(s)) ? tr("studio.motionInvalid") : "",
    onSaved: v => { ownSaves.current.add(v); setSavedVersion(v); onSaved?.(); },
    onClean: () => setDirty(false),
  });
  const split = (sel: Selection | null = current, at = time) => {
    if (!model || !sel || locked.includes(laneOf(sel))) return;
    const r = splitAt(model, sel, at);
    if (r) { commit(r.story, model); setSelection([r.selection]); }
  };
  const remove = (withRipple = ripple) => {
    if (!model) return;
    const next = removeMany(model, free(chosen), withRipple);
    if (next) { commit(next, model); setSelection([]); }
  };
  const copy = () => { if (model) clipboard = copyItems(model, chosen) ?? clipboard; };
  const paste = () => {
    if (!model || !clipboard) return;
    const r = pasteItems(model, clipboard, time);
    if (r) { commit(r.story, model); setSelection(r.selection); }
    else setError(tr("studio.tl.pasteNoRoom"));
  };
  /** Voice-over: record the microphone from the playhead; on stop the take becomes a free sound track at that moment. */
  const recorder = useRef<MediaRecorder | null>(null);
  const voiceOver = async () => {
    if (recorder.current) { recorder.current.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError(tr("studio.voice.unsupported")); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { setError(tr("studio.voice.denied")); return; }
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find(t => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), parts: Blob[] = [], at = time;
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop()); recorder.current = null; setRecording(false);
      const mime = rec.mimeType || type || "audio/webm", ext = mime.includes("mp4") ? "m4a" : "webm";
      if (!parts.length) return;
      void upload(new File(parts, `voix-off-${Date.now()}.${ext}`, { type: mime }), path => void place(path, "clip", at));
    };
    recorder.current = rec; rec.start(); setRecording(true); setError("");
  };
  useEffect(() => () => { if (recorder.current?.state === "recording") recorder.current.stop(); }, []);
  /** Q / W: trims the start / the end of the selected item to the playhead (when the playhead is inside it). */
  const trimTo = (edge: "start" | "end") => {
    if (!model || !current || locked.includes(laneOf(current))) return;
    const where = span(model, current);
    if (where && time > where.start + 0.05 && time < where.end - 0.05)
      commit(trimItem(model, current, edge, edge === "start" ? time - where.start : time - where.end), model);
  };
  const duplicate = () => {
    if (!model) return;
    const r = duplicateItems(model, chosen);
    if (r) { commit(r.story, model); setSelection(r.selection); }
  };
  async function upload(file: File, use: (path: string) => void) {
    // Each file shows in the bin while it is sent (« Envoi · 64 % », then « Préparation… »); the editor stays usable.
    const id = newUuid();
    setUploads(list => [...list, { id, name: file.name, percent: 0 }]);
    setError("");
    try {
      const sent = await apiUpload<{ attachment: Attachment }>("/bots/" + bot + "/uploads", file,
        percent => setUploads(list => list.map(u => u.id === id ? { ...u, percent } : u)));
      use(sent.attachment.path);
    } catch (e) { setError(errText(e)); } finally { setUploads(list => list.filter(u => u.id !== id)); }
  }
  /** Put a file of the bin on the timeline: a picture or a video as a new shot, a sound (or a layer) as a free track. */
  async function place(path: string, as: "shot" | "clip", at: number) {
    if (!model) return;
    const kind = kindOf(path);
    if (!kind) return;
    setBusy(true); setError("");
    try {
      const seconds = await sourceSeconds(bot, path);
      if (as === "shot" && kind !== "sound") {
        const room = MAX_PROJECT_SECONDS - model.scenes.reduce((n, c) => n + c.seconds, 0);
        const length = rounded(Math.min(60, room, kind === "image" ? 4 : seconds));
        if (model.scenes.length >= MAX_SHOTS || length < 0.5) { setError(tr("studio.bin.noRoom")); return; }
        const where = locate(model, Math.min(at, total - 1e-6));
        const index = at >= where.start + where.scene.seconds / 2 ? where.index + 1 : where.index;
        const scene: Scene = { text: "", seconds: length, media: path, style: "capture" };
        const scenes = [...model.scenes.slice(0, index), scene, ...model.scenes.slice(index)];
        commit({ ...model, scenes }, model);
        setSelection([{ kind: "shot", index }]);
        previewAt(scenes.slice(0, index).reduce((n, c) => n + c.seconds, 0));
        return;
      }
      const start = rounded(Math.min(at, MAX_PROJECT_SECONDS - 0.04));
      const clip: StudioClip = { id: newUuid(), kind: kind === "sound" ? "audio" : "visual", name: path.split("/").pop()!.slice(0, 100), path,
        start, inPoint: 0, outPoint: rounded(Math.max(0.04, Math.min(seconds, MAX_PROJECT_SECONDS - start))) };
      const clips = [...(model.clips ?? []), clip];
      if (clips.length > MAX_CLIPS || !validClips(clips)) { setError(tr("studio.bin.noRoom")); return; }
      commit({ ...model, clips }, model);
      setSelection([{ kind: "clip", id: clip.id }]);
    } catch { setError(tr("studio.couldNotReadDuration")); } finally { setBusy(false); }
  }

  // Keyboard: Space plays, J/K/L shuttle, arrows step one frame (Shift: one second), ↑/↓ jump between cuts and markers,
  // Home/End, S splits, M marks, V/C pick the tool, N snaps, Ctrl+Z/Y, Ctrl+C/V/D/A, Delete (Shift: closes the gap).
  // Only while the focus is in the editor (or nowhere), and never while typing in a field.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!model || e.defaultPrevented || typing(e.target)) return;
    const active = document.activeElement;
    if (active && active !== document.body && !root.current?.contains(active)) return;
    if (active?.getAttribute("role") === "separator") return; // its arrows, Home and End resize the panels
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    const take = () => e.preventDefault();
    if (e.key === "Escape" && maximized) { take(); setMaximized(false); keep("studio.room.max", false); return; }
    if (e.key === "?" && !mod) { take(); setHelp(h => !h); return; }
    if (mod && !e.altKey) {
      if (key === "s" && editable) { take(); void autosave.flush(); return; }
      if (key === "z" && editable) { take(); step(e.shiftKey ? redo : undo); }
      else if (key === "y" && editable) { take(); step(redo); }
      else if (key === "c" && selection.length) { take(); copy(); }
      else if (key === "x" && editable && selection.length) { take(); copy(); remove(); }
      else if (key === "v" && editable && clipboard) { take(); paste(); }
      else if (key === "d" && editable && selection.length) { take(); duplicate(); }
      else if (key === "a") { take(); setSelection(allItems(model)); }
      return;
    }
    if (e.altKey) return;
    const button = active instanceof HTMLButtonElement || active instanceof HTMLInputElement;
    if (e.key === " " && !button) { take(); stopShuttle(); player.current?.toggle(); }
    else if (key === "k") { take(); stopShuttle(); player.current?.stop(); }
    else if (key === "l") { take(); const r = shuttle.current?.rate ?? 0; if (r > 0) runShuttle(Math.min(8, r * 2)); else if (playing) runShuttle(2); else player.current?.toggle(); }
    else if (key === "j") { take(); const r = shuttle.current?.rate ?? 0; runShuttle(r < 0 ? Math.max(-8, r * 2) : -1); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (active instanceof HTMLInputElement) return;
      take();
      const delta = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : FRAME);
      previewAt(Math.round((time + delta) / FRAME) * FRAME);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      take(); previewAt(nextStop(model, time, e.key === "ArrowUp" ? -1 : 1));
    } else if (e.key === "Home") { take(); previewAt(0); }
    else if (e.key === "End") { take(); previewAt(total); }
    else if ((e.key === "Delete" || e.key === "Backspace") && editable && selection.length) { take(); remove(e.shiftKey ? true : ripple); }
    else if (key === "s" && editable && current) { take(); split(); }
    else if ((key === "q" || key === "w") && editable && current) { take(); trimTo(key === "q" ? "start" : "end"); }
    else if (key === "m" && editable) { take(); update(toggleMarker(model, time)); }
    else if (key === "v" && editable) { take(); setTool("select"); }
    else if ((key === "c" || key === "b") && editable) { take(); setTool("razor"); }
    else if (key === "n" && editable) { take(); setSnapOn(on => { keep("studio.snap", !on); return !on; }); }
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
  const moveShot = (delta: number) => {
    const list = [...model.scenes], i = shot.index, j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ ...model, scenes: list });
    setTime(list.slice(0, j).reduce((n, c) => n + c.seconds, 0));
  };
  const toggleTrack = (lane: string, id?: string) => {
    const clip = id && model.clips?.find(c => c.id === id);
    if (clip) commit(setClipOff(model, clip.id, !clip.off), model);
    else if (lane === "music") commit({ ...model, muted: !model.muted }, model);
  };

  const bin = <StudioMediaBin bot={bot} story={model} editable={editable} busy={busy} imported={imported} uploads={uploads} compact={layout !== "phone"}
    onImport={f => void upload(f, path => setImported(list => [path, ...list.filter(p => p !== path)]))}
    onAdd={path => void place(path, kindOf(path) === "sound" ? "clip" : "shot", kindOf(path) === "sound" ? time : shot.start + shot.scene.seconds)} />;
  const cuts = rough && <StudioRoughCut key={name + "/" + savedVersion}
    story={model} bot={bot} project={name.slice("artifact-video-".length)} version={savedVersion}
    busy={busy} dirty={dirty} onSeek={previewAt} onApply={next => {
      // Applying the selected cuts is one undo step; « Annuler les coupes » stays available until the next change.
      commit(next, model); setSelection([]); setBeforeCut(model); previewAt(0);
    }} />;
  const side = layout === "wide", phone = layout === "phone";
  const tabs: Tab[] = [...(side ? [] : ["media" as const]), ...(rough && !side ? ["cuts" as const] : []), "shot", "text", "layers", "graphics", "film"];
  if (model.plan) tabs.unshift("plan");
  const shownTab: Tab = phone ? sheet ?? "shot" : tabs.includes(tab) ? tab : "shot";
  const shotPane = (editable
      ? <StudioShotPanel bot={bot} story={model} index={shot.index} time={time} fr={fr} version={version} busy={busy}
        onAmethyst={() => commit({ ...model, scenes: model.scenes.map(s => ({ ...s, technique: "amethyst" })) }, model)}
        onPatch={p => patch(p, Object.keys(p).join(","))} onReplace={f => void upload(f, media => patch({ media, track: undefined }))}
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
      : <p className="studio-picker-hint">{tr("studio.shot.heading", { n: shot.index + 1, count: model.scenes.length })} · {shot.scene.text}</p>);
  const textPane = <div className="studio-panel">
      <StudioSubtitles story={model} onSeek={previewAt}
        onStyle={editable && !busy ? captionStyle => update({ ...model, captionStyle }) : undefined}
        onEdit={editable && !busy ? captions => { const {words: _words, wordStyle: _wordStyle, ...rest} = model; update({...rest, captions}, "captions"); } : undefined} />
      {editable && mp4 && !!model.captions?.length && <StudioCaptionTranslation bot={bot} project={name.slice("artifact-video-".length)} version={savedVersion} dirty={dirty || busy} captions={model.captions} duration={total} onApply={captions => { const {words: _words, wordStyle: _wordStyle, ...rest} = model; update({...rest, captions}, "caption-translation"); }} />}
      <StudioWordCaptions story={model} time={time} editable={editable && !busy} onSeek={previewAt} onChange={(next, tag) => update(next, tag)} />
      {mp4 && <StudioMotionEditor motion={model.motion} length={total} time={time} onSeek={previewAt}
        onEdit={editable && !busy ? motion => update(motion ? { ...model, motion } : (({ motion: _m, ...rest }) => rest)(model), "motion") : undefined} />}
    </div>;
  const layersPane = <div className="studio-panel">
      <StudioClips bot={bot} story={model} time={time} fr={fr} editable={editable} busy={busy}
        selected={current?.kind === "clip" ? current.id : ""} onSelect={id => setSelection(id ? [{ kind: "clip", id }] : [])}
        onBusy={setBusy} onSeek={previewAt} onChange={clips => update(clips.length ? { ...model, clips } : (({ clips: _c, ...rest }) => rest)(model), "clips")} />
      {current?.kind === "clip" && editable && (() => {
        const selectedClip = model.clips?.find(c => c.id === current.id);
        return selectedClip && <StudioClipTools key={selectedClip.id} bot={bot} story={model} clip={selectedClip} time={time} source={() => player.current?.source?.(selectedClip.id)}
          onChange={(next, tag) => update(next, tag)} onSeek={previewAt} onBusy={setBusy} />;
      })()}
      {current?.kind === "clip" && <StudioKeyframes story={model} id={current.id} time={time} editable={editable && !busy}
        onChange={(next, tag) => update(next, tag)} onSeek={previewAt} />}
    </div>;
  const planPane = model.plan && <StudioPlanBoard bot={bot} name={name} story={model} version={baseVersion} dirty={dirty || busy}
      editable={editable} thread={thread} onSeek={previewAt} onApplied={(next, v) => {
        // A board action is saved by the server as a new version: show it as the saved montage.
        ownSaves.current.add(v); setSavedVersion(v); setBaseVersion(v); setStory(next); setDirty(false); onSaved?.();
      }} />;
  const selectedTitle = current?.kind === "caption" ? model.captions?.[current.index]?.text ?? ""
    : current?.kind === "motion" ? model.motion?.title ?? ""
    : current?.kind === "clip" ? model.clips?.find(c => c.id === current.id)?.name ?? ""
    : current?.kind === "music" ? (model.audio.split("/").pop() ?? "").replace(/\.[a-z0-9]{2,4}$/i, "") : "";
  const pane = <div className="studio-pane" role={phone ? undefined : "tabpanel"} id={"studio-pane-" + shownTab} aria-labelledby={phone ? undefined : "studio-tab-" + shownTab}>
    {shownTab === "media" && bin}
    {shownTab === "cuts" && cuts}
    {shownTab === "shot" && shotPane}
    {shownTab === "text" && textPane}
    {shownTab === "layers" && layersPane}
    {shownTab === "plan" && planPane}
    {shownTab === "graphics" && <StudioGraphics story={model} time={time} editable={editable} busy={busy}
      clipId={current?.kind === "clip" ? current.id : undefined} onChange={update} onSeek={previewAt} />}
    {shownTab === "film" && <StudioFilmPanel scoreProject={{ name, version: savedVersion, dirty: dirty || busy }} bot={bot} story={model} fr={fr} editable={editable} busy={busy} solo={solo} onSolo={setSolo}
      onChange={next => update(changeFraming(next), "film")} onMusicFile={f => void upload(f, audio => update({ ...model, audio }))}
      player={player} time={time} onSeek={previewAt} exportTo={mp4 ? { name, version: savedVersion, thread, dirty: dirty || busy } : undefined} />}
  </div>;
  /** The quick « + » buttons: a picture or video becomes a shot after the current one, a sound a new track at the playhead. */
  const quickAdd = (what: QuickAdd) => {
    if (what === "text") {
      const r = captionAt(model, time, tr("studio.add.newText"));
      if (!r) { setError(tr("studio.add.noRoomText")); return; }
      commit(r.story, model); setSelection([{ kind: "caption", index: r.index }]);
      if (phone) setSheet("text"); else setTab("text");
      return;
    }
    if (what === "media" && phone) { setSheet("media"); return; }
    picking.current = what;
    if (picker.current) { picker.current.accept = what === "media" ? PICTURES : AUDIO; picker.current.click(); }
  };
  const picked = (file: File) => {
    const what = picking.current;
    void upload(file, path => {
      setImported(list => [path, ...list.filter(p => p !== path)]);
      if (what === "music") update({ ...model, audio: path });
      else void place(path, what === "sound" ? "clip" : "shot", what === "sound" ? time : shot.start + shot.scene.seconds);
    });
  };
  const tabBar = <div className="studio-tabs" role="tablist" aria-label={tr("studio.panel.tabs")}>
    {tabs.map(id => <button key={id} type="button" role="tab" id={"studio-tab-" + id} aria-selected={shownTab === id}
      aria-controls={"studio-pane-" + id} onClick={() => setTab(id)}><span>{tr(tabKey[id])}</span></button>)}
  </div>;
  const viewer = <div className="studio-viewer">
    <StudioPlayback solo={model.scenes.some(c => c.speech?.speaker === solo) ? solo : ""} story={model} bot={bot} time={time} onTime={setTime}
      seekRevision={seekRevision} browserExport={!mp4} control={player} onPlaying={setPlaying}
      desk={layout !== "phone"} cuts={model.scenes.map((_, i) => model.scenes.slice(0, i).reduce((n, c) => n + c.seconds, 0))}
      extra={phone && editable ? <button type="button" className="studio-player-key" onClick={() => step(undo)} disabled={!history.past.length}
        aria-label={tr("studio.tl.undo")} title={tr("studio.tl.undo")}><Icon name="undo" size={18} /></button> : undefined} />
  </div>;
  const timeline = <StudioTimeline story={model} bot={bot} time={time} selection={chosen} editable={editable && !busy} playing={playing}
    snapOn={snapOn} ripple={ripple} tool={tool} locked={locked} phone={phone}
    onSeek={previewAt} onSelect={select}
    onPreview={next => { setStory(next); setDirty(true); }} onCommit={commit}
    onSplit={(sel, at) => split(sel ?? current, at ?? time)} onDelete={() => remove()}
    onSnap={on => { setSnapOn(on); keep("studio.snap", on); }} onRipple={on => { setRipple(on); keep("studio.ripple", on); }}
    onTool={setTool} onMarker={() => update(toggleMarker(model, time))}
    onLock={lane => setLocked(list => list.includes(lane) ? list.filter(l => l !== lane) : [...list, lane])}
    onToggleTrack={toggleTrack} onAdd={editable ? quickAdd : undefined}
    onDropMedia={(path, tone, at) => void place(path, kindOf(path) !== "sound" && (tone === "picture" || tone === "") ? "shot" : "clip", at)}
    onTrim={trimTo}
    onTransition={(index, transition) => {
      if (!(studioTransitions as readonly string[]).includes(transition) || !model.scenes[index]) return;
      commit({ ...model, scenes: model.scenes.map((scene, i) => i === index ? { ...scene, transition: transition as typeof scene.transition } : scene) }, model);
      // Show that shot: its panel (which follows the playhead) now has the transition.
      setSelection([{ kind: "shot", index }]);
      previewAt(model.scenes.slice(0, index).reduce((sum, scene) => sum + scene.seconds, 0));
    }} />;
  const applyTransition = (index: number, transition: string) => {
    if (!(studioTransitions as readonly string[]).includes(transition) || !model.scenes[index]) return;
    commit({ ...model, scenes: model.scenes.map((scene, i) => i === index ? { ...scene, transition: transition as typeof scene.transition } : scene) }, model);
    setSelection([{ kind: "shot", index }]);
    previewAt(model.scenes.slice(0, index).reduce((sum, scene) => sum + scene.seconds, 0));
  };
  const graphics = (parts: GraphicsPart[], categories?: readonly PresetCategory[], gallery = false) => <StudioGraphics story={model} time={time} editable={editable} busy={busy}
    clipId={current?.kind === "clip" ? current.id : undefined} onChange={update} onSeek={previewAt} parts={parts} categories={categories} gallery={gallery} />;
  const filmPart = (part: "music" | "look" | "settings") => <StudioFilmPanel part={part} scoreProject={{ name, version: savedVersion, dirty: dirty || busy }} bot={bot} story={model} fr={fr} editable={editable} busy={busy} solo={solo} onSolo={setSolo}
    onChange={next => update(changeFraming(next), "film")} onMusicFile={f => void upload(f, audio => update({ ...model, audio }))}
    player={player} time={time} onSeek={previewAt} exportTo={mp4 ? { name, version: savedVersion, thread, dirty: dirty || busy } : undefined} />;
  const audioTabs = [{ id: "music", label: tr("studio.lib.music") }, { id: "sounds", label: tr("studio.lib.sounds") }, { id: "voice", label: tr("studio.lib.voice") }];
  const library = railTool && !phone && <StudioLibrary tool={railTool} tabs={railTool === "audio" ? audioTabs : undefined} tab={libTab} onTab={setLibTab}>
    {railTool === "media" && bin}
    {railTool === "audio" && (libTab === "sounds"
      ? <StudioMediaBin bot={bot} story={model} editable={editable} busy={busy} imported={imported} uploads={uploads} only="sound"
        onImport={f => void upload(f, path => setImported(list => [path, ...list.filter(p => p !== path)]))} onAdd={path => void place(path, "clip", time)} />
      : libTab === "voice" ? <div className="studio-lib-section">
        <div className="studio-lib-voice">
          <div className="studio-lib-voice-head"><span aria-hidden="true"><Icon name="mic" size={16} /></span>
            <strong>{tr("studio.lib.mic")}</strong></div>
          <button type="button" className={"btn " + (recording ? "is-danger" : "btn-primary")} disabled={!editable} onClick={() => void voiceOver()}>
            {tr(recording ? "studio.voice.stop" : "studio.lib.record")}</button>
        </div>
      </div>
      : <div className="studio-lib-section">
        <StudioMusicLibrary bot={bot} story={model} editable={editable && !busy} onUse={audio => update({ ...model, audio }, "film")} />
        {filmPart("music")}
      </div>)}
    {railTool === "text" && <div className="studio-lib-section">
      {editable && <button type="button" className="btn studio-lib-add" onClick={() => quickAdd("text")}><Icon name="text" size={15} />{tr("studio.lib.addText")}</button>}
      <StudioTextStyles story={model} time={time} editable={editable && !busy} onChange={next => update(next, "gfx")} />
      {graphics(["presets", "layers"])}
    </div>}
    {railTool === "elements" && <>
      <StudioElements story={model} time={time} editable={editable} busy={busy} onChange={next => update(next, "gfx")}
        onLogo={f => void upload(f, path => { setImported(list => [path, ...list.filter(p => p !== path)]); void place(path, "clip", time); })} />
      {graphics(["layers", "brand"])}
    </>}
    {railTool === "effects" && graphics(["effects"], undefined, true)}
    {railTool === "transitions" && <StudioTransitionsLibrary bot={bot} story={model} time={time} editable={editable && !busy} onApply={applyTransition} />}
    {railTool === "color" && <StudioLooksLibrary bot={bot} story={model} editable={editable && !busy} onChange={next => update(next, "film")} />}
    {railTool === "captions" && <div className="studio-lib-section">
      <StudioCaptionsLibrary story={model} editable={editable && !busy} onChange={next => update(next, "captions")} onSeek={previewAt} />
      {textPane}
    </div>}
  </StudioLibrary>;
  // The inspector follows the selection: a shot, a text, a layer or sound, the music; with nothing chosen, the film.
  const selKind = current?.kind ?? null;
  const inspector: { chip: string; title: string; tabs: { id: string; label: string; node: ReactNode }[] } =
    selKind === "shot" ? { chip: tr("studio.insp.shot"), title: tr("studio.shot.heading", { n: shot.index + 1, count: model.scenes.length }),
      tabs: [{ id: "shot", label: tr("studio.insp.style"), node: shotPane }, { id: "fx", label: tr("studio.insp.effects"), node: graphics(["effects"]) }] }
    : selKind === "caption" || selKind === "motion" ? { chip: tr("studio.insp.text"), title: selectedTitle,
      tabs: [{ id: "text", label: tr("studio.insp.style"), node: textPane }] }
    : selKind === "clip" ? { chip: tr(model.clips?.find(c => current?.kind === "clip" && c.id === current.id)?.kind === "audio" ? "studio.insp.sound" : "studio.insp.layer"), title: selectedTitle,
      tabs: [{ id: "clip", label: tr("studio.insp.style"), node: layersPane }, { id: "fx", label: tr("studio.insp.effects"), node: graphics(["effects"]) }] }
    : selKind === "music" ? { chip: tr("studio.insp.music"), title: selectedTitle, tabs: [{ id: "music", label: tr("studio.insp.style"), node: filmPart("music") }] }
    : { chip: tr("studio.insp.film"), title: model.title, tabs: [
      { id: "film", label: tr("studio.insp.film"), node: filmPart("settings") },
      { id: "layers", label: tr("studio.insp.layers"), node: <>{layersPane}{graphics(["layers"])}</> },
      ...(model.plan ? [{ id: "plan", label: tr("studio.panel.plan"), node: planPane }] : []),
      ...(rough ? [{ id: "cuts", label: tr("studio.panel.cuts"), node: cuts }] : []),
    ] };
  const inspShown = inspector.tabs.find(t => t.id === inspTab) ?? inspector.tabs[0];
  const inspectorPanel = <aside className="studio-inspector studio-insp" aria-label={tr("studio.insp.label")}>
    <header className="studio-insp-head"><span className="studio-insp-chip">{inspector.chip}</span><h2>{inspector.title}</h2></header>
    {inspector.tabs.length > 1 && <div className="studio-insp-tabs" role="tablist" aria-label={tr("studio.insp.label")}>
      {inspector.tabs.map(t => <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t === inspShown} onClick={() => setInspTab(t.id)}>{t.label}</button>)}
    </div>}
    <div className="studio-pane studio-insp-body">{inspShown.node}</div>
  </aside>;
  const menu: MenuItem[] = [
    ...(editable ? [{ label: tr("studio.version.title"), icon: "bookmark" as const, onSelect: () => setKeeping(true) }] : []),
    ...(mp4 ? [{ label: tr("studio.markersCsv"), icon: "download" as const, onSelect: () => {
      const a = document.createElement("a");
      a.href = "/api/bots/" + encodeURIComponent(bot) + "/video-studio/markers.csv?key=" + encodeURIComponent(name.replace(/^artifact-video-/, "")) + "&version=" + savedVersion;
      a.download = ""; a.click();
    } }] : []),
    { label: tr("studio.help.title"), icon: "keyboard", hint: "?", onSelect: () => setHelp(true) },
    { label: tr(maximized ? "studio.room.restore" : "studio.room.maximize"), icon: maximized ? "fullscreenExit" : "expand", onSelect: () => setMaximized(m => { keep("studio.room.max", !m); return !m; }) },
  ];
  // The phone's bottom bar: what can be done to the selected item, or what can be added.
  const sel = chosen.length === 1 ? chosen[0] : null;
  const clip = sel?.kind === "clip" ? model.clips?.find(c => c.id === sel.id) : undefined;
  const open = (to: Tab, focusText = false) => () => {
    setSheet(to); setSheetTools(null);
    if (focusText) requestAnimationFrame(() => document.querySelector<HTMLElement>(".studio-sheet-body input[type=text], .studio-sheet-body textarea, .studio-sheet-body input:not([type])")?.focus());
  };
  const canSplit = !!sel && !locked.includes(laneOf(sel)) && !!splitAt(model, sel, time);
  // CapCut-like two levels: the main bar scrolls sideways; « Son » and « Texte » open a second bar with a way back.
  // Every entry opens a real panel or does a real action; nothing is shown for tools the studio does not have.
  const then = (run: () => void) => () => { setGroup(null); setSheet(null); setSheetTools(null); run(); };
  const addMusic = () => { setSheet("film"); requestAnimationFrame(() => document.querySelector(".studio-sheet-body .studio-score")?.scrollIntoView({ block: "center" })); };
  const groups: Record<"sound" | "text", BarAction[]> = {
    sound: [
      { id: "music", icon: "music", label: tr("studio.add.music"), run: then(addMusic) },
      { id: "sound", icon: "wave", label: tr("studio.add.sound"), run: then(() => quickAdd("sound")) },
      { id: "voice", icon: recording ? "record" : "mic", label: tr(recording ? "studio.voice.stop" : "studio.voice.start"), run: () => void voiceOver(), danger: recording },
    ],
    text: [
      { id: "text", icon: "text", label: tr("studio.add.text"), run: then(() => quickAdd("text")) },
      { id: "text-templates", icon: "sparkle", label: tr("studio.phone.textTemplates"), run: then(open("graphics")) },
    ],
  };
  const barActions: BarAction[] = !editable ? [] : chosen.length === 0 ? group ? groups[group] : [
    { id: "media", icon: "image", label: tr("studio.add.media"), run: () => quickAdd("media") },
    { id: "sound-group", icon: "music", label: tr("studio.phone.sound"), run: () => {
      setSheet("film"); setSheetTools("sound");
    } },
    { id: "text-group", icon: "text", label: tr("studio.phone.text"), run: () => { setSheet("shot"); setSheetTools("text"); } },
    { id: "effects", icon: "sparkle", label: tr("studio.phone.effects"), run: () => { setSheet("graphics"); setSheetTools("effects"); } },
    { id: "overlay", icon: "layers", label: tr("studio.phone.overlay"), run: open("layers") },
    { id: "captions", icon: "captions", label: tr("studio.phone.captions"), run: open("text") },
    { id: "filters", icon: "film", label: tr("studio.phone.filters"), run: open("film") },
    { id: "format", icon: "aspect", label: tr("studio.phone.format"), run: open("film") },
    ...(model.plan ? [{ id: "plan", icon: "tasks" as const, label: tr("studio.panel.plan"), run: open("plan") }] : []),
    ...(rough ? [{ id: "cuts", icon: "scissors" as const, label: tr(tabKey.cuts), run: open("cuts") }] : []),
  ] : [
    ...(sel && sel.kind !== "music" && sel.kind !== "motion" ? [{ id: "split", icon: "scissors" as const, label: tr("studio.phone.split"), run: () => split(sel, time), disabled: !canSplit, hint: tr("studio.phone.splitHint") }] : []),
    ...(sel?.kind === "shot" ? [
      { id: "edit-text", icon: "text" as const, label: tr("studio.phone.editText"), run: open("shot", true) },
      { id: "animation", icon: "sparkle" as const, label: tr("studio.phone.animation"), run: open("shot") },
    ] : []),
    ...(sel?.kind === "caption" || sel?.kind === "motion" ? [{ id: "edit-text", icon: "text" as const, label: tr("studio.phone.editText"), run: open("text", sel.kind === "caption") }] : []),
    ...(clip && extractSound(model, clip.id) ? [{ id: "extract-sound", icon: "wave" as const, label: tr("studio.phone.extractSound"), run: () => { const r = extractSound(model, clip.id); if (r) { commit(r.story, model); setSelection([{ kind: "clip", id: r.id }]); } } }] : []),
    ...(clip ? [{ id: "speed", icon: "gauge" as const, label: tr("studio.phone.speed"), run: open("layers") }] : []),
    ...(clip?.kind === "visual" ? [{ id: "animation", icon: "sparkle" as const, label: tr("studio.phone.animation"), run: open("layers") }] : []),
    ...(sel?.kind === "shot" || clip?.kind === "visual" ? [{ id: "color", icon: "palette" as const, label: tr("studio.phone.color"), run: () => { setSheet("graphics"); setSheetTools("effects"); } }] : []),
    ...(clip?.kind === "audio" || sel?.kind === "music" ? [{ id: "volume", icon: "volume" as const, label: tr("studio.phone.volume"), run: open(clip ? "layers" : "film") }] : []),
    ...(sel?.kind !== "music" ? [{ id: "duplicate", icon: "copy" as const, label: tr("studio.phone.duplicate"), run: duplicate }] : []),
    { id: "delete", icon: "trash", label: tr("studio.phone.delete"), run: () => remove(), danger: true, disabled: !free(chosen).length },
  ];
  const selName = chosen.length > 1 ? tr("studio.tl.selectedMany", { count: chosen.length }) : tr("studio.phone.selected");
  return (
    <section className={"studio-editor studio-workspace studio-room is-" + layout + (landscape ? " is-landscape" : "") + (maximized ? " is-max" : "")}
      aria-label={tr("studio.workspaceLabel")} ref={root} style={phone ? undefined : sizesStyle}>
      <StudioTopBar title={model.title} editable={editable} save={autosave.state} saveError={autosave.error}
        canUndo={history.past.length > 0} canRedo={history.future.length > 0}
        onRename={title => update({ ...model, title })} onUndo={() => step(undo)} onRedo={() => step(redo)} onRetry={autosave.retry} menu={menu}
        crumbs={phone ? undefined : ["Ollobu", tr("studio.crumb")]} phone={phone}
        detail={Math.min(...(model.platform ? [platformSpecs[model.platform].width, platformSpecs[model.platform].height] : [1080])) + "p"}>
        {beforeCut && <button className="btn btn-small" type="button" disabled={busy} onClick={() => { commit(beforeCut, model); previewAt(0); }}>{tr("studio.roughUndo")}</button>}
        {!phone && mp4 && editable && <StudioShare name={name} />}
        {mp4 && <StudioMp4 key={name + "/" + savedVersion} bot={bot} name={name} version={savedVersion}
          dirty={dirty || busy} canNarrate={model.scenes.some(scene => scene.text.trim())} thread={thread}
          warnings={() => checkMontage(model).filter(p => p.severity === "warning").length}
          onReview={() => { if (phone) setSheet("film"); else setTab("film"); }} phone={phone}
          story={model} editable={editable} onChange={update} onSeek={previewAt} dialogOpen={exportOpen} onDialog={setExportOpen} />}
      </StudioTopBar>
      {editable && <input ref={picker} type="file" hidden tabIndex={-1} aria-hidden="true" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) picked(file); }} />}
      {editable && autosave.offline && <p className="studio-offline" role="status" data-offline>{tr("studio.save.offline")}</p>}
      <ErrorNote>{error || (autosave.state === "error" && !autosave.offline ? autosave.error : "")}</ErrorNote>
      {phone ? <>
        {viewer}
        <div className="studio-phone-tracks">
          {timeline}
          {editable && <button type="button" className="studio-phone-fab" onClick={() => quickAdd("media")} aria-label={tr("studio.add.media")} title={tr("studio.add.media")}>
            <Icon name="plus" size={20} /></button>}
        </div>
        {editable && <StudioPhoneBar label={chosen.length ? selName : group ? tr(group === "sound" ? "studio.phone.sound" : "studio.phone.text") : tr("studio.phone.add")} actions={barActions} onBack={!chosen.length && group ? () => setGroup(null) : undefined}
          onDone={chosen.length ? () => setSelection([]) : undefined} />}
        {sheet && <StudioSheet title={sheetTools ? tr(sheetTools === "sound" ? "studio.phone.sound" : sheetTools === "effects" ? "studio.phone.effects" : "studio.phone.text") : tr(tabKey[sheet])}
          tools={sheetTools && sheetTools !== "effects" ? groups[sheetTools] : undefined}
          onClose={() => { setSheet(null); setSheetTools(null); }}>
          {sheetTools === "text" ? <div className="studio-lib-section">
            <StudioTextStyles story={model} time={time} editable={editable && !busy} onChange={next => update(next, "gfx")} />
            {pane}
          </div>
          : sheetTools === "sound" ? <div className="studio-lib-section">
            <StudioMusicLibrary bot={bot} story={model} editable={editable && !busy} onUse={audio => update({ ...model, audio }, "film")} />
            {filmPart("music")}
          </div>
          : sheetTools === "effects" ? graphics(["effects"], undefined, true)
          : sheet === "media" ? bin : pane}
        </StudioSheet>}
      </> : <div className={"studio-room-grid is-desk" + (library ? "" : " no-library")}>
        <StudioRail tool={railTool} onTool={t => setRailTool(cur => cur === t && layout === "medium" ? null : t)} />
        {library}
        {viewer}
        {inspectorPanel}
        <StudioSplitter orientation="horizontal" value={layoutSizes.timeline} min={170} max={640} invert area="s3" label={tr("studio.room.resizeTimeline")} onChange={v => resize("timeline", v)} />
        {timeline}
      </div>}
      {help && <StudioShortcuts onClose={() => setHelp(false)} />}
      {keeping && <StudioKeepVersion onKeep={autosave.keep} onClose={() => setKeeping(false)} />}
    </section>
  );
}
