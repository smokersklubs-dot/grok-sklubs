import { useState } from "react";
import { api, errText } from "../api";
import type { WorkflowKey } from "./WorkflowHttpEditor";
import { intlLocale, useT } from "../i18n";
import { ConfirmButton } from "./ui";

type Props = { accountId: string; keys: WorkflowKey[] | null; disabled: boolean; onChange: (keys: WorkflowKey[]) => void };

/**
 * « Clés des services »: keys used by « Appel à un service » blocks. A key is typed once, sent to the server, kept
 * encrypted there and never shown again; each key works only for the site it was saved for.
 */
export function WorkflowKeys({ accountId, keys, disabled, onChange }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [where, setWhere] = useState<"header" | "query">("header");
  const [header, setHeader] = useState("Authorization");
  const [prefix, setPrefix] = useState("Bearer");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save() {
    if (busy || disabled || !name.trim() || !host.trim() || !secret) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const r = await api<{ credential: WorkflowKey }>("POST", "/workflow-credentials", { name: name.trim(), host: host.trim(), location: where, header: header.trim(), prefix: where === "query" ? "" : prefix.trim(), secret }, undefined, accountId);
      onChange([...(keys ?? []), r.credential]);
      setSecret(""); setName(""); setHost("");
      setNotice(t("workflow.keys.saved", { name: r.credential.name, host: r.credential.host }));
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function remove(k: WorkflowKey) {
    if (busy || disabled) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("DELETE", "/workflow-credentials/" + encodeURIComponent(k.id), undefined, undefined, accountId);
      onChange((keys ?? []).filter((x) => x.id !== k.id));
      setNotice(t("workflow.keys.deleted"));
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  return <section className="wf-runtime wf-keys" aria-label={t("workflow.keys.title")}>
    <div className="wf-panel-head">
      <h3>{t("workflow.keys.title")} {keys && <span>{keys.length}</span>}</h3>
      <button type="button" className="btn btn-small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? t("workflow.keys.close") : t("workflow.keys.manage")}</button>
    </div>
    <p>{t("workflow.keys.text")}</p>
    {open && <>
      {keys === null ? <p role="status">{t("workflow.common.loading")}</p> : keys.length === 0 ? <p>{t("workflow.keys.none")}</p> :
        <ul className="wf-key-list">{keys.map((k) => <li key={k.id}><span><strong>{k.name}</strong><small>{k.host} · {t(k.location === "query" ? "workflow.keys.queryOf" : "workflow.keys.headerOf", { header: k.header })}{k.prefix ? ` (${k.prefix} …)` : ""} · {k.lastUsedAt ? t("workflow.keys.usedOn", { date: new Date(k.lastUsedAt).toLocaleString(intlLocale()) }) : t("workflow.keys.neverUsed")}</small></span><ConfirmButton className="btn btn-small" disabled={busy || disabled} label={t("workflow.common.delete")} confirmLabel={t("workflow.keys.deleteConfirm", { name: k.name })} onConfirm={() => void remove(k)} /></li>)}</ul>}
      <fieldset className="wf-connections" disabled={busy || disabled}>
        <legend>{t("workflow.keys.new")}</legend>
        <div className="wf-connection-controls">
          <label>{t("workflow.common.name")}<input className="input" value={name} maxLength={80} placeholder={t("workflow.keys.namePlaceholder")} onChange={(e) => setName(e.target.value)}/></label>
          <label>{t("workflow.keys.site")}<input className="input" value={host} maxLength={253} placeholder="api.example.com" spellCheck={false} onChange={(e) => setHost(e.target.value)}/></label>
          <label>{t("workflow.keys.where")}
            <select className="input" value={where} onChange={(e) => { const w = e.target.value === "query" ? "query" : "header"; setWhere(w); setHeader(w === "query" ? "apikey" : "Authorization"); }}>
              <option value="header">{t("workflow.keys.whereHeader")}</option>
              <option value="query">{t("workflow.keys.whereQuery")}</option>
            </select>
          </label>
          <label>{where === "query" ? t("workflow.keys.param") : t("workflow.keys.header")}<input className="input" value={header} maxLength={60} spellCheck={false} onChange={(e) => setHeader(e.target.value)}/></label>
          {where === "header" && <label>{t("workflow.keys.prefix")}<input className="input" value={prefix} maxLength={20} placeholder="Bearer" spellCheck={false} onChange={(e) => setPrefix(e.target.value)}/></label>}
          <label>{t("workflow.keys.key")}<input className="input" type="password" autoComplete="off" value={secret} maxLength={4000} onChange={(e) => setSecret(e.target.value)}/></label>
          <button type="button" className="btn btn-small" disabled={!name.trim() || !host.trim() || secret.length < 4} onClick={() => void save()}>{t("workflow.keys.save")}</button>
        </div>
      </fieldset>
    </>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
