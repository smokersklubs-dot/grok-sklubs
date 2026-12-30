import { useEffect, useRef, useState } from "react";
import { useLocale, useT } from "../i18n";
import { api, errText } from "../api";
import type { Attachment } from "../types";
import { ErrorNote, Modal } from "./ui";
import { useStore } from "../store";
import { openSocialMedia } from "../lib/socialProjectHandoff";
import { Icon } from "./Icon";
import { StudioExportDialog } from "./StudioExportDialog";
import type { Story } from "../lib/studioStory";

type Export = {
  id: string;
  state: "queued" | "working" | "ready" | "failed" | "cancelled";
  file?: Attachment;
  error?: string;
  narration: boolean;
  language: string;
};

const previewUnavailable = {
  fr: "Impossible de lire cet export dans ce navigateur. Télécharge la vidéo pour l’ouvrir dans un lecteur compatible.",
  en: "This export cannot be played in this browser. Download the video to open it in a compatible player.",
  es: "No se puede reproducir esta exportación en este navegador. Descarga el vídeo para abrirlo en un reproductor compatible.",
  de: "Dieser Export kann im Browser nicht abgespielt werden. Lade das Video für einen kompatiblen Player herunter.",
  it: "Impossibile riprodurre questo export nel browser. Scarica il video per aprirlo in un lettore compatibile.",
  pt: "Não é possível reproduzir esta exportação no navegador. Descarrega o vídeo para o abrir num leitor compatível.",
  zh: "此浏览器无法播放导出的视频。请下载视频并用兼容的播放器打开。",
  ja: "このブラウザーでは書き出した動画を再生できません。ダウンロードして対応プレーヤーで開いてください。",
  ar: "يتعذر تشغيل هذا التصدير في المتصفح. نزّل الفيديو لفتحه في مشغّل متوافق.",
  hi: "इस ब्राउज़र में निर्यात किया वीडियो नहीं चल सकता। इसे डाउनलोड कर किसी संगत प्लेयर में खोलें।",
};

