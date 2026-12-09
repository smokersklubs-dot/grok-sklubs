import { useEffect, useMemo, useState } from "react";
import { t as tr } from "../i18n";
import { errText } from "../api";
import { jobActive, useStudioJob } from "../lib/studioJobs";
import { StudioJobProgress } from "./StudioJobProgress";
import type { Story } from "../lib/studioStory";
import { applyRoughCuts, roughSource, type CutReason, type RoughReview } from "../../../server/src/studioroughcut";
import { roughStrengths, wordCuts, type RoughStrength } from "../../../server/src/studioretakes";
import { ErrorNote } from "./ui";
import { Icon } from "./Icon";
import { StudioPresetPicker } from "./StudioPresetPicker";
import "./StudioRoughCut.css";

const format = (seconds: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(seconds);
const label: Record<CutReason, Parameters<typeof tr>[0]> = {
  silence: "studio.roughSilence", filler: "studio.roughFiller", restart: "studio.roughRestart", pause: "studio.rough.pause",
  retake: "studio.rough.retake", stutter: "studio.rough.stutter", manual: "studio.rough.manual",
};

/**
 * The one-click tidy-up of a talking rush: the assistant proposes cuts (dead air, pauses, filler words, stutters,
 * abandoned sentences, earlier takes), each with its reason, colour and the words it removes struck through. All are
 * ticked: untick the ones to keep, or tap words of the transcript to remove them too. « Appliquer » is one undo step.
 */
export function StudioRoughCut({ story, bot, project, version, busy, dirty, onSeek, onApply }: {
  story: Story; bot: string; project: string; version: number; busy: boolean; dirty: boolean;
  onSeek: (time: number) => void; onApply: (story: Story) => void;
}) {
  const [review, setReview] = useState(story.roughCut);
  const [strength, setStrength] = useState<RoughStrength>("normal");
  const [kept, setKept] = useState<Set<number>>(() => new Set());
  const [deleted, setDeleted] = useState<Set<number>>(() => new Set());
  const [error, setError] = useState("");
  // A new saved project revision can contain agent-prepared proposals. Never keep selections from an old revision.
  useEffect(() => { setReview(story.roughCut); setKept(new Set()); setDeleted(new Set()); setError(""); }, [project, version, story.roughCut]);
  // Finding the cuts reads the whole rush on the bot's desktop: a background job (server/src/studiorushtasks.ts).
  const found = (next: RoughReview) => { setReview(next); setKept(new Set()); };
  const rough = useStudioJob<RoughReview>(bot, "rough", project, done => {
    if (done.input.version === version && done.result) found(done.result);
    return true;
  });
  const loading = jobActive(rough.job);
  useEffect(() => {
    // Coming back after the job finished: its proposal is shown if it was made on this version.
    if (rough.job?.state !== "ready") return;
    if (rough.job.input.version === version && rough.job.result) found(rough.job.result);
    rough.forget();
  }, [rough.job?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = story.words ?? [];
  const length = roughSource(story)?.duration ?? 0;
  const selected = useMemo(() => new Set((review?.cuts ?? []).map((_, i) => i).filter(i => !kept.has(i))), [review, kept]);
  const manual = useMemo(() => wordCuts(words, deleted, length), [words, deleted, length]);
  const struck = (index: number) => deleted.has(index) || (review?.cuts ?? []).some((cut, i) => selected.has(i) &&
    words[index].start >= cut.start - 0.001 && words[index].end <= cut.end + 0.001);
  const removed = (review?.cuts.reduce((seconds, cut, index) => selected.has(index) ? seconds + cut.end - cut.start : seconds, 0) ?? 0)
    + manual.reduce((n, c) => n + c.end - c.start, 0);

  async function findCuts(level: RoughStrength) {
    setError("");
    try {
      const now = await rough.start<RoughReview>("/bots/" + encodeURIComponent(bot) + "/video-studio/rough-cut", { key: project, version, strength: level });
      if (now) found(now);
    } catch (e) {
      setError(errText(e));
    }
  }
  const apply = () => {
    if (words.length && words.every((_, i) => struck(i))) {
      setError(tr("studio.rough.everything"));
      return;
    }
    const next = review && applyRoughCuts(story, review, selected, manual);
    if (next) onApply(next);
    else setError(tr("studio.roughInvalid"));
  };
  const toggle = <T,>(set: Set<T>, value: T) => { const next = new Set(set); if (next.has(value)) next.delete(value); else next.add(value); return next; };
  const wordsIn = (start: number, end: number) => words.filter(w => w.start >= start - 0.001 && w.end <= end + 0.001).map(w => w.text).join(" ");

  return <section className="studio-rough" aria-label={tr("studio.roughTitle")}>
    <header>
      <h3>{tr("studio.roughTitle")}</h3>
    </header>
    <p className="studio-picker-hint">{tr("studio.rough.intro")}</p>
    <StudioPresetPicker group="rough" label={tr("studio.rough.strength")} value={strength} options={roughStrengths} disabled={loading || busy}
      labelOf={id => tr(`studio.rough.strength.${id}`)} onChange={level => { if (level) setStrength(level); }} />
    <div className="studio-actions">
      <button type="button" className="btn btn-small btn-primary" disabled={loading || busy || dirty}
        title={dirty ? tr("studio.roughSaveFirst") : undefined} onClick={() => void findCuts(strength)}>
        {tr(loading ? "studio.roughAnalyzing" : review ? "studio.rough.again" : "studio.roughAnalyze")}
      </button>
    </div>
    {rough.job && rough.job.state !== "ready" && <StudioJobProgress job={rough.job} title={tr("studio.rough.jobTitle")}
      onCancel={loading ? () => void rough.cancel() : undefined}
      onRetry={loading ? undefined : () => { rough.forget(); void findCuts(strength); }} onDismiss={loading ? undefined : rough.forget} />}
    {review && !review.cuts.length && !manual.length && <p>{tr(words.length ? "studio.roughNoCuts" : "studio.rough.noSpeech")}</p>}
    {!!review?.cuts.length && <>
      <div className="studio-rough-strip" aria-hidden="true">
        {review.cuts.map((cut, index) => <i key={index} data-reason={cut.reason} className={selected.has(index) ? "" : "is-kept"}
          style={{ left: (cut.start / Math.max(length, 0.001)) * 100 + "%", width: Math.max(0.4, ((cut.end - cut.start) / Math.max(length, 0.001)) * 100) + "%" }} />)}
      </div>
      <ol className="studio-rough-list">
        {review.cuts.map((cut, index) => <li key={cut.start + "/" + index} data-reason={cut.reason}>
          <label>
            <input type="checkbox" checked={selected.has(index)} disabled={busy}
              aria-label={tr("studio.roughMarkCut", { start: format(cut.start), end: format(cut.end) })}
              onChange={() => { setKept(toggle(kept, index)); setError(""); }} />
            <span className="studio-rough-reason">{tr(label[cut.reason])}</span>
            {wordsIn(cut.start, cut.end) && <s className="studio-rough-words">{wordsIn(cut.start, cut.end)}</s>}
            <time>{format(cut.start)}–{format(cut.end)} s</time>
          </label>
          <button type="button" className="btn btn-small studio-rough-listen"
            aria-label={tr("studio.roughListen", { time: format(cut.start) })}
            onClick={() => onSeek(Math.max(0, cut.start - .2))}><Icon name="play" size={15} /></button>
        </li>)}
      </ol>
    </>}
    {!!words.length && review && <details className="studio-rough-transcript">
      <summary>{tr("studio.rough.transcript")}</summary>
      <p className="studio-picker-hint">{tr("studio.rough.transcriptHint")}</p>
      <p className="studio-rough-text">
        {words.map((w, i) => <button key={i} type="button" className={"studio-rough-word" + (struck(i) ? " is-cut" : "")}
          aria-pressed={struck(i)} onClick={() => setDeleted(toggle(deleted, i))}>{w.text}</button>)}
      </p>
    </details>}
    {(!!review?.cuts.length || !!manual.length) && <div className="studio-rough-actions">
      {!!removed && <output aria-live="polite">{tr("studio.roughRemoval", { seconds: format(removed) })}</output>}
      <button type="button" className="btn btn-primary" disabled={busy || (!selected.size && !manual.length)} onClick={apply}>
        {tr("studio.roughApply")}</button>
    </div>}
    {!!review?.highlights.length && <details>
      <summary>{tr("studio.roughHighlights")}</summary>
      <ol className="studio-rough-list">
        {review.highlights.map(highlight => <li key={highlight.time}>
          <button type="button" className="btn btn-small studio-rough-listen"
            aria-label={tr("studio.roughListen", { time: format(highlight.time) })}
            onClick={() => onSeek(highlight.time)}><Icon name="play" size={15} /></button>
          <span>{"visual" in highlight ? tr("studio.roughVisual") : highlight.excerpt}</span>
        </li>)}
      </ol>
    </details>}
    {(error || rough.error) && <ErrorNote>{error || rough.error}</ErrorNote>}
  </section>;
}
