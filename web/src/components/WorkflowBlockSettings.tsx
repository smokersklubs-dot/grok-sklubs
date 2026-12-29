import { useState } from "react";
import { useT } from "../i18n";
type Props = { config?: Record<string, unknown>; isHttp: boolean; canIgnore?: boolean; disabled: boolean; lastOutput?: string; onChange: (config: Record<string, unknown>) => void };
/** Settings every processing block shares: what happens on an error, and (for a service call) one call per list item. Applied straight to the draft; saving stays explicit. */
export function WorkflowBlockSettings({ config, isHttp, canIgnore = true, disabled, lastOutput, onChange }: Props) {
  const t = useT();
  const pinned = config && Object.prototype.hasOwnProperty.call(config, "pinned") ? config.pinned : undefined;
  const [pinText, setPinText] = useState<string | null>(null);
  const [pinError, setPinError] = useState("");
  const onError = config?.onError === "continue" ? "continue" : "stop";
  const each = config?.each && typeof config.each === "object" ? config.each as { max?: number } : null;
  const put = (patch: Record<string, unknown>) => { const next = { ...(config ?? {}), ...patch }; for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]; onChange(next); };
  const method = String(((config?.operation as Record<string, unknown> | undefined)?.method) ?? "GET").toUpperCase();
  const off = config?.disabled === true;
  const note = typeof config?.note === "string" ? config.note : "";
  const modified = onError === "continue" || !!each || pinned !== undefined || off || !!note;
  return <details className="wf-block-settings" open={modified || undefined}>
    <summary>{t("workflow.settings.title")}{modified ? " · " + t("workflow.settings.modified") : ""}</summary>
    <fieldset className="wf-ndv-simple" disabled={disabled}>
      <label className="wf-ndv-check"><input type="checkbox" checked={off} onChange={(e) => put({ disabled: e.target.checked ? true : undefined })}/> {t("workflow.settings.disable")}</label>
      {off && <p className="wf-ndv-hint">{t("workflow.settings.disabledHint")}</p>}
      <label className="wf-ndv-field">{t("workflow.settings.note")}
        <textarea className="input" rows={2} maxLength={500} placeholder={t("workflow.settings.notePlaceholder")} value={note} onChange={(e) => put({ note: e.target.value || undefined })}/>
      </label>
      <label className="wf-ndv-field">{t("workflow.settings.onError")}
        <select className="input" value={onError} onChange={(e) => put({ onError: e.target.value === "continue" ? "continue" : undefined })}>
          <option value="stop">{t("workflow.settings.stop")}</option>
          <option value="continue" disabled={!canIgnore}>{t("workflow.settings.continue")} {"{ error }"}</option>
        </select>
      </label>
      {onError === "continue" && <p className="wf-ndv-hint">{t("workflow.settings.continueHint")}</p>}
      <div className="wf-ndv-field">
        <label className="wf-ndv-field">{t("workflow.settings.pinned")}
          <textarea className="input wf-mono" rows={3} placeholder='{"id": 42}' value={pinText ?? (pinned === undefined ? "" : JSON.stringify(pinned, null, 2))}
            onChange={(e) => { const text = e.target.value; setPinText(text); if (!text.trim()) { setPinError(""); put({ pinned: undefined }); return; } try { const v = JSON.parse(text) as unknown; if (JSON.stringify(v).length > 100_000) throw new Error("too big"); setPinError(""); put({ pinned: v }); } catch { setPinError(t("workflow.settings.pinInvalid")); } }}/>
        </label>
        {lastOutput && <button type="button" className="btn btn-small" onClick={() => { try { const v = JSON.parse(lastOutput) as unknown; setPinText(JSON.stringify(v, null, 2)); setPinError(""); put({ pinned: v }); } catch { /* keep as is */ } }}>{t("workflow.settings.pinLast")}</button>}
        {pinError && <p role="alert" className="wf-ndv-warn">{pinError}</p>}
        <p className="wf-ndv-hint">{pinned !== undefined ? t("workflow.settings.pinActive") + " " : ""}{t("workflow.settings.pinHint")}</p>
      </div>
      {isHttp && <>
        <label className="wf-ndv-check"><input type="checkbox" checked={!!each} onChange={(e) => put({ each: e.target.checked ? { max: 20 } : undefined })}/> {t("workflow.settings.each")}</label>
        {each && <>
          <label className="wf-ndv-field">{t("workflow.settings.eachMax")}<input className="input" type="number" min={1} max={20} value={each.max ?? 20} onChange={(e) => put({ each: { max: Math.min(20, Math.max(1, Math.floor(Number(e.target.value)) || 1)) } })}/></label>
          <p className="wf-ndv-hint">{t("workflow.settings.eachHint", { path: "{{/" + t("workflow.ph.fieldName") + "}}" })} {t(method !== "GET" && method !== "HEAD" ? "workflow.settings.eachWrites" : "workflow.settings.eachReads")} {t("workflow.settings.eachLimit")}</p>
        </>}
      </>}
    </fieldset>
  </details>;
}
