import { useState } from "react";
import { useT } from "../../i18n";
import { splitImageNode } from "./magicLayersDoc.ts";
import { magicSplit } from "./magicLayersDom.ts";
import { MAX_ZONES, MIN_ZONES } from "./magicLayers.ts";
import type { DesignDocData, DesignNode } from "./designModel.ts";

/** « Magic Layers »: splits the selected image into one image per colour zone. Local, no model, no cost, one undo step. */
export function DesignMagicLayers({ doc, pageId, node, onChange, onSelect }: { doc: DesignDocData; pageId: string; node: DesignNode; onChange: (d: DesignDocData, done?: boolean) => void; onSelect?: (ids: string[]) => void }) {
  const t = useT();
  const [zones, setZones] = useState(5), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const run = async () => {
    if (!node.src || busy) return;
    setBusy(true); setMsg("");
    try {
      const r = await magicSplit(node.src, zones);
      if (r.zones.length < 2) { setMsg(t("design.magic.single")); return; }
      const out = splitImageNode(doc, pageId, node.id, r.zones, r.w, r.h, (n, color) => t("design.magic.zoneName", { n, color }));
      if (out === "too_many") setMsg(t("design.magic.tooMany")); else if (out === "too_big") setMsg(t("design.magic.tooBig")); else if (out === "none") setMsg(t("design.magic.failed"));
      else { onChange(out.doc, true); onSelect?.(out.ids.slice(0, 1)); }
    } catch { setMsg(t("design.magic.failed")); } finally { setBusy(false); }
  };
  return (
    <div className="ds-field ds-magic" data-testid="design-magic">
      <span className="ds-label">{t("design.magic.title")}</span>
      <p className="ds-hint">{t("design.magic.hint")}</p>
      <label className="ds-field"><span className="ds-label">{t("design.magic.zones", { n: zones })}</span><input type="range" min={MIN_ZONES} max={MAX_ZONES} step={1} value={zones} onChange={(e) => setZones(Number(e.target.value))} /></label>
      <button type="button" className="ds-btn" disabled={busy} onClick={() => void run()}>{busy ? t("design.magic.busy") : t("design.magic.run")}</button>
      {msg && <p className="ds-pill is-warn" role="alert">{msg}</p>}
    </div>
  );
}
