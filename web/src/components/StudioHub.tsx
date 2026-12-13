import type { CSSProperties } from "react";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { STUDIO_ICON3D, type Studio } from "../lib/production";
import { openDestination } from "./DestinationNav";
import { Icon, type IconName } from "./Icon";
import { X3dIcon, XCard, XHeader, XPage, XPill, type XIconName } from "./XField";

/**
 * The honest page of a studio that has no module of its own yet (lib/production.ts STUDIO_READY): Design Studio (until
 * the Design Studio screen lands), 3D & Game and Developer
 * Studio. Same X-Field look as the other pages; it says « à venir » and, above all, what the app already does for it
 * today, each line opening the real screen (Créations: the agents' WebGL pages and the Atelier's code editor;
 * Applications: the agents' computers and GitHub). Nothing here pretends to work.
 */
type Line = { icon: XIconName; title: Key; text: Key; open?: { label: Key; run: () => void; icon: IconName } };

const EXISTS: Partial<Record<Studio, Line[]>> = {
  design: [
    { icon: "brand", title: "xf.hub.design.brand", text: "xf.hub.design.brandText", open: { label: "xf.hub.openBrand", run: () => useStore.getState().openAppSettings("pages"), icon: "settings" } },
    { icon: "image", title: "xf.hub.design.images", text: "xf.hub.design.imagesText", open: { label: "xf.hub.openCreations", run: () => openDestination("creations"), icon: "layers" } },
  ],
  game3d: [
    { icon: "web", title: "xf.hub.3d.webgl", text: "xf.hub.3d.webglText", open: { label: "xf.hub.openCreations", run: () => openDestination("creations"), icon: "layers" } },
    { icon: "developer", title: "xf.hub.computers", text: "xf.hub.computersText", open: { label: "xf.hub.openApps", run: () => openDestination("apps"), icon: "plug" } },
  ],
  developer: [
    { icon: "developer", title: "xf.hub.dev.atelier", text: "xf.hub.dev.atelierText", open: { label: "xf.hub.openCreations", run: () => openDestination("creations"), icon: "layers" } },
    { icon: "apps", title: "xf.hub.computers", text: "xf.hub.computersText", open: { label: "xf.hub.openApps", run: () => openDestination("apps"), icon: "plug" } },
    { icon: "web", title: "xf.hub.dev.github", text: "xf.hub.dev.githubText", open: { label: "xf.hub.openApps", run: () => openDestination("apps"), icon: "plug" } },
  ],
};
const COMING: Partial<Record<Studio, Key[]>> = {
  design: ["xf.hub.design.soon1", "xf.hub.design.soon2", "xf.hub.design.soon3"],
  game3d: ["xf.hub.3d.soon1", "xf.hub.3d.soon2", "xf.hub.3d.soon3"],
  developer: ["xf.hub.dev.soon1", "xf.hub.dev.soon2", "xf.hub.dev.soon3"],
};

export function StudioHub({ studio }: { studio: Studio }) {
  const t = useT();
  const exists = EXISTS[studio] ?? [];
  const coming = COMING[studio] ?? [];
  return (
    <XPage className="studio-hub" labelledBy="studio-title">
      <XHeader titleId="studio-title" title={t(`xf.prod.${studio}` as Key)} badge={t("xf.prod.soon")} lead={t(`xf.hub.${studio}.lead` as Key)} />
      <div className="dest-body">
        <div className="xf-grid-main-aside is-wide-aside">
          <XCard id="hub-exists" icon="check" tone="mint" title={t("xf.hub.exists")} sub={t("xf.hub.existsLead")} index={0}>
            <ul className="xf-hub-list">
              {exists.map((l, i) => (
                <li key={l.title} className="xf-hub-row" style={{ "--i": i + 1 } as CSSProperties}>
                  <X3dIcon name={l.icon} size={56} />
                  <span className="xf-hub-text"><b>{t(l.title)}</b><span>{t(l.text)}</span></span>
                  {l.open && <button type="button" className="btn xf-btn-soft" onClick={l.open.run}><Icon name={l.open.icon} size={16} />{t(l.open.label)}</button>}
                </li>
              ))}
            </ul>
          </XCard>
          <XCard id="hub-coming" icon="clock" title={t("xf.hub.coming")} index={1}>
            <div className="xf-hub-art"><X3dIcon name={STUDIO_ICON3D[studio]} size={120} /></div>
            <ul className="xf-hub-soon">
              {coming.map((k) => <li key={k}><span>{t(k)}</span><XPill tone="violet" icon="clock">{t("xf.prod.soon")}</XPill></li>)}
            </ul>
          </XCard>
        </div>
      </div>
    </XPage>
  );
}
