/**
 * The model's small round mark in the DOM (the constellation's tooltip and « Voir en liste »): the provider's logo
 * (modelmarks.ts, Simple Icons, unaltered, one colour) or a neutral monogram, with « modèle : Claude » for screen readers.
 */
import { useT } from "../../i18n";
import type { ModelInfo } from "../../lib/modelbrand";
import { BRAND_NAME, contrast, MODEL_MARKS, monogramOf } from "./modelmarks";

/** « Claude », « GPT (OpenAI) », « Llama · local »: the family, its maker when the name does not say it, local or not. */
export function useModelWords(): (m: ModelInfo) => string {
  const t = useT();
  return (m) => {
    const maker = BRAND_NAME[m.brand];
    const base = maker && !m.family.toLowerCase().includes(maker.toLowerCase()) && !["claude", "gemini", "mistral", "deepseek", "qwen", "kimi", "openrouter"].includes(m.brand) ? `${m.family} (${maker})` : m.family;
    return m.local ? `${base} · ${t("cst.model.local")}` : base;
  };
}

export function ModelMark({ model, size = 18 }: { model: ModelInfo; size?: number }) {
  const t = useT();
  const words = useModelWords();
  const mark = MODEL_MARKS[model.brand];
  const label = t("cst.model.aria", { model: words(model) });
  // A near-black mark takes the text colour, so it reads on a dark theme too.
  return (
    <span className={`cst-model brand-${model.brand}`} role="img" aria-label={label} title={label} style={{ width: size, height: size }}>
      {mark ? (
        <svg viewBox="0 0 24 24" width={Math.round(size * 0.6)} height={Math.round(size * 0.6)} aria-hidden="true" focusable="false" style={{ color: contrast(mark.hex, "#000000") < 2 ? undefined : mark.hex }}>
          <path d={mark.d} fill="currentColor" />
        </svg>
      ) : (
        <span aria-hidden="true">{monogramOf(model.brand, model.family)}</span>
      )}
    </span>
  );
}
