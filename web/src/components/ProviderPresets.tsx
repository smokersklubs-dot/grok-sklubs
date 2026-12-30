import { useState } from "react";
import { matchesMarket } from "../lib/marketSearch";
import "./Market.css";
import { useT } from "../i18n";
import type { ApiProviderModel } from "../types";
import { Icon } from "./Icon";
import "./SecretMasking.css";

/**
 * Settings → Models → ready-made providers (magpie audit item 2). The list comes from the server (apimodels.ts PRESETS,
 * modelpresets.ts): each one read on the vendor's official documentation. A tile adds the provider with its address
 * filled in; « Créer une clé » opens the vendor's key page in a new tab.
 */
export interface PresetInfo {
  preset: string; name: string; baseUrl: string; images: boolean; models: ApiProviderModel[];
  keysUrl?: string; source?: string; checkedOn?: string; listsModels?: boolean; modelsUrl?: string; local?: boolean;
  free?: boolean; freeSource?: string;
  /** Model names read on the provider's page (Perplexity, Qwen, MiniMax): suggestions, the first one prefilled. */
  modelIds?: string[];
}
export type Presets = Record<string, PresetInfo>;

/** The presets shown as tiles: OpenRouter and DeepSeek keep their own buttons. */
const TILE = (p: PresetInfo) => p.preset !== "openrouter" && p.preset !== "deepseek";
const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };

export function PresetTiles({ presets, taken, onPick }: { presets: Presets; taken: Set<string>; onPick: (p: PresetInfo) => void }) {
  const t = useT();
  // Free tiers first (modelpresets.ts `free`), the rest in the server's order.
  const [search, setSearch]=useState("");
  const [filter, setFilter]=useState("all");
  const tiles = Object.values(presets).filter(TILE);
  const list = tiles.filter(p=>matchesMarket(search,p.preset,p.name,host(p.baseUrl),...p.models.map(m=>m.id),...(p.modelIds??[]))
    && (filter==="all" || (filter==="free" && p.free) || (filter==="local" && p.local) || (filter==="added" && taken.has(p.preset)))).sort((a, b) => Number(!!b.free) - Number(!!a.free));
  if (!tiles.length) return null;
  return (
    <>
      <p className="field-label preset-heading">{t("presets.heading")}</p>
      <div className="market-bar">
        <input type="search" className="input" aria-label={t("presets.heading")} placeholder={t("catalog.search")} value={search} onChange={e=>setSearch(e.target.value)}/>
        <select className="input" aria-label={t("providers.heading")} value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">{t("presets.heading")}</option>
          <option value="free">{t("presets.free")}</option>
          <option value="local">{t("presets.local")}</option>
          <option value="added">{t("presets.added")}</option>
        </select>
        <output>{list.length} / {tiles.length}</output>
      </div>
      {!list.length && <p role="status">{t("catalog.none",{q:search.trim()})}</p>}
      <ul className="preset-grid" aria-label={t("presets.heading")}>
        {list.map((p) => (
          <li key={p.preset} className="preset-tile">
            <span className="preset-name">{p.name}{p.free && <span className="preset-free" title={t("presets.freeTitle")}>{t("presets.free")}</span>}{taken.has(p.preset) && <span className="muted small"> · {t("presets.added")}</span>}</span>
            <span className="muted small truncate">{p.local ? t("presets.local") : host(p.baseUrl)}</span>
            <span className="preset-actions">
              <button type="button" className="btn btn-small" onClick={() => onPick(p)}><Icon name="plus" size={14} /> {t("presets.add")}</button>
              {p.keysUrl && !p.local && <a className="btn btn-small btn-ghost" href={p.keysUrl} target="_blank" rel="noopener noreferrer">{t("presets.createKey")} <Icon name="external" size={12} /></a>}
            </span>
          </li>
        ))}
      </ul>
      <p className="muted small">{t("presets.note")}</p>
    </>
  );
}

/** What the form says for a preset: where to create the key, where the model names are, what to type for a local program. */
export function PresetHints({ p }: { p: PresetInfo | undefined }) {
  const t = useT();
  if (!p || p.preset === "openrouter") return null;
  return (
    <div className="preset-hints">
      {p.keysUrl && !p.local && <a href={p.keysUrl} target="_blank" rel="noopener noreferrer"><Icon name="key" size={13} /> {t("presets.createKeyAt", { name: p.name })}</a>}
      {p.local && <span className="field-hint">{t("presets.localKey")}</span>}
      {p.free && !p.local && (
        <span className="field-hint">{t("presets.freeTitle")} {p.freeSource && <a href={p.freeSource} target="_blank" rel="noopener noreferrer">{host(p.freeSource)}</a>}</span>
      )}
      {p.listsModels === false && (
        <span className="field-hint">{t("presets.typeModel")} {p.modelsUrl && <a href={p.modelsUrl} target="_blank" rel="noopener noreferrer">{t("presets.modelsPage")}</a>}</span>
      )}
      {!!p.modelIds?.length && <span className="field-hint">{t("presets.modelIds", { names: p.modelIds.join(", ") })}</span>}
      {p.listsModels && !p.models.length && <span className="field-hint">{t("presets.readList")}</span>}
      {p.source && <span className="field-hint">{t("presets.source", { date: p.checkedOn ?? "" })} <a href={p.source} target="_blank" rel="noopener noreferrer">{host(p.source)}</a></span>}
    </div>
  );
}
