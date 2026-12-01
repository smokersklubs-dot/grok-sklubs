import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import type { ModelGroupRule, ModelGroupsList, ModelGroupView, ModelOption } from "../types";
import { Icon } from "./Icon";
import { FallbackEditor, useApiModels } from "./Reliability";
import { ConfirmButton, ErrorNote, IconButton } from "./ui";
import "./ModelGroups.css";

/**
 * Settings → Models: named model groups (server/src/modelgroups.ts). The operator makes a group once — a name, a rule and
 * its models — and every bot (of every account) that picked « group:<name> » follows. Other accounts see the groups they
 * may choose, read only. A free group holds free models only; one free group can be the free plan's default.
 */
const RULES: ModelGroupRule[] = ["order", "rotate", "free_first", "cheapest"];
const isFreeRef = (ref: string) => ref === "orfree:openrouter/free" || (ref.startsWith("orfree:") && ref.endsWith(":free"));
interface Draft { name: string; rule: ModelGroupRule; members: string[]; free: boolean; freeDefault: boolean; isNew: boolean }
const blank = (): Draft => ({ name: "", rule: "order", members: [], free: false, freeDefault: false, isNew: true });

export function ModelGroupsPanel() {
  const t = useT();
  const [list, setList] = useState<ModelGroupsList | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const models = useApiModels();
  useEffect(() => { api<ModelGroupsList>("GET", "/model-groups").then(setList, (e) => setError(errText(e))); }, []);
  if (!list || (!list.editable && list.groups.length === 0)) return error ? <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote> : null;

  const label = (ref: string) => { const m = models?.find((x) => x.ref === ref); return m ? m.model : ref; };
  const offer: ModelOption[] = (models ?? []).filter((m) => !m.ref.startsWith("group:") && (!draft?.free || isFreeRef(m.ref)));
  const save = async () => {
    if (!draft) return;
    setBusy(true); setError(null);
    try {
      setList(await api<ModelGroupsList>("PUT", `/model-groups/${enc(draft.name.trim())}`, { rule: draft.rule, members: draft.members, free: draft.free, freeDefault: draft.free && draft.freeDefault }));
      setDraft(null);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const remove = async (g: ModelGroupView) => {
    setError(null);
    try { setList(await api<ModelGroupsList>("DELETE", `/model-groups/${enc(g.name)}`)); } catch (e) { setError(errText(e)); }
  };

  return (
    <section className="model-groups" aria-labelledby="model-groups-heading">
      <h3 className="pane-heading" id="model-groups-heading">{t("groups.heading")}</h3>
      <p className="muted small">{t(list.editable ? "groups.hint" : "groups.readonlyHint")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {list.groups.length === 0 ? <p className="muted small">{t("groups.empty")}</p> : (
        <ul className="list model-group-list">
          {list.groups.map((g) => (
            <li key={g.name} className="list-row is-card model-group-row">
              <Icon name="users" size={16} />
              <span className="list-row-text">
                <span className="list-row-title">
                  {g.name}
                  {g.free && <span className="group-badge">{t("groups.badgeFree")}</span>}
                  {g.freeDefault && <span className="group-badge is-accent">{t("groups.badgeDefault")}</span>}
                </span>
                <span className="list-row-sub">{t(`groups.rule.${g.rule}` as Key)} · {g.members.map(label).join(" → ")}</span>
              </span>
              {list.editable && (
                <span className="row-gap">
                  <IconButton icon="edit" size={15} label={t("groups.edit", { name: g.name })} onClick={() => setDraft({ ...g, isNew: false })} />
                  <ConfirmButton className="btn btn-small btn-ghost" icon="trash" label={t("common.delete")} ariaLabel={t("groups.remove", { name: g.name })} onConfirm={() => remove(g)} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.editable && !draft && (
        <button type="button" className="btn btn-small" onClick={() => setDraft(blank())}><Icon name="plus" size={14} /> {t("groups.new")}</button>
      )}
      {list.editable && draft && (
        <div className="model-group-editor" role="group" aria-label={draft.isNew ? t("groups.new") : t("groups.edit", { name: draft.name })}>
          <div className="field-row">
            <label className="field">
              <span className="field-label">{t("groups.name")}</span>
              <input className="input" value={draft.name} disabled={!draft.isNew} maxLength={40} placeholder="gratuit-solide" onChange={(e) => setDraft({ ...draft, name: e.target.value.toLowerCase() })} />
              <span className="field-hint">{t("groups.nameHint")}</span>
            </label>
            <label className="field">
              <span className="field-label">{t("groups.rule")}</span>
              <select className="input" value={draft.rule} onChange={(e) => setDraft({ ...draft, rule: e.target.value as ModelGroupRule })}>
                {RULES.map((r) => <option key={r} value={r}>{t(`groups.rule.${r}` as Key)}</option>)}
              </select>
              <span className="field-hint">{t(`groups.ruleHint.${draft.rule}` as Key)}</span>
            </label>
          </div>
          <span className="field-label">{t("groups.members")}</span>
          {models && <FallbackEditor label={t("groups.members")} value={draft.members} models={[...offer, ...(models.filter((m) => draft.members.includes(m.ref) && !offer.includes(m)))]} onChange={(members) => setDraft({ ...draft, members })} />}
          <label className="check-row">
            <input type="checkbox" checked={draft.free} onChange={(e) => setDraft({ ...draft, free: e.target.checked, members: e.target.checked ? draft.members.filter(isFreeRef) : draft.members, freeDefault: e.target.checked && draft.freeDefault })} />
            <span>{t("groups.free")}</span>
          </label>
          <p className="field-hint">{t("groups.freeHint")}</p>
          {draft.free && (
            <label className="check-row">
              <input type="checkbox" checked={draft.freeDefault} onChange={(e) => setDraft({ ...draft, freeDefault: e.target.checked })} />
              <span>{t("groups.freeDefault")}</span>
            </label>
          )}
          <div className="row-gap model-group-actions">
            <button type="button" className="btn btn-primary btn-small" disabled={busy || !draft.name.trim() || draft.members.length === 0} onClick={() => void save()}>{t("groups.save")}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setDraft(null)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
