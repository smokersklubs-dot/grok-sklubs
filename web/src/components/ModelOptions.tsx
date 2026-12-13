import { useT } from "../i18n";
import { engineOf } from "../lib/engines";
import type { ModelOption } from "../types";

export function modelOptionGroups(models: ModelOption[]) {
  const subscriptions = (model: ModelOption) => model.kind === "subscription" || engineOf(model) !== null;
  return [
    { label: "brain.free", models: models.filter((model) => model.free && !subscriptions(model)) },
    { label: "brain.subscriptions", models: models.filter(subscriptions) },
    { label: "brain.otherApi", models: models.filter((model) => !model.free && !subscriptions(model)) },
  ] as const;
}

export function GroupedModelOptions({ models, label }: { models: ModelOption[]; label: (option: ModelOption) => string }) {
  const t = useT();
  return modelOptionGroups(models).filter((group) => group.models.length).map((group) => <optgroup key={group.label} label={t(group.label)}>
    {group.models.map((model) => <option key={model.ref} value={model.ref} disabled={model.unavailable}>{label(model)}{model.unavailable ? ` — ${t("model.unavailable")}` : model.costPerMessage === 0 ? ` — ${t("model.freePerMessage")}` : ""}</option>)}
  </optgroup>);
}
