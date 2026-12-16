import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { badgeColor, badgeLetters } from "../lib/appBadge";
import { Icon } from "./Icon";
import { ErrorNote, Loading } from "./ui";

type Template = { id: string; name: string; description: string; category: string; needs: string[] };

/**
 * « Modèles de workflows » on the Applications page: the ready-made workflows of the Automations studio, one click to
 * copy one into a new draft of the account. Nothing runs and nothing is sent by copying; the studio opens it as a draft.
 */
export function AppsTemplates() {
  const t = useT();
  const accountId = useStore((s) => s.user?.id || "");
  const setView = useStore((s) => s.setView);
  const [list, setList] = useState<Template[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!accountId) return;
    const c = new AbortController();
    api<{ templates: Template[] }>("GET", "/workflow-templates", undefined, c.signal, accountId).then((r) => setList(r.templates)).catch((e) => { if (!c.signal.aborted) setError(errText(e)); });
    return () => c.abort();
  }, [accountId]);
  async function use(tpl: Template) {
    if (busy) return;
    setBusy(tpl.id); setError(""); setDone("");
    try { await api("POST", "/workflow-templates/use", { template: tpl.id }, undefined, accountId); setDone(tpl.name); }
    catch (e) { setError(errText(e)); } finally { setBusy(""); }
  }
  const words = q.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const shown = (list ?? []).filter((x) => words.every((w) => `${x.name} ${x.description} ${x.category}`.toLocaleLowerCase().includes(w)));
  return <section className="home-section" aria-labelledby="apps-templates">
    <header className="home-section-head"><h2 id="apps-templates"><Icon name="layers" size={18} />{t("apps.templates")}</h2>{list && <span className="home-count">{list.length}</span>}</header>
    <p className="dest-lead">{t("apps.templatesLead")}</p>
    {list && list.length > 6 && <div className="app-search"><input className="input" type="search" value={q} maxLength={80} aria-label={t("apps.templateSearch")} placeholder={t("apps.templateSearch")} onChange={(e) => setQ(e.target.value)} /></div>}
    {error && <ErrorNote>{error}</ErrorNote>}
    {done && <p role="status" className="app-template-done">{t("apps.templateCopied", { name: done })} <button type="button" className="link" onClick={() => setView("workflow")}>{t("apps.templateOpen")}</button></p>}
    {!list && !error ? <Loading label={t("apps.loading")} /> : <ul className="app-template-grid">
      {shown.map((x) => <li key={x.id} className="app-template-card">
        <span className="app-badge" aria-hidden="true" style={{ background: badgeColor("tpl-" + x.id) }}>{badgeLetters(x.name)}</span>
        <span className="app-template-text"><strong>{x.name}</strong><span className="muted">{x.category}</span><span>{x.description}</span>{x.needs.length > 0 && <span className="muted">{t("apps.templateNeeds", { list: x.needs.join(", ") })}</span>}</span>
        <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void use(x)} aria-label={`${t("apps.templateUse")} — ${x.name}`}>{busy === x.id ? "…" : t("apps.templateUse")}</button>
      </li>)}
    </ul>}
  </section>;
}
