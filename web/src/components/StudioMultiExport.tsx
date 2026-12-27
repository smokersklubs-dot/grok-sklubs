import { useEffect, useMemo, useState } from "react";
import { t as tr } from "../i18n";
import { api, apiBlob, enc, errText } from "../api";
import type { Attachment } from "../types";
import type { Story } from "../lib/studioStory";
import { framingFor, platformSpecs, studioPlatforms, type StudioPlatform } from "../../../server/src/studioplatforms";
import { StudioJobProgress } from "./StudioJobProgress";
import type { PlayerControl } from "./StudioPlayback";
import { ErrorNote } from "./ui";
import "./StudioJobs.css";

type Export = {
  id: string; state: "queued" | "working" | "ready" | "failed" | "cancelled"; variant: string;
  file?: Attachment; cover?: Attachment; error?: string; estimate: number; elapsed: number;
};
const active = (job: Export) => job.state === "queued" || job.state === "working";
const download = (bot: string, path: string) => "/api/bots/" + enc(bot) + "/files/download?path=" + enc(path);

/**
 * « Toutes les plateformes »: one click queues one MP4 per chosen platform (server/src/studiomultiexport.ts). They
 * are rendered one after the other and each lands in the bot's library with the platform in its name. Only the
 * platforms of the project's format are ticked at first; another format is reframed on the centre, and the list says
 * what will be cut. Each finished video can keep its cover image (the frame under the playhead) next to it.
 */
