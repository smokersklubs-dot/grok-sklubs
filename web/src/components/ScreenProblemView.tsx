import { useT } from "../i18n";
import type { ScreenProblem } from "../lib/screenproblem";
import { useStore } from "../store";
import { Icon } from "./Icon";

/** The viewer's message for one screen problem (lib/screenproblem.ts), with the one button that helps. */
export function ScreenProblemView({ problem, name, waking, error, onWake, onRetry }: { problem: ScreenProblem; name: string; waking?: boolean; error?: string | null; onWake?: () => void; onRetry: () => void }) {
  const t = useT();
  return (
    <div className={`viewer-empty screen-problem is-${problem}`} role={problem === "asleep" ? "status" : "alert"} data-problem={problem}>
      <Icon name={problem === "password" ? "lock" : problem === "expired" ? "user" : problem === "asleep" ? "moon" : problem === "offline" ? "plug" : "alert"} size={40} />
      <h3>{t(`screenp.${problem}.title`, { name })}</h3>
      <p>{t(problem === "asleep" && waking ? "screenp.asleep.waking" : `screenp.${problem}.text`, { name })}</p>
      {problem === "asleep" && error && <p className="card-error" role="alert">{error}</p>}
      {problem === "asleep" && onWake && <button type="button" className="btn btn-primary" disabled={waking} onClick={onWake}>{t(waking ? "viewer.waking" : "viewer.wake")}</button>}
      {(problem === "unreachable" || problem === "offline") && <button type="button" className="btn" onClick={onRetry}><Icon name="refresh" size={14} /> {t("viewer.retry")}</button>}
      {problem === "password" && <div className="screen-problem-actions">
        <button type="button" className="btn" onClick={onRetry}><Icon name="refresh" size={14} /> {t("viewer.retry")}</button>
        <button type="button" className="btn btn-ghost" onClick={() => { useStore.getState().closeViewer(); useStore.getState().openAppSettings("computer"); }}>{t("screenp.password.settings")}</button>
      </div>}
      {problem === "expired" && <button type="button" className="btn btn-primary" onClick={() => location.reload()}>{t("screenp.expired.signIn")}</button>}
    </div>
  );
}
