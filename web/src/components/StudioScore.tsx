import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { t } from "../i18n";
import { duration, mediaUrl, type Story } from "../lib/studioStory";

export type ScoreProject = { name: string; version: number; dirty: boolean };

/** A take stays in the bot's audio library. Only Apply changes the editable timeline. */
export function StudioScore({ bot, project, story, onChange }: {
  bot: string; project: ScoreProject; story: Story; onChange: (story: Story) => void;
}) {
  const [brief, setBrief] = useState("");
  const [pending, setPending] = useState(false);
  const [take, setTake] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const score = story.clips?.find(c => c.kind === "audio" && c.id === "score");
  const seconds = duration(story);
  const generate = async () => {
    if (pending || project.dirty || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError(""); setPending(true);
    try {
      const result = await api<{ path: string }>("POST", "/bots/" + encodeURIComponent(bot) + "/video-studio/score",
        { name: project.name, version: project.version, brief: brief.trim() }, controller.signal);
      if (!controller.signal.aborted) setTake(result.path);
    } catch {
      if (!controller.signal.aborted) setError(t("studio.score.failed"));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  };
  const apply = () => {
    if (!take || pending || project.dirty) return;
    if (score) {
      onChange({ ...story, clips: story.clips?.map(c => c === score
        ? { ...c, path: take, inPoint: 0, outPoint: seconds, start: 0, off: undefined, speed: undefined, clean: undefined, cleanOf: undefined }
        : c) });
    } else {
      onChange({ ...story, audio: take, offset: 0, muted: false, ducking: {
        db: story.ducking?.db ?? 12, tracks: [...new Set([...(story.ducking?.tracks ?? []), "music"])]
      } });
    }
    setTake("");
  };
  return <details className="studio-score">
    <summary>{t("studio.score.title")} · {Math.round(seconds * 10) / 10} s</summary>
    <label>{t("studio.score.brief")}
      <textarea className="input" rows={3} maxLength={700} value={brief} disabled={pending}
        placeholder={t("studio.score.example")} onChange={e => setBrief(e.target.value)} />
    </label>
    <div className="studio-actions">
      <button type="button" className="btn btn-small" onClick={generate} disabled={project.dirty || pending || brief.trim().length < 3}>
        {pending ? t("studio.score.wait") : t("studio.score.generate")}
      </button>
    </div>
    {project.dirty && <p role="status">{t("studio.score.save")}</p>}
    {error && <p role="alert">{error}</p>}
    {take && <div>
      <audio controls preload="metadata" style={{ width: "100%" }} src={mediaUrl(bot, take)} aria-label={t("studio.score.title")} />
      <button type="button" className="btn btn-small" disabled={pending || project.dirty} onClick={apply}>
        {story.audio || score ? t("studio.score.replace") : t("studio.score.add")}
      </button>
    </div>}
  </details>;
}
