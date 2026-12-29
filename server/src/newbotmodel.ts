import { modelAvailable, providersFor, userProvidersOf, QWEN_PRIVATE_ID } from "./llm/index.js";
import { settings } from "./store.js";
import type { ModelOption } from "./shared.js";

/** A preference for human-created companions only. No provider refresh, inference, key creation, plan change or charge. */
export function newBotModelChoices(userId: string): ModelOption[] {
  const choices = new Map<string, ModelOption>();
  for (const p of [...providersFor(userId), ...userProvidersOf(userId)]) {
    if (p.id === "demo" || p.id === QWEN_PRIVATE_ID || !p.available()) continue;
    for (const model of p.models) {
      const ref = `${p.id}:${model}`;
      if (ref.length <= 200 && model && modelAvailable(ref, userId)) choices.set(ref, { ref, provider: p.label, model, kind: "api" });
    }
  }
  return [...choices.values()];
}
export function newBotDefaultOf(userId: string) {
  const selected = settings.reliability(userId).newBotModel ?? "";
  const options = newBotModelChoices(userId);
  return { selected, unavailable: !!selected && !options.some(m => m.ref === selected), options };
}
/** An invalidated selection never pins a revoked reference to a new bot. The existing inherit-main/server behavior remains. */
export function preferredNewBotModel(userId: string): string | undefined {
  const state = newBotDefaultOf(userId);
  return state.selected && !state.unavailable ? state.selected : undefined;
}
