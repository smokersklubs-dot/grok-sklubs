import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../i18n";
import { clientErrorPayload } from "../../../server/src/clientshared/clienterror";
import { Icon } from "./Icon";
import "./ErrorBoundary.css";

/**
 * A display error stays where it happened (sweep reports: « une erreur d'affichage ne vide jamais tout l'écran »).
 * React drops the whole tree on an error thrown while rendering, unless a boundary catches it: each big part of the
 * window (the chat, the chats beside, the side panels, Settings, the app itself) sits in one of these. The broken part
 * shows a short card with « Réessayer » (draws it again) and « Recharger la page »; the rest of the screen keeps working.
 * The error also goes to the server as one cleaned, structured log line (POST /api/client-errors,
 * clientshared/clienterror.ts: part of the screen, message, a few stack frames — never page content or
 * user text), once per distinct error per page load, so a broken screen leaves a trace. Our own code
 * (React's documented
 * getDerivedStateFromError / componentDidCatch, https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary).
 */
interface Props { children: ReactNode; /** a modal part: a « Fermer » button so the broken part can be left without reloading (hard test 3) */ onClose?: () => void; /** what this part is, for the card ("chat", "settings"…) */ area?: string; /** a change of this value draws the part again */ resetKey?: unknown; compact?: boolean }
interface State { error: Error | null; key: unknown }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };
  static getDerivedStateFromError(error: Error): Partial<State> { return { error }; }
  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { key: props.resetKey, error: null } : null;
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[display:${this.props.area ?? "app"}]`, error, info.componentStack);
    reportClientError(this.props.area ?? "app", error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className={`display-error ${this.props.compact ? "is-compact" : ""}`} role="alert" data-area={this.props.area ?? "app"}>
        <Icon name="alert" size={18} />
        <div className="display-error-text">
          <strong>{t("display.errorTitle")}</strong>
          {!this.props.compact && <span className="muted">{t("display.errorHint")}</span>}
        </div>
        <div className="display-error-actions">
          <button type="button" className="btn btn-small" onClick={() => this.setState({ error: null })}>{t("display.retry")}</button>
          {this.props.onClose && <button type="button" className="btn btn-small btn-ghost" onClick={this.props.onClose}>{t("settings.close")}</button>}
          {!this.props.compact && <button type="button" className="btn btn-small btn-ghost" onClick={() => location.reload()}>{t("display.reload")}</button>}
        </div>
      </div>
    );
  }
}

/** Distinct errors already reported on this page load: a render loop must not flood the server log. */
const reported = new Set<string>();
function reportClientError(area: string, error: Error, componentStack?: string | null) {
  try {
    const payload = clientErrorPayload(area, error, componentStack);
    if (!payload) return;
    const key = `${payload.area}:${payload.message}`;
    if (reported.has(key) || reported.size >= 20) return;
    reported.add(key);
    void fetch("/api/client-errors", {
      method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
    }).catch(() => undefined);
  } catch { /* reporting must never break the error card itself */ }
}