export function StudioMp4({
  bot,
  name,
  version,
  canNarrate,
  dirty,
  thread,
  warnings,
  onReview,
  phone,
  story,
  editable = false,
  onChange,
  onSeek,
  dialogOpen,
  onDialog,
}: {
  bot: string;
  name: string;
  version: number;
  canNarrate: boolean;
  dirty: boolean;
  thread?: number;
  /** The quality check before export: how many warnings the montage has (export stays possible). */
  warnings?: () => number;
  onReview?: () => void;
  /** On a phone the top bar is narrow: while the film is made, its one button stops the export. */
  phone?: boolean;
  /** The film, to show the export window (destination, options, points to review); without it the button exports at once. */
  story?: Story;
  editable?: boolean;
  onChange?: (story: Story) => void;
  onSeek?: (time: number) => void;
  /** Whether the export window is open, kept by the editor so that it stays open when a save remounts this button. */
  dialogOpen?: boolean;
  onDialog?: (open: boolean) => void;
}) {
  const tr=useT(), locale=useLocale();
  const [ownDialog, setOwnDialog] = useState(false);
  const dialog = dialogOpen ?? ownDialog, setDialog = onDialog ?? setOwnDialog;
  const [pending, setPending] = useState(0);
  const [choice, setVoice] = useState<boolean | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [job, setJob] = useState<Export | null>(null);
  const voice = canNarrate && (choice ?? job?.narration ?? false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false), [playbackFailed, setPlaybackFailed] = useState(false);
  const openPlayer = () => { setPlaybackFailed(false); setPlaying(true); };
  const account=useStore(s=>s.user?.id);
  const [socialBusy,setSocialBusy]=useState(false);
  const socialLock=useRef(false);
  const prepareSocial=async()=>{
    if(!account||!job?.file||job.state!=="ready"||dirty||socialLock.current)return;
    socialLock.current=true;setSocialBusy(true);setError("");
    try {const result=await openSocialMedia("/social/media",{botId:bot,path:job.file.path,reuse:true},story?.title??job.file.name,account);if(result!=="ready")setError(tr("social.handoff.unavailableMedia"));}
    catch {setError(tr("social.handoff.unavailableMedia"));}
    finally {socialLock.current=false;setSocialBusy(false);}
  };
  const base = "/bots/" + encodeURIComponent(bot) + "/studio-mp4";
  useEffect(() => {
    const abort = new AbortController();
    setJob(null); setPlaying(false); setPlaybackFailed(false);
    const query = new URLSearchParams({ name, version: String(version), thread: String(thread ?? 0) });
    if (choice !== null) query.set("narration", String(choice));
    api<{ job: Export | null }>("GET", base + "?" + query, undefined, abort.signal)
      .then((r) => {
        if (!abort.signal.aborted) setJob((current) => current ?? r.job);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(errText(e));
      });
    return () => abort.abort();
  }, [base, name, version, thread, choice]);
  useEffect(() => {
    if (job?.state !== "working" && job?.state !== "queued") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const next = await api<Export>("GET", base + "/" + job.id);
        if (!active) return;
        setError("");
        setJob(next);
        if (next.state === "working" || next.state === "queued") timer = setTimeout(refresh, 2500);
      } catch (e) {
        if (active) {
          setError(errText(e));
          timer = setTimeout(refresh, 5000);
        }
      }
    };
    timer = setTimeout(refresh, 1500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [job?.id, job?.state, base]);
  const start = async (checked = false) => {
    const count = checked ? 0 : warnings?.() ?? 0;
    setPending(count);
    if (count) return;
    setError("");
    setRequesting(true);
    try {
      setJob(
        await api<Export>("POST", base, { name, version, narration: voice, language: job?.language, thread }),
      );
    } catch (e) {
      setError(errText(e));
    } finally {
      setRequesting(false);
    }
  };
  const busy = requesting || job?.state === "working" || job?.state === "queued";
  // The status card: shown while this session's export renders, then once when it is ready (not for older exports).
  const watched = useRef(false);
  const [hidden, setHidden] = useState("");
  if (job && (job.state === "working" || job.state === "queued")) watched.current = true;
  const target = story?.platform === "portrait" ? tr("studio.format.vertical").replace("9:16", "4:5") : story?.platform ? tr(`studio.platform.${story.platform}`) : tr("studio.exportDialog.file");
  const cancel = async () => {
    if (!job) return;
    try { setJob(await api<Export>("POST", base + "/" + encodeURIComponent(job.id) + "/cancel")); } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="studio-mp4">
      {canNarrate && !story && <details className="studio-export-options">
        <summary>{tr("studio.exportOptions")}</summary>
        <label><input
          type="checkbox"
          checked={voice}
          disabled={busy}
          onChange={(e) => {
            setVoice(e.target.checked);
            setJob(null);
            setError("");
          }}
        />{" "}
        {tr("studio.narrateCaptions")}
        </label>
      </details>}
      {!story && <a className="btn btn-small" href={"/api/bots/" + encodeURIComponent(bot) + "/video-studio/markers.csv?key=" + encodeURIComponent(name.replace(/^artifact-video-/, "")) + "&version=" + version} download>
        {tr("studio.markersCsv")}
      </a>}
      {phone && job && (job.state === "working" || job.state === "queued") ? (
        <button type="button" className="btn btn-small studio-mp4-cancel is-phone" aria-label={tr("studio.export.stopLong")}
          title={tr("studio.export.stopLong")} onClick={() => void cancel()}>
          <Icon name="stop" size={14} /> {tr("studio.job.cancel")}
        </button>
      ) : job?.file && !dirty ? (
        <>
          <button type="button" className="btn btn-small studio-mp4-play" data-action="play-export" onClick={openPlayer}>
            <Icon name="play" size={14} /> {tr("studio.export.play")}
          </button>
          <a
            className="btn btn-small btn-primary"
            href={
              "/api/bots/" + encodeURIComponent(bot) + "/files/download?path=" + encodeURIComponent(job.file.path)
            }
            download
          >
            {tr("studio.downloadMp")}
          </a>
          {job.state==="ready"&&account&&<button type="button" className="btn btn-small" disabled={socialBusy} onClick={()=>void prepareSocial()}>{tr("social.handoff.prepare")}</button>}
          {playing && <Modal title={tr("studio.export.play")} onClose={() => setPlaying(false)} size="lg">
            {/* The same inline, range-served view the chat uses: the film that was just made, played where it was made. */}
            {playbackFailed ? <ErrorNote>{previewUnavailable[locale]}</ErrorNote> : <video className="studio-mp4-player" controls autoPlay playsInline
              aria-label={job.file.name} onError={() => setPlaybackFailed(true)}
              src={"/api/bots/" + encodeURIComponent(bot) + "/files/view?path=" + encodeURIComponent(job.file.path)} />}
            <a className="btn btn-primary" download href={"/api/bots/" + encodeURIComponent(bot) + "/files/download?path=" + encodeURIComponent(job.file.path)}>{tr("studio.downloadMp")}</a>
          </Modal>}
        </>
      ) : (
        <button type="button" className={dirty ? "btn btn-small" : "btn btn-small btn-primary"}
          title={dirty ? tr("studio.saveTimelineExportVersion") : undefined}
          disabled={(dirty && !story) || busy} onClick={() => { if (story) setDialog(true); else void start(); }}>
          {job?.state === "queued"
            ? tr("studio.queued")
            : busy
              ? tr("studio.renderingMp")
              : job?.state === "failed"
                ? tr("studio.retryMp")
                : tr(story ? "studio.export.open" : "studio.createMp")}
        </button>
      )}
      {!phone && job && (job.state === "working" || job.state === "queued") && <button type="button" className="btn btn-small studio-mp4-cancel" onClick={() => void cancel()}>
        {tr("studio.job.cancel")}</button>}
      {dialog && story && <StudioExportDialog bot={bot} story={story} editable={editable} saving={dirty} canNarrate={canNarrate} narrate={voice}
        onNarrate={on => { setVoice(on); setJob(null); setError(""); }} onChange={next => onChange?.(next)} onSeek={time => onSeek?.(time)}
        onExport={() => { setDialog(false); void start(true); }} onClose={() => setDialog(false)} />}
      {!phone && job && (job.state === "working" || job.state === "queued") && <aside className="studio-export-status" role="status" aria-live="polite">
        <strong>{tr(job.state === "queued" ? "studio.exportStatus.queued" : "studio.exportStatus.working")} · {target}</strong>
        <span className="studio-export-bar" aria-hidden="true"><i /></span>
        <small>{tr("studio.exportStatus.keepEditing")}</small>
        <button type="button" className="btn btn-small" onClick={() => void cancel()}>{tr("studio.exportStatus.stop")}</button>
      </aside>}
      {!phone && watched.current && job?.state === "ready" && job.file && !dirty && hidden !== job.id && <aside className="studio-export-status is-done" role="status" aria-live="polite">
        <strong><Icon name="check" size={15} /> {tr("studio.exportStatus.done")}</strong>
        <small className="studio-export-file">{job.file.name}</small>
        <div className="studio-export-status-actions">
          <button type="button" className="btn btn-small" onClick={openPlayer}><Icon name="play" size={14} /> {tr("studio.export.play")}</button>
          <a className="btn btn-small btn-primary" download
            href={"/api/bots/" + encodeURIComponent(bot) + "/files/download?path=" + encodeURIComponent(job.file.path)}>{tr("studio.downloadMp")}</a>
          <button type="button" className="btn btn-small" onClick={() => setHidden(job.id)}>{tr("studio.exportStatus.close")}</button>
        </div>
      </aside>}
      {pending > 0 && !busy && <div className="studio-export-check" role="status">
        <span>{tr("studio.quality.beforeExport", { count: pending })}</span>
        <button type="button" className="btn btn-small" onClick={() => { setPending(0); onReview?.(); }}>{tr("studio.quality.review")}</button>
        <button type="button" className="btn btn-small btn-primary" onClick={() => void start(true)}>{tr("studio.quality.exportAnyway")}</button>
      </div>}
      {(error || job?.error) && <ErrorNote>{error || job?.error}</ErrorNote>}
    </div>
  );
}
