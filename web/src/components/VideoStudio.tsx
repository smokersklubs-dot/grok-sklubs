import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { api, apiUpload, errText } from "../api";
import { MAX_UPLOAD_BYTES, useStore } from "../store";
import { scenesFrom, validStory, type Story } from "../lib/studioStory";
import type { Attachment } from "../types";
import { ErrorNote, Modal } from "./ui";
import { Icon } from "./Icon";
import { StudioLibraryAudio } from "./StudioLibraryAudio";
import { jobActive, useStudioJob } from "../lib/studioJobs";
import { StudioJobProgress } from "./StudioJobProgress";
import { StudioHome } from "./StudioHome";
import type { VideoMediaSeed } from "../lib/videoMediaHandoff";
import { newUuid } from "../lib/uuid";

type Opened = { token: string; title: string; botId?: string };
import "./VideoStudio.css";

type Collection = { title: string; films: { file: string; title: string }[] };
function StudioCollection() {
  const [collection, setCollection] = useState<Collection | null>(null);
  const [current, select] = useState(0);
  const [open, toggle] = useState(() => new URLSearchParams(location.search).get("collection") === "1");
  useEffect(() => {
    const controller = new AbortController();
    api<Collection | null>("GET", "/studio-collection", undefined, controller.signal)
      .then(data => { if (data?.films?.length) setCollection(data); }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!collection) return null;
  const film = collection.films[current];
  const src = "/api/studio-collection/" + film.file;
  return <section className="studio-collection">
    <button className="btn btn-small" type="button" aria-expanded={open} onClick={() => toggle(!open)}>
      {collection.title} {open ? "−" : "+"}
    </button>
    {open && <>
      <video key={src} src={src} aria-label={film.title} controls playsInline preload="metadata" />
      <div>
        <select className="input" aria-label={collection.title} value={current} onChange={e => select(Number(e.target.value))}>
          {collection.films.map((f, i) => <option value={i} key={f.file}>{f.title}</option>)}
        </select>
        <a className="btn btn-small" href={src} download={film.title + ".mp4"}>{tr("attach.download")}</a>
      </div>
    </>}
  </section>;
}

export function VideoStudio({ onClose,seed }: { onClose: () => void;seed?:VideoMediaSeed }) {
  const account=useStore(s=>s.user?.id);
  const [pickedSeed,setPickedSeed]=useState(()=>seed?.ownerId===account?seed:undefined);
  const media=pickedSeed?.ownerId===account?pickedSeed:undefined;
  useEffect(()=>{if(seed&&seed.ownerId!==account)onClose();},[account,seed,onClose]);
  const bots = useStore((s) => s.bots),
    selected = useStore((s) => s.selectedId),
    fr = useStore((s) => s.locale === "fr");
  const choices = Object.values(bots).filter((b) => b.kind === "agent" && !b.access);
  const [bot, setBot] = useState(() => media?.botId ?? choices.find((b) => b.id === selected)?.id ?? choices[0]?.id ?? "");
  const [title, setTitle] = useState(media?.title??""),
    [lines, setLines] = useState(""),
    [aspect, setAspect] = useState<Story["aspect"]>("wide");
  const [files, setFiles] = useState<File[]>([]),
    [song, setSong] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [error, setError] = useState("");
  const key = useRef(newUuid()),
    pending = useRef(false),
    uploaded = useRef(new WeakMap<File, { bot: string; path: string }>());
  const [libraryAudio, setLibraryAudio] = useState("");
  const [subtitleRush, setSubtitleRush] = useState(false);
  const singleRush = !media && files.length === 1 && /\.(mp4|mov|webm)$/i.test(files[0].name);
  const usingRush = singleRush && subtitleRush;
  const songInput = useRef<HTMLInputElement>(null);
  // The home (« Commencer » and « Mes montages ») comes first; the form below starts a new film.
  const [stage, setStage] = useState<"home" | "form">(() => media||new URLSearchParams(location.search).get("collection") === "1" ? "form" : "home");
  const open = (target: string, result: Opened) => {
    const s = useStore.getState();
    s.selectBot(target);
    s.openModal(null);
    s.showArtifact({ token: result.token, title: result.title, botId: target });
  };
  // A rush is read by Whisper on the bot's desktop (up to 5 minutes of speech): a background job. The window can be
  // closed meanwhile; reopening it shows the job again, and its project opens when it is ready.
  const rush = useStudioJob<Opened>(bot, "rush", media?null:undefined, done => {
    if (done.result) open(bot, done.result);
    return true;
  });
  const rushTitle = (job: { input: Record<string, unknown> }) =>
    String((job.input.rush as { title?: unknown } | undefined)?.title || tr("studio.videoStudio"));
  useEffect(() => {
    if (rush.job && stage === "home") setStage("form");
  }, [rush.job, stage]);
  useEffect(() => {
    if (!bot && choices[0]) setBot(choices[0].id);
  }, [choices, bot]);
  async function upload(f: File) {
    const prior = uploaded.current.get(f);
    if (prior?.bot === bot) return prior.path;
    setProgress(f.name);
    const r = await apiUpload<{ attachment: Attachment }>("/bots/" + bot + "/uploads", f, percent => setProgress(`${f.name} · ${percent}%`));
    setProgress("");
    uploaded.current.set(f, { bot, path: r.attachment.path });
    return r.attachment.path;
  }
  async function create() {
    if (!title.trim() || !bot || pending.current) return;
    if (subtitleRush && !singleRush) { setError(tr("studio.home.rushChoose")); return; }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (files.length+(media?1:0) > 60 || [...files, ...(song ? [song] : [])].some((f) => f.size > MAX_UPLOAD_BYTES))
        throw Error(tr("studio.upShotsGbPer"));
      if(media&&(media.ownerId!==useStore.getState().user?.id||media.botId!==bot))throw Error(tr("social.handoff.unavailableMedia"));
      const paths: string[] = media?[media.path]:[];
      for (const f of files) paths.push(await upload(f));
      const story: Story | undefined = usingRush ? undefined : {
        title: title.trim(),
        aspect,
        scenes: (() => { try { return scenesFrom(lines, paths, title.trim()); } catch { throw Error(tr("studio.timedLines")); } })(),
        audio: song ? await upload(song) : libraryAudio,
        offset: 0,
        muted: false,
      };
      if (story && !validStory(story))
        throw Error(
          tr("studio.checkTimingsUseSeconds"),
        );
      const payload={
        key: key.current,
        ...(media?{designSeed:{path:media.path,sha256:media.sha256}}:{}),
        ...(story ? { story } : { rush: { file: paths[0], title: title.trim(), aspect, rough_cut: true } }),
      };
      const result=media?await api<Opened>("POST","/bots/"+bot+"/video-studio",payload,undefined,media.ownerId):await rush.start<Opened>("/bots/"+bot+"/video-studio",payload);
      const latest=useStore.getState();
      if (result&&(!media||(latest.user?.id===media.ownerId&&latest.view==="design"&&latest.modal?.kind==="videoStudio"&&latest.modal.seed?.path===media.path))) open(bot, result);
    } catch (e) {
      setError(errText(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (stage === "home") return (
    <Modal title={tr("studio.videoStudio")} className="xfield-video-modal is-home" onClose={onClose} size="xl">
      <StudioHome
        onStart={start => { if (start.aspect) setAspect(start.aspect); setSubtitleRush(!!start.rush); setError(""); setStage("form"); }}
        onOpen={project => open(project.botId, { token: project.token, title: project.title, botId: project.botId })} />
    </Modal>
  );
  return (
    <Modal
      title={tr("studio.videoStudio")}
      className="xfield-video-modal"
      onClose={() => {
        if (!busy) onClose();
      }}
      size="lg"
    >
      <form
        className="modal-body studio-form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        {!busy && !jobActive(rush.job) && <button type="button" className="btn btn-small studio-home-back" onClick={() => {setPickedSeed(undefined);setStage("home");}}>
          <Icon name="arrowLeft" size={15} />{tr("studio.home.back")}</button>}
        <StudioCollection />
        <label>
          {tr("studio.projectTitle")}
          <input
            className="input"
            autoFocus={new URLSearchParams(location.search).get("collection") !== "1"}
            required
            value={title}
            maxLength={110}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr("studio.eGCollectionPreview")}
          />
        </label>
        <div className="studio-pair">
          <label>
            {tr("studio.botWorkspace")}
            <select className="input" value={bot} disabled={!!media} onChange={(e) => { setBot(e.target.value); setLibraryAudio(""); }}>
              {choices.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("studio.fileFormat")}
            <select className="input" value={aspect} onChange={(e) => setAspect(e.target.value as Story["aspect"])}>
              <option value="wide">{tr("studio.format.wide")}</option>
              <option value="vertical">{tr("studio.format.vertical")}</option>
              <option value="portrait">{tr("studio.home.portrait")} (4:5)</option>
              <option value="square">{tr("studio.format.square")}</option>
              <option value="portrait">{tr("studio.format.vertical").replace("9:16", "4:5")}</option>
            </select>
          </label>
        </div>
        {!subtitleRush && <label>
          {tr("studio.shotCaptions")}
          <textarea
            className="input"
            rows={4}
            value={lines}
            maxLength={7500}
            onChange={(e) => setLines(e.target.value)}
            placeholder={
              tr("studio.oneLinePerShot")
            }
          />
        </label>}
        {media&&<div className="studio-job" data-testid="design-video-seed"><p>{tr("design.video.attached",{title:media.title})}</p><button type="button" className="btn btn-small" onClick={()=>setPickedSeed(undefined)}>{tr("design.video.remove")}</button></div>}
        <div className="studio-pair">
          <label>
            {tr("studio.imagesClips")}
            <input
              type="file"
              multiple={!subtitleRush}
              accept={subtitleRush ? ".mp4,.webm,.mov" : ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov"}
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
            {!!files.length && <small>{files.map(f => f.name).join(", ")}</small>}
          </label>
          {!subtitleRush && <label>
            {tr("studio.soundtrack")}
            <input
              type="file"
              accept=".mp3,.m4a,.wav,.ogg,.aac,.flac,.opus"
              ref={songInput}
              onChange={(e) => { const file = e.target.files?.[0]; if (file) { setSong(file); setLibraryAudio(""); } }}
            />
          </label>}
        </div>
        {(singleRush || subtitleRush) && <label className="studio-rush-option"><input type="checkbox" checked={subtitleRush}
          onChange={event => setSubtitleRush(event.target.checked)} /> {tr("studio.rushSubtitle")}</label>}
        {subtitleRush && !singleRush && <p role="status">{tr("studio.home.rushChoose")}</p>}
        {!subtitleRush && <StudioLibraryAudio key={bot} bot={bot} value={libraryAudio} fr={fr} onPick={path => {
          setLibraryAudio(path); setSong(null); if (songInput.current) songInput.current.value = "";
        }} />}
        <ErrorNote>{error}</ErrorNote>
        {rush.job && rush.job.state !== "ready" && <StudioJobProgress job={rush.job} title={tr("studio.rushJob.title", { title: rushTitle(rush.job) })}
          onCancel={jobActive(rush.job) ? () => void rush.cancel() : undefined} onDismiss={jobActive(rush.job) ? undefined : rush.forget}
          onRetry={jobActive(rush.job) ? undefined : () => {
            const again = rush.job!.input;
            rush.forget();
            rush.start<Opened>("/bots/" + bot + "/video-studio", again).then(r => { if (r) open(bot, r); }, e => setError(errText(e)));
          }} />}
        {rush.job?.state === "ready" && rush.job.result && <div className="studio-job" role="status">
          <p className="studio-job-text">{tr("studio.rushJob.ready", { title: rushTitle(rush.job) })}</p>
          <div className="studio-job-actions">
            <button type="button" className="btn btn-small btn-primary" onClick={() => { const r = rush.job!.result!; rush.forget(); open(bot, r); }}>{tr("studio.rushJob.open")}</button>
            <button type="button" className="btn btn-small" onClick={rush.forget}>{tr("studio.job.close")}</button>
          </div>
        </div>}
        <button className="btn btn-primary" disabled={busy || jobActive(rush.job) || !bot || (subtitleRush && !singleRush)} aria-disabled={!title.trim() ? true : undefined}
          onClick={event => { if (!title.trim()) { event.preventDefault(); setError(tr("studio.needTitle")); } }}>
          {busy ? progress || (tr("studio.preparing")) : tr("studio.openTimeline")}
        </button>
      </form>
    </Modal>
  );
}
