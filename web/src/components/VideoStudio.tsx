import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { api, apiUpload, errText } from "../api";
import { MAX_UPLOAD_BYTES, useStore } from "../store";
import { scenesFrom, validStory, type Story } from "../lib/studioStory";
import type { Attachment } from "../types";
import { ErrorNote, Modal } from "./ui";
import { StudioLibraryAudio } from "./StudioLibraryAudio";
import "./VideoStudio.css";

export function VideoStudio({ onClose }: { onClose: () => void }) {
  const bots = useStore((s) => s.bots),
    selected = useStore((s) => s.selectedId),
    fr = useStore((s) => s.locale === "fr");
  const choices = Object.values(bots).filter((b) => b.kind === "agent" && !b.access);
  const [bot, setBot] = useState(() => choices.find((b) => b.id === selected)?.id ?? choices[0]?.id ?? "");
  const [title, setTitle] = useState(""),
    [lines, setLines] = useState(""),
    [aspect, setAspect] = useState<Story["aspect"]>("wide");
  const [files, setFiles] = useState<File[]>([]),
    [song, setSong] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [error, setError] = useState("");
  const key = useRef(crypto.randomUUID()),
    pending = useRef(false),
    uploaded = useRef(new WeakMap<File, { bot: string; path: string }>());
  const [libraryAudio, setLibraryAudio] = useState("");
  const [subtitleRush, setSubtitleRush] = useState(false);
  const singleRush = files.length === 1 && /\.(mp4|mov|webm)$/i.test(files[0].name);
  const usingRush = singleRush && subtitleRush;
  const songInput = useRef<HTMLInputElement>(null);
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
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (files.length > 60 || [...files, ...(song ? [song] : [])].some((f) => f.size > MAX_UPLOAD_BYTES))
        throw Error(tr("studio.upShotsGbPer"));
      const paths: string[] = [];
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
      const result = await api<{ token: string; title: string }>("POST", "/bots/" + bot + "/video-studio", {
        key: key.current,
        ...(story ? { story } : { rush: { file: paths[0], title: title.trim(), aspect, rough_cut: true } }),
      });
      const s = useStore.getState();
      s.selectBot(bot);
      s.openModal(null);
      s.showArtifact({ token: result.token, title: result.title, botId: bot });
    } catch (e) {
      setError(errText(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title={tr("studio.videoStudio")}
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
        <label>
          {tr("studio.projectTitle")}
          <input
            className="input"
            autoFocus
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
            <select className="input" value={bot} onChange={(e) => { setBot(e.target.value); setLibraryAudio(""); }}>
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
              <option value="square">{tr("studio.format.square")}</option>
            </select>
          </label>
        </div>
        {!usingRush && <label>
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
        <div className="studio-pair">
          <label>
            {tr("studio.imagesClips")}
            <input
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
          {!usingRush && <label>
            {tr("studio.soundtrack")}
            <input
              type="file"
              accept=".mp3,.m4a,.wav,.ogg,.aac,.flac,.opus"
              ref={songInput}
              onChange={(e) => { const file = e.target.files?.[0]; if (file) { setSong(file); setLibraryAudio(""); } }}
            />
          </label>}
        </div>
        {singleRush && <label className="studio-rush-option"><input type="checkbox" checked={subtitleRush}
          onChange={event => setSubtitleRush(event.target.checked)} /> {tr("studio.rushSubtitle")}</label>}
        {!usingRush && <StudioLibraryAudio key={bot} bot={bot} value={libraryAudio} fr={fr} onPick={path => {
          setLibraryAudio(path); setSong(null); if (songInput.current) songInput.current.value = "";
        }} />}
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-primary" disabled={busy || !title.trim() || !bot}>
          {busy ? progress || (tr("studio.preparing")) : tr("studio.openTimeline")}
        </button>
      </form>
    </Modal>
  );
}
