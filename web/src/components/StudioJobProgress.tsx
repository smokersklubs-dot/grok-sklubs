import { t as tr } from "../i18n";
import { useTicking } from "../lib/studioJobs";
import { Icon } from "./Icon";
import "./StudioJobs.css";

/** What the card needs of a background job: a studio job (voice, rush, cuts) or an MP4 export. */
export interface JobView {
  state: "queued" | "working" | "ready" | "failed" | "cancelled";
  stage?: string;
  ahead?: number;
  estimate?: number;
  elapsed?: number;
  error?: string;
  code?: string;
}
const stages = new Set(["reading", "listening", "cutting", "cleaning", "downloading"]);
const errorCodes = new Set(["interrupted", "desktop", "stale", "removed"]);

/** « environ 2 min » / « environ 40 s »: a rough time, never a promise. */
export function roughTime(seconds: number) {
  return seconds >= 90 ? tr("studio.job.minutes", { count: Math.round(seconds / 60) }) : tr("studio.job.seconds", { count: Math.max(5, Math.round(seconds / 5) * 5) });
}

/** The message of a failed job in the user's language when its cause is known, with what to do next. */
export function jobErrorText(job: Pick<JobView, "error" | "code">) {
  return job.code && errorCodes.has(job.code) ? tr(`studio.job.error.${job.code}` as Parameters<typeof tr>[0]) : job.error || tr("studio.job.error.failed");
}

/**
 * The progress card of a long studio job: waiting in line, working (step, bar, rough time left, « Annuler »), failed
 * (the reason, what to do, « Réessayer ») or cancelled. The job goes on when the page is left; the card says so.
 */
export function StudioJobProgress({ job, title, onCancel, onRetry, onDismiss, compact }: {
  job: JobView; title: string; onCancel?: () => void; onRetry?: () => void; onDismiss?: () => void; compact?: boolean;
}) {
  const working = job.state === "working";
  const elapsed = useTicking(working, job.elapsed ?? 0);
  const estimate = Math.max(1, job.estimate ?? 60);
  const share = job.state === "queued" ? 0 : working ? Math.min(0.95, elapsed / estimate) : 1;
  const left = estimate - elapsed;
  if (job.state === "failed" || job.state === "cancelled") {
    const failed = job.state === "failed";
    return <div className={"studio-job is-" + job.state} role={failed ? "alert" : "status"}>
      <p className="studio-job-title">{failed && <Icon name="alert" size={16} />}{title}</p>
      <p className="studio-job-text">{failed ? jobErrorText(job) : tr("studio.job.cancelled")}</p>
      {(onRetry || onDismiss) && <div className="studio-job-actions">
        {onRetry && <button type="button" className="btn btn-small btn-primary" onClick={onRetry}>{tr(failed ? "studio.job.retry" : "studio.job.restart")}</button>}
        {onDismiss && <button type="button" className="btn btn-small" onClick={onDismiss}>{tr("studio.job.close")}</button>}
      </div>}
    </div>;
  }
  if (job.state === "ready") return null;
  const step = job.state === "queued" ? (job.ahead ? tr("studio.job.waitingAhead", { count: job.ahead }) : tr("studio.job.waiting"))
    : job.stage && stages.has(job.stage) ? tr(`studio.job.stage.${job.stage}` as Parameters<typeof tr>[0]) : tr("studio.job.working");
  return <div className={"studio-job" + (compact ? " is-compact" : "")} role="status" aria-live="polite">
    <p className="studio-job-title">{title}</p>
    <div className="studio-job-bar" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)} aria-valuetext={step}>
      <i style={{ width: Math.max(job.state === "queued" ? 0 : 4, share * 100) + "%" }} className={job.state === "queued" ? "is-waiting" : ""} />
    </div>
    <p className="studio-job-text">
      <span>{step}</span>
      {working && <span>{left > 4 ? tr("studio.job.left", { time: roughTime(left) }) : tr("studio.job.almost")}</span>}
    </p>
    {!compact && <p className="studio-job-hint">{tr("studio.job.canLeave")}</p>}
    {onCancel && <div className="studio-job-actions">
      <button type="button" className="btn btn-small" onClick={onCancel}>{tr("studio.job.cancel")}</button>
    </div>}
  </div>;
}
