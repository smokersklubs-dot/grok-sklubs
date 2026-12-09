import { useEffect } from "react";
import { useT } from "../i18n";
import { useStore } from "../store";
import { useCapabilities } from "../lib/capabilities";
import { sortCapabilities } from "../../../server/src/clientshared/capabilities";
import { CapabilityRow } from "./Capability";
import { DestinationHeader } from "./DestinationNav";
import { Empty, IconButton, Loading } from "./ui";

/**
 * Applications (docs/experience/MISE-EN-OEUVRE.md): the services and devices linked to the account, each with its
 * availability from the capability contract (server/src/clientshared/capabilities.ts) — connected tools and app
 * accounts, the user's own computers, telephony, notifications on this device, image and video services — and the
 * action that fixes what is not available. Adding or managing a tool opens the existing catalogue (ConnectorsModal);
 * the rest opens its section of Réglages. A dedicated page per app (accounts, scopes, access log) is lot D.
 */
export function AppsView() {
  const t = useT();
  const caps = useCapabilities();
  const connectors = useStore((s) => s.connectors);
  const connectorsError = useStore((s) => s.connectorsError);
  const { openModal, loadConnectors } = useStore.getState();
  useEffect(() => { void loadConnectors(); }, [loadConnectors]);
  const tools = sortCapabilities(caps.list.filter((c) => c.id.startsWith("tool:") || c.id.startsWith("app:")));
  const devices = sortCapabilities(caps.list.filter((c) => ["devices", "telephony", "push"].includes(c.id)));
  const services = sortCapabilities(caps.list.filter((c) => ["images", "video"].includes(c.id)));
  return (
    <section className="main dest-page apps-view" aria-labelledby="apps-title">
      <DestinationHeader titleId="apps-title" title={t("dest.apps")} lead={t("apps.lead")} actions={
        <>
          <IconButton icon="refresh" label={t("cap.action.retry")} onClick={() => { caps.reload(); void loadConnectors(); }} />
          <button type="button" className="btn btn-primary" onClick={() => openModal({ kind: "connectors" })}>{t("apps.add")}</button>
        </>
      } />
      <div className="dest-body">
        <section className="home-section" aria-labelledby="apps-tools">
          <header className="home-section-head"><h2 id="apps-tools">{t("apps.tools")}</h2></header>
          {connectorsError && !connectors && <p className="home-offline" role="status">{connectorsError}</p>}
          {connectors == null && !connectorsError ? <Loading /> : tools.length
            ? <ul className="cap-list">{tools.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>
            : <Empty icon="plug" title={t("apps.noTool")}>{t("apps.noToolHint")}</Empty>}
        </section>
        <section className="home-section" aria-labelledby="apps-devices">
          <header className="home-section-head"><h2 id="apps-devices">{t("apps.devices")}</h2></header>
          {!caps.ready ? <Loading /> : <ul className="cap-list">{devices.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>}
        </section>
        <section className="home-section" aria-labelledby="apps-services">
          <header className="home-section-head"><h2 id="apps-services">{t("apps.services")}</h2></header>
          <ul className="cap-list">{services.map((c) => <CapabilityRow key={c.id} cap={c} reload={caps.reload} />)}</ul>
        </section>
      </div>
    </section>
  );
}
