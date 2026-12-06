import { useState } from "react";
import { t as tr } from "../i18n";
import { api, errText } from "../api";
import type { Story } from "../lib/studioStory";
import { applyRoughCuts, type RoughReview } from "../../../server/src/studioroughcut";
import { ErrorNote } from "./ui";
import { Icon } from "./Icon";
import "./StudioRoughCut.css";

const format = (seconds: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(seconds);
const label = { silence: "studio.roughSilence", filler: "studio.roughFiller", restart: "studio.roughRestart" } as const;

export function StudioRoughCut({ story, bot, project, version, busy, dirty, onSeek, onApply }: {
  story: Story; bot: string; project: string; version: number; busy: boolean; dirty: boolean;
  onSeek: (time: number) => void; onApply: (story: Story) => void;
}) {
  const [review, setReview] = useState(story.roughCut);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const removed = review?.cuts.reduce((seconds, cut, index) => selected.has(index) ? seconds + cut.end - cut.start : seconds, 0) ?? 0;

  async function findCuts() {
    setLoading(true);
    setError("");
    try {
      setReview(await api<RoughReview>("POST", "/bots/" + encodeURIComponent(bot) + "/video-studio/rough-cut", { key: project, version }));
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }

  return <section className="studio-rough" aria-label={tr("studio.roughTitle")}>
    <header>
      <h3>{tr("studio.roughTitle")}</h3>
      {!review && <button type="button" className="btn btn-small" disabled={loading || busy || dirty}
        title={dirty ? tr("studio.roughSaveFirst") : undefined} onClick={() => void findCuts()}>
        {tr(loading ? "studio.roughAnalyzing" : "studio.roughAnalyze")}
      </button>}
    </header>
    {review && !review.cuts.length && <p>{tr("studio.roughNoCuts")}</p>}
    {!!review?.cuts.length && <>
      <ol className="studio-rough-list">
        {review.cuts.map((cut, index) => <li key={cut.start}>
          <label>
            <input type="checkbox" checked={selected.has(index)} disabled={busy}
              aria-label={tr("studio.roughMarkCut", { start: format(cut.start), end: format(cut.end) })}
              onChange={event => {
                const next = new Set(selected);
                if (event.target.checked) next.add(index);
                else next.delete(index);
                setSelected(next);
                setError("");
              }} />
            <span>{tr(label[cut.reason])}</span>
            <time>{format(cut.start)}–{format(cut.end)} s</time>
          </label>
          <button type="button" className="btn btn-small studio-rough-listen"
            aria-label={tr("studio.roughListen", { time: format(cut.start) })}
            onClick={() => onSeek(Math.max(0, cut.start - .2))}><Icon name="play" size={15} /></button>
        </li>)}
      </ol>
      <div className="studio-rough-actions">
        {!!removed && <output aria-live="polite">{tr("studio.roughRemoval", { seconds: format(removed) })}</output>}
        <button type="button" className="btn btn-primary" disabled={busy || !selected.size}
          onClick={() => {
            const next = applyRoughCuts(story, review, selected);
            if (next) onApply(next);
            else setError(tr("studio.roughInvalid"));
          }}>{tr("studio.roughApply")}</button>
      </div>
    </>}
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
    {error && <ErrorNote>{error}</ErrorNote>}
  </section>;
}