export function StudioMultiExport({ bot, name, version, thread, dirty, story, player, time }: {
  bot: string; name: string; version: number; thread?: number; dirty: boolean; story: Story;
  player: { current: PlayerControl | null }; time: number;
}) {
  const [chosen, setChosen] = useState<Set<StudioPlatform>>(() => new Set(studioPlatforms.filter(p => framingFor(story.aspect, p) === "same")));
  const [jobs, setJobs] = useState<Export[]>([]);
  const [sending, setSending] = useState(false);
  const [covering, setCovering] = useState("");
  const [error, setError] = useState("");
  const query = "/bots/" + enc(bot) + "/studio-mp4-batch?" + new URLSearchParams({ name, version: String(version), thread: String(thread ?? 0) });
  const running = jobs.some(active);
  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await api<{ jobs: Export[] }>("GET", query);
        if (!live) return;
        const list = Array.isArray(r?.jobs) ? r.jobs : [];
        setJobs(list);
        if (list.some(active)) timer = setTimeout(load, 2500);
      } catch { if (live) timer = setTimeout(load, 6000); }
    };
    void load();
    return () => { live = false; clearTimeout(timer); };
  }, [query, running]);
  // The latest export of each platform (and of the project's own format), in the platforms' order.
  const rows = useMemo(() => {
    const latest = new Map<string, Export>();
    for (const job of jobs) if (!latest.has(job.variant)) latest.set(job.variant, job);
    return ["", ...studioPlatforms].flatMap(variant => latest.get(variant) ?? []);
  }, [jobs]);
  const label = (variant: string) => variant === "portrait" ? tr("studio.format.vertical").replace("9:16", "4:5") : variant ? tr(`studio.platform.${variant as Exclude<StudioPlatform, "portrait">}`) : tr("studio.multi.projectFormat");
  const send = async (platforms: StudioPlatform[]) => {
    setSending(true); setError("");
    try {
      const r = await api<{ jobs: Export[] }>("POST", "/bots/" + enc(bot) + "/studio-mp4-batch", { name, version, thread, platforms });
      setJobs(current => [...(r?.jobs ?? []), ...current]);
    } catch (e) { setError(errText(e)); } finally { setSending(false); }
  };
  const cancel = async (job: Export) => {
    try {
      const next = await api<Export>("POST", "/bots/" + enc(bot) + "/studio-mp4/" + enc(job.id) + "/cancel");
      setJobs(current => current.map(j => j.id === next.id ? next : j));
    } catch (e) { setError(errText(e)); }
  };
  const keepCover = async (job: Export) => {
    const spec = job.variant ? platformSpecs[job.variant as StudioPlatform] : story.platform ? platformSpecs[story.platform] : null;
    const [width, height] = spec ? [spec.width, spec.height] : story.aspect === "wide" ? [1920, 1080] : story.aspect === "square" ? [1080, 1080] : story.aspect === "portrait" ? [1080, 1350] : [1080, 1920];
    setCovering(job.id); setError("");
    try {
      const blob = await player.current?.cover?.(time, width, height);
      if (!blob) throw Error(tr("studio.platform.coverFailed"));
      const next = await apiBlob<Export>("/bots/" + enc(bot) + "/studio-mp4/" + enc(job.id) + "/cover", blob);
      setJobs(current => current.map(j => j.id === next.id ? next : j));
    } catch (e) { setError(errText(e)); } finally { setCovering(""); }
  };
  const toggle = (platform: StudioPlatform) => setChosen(current => {
    const next = new Set(current);
    if (next.has(platform)) next.delete(platform); else next.add(platform);
    return next;
  });
  const picked = studioPlatforms.filter(p => chosen.has(p));
  return <section className="studio-panel-group studio-multi" aria-labelledby="studio-multi-title">
    <h3 id="studio-multi-title" className="studio-picker-label">{tr("studio.multi.title")}</h3>
    
    <ul className="studio-multi-list">
      {studioPlatforms.map(platform => {
        const framing = framingFor(story.aspect, platform), spec = platformSpecs[platform];
        return <li key={platform}>
          <label className="studio-multi-choice">
            <input type="checkbox" checked={chosen.has(platform)} disabled={sending} onChange={() => toggle(platform)} />
            <b>{platform === "portrait" ? tr("studio.format.vertical").replace("9:16", "4:5") : tr(`studio.platform.${platform}`)}</b>
            <small className={framing === "strong" ? "is-strong" : ""}>
              {spec.width} × {spec.height}{framing === "same" ? "" : " · " + tr(framing === "strong"
                ? ((story.aspect === "vertical" || story.aspect === "portrait") ? "studio.multi.strongTopBottom" : "studio.multi.strongSides") : "studio.multi.reframe")}
            </small>
          </label>
        </li>;
      })}
    </ul>
    <div className="studio-job-actions">
      <button type="button" className="btn btn-small btn-primary" disabled={dirty || sending || !picked.length}
        title={dirty ? tr("studio.saveTimelineExportVersion") : undefined} onClick={() => void send(picked)}>
        {tr("studio.multi.start", { count: picked.length })}</button>
      {rows.filter(active).length > 1 && <button type="button" className="btn btn-small" onClick={() => { for (const job of rows.filter(active)) void cancel(job); }}>
        {tr("studio.multi.cancelAll")}</button>}
    </div>
    {dirty && <p className="studio-picker-hint">{tr("studio.multi.saveFirst")}</p>}
    {!!rows.length && <ul className="studio-multi-rows" aria-label={tr("studio.multi.list")}>
      {rows.map(job => <li key={job.id}>
        {job.state === "ready" && job.file ? <div className="studio-multi-done">
          <p><b>{label(job.variant)}</b> · {tr("studio.multi.saved", { file: job.file.name })}</p>
          {job.cover && <p>{tr("studio.multi.coverSaved", { file: job.cover.name })}</p>}
          <div className="studio-job-actions">
            <a className="btn btn-small" href={download(bot, job.file.path)} download>{tr("studio.downloadMp")}</a>
            {job.cover ? <a className="btn btn-small" href={download(bot, job.cover.path)} download>{tr("studio.multi.coverDownload")}</a>
              : <button type="button" className="btn btn-small" disabled={!!covering} onClick={() => void keepCover(job)}>
                {tr(covering === job.id ? "studio.multi.coverSaving" : "studio.multi.coverKeep")}</button>}
          </div>
        </div> : <StudioJobProgress compact job={job} title={label(job.variant)}
          onCancel={active(job) ? () => void cancel(job) : undefined}
          onRetry={!active(job) && job.variant ? () => void send([job.variant as StudioPlatform]) : undefined} />}
      </li>)}
    </ul>}
    <ErrorNote>{error}</ErrorNote>
  </section>;
}
