/**
 * « Relier avec un code », shown where it is needed (RelayLink.tsx):
 *  - inside an OLDER desktop app (1.0.x, 1.1.x: no « Relier » bridge): « Ton appli Sklubot est une ancienne version. »
 *    The new version first (it links in one click), or the code by hand, with drawn steps: the app's menu Sklubot ›
 *    Relais… › Continuer, then the code typed right here;
 *  - inside the new app, after a failed attempt: « Afficher le code » opens the app's code window, then the same steps.
 * The app shows its menus in French on a French system, in English everywhere else (companion/src/main/i18n.js): the
 * step texts quote the labels the person will really see.
 */
import { useState } from "react";
import { useT } from "../i18n";
import type { RelayDevice } from "../types";
import { Icon } from "./Icon";
import type { PickedFile } from "./LandingApps";
import { CodeForm } from "./RelayLink";
import { DownloadButton } from "./RelayLinkBrowser";

/** The app's own words, as the person sees them on screen: its French menus on a French system, else English. */
const APP_LABELS = [
  { menu: "Sklubot", relay: "Relais…", next: "Continuer", code: "K7QF-2M9X" },
  { menu: "Sklubot", relay: "Relay…", next: "Continue", code: "K7QF-2M9X" },
] as const;
const appLabels = () => APP_LABELS[typeof navigator !== "undefined" && /^fr\b/i.test(navigator.language ?? "") ? 0 : 1];

/** Three drawn steps and the code input. old: the steps start in the menu; otherwise with « Afficher le code ». */
export function CodeSteps({ old, onShowCode, onLinked }: { old: boolean; onShowCode?: () => void; onLinked?: (d: RelayDevice) => void }) {
  const t = useT();
  const l = appLabels();
  return (
    <ol className="relay-code-steps">
      <li>
        <span>{old ? t("relayLink.code.old1", { menu: l.menu, item: l.relay }) : t("relayLink.code.app1")}</span>
        {old ? (
          <span className="relay-pic relay-pic-menu" aria-hidden="true">
            <span className="relay-pic-bar"><b>{l.menu}</b></span>
            <span className="relay-pic-list"><span>···</span><b>{l.relay}</b><span>···</span></span>
          </span>
        ) : (
          <button type="button" className="btn btn-small" onClick={onShowCode}><Icon name="monitor" size={13} /> {t("relayLink.code.show")}</button>
        )}
      </li>
      <li>
        <span>{t("relayLink.code.step2", { next: l.next })}</span>
        <span className="relay-pic relay-pic-next" aria-hidden="true">
          <span className="relay-pic-key">{l.next}</span>
          <Icon name="chevronRight" size={14} />
          <span className="relay-pic-code">{l.code}</span>
        </span>
      </li>
      <li>
        <span>{t("relayLink.code.step3")}</span>
        <CodeForm onLinked={onLinked} />
      </li>
    </ol>
  );
}

/** Inside an older desktop app: the update first, the code as the other way. */
export function OldAppLink({ file, osName }: { file: PickedFile | null; osName: string }) {
  const t = useT();
  const [code, setCode] = useState(false);
  return (
    <div className="relay-hero">
      <span className="relay-hero-icon is-warn" aria-hidden="true"><Icon name="refresh" size={22} /></span>
      <div className="relay-hero-body">
        <h3 className="relay-hero-title">{t("relayLink.oldTitle")}</h3>
        <p className="muted">{t("relayLink.oldText")}</p>
        <div className="relay-actions">
          <DownloadButton file={file} osName={osName} primary label="install" />
          <span className="chip">{t("relayLink.recommended")}</span>
        </div>
        <span className="field-hint">{t("relayLink.oldInstallHint")}</span>
        <button type="button" className="btn relay-second" aria-expanded={code} onClick={() => setCode((v) => !v)}>
          <Icon name="key" size={15} /> {t("relayLink.oldCode")} <Icon name={code ? "chevronDown" : "chevronRight"} size={14} />
        </button>
        {code && <CodeSteps old />}
      </div>
    </div>
  );
}
