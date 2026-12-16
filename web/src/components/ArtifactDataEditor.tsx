import { useState } from "react";
import { api, ApiError, enc, errText } from "../api";
import { useStore } from "../store";
import { canWrite, MAX_DATA_BYTES, parseReplacement, type DataRecord, type DataScope, type Role } from "../lib/artifactCollaboration";
import { useSharingText } from "./artifactSharingText";
import { ConfirmButton, ErrorNote } from "./ui";

/** Load scopes separately and only on request. Drafts never enter the page or persistent browser storage. */
export function ArtifactDataEditor({ token, scope, role, onDraft, onDenied }: {
  token: string; scope: DataScope; role: Role; onDraft: (dirty: boolean) => void; onDenied: () => void;
}) {
  const t = useSharingText();
  const account = useStore(s => s.user?.id);
  const [record, setRecord] = useState<DataRecord | null>(null);
  const [generation, setGeneration] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const path = "/pages/" + enc(token) + "/data/" + scope;
  const writable = canWrite(role, scope);
  const request = async (replacement?: { value: unknown }) => {
    if (!account || busy || (replacement && (!record || !writable))) return;
    setBusy(true); setError(""); setSaved(false);
    try {
      const row = await api<DataRecord>(replacement ? "PUT" : "GET", path,
        replacement ? { revision: record!.revision, value: replacement.value } : undefined, undefined, account);
      if (!Number.isSafeInteger(row?.revision) || row.revision < 0 || !Object.hasOwn(row, "value")) throw Error(t("invalid"));
      setRecord(row); setText(""); onDraft(false); setSaved(!!replacement);
    } catch (e) {
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) { setRecord(null); setText(""); onDraft(false); onDenied(); }
      setError(e instanceof ApiError && e.status === 409 ? t("stale") : errText(e));
    } finally { setBusy(false); }
  };
  const download = () => {
    if (!record || record.value === null) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(record.value)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.download = "artifact-" + scope + "-r" + record.revision + ".json";
    anchor.href = url; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <details>
    <summary>{t(scope)}</summary>
    <p className="field-hint">{t("sensitive")}</p>
    <div className="modal-foot">
      {text ? <ConfirmButton className="btn btn-small" label={t("refresh")} disabled={busy} onConfirm={() => request()} />
        : <button type="button" className="btn btn-small" disabled={busy} onClick={() => void request()}>{t(record ? "refresh" : "open")}</button>}
      {record && record.value !== null && <button type="button" className="btn btn-small" disabled={busy} onClick={download}>{t("download")}</button>}
      {saved && <span role="status">{t("saved")}</span>}
    </div>
    {record && <>
      <label className="field">{t(scope)} · r{record.revision}
        <textarea readOnly className="input" rows={3} value={JSON.stringify(record.value, null, 2)} />
      </label>
      {writable && <>
        <label className="field">{t("replace")} · 64 KiB
          <textarea className="input" value={text} spellCheck={false} rows={3} maxLength={MAX_DATA_BYTES + 1} disabled={busy}
            onChange={e => { setText(e.target.value); setGeneration(n => n + 1); setSaved(false); onDraft(!!e.target.value); }} />
        </label>
        <div className="modal-foot">
          <ConfirmButton key={generation} className="btn btn-small" label={t("replace")} disabled={busy || !text.trim()} onConfirm={async () => {
            const value = parseReplacement(text);
            if (!value) return setError(t("invalid"));
            await request(value);
          }} />
          {record.value !== null && <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("erase")}
            disabled={busy || !!text} onConfirm={() => request({ value: null })} />}
        </div>
      </>}
    </>}
    <ErrorNote>{error}</ErrorNote>
  </details>;
}
