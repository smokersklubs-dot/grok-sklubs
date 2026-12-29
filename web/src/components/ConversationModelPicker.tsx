import { useEffect, useState, type CSSProperties } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { prettyModel } from "../lib/engines";
import { useKeyboardInset } from "../lib/fullView";
import { orderModels, retiredRefs } from "../lib/modelfavs";
import type { ModelOption } from "../types";
import { Icon } from "./Icon";
import { modelOptionGroups } from "./ModelOptions";
import { SubscriptionAccountMeta } from "./SubscriptionAccountMeta";
import { ErrorNote, Loading, Modal } from "./ui";

type Props = {
  botId: string;
  defaultModel: string;
  chosen: string;
  favorites: string[];
  onFavorite: (ref: string) => void;
  onPick: (ref: string) => void;
  onClose: () => void;
};

const words = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

export function ConversationModelPicker({ botId, defaultModel, chosen, favorites, onFavorite, onPick, onClose }: Props) {
  const t = useT();
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const keyboardInset = useKeyboardInset();
  useEffect(() => {
    let active = true;
    api<{ models: ModelOption[] }>("GET", `/models?bot=${enc(botId)}`)
      .then((r) => { if (active) setModels(r.models.filter((model) => !model.ref.startsWith("demo:"))); },
        (e) => { if (active) setError(errText(e)); });
    return () => { active = false; };
  }, [botId, attempt]);

  const terms = words(query.trim()).split(/\s+/).filter(Boolean);
  const matches = (label: string) => { const name = words(label); return terms.every((term) => name.includes(term)); };
  const visible = orderModels((models ?? []).filter((model) => matches(`${model.model} ${prettyModel(model.model)} ${model.provider}`)), favorites);
  const modelLabel = (ref: string) => prettyModel(ref.split(":").slice(1).join(":") || ref);
  const retired = models ? retiredRefs(models, [chosen, defaultModel]).filter(ref => ref !== "auto" && matches(ref)) : [];
  return (
    <div className="conversation-model-overlay" style={{ "--model-keyboard-inset": `${keyboardInset}px` } as CSSProperties}>
    <Modal title={t("c7.model.title")} onClose={onClose} className="conversation-model-picker">
      <div className="conversation-model-search">
        <input type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)}
          aria-label={t("c7.model.search")} placeholder={t("c7.model.search")} />
      </div>
      <div className="modal-body conversation-model-list">
        <SubscriptionAccountMeta botId={botId} model={chosen || defaultModel} />
        {!terms.length && <button type="button" className="menu-item" data-autofocus aria-pressed={!chosen} onClick={() => onPick("")}>
          <Icon name={chosen ? "refresh" : "check"} size={16} />
          <span>{t("c7.model.botDefault", { model: defaultModel ? modelLabel(defaultModel) : t("c7.model.default") })}</span>
        </button>}
        {matches(t("modes.auto")) && <button type="button" className="menu-item" aria-pressed={chosen === "auto"} onClick={() => onPick("auto")}>
          <Icon name={chosen === "auto" ? "check" : "brain"} size={16} /><span>{t("modes.auto")}</span>
        </button>}
        {error ? <>
          <ErrorNote>{error}</ErrorNote>
          <button type="button" className="btn btn-small" onClick={() => { setError(""); setAttempt((n) => n + 1); }}>{t("common.tryAgain")}</button>
        </> : models === null && <Loading />}
        {models && !visible.length && !retired.length && <p className="muted small" role="status">{t("c7.model.empty")}</p>}
        {modelOptionGroups(visible).filter((group) => group.models.length).map((group) => (
          <section key={group.label} aria-label={t(group.label)}>
            <h3 className="model-group-label">{t(group.label)}</h3>
            {group.models.map((model) => {
              const label = prettyModel(model.model);
              const starred = favorites.includes(model.ref);
              const action = t(starred ? "c7.model.unstar" : "c7.model.star", { model: label });
              return <div key={model.ref} className="model-row">
                <button type="button" className="menu-item" aria-pressed={model.ref === chosen} disabled={model.unavailable} onClick={() => onPick(model.ref)}>
                  <Icon name={model.ref === chosen ? "check" : "brain"} size={16} />
                  <span className="conversation-model-name"><span>{label}</span><small>{model.note ? `${model.provider} — ${model.note}` : model.provider}</small></span>
                </button>
                <button type="button" className={`icon-btn model-fav${starred ? " is-on" : ""}`} aria-pressed={starred} aria-label={action}
                  title={action} onClick={() => onFavorite(model.ref)}><Icon name="star" size={14} /></button>
              </div>;
            })}
          </section>
        ))}
        {retired.map((ref) => <button key={ref} type="button" className="menu-item" disabled>
          <Icon name="eyeOff" size={16} /><span className="conversation-model-name">
            <span>{modelLabel(ref)}</span><small>{t("c7.model.retired")}</small>
          </span>
        </button>)}
      </div>
    </Modal>
    </div>
  );
}
