import { useState } from "react";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { DESTINATION_OF } from "../lib/destinations";
import { STUDIO_READY, STUDIO_TARGET, STUDIOS, STUDIO_ICON3D, studioOfDestination, type Studio } from "../lib/production";
import { openDestination } from "./DestinationNav";
import { Icon } from "./Icon";
import { X3dIcon } from "./XField";
import { DesignStudio } from "./designStudioRoute";

/**
 * « Production » (lib/production.ts): the studios' group of the sidebar, below the seven destinations — a foldable
 * heading (remembered in this browser), then one row per studio with its Higgsfield 3D icon (a rail of icons when the
 * sidebar is folded) — and the same studios as tiles in the phone's « Plus » sheet. Each opens its real module; a studio
 * without one yet says « à venir » next to its name and opens a page that says what exists today (StudioHub.tsx).
 */
/** Design Studio counts as ready once its screen is in the build (designStudioRoute.ts). */
const studioReady = (s: Studio) => STUDIO_READY[s] || (s === "design" && !!DesignStudio);
const FOLD_KEY = "sklubot.production.folded";
const readFold = () => { try { return localStorage.getItem(FOLD_KEY) === "1"; } catch { return false; } };

export function openStudio(s: Studio): void {
  const target = STUDIO_TARGET[s];
  if (target.kind === "videoStudio") useStore.getState().openModal({ kind: "videoStudio" });
  else openDestination(target.dest);
}

export function ProductionNav({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const view = useStore((s) => s.view);
  const videoOpen = useStore((s) => s.modal?.kind === "videoStudio");
  const current = videoOpen ? "video" : studioOfDestination(DESTINATION_OF[view]);
  const [folded, setFolded] = useState(readFold);
  const fold = () => setFolded((v) => { try { localStorage.setItem(FOLD_KEY, v ? "0" : "1"); } catch { /* no storage */ } return !v; });
  return (
    <div className={`xf-prod-nav ${collapsed ? "is-rail" : ""}`}>
      {!collapsed && (
        <button type="button" className="sidebar-heading sidebar-fold xf-prod-heading" aria-expanded={!folded} aria-controls="xf-prod-list" onClick={fold}>
          <Icon name="chevronDown" size={13} className={folded ? "is-folded" : ""} />{t("xf.prod.title")}
        </button>
      )}
      {(!folded || collapsed) && (
        <ul id="xf-prod-list" className="dest-nav xf-prod-list" aria-label={t("xf.prod.title")}>
          {STUDIOS.map((s) => {
            const label = t(`xf.prod.${s}` as Key);
            const soon = !studioReady(s);
            return (
              <li key={s}>
                <button type="button" className={`nav-row dest-row xf-prod-row ${current === s ? "is-active" : ""}`} data-studio={s} aria-current={current === s ? "page" : undefined}
                  onClick={() => openStudio(s)} title={collapsed ? label : undefined} aria-label={collapsed ? `${label}${soon ? `, ${t("xf.prod.soon")}` : ""}` : undefined}>
                  <span className="nav-row-icon"><X3dIcon name={STUDIO_ICON3D[s]} size={collapsed ? 26 : 22} /></span>
                  {!collapsed && <span className="nav-row-label">{label}</span>}
                  {!collapsed && soon && <span className="xf-soon">{t("xf.prod.soon")}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The studios in the phone's « Plus » sheet: tiles with their 3D icon. */
export function ProductionTiles({ onPick }: { onPick: () => void }) {
  const t = useT();
  const view = useStore((s) => s.view);
  const current = studioOfDestination(DESTINATION_OF[view]);
  return (
    <>
      <h3 className="plus-heading">{t("xf.prod.title")}</h3>
      <ul className="plus-grid xf-prod-tiles" aria-label={t("xf.prod.title")}>
        {STUDIOS.map((s) => (
          <li key={s}>
            <button type="button" className={`plus-tile ${current === s ? "is-active" : ""}`} aria-current={current === s ? "page" : undefined} data-studio={s} onClick={() => { onPick(); openStudio(s); }}>
              <span className="plus-tile-icon xf-prod-tile-icon"><X3dIcon name={STUDIO_ICON3D[s]} size={32} /></span>
              <span>{t(`xf.prod.${s}` as Key)}{!studioReady(s) && <span className="xf-soon">{t("xf.prod.soon")}</span>}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
