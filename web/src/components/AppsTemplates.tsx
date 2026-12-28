import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { workflowEntryGate, workflowSelection } from "../lib/workflowEntry";
import { badgeColor, badgeLetters } from "../lib/appBadge";
import { XCard } from "./XField";
import { ErrorNote, Loading } from "./ui";

type Template = { id: string; name: string; description: string; category: string; needs: string[] };

/**
 * « Modèles de workflows » on the Applications page: the ready-made workflows of the Automations studio, one click to
 * copy one into a new draft of the account. Nothing runs and nothing is sent by copying; the studio opens it as a draft.
 */
export function AppsTemplates() {
  const accountId = useStore((s) => s.user?.id || "");
  return accountId ? <AccountAppsTemplates key={accountId} accountId={accountId}/> : null;
}
function AccountAppsTemplates({ accountId }: { accountId: string }) {
  const t = useT();
  const gate = useRef(workflowEntryGate()).current;
  useLayoutEffect(() => { gate.mount(); return () => gate.unmount(); }, [gate]);
  const [list, setList] = useState<Template[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!accountId) return;
    const c = new AbortController();
    api<{ templates: Template[] }>("GET", "/workflow-templates", undefined, c.signal, accountId).then((r) => { if (!c.signal.aborted && useStore.getState().user?.id === accountId) setList(r.templates); }).catch((e) => { if (!c.signal.aborted) setError(errText(e)); });
    return () => c.abort();
  }, [accountId]);
  async function use(tpl: Template) {
    if (busy || useStore.getState().user?.id !== accountId) return;
    const token = gate.begin();
    if (!token) return;
    setBusy(tpl.id); setError("");
    try {
      const result = await api<{ item: unknown }>("POST", "/workflow-templates/use", { template: tpl.id }, undefined, accountId);
      if (!gate.current(token) || useStore.getState().user?.id !== accountId) return;
      const selection = workflowSelection(accountId, result.item);
      if (!selection) throw Error(t("api.generic"));
      useStore.getState().openWorkflowDraft(selection);
    } catch (e) { if (gate.current(token) && useStore.getState().user?.id === accountId) setError(errText(e)); }
    finally { if (gate.finish(token)) setBusy(""); }
  }
  const words = q.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const shown = (list ?? []).filter((x) => words.every((w) => `${x.name} ${x.description} ${x.category}`.toLocaleLowerCase().includes(w)));
  return <XCard id="apps-templates" icon="layers" title={t("apps.templates")} count={list?.length} sub={t("apps.templatesLead")} index={8}>
    {list && list.length > 6 && <div className="app-search"><input className="input" type="search" value={q} maxLength={80} aria-label={t("apps.templateSearch")} placeholder={t("apps.templateSearch")} onChange={(e) => setQ(e.target.value)} /></div>}
    {error && <ErrorNote>{error}</ErrorNote>}
    {!list && !error ? <Loading label={t("apps.loading")} /> : <ul className="app-template-grid">
      {shown.map((x) => <li key={x.id} className="app-template-card">
        <span className="app-badge" aria-hidden="true" style={{ background: badgeColor("tpl-" + x.id) }}>{badgeLetters(x.name)}</span>
        <span className="app-template-text"><strong>{x.name}</strong><span className="muted">{x.category}</span><span>{x.description}</span>{x.needs.length > 0 && <span className="muted">{t("apps.templateNeeds", { list: x.needs.join(", ") })}</span>}</span>
        <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void use(x)} aria-label={`${t("apps.templateUse")} — ${x.name}`}>{busy === x.id ? "…" : t("apps.templateUse")}</button>
      </li>)}
    </ul>}
  </XCard>;
}
