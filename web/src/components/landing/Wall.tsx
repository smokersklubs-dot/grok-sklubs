/**
 * « 177 compagnons »: every companion of the collection (their still pictures, loaded lazily), filtered by colour; a
 * touch picks one and it says hello.
 */
import { useState } from "react";
import { COMPANION_COLORS, COMPANION_IDS, splitCompanion } from "../../types";
import { useT, type Key } from "../../i18n";
import { companionSrc } from "../character/companion";
import { FUR } from "./data";
import { Heading, useToast } from "./kit";

export function Wall() {
  const t = useT();
  const toast = useToast();
  const [color, setColor] = useState("");
  const [chosen, setChosen] = useState("");
  const nameOf = (id: string) => { const s = splitCompanion(id); return s ? `${t(`companion.shape.${s.shape}` as Key)} ${t(`companion.color.${s.color}` as Key).toLowerCase()}` : id; };
  return (
    <section className="lx-sec" aria-labelledby="lx-wall-t">
      <div className="lx-wrap is-center">
        <Heading id="lx-wall-t" eyebrow={t("lx.wall.eyebrow")} title={t("lx.wall.title", { n: COMPANION_IDS.length })} grad={t("lx.wall.grad")} lead={t("lx.wall.lead")} />
        <div className="lx-filters" role="group" aria-label={t("lx.wall.filter")}>
          <button type="button" className={`is-all${color ? "" : " is-on"}`} aria-pressed={!color} onClick={() => setColor("")}>{t("lx.wall.all")}</button>
          {COMPANION_COLORS.map((c) => <button key={c} type="button" className={color === c ? "is-on" : ""} aria-pressed={color === c} aria-label={t(`companion.color.${c}` as Key)} title={t(`companion.color.${c}` as Key)} style={{ background: FUR[c] }} onClick={() => setColor(c)} />)}
        </div>
        <div className="lx-wall">
          {COMPANION_IDS.map((id) => {
            const off = !!color && !id.endsWith(`-${color}`);
            return (
              <button key={id} type="button" className={`${off ? "is-off" : ""}${chosen === id ? " is-sel" : ""}`} aria-label={nameOf(id)} title={nameOf(id)} tabIndex={off ? -1 : undefined}
                onClick={() => { setChosen(id); toast(t("lx.wall.hi", { name: nameOf(id) })); }}>
                <img src={companionSrc(id, 96)} alt="" width={64} height={64} loading="lazy" decoding="async" />
              </button>
            );
          })}
        </div>
        <p className="lx-pickd" aria-live="polite">{chosen ? t("lx.wall.picked", { name: nameOf(chosen) }) : " "}</p>
      </div>
    </section>
  );
}
