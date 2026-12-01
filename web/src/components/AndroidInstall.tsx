/**
 * « Installer Sklubot sur ton téléphone » (landing page, /telecharger, Settings): on Android the first choice is the web
 * app (PWA), because the APK installed from a file is blocked on many phones — Samsung's Auto Blocker refuses apps that
 * are not from the Play Store or Galaxy Store, and Google Play Protect blocks sideloaded apps that ask for the
 * Accessibility permission, which the « complet » APK does to drive the phone (mobile/README.md):
 * https://developers.google.com/android/play-protect/warning-dev-guidance (« App blocked to protect your device »: Google
 * describes no way for the person to go past it, so this page offers none).
 *
 *  - PwaInstall: the browser's own install dialog when it offers one (lib/installprompt.ts), else three drawn steps for
 *    the browser in use (Chrome, Samsung Internet, Firefox), with a switch for the others;
 *  - ApkAdvanced: the APK, folded under « Fichier APK (avancé) », with what may block it and what it adds.
 */
import { useMemo, useState } from "react";
import { useT, type Key } from "../i18n";
import { androidBrowser, promptInstall, runsInstalled, useInstallPrompt, type AndroidBrowser } from "../lib/installprompt";
import type { Os } from "../lib/platform";
import type { AppDownloads } from "../types";
import { Icon } from "./Icon";
import "../styles/androidinstall.css";

type Browser = Exclude<AndroidBrowser, "other">;
type Art = { kind: "bar"; glyph: string; at: "top" | "bottom" } | { kind: "menu" | "dialog"; label: Key };
const BROWSERS: { id: Browser; name: string; steps: [Key, Art][] }[] = [
  { id: "chrome", name: "Chrome", steps: [["ai.chrome.s1", { kind: "bar", glyph: "⋮", at: "top" }], ["ai.chrome.s2", { kind: "menu", label: "ai.chrome.item" }], ["ai.chrome.s3", { kind: "dialog", label: "ai.chrome.ok" }]] },
  { id: "samsung", name: "Samsung Internet", steps: [["ai.samsung.s1", { kind: "bar", glyph: "☰", at: "bottom" }], ["ai.samsung.s2", { kind: "menu", label: "ai.samsung.item" }], ["ai.samsung.s3", { kind: "menu", label: "ai.samsung.ok" }]] },
  { id: "firefox", name: "Firefox", steps: [["ai.firefox.s1", { kind: "bar", glyph: "⋮", at: "top" }], ["ai.firefox.s2", { kind: "menu", label: "ai.firefox.item" }], ["ai.firefox.s3", { kind: "dialog", label: "ai.firefox.ok" }]] },
];
const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1_000_000));

/** A tiny drawing of the phone screen at that step (not a copy of the browser): the menu button, the line, the button. */
function StepArt({ art }: { art: Art }) {
  const t = useT();
  if (art.kind === "bar") {
    return <span className={`pwi-art is-bar is-${art.at}`} aria-hidden="true"><i className="pwi-art-url" /><b className="pwi-art-key">{art.glyph}</b></span>;
  }
  return (
    <span className={`pwi-art is-${art.kind}`} aria-hidden="true">
      {art.kind === "menu" && <i className="pwi-art-line" />}
      <b className="pwi-art-pick">{t(art.label)}</b>
      {art.kind === "menu" && <i className="pwi-art-line" />}
    </span>
  );
}

/** The web app's install: the browser's dialog when it offers one, else the steps of the browser in use. */
export function PwaInstall({ os }: { os: Os | null }) {
  const t = useT();
  const offer = useInstallPrompt();
  const detected = useMemo(() => (typeof navigator === "undefined" ? "other" : androidBrowser(navigator.userAgent)), []);
  const [pick, setPick] = useState<Browser>(detected === "other" ? "chrome" : detected);
  const [result, setResult] = useState<"dismissed" | null>(null);
  const already = useMemo(runsInstalled, []);
  const android = os === "android";
  const browser = BROWSERS.find((b) => b.id === pick) ?? BROWSERS[0];
  const host = typeof window === "undefined" ? "" : window.location.host;

  if (already || offer.installed) {
    return (
      <div className="pwi">
        <p className="pwi-ok" role="status"><Icon name="check" size={16} /><span>{t(already ? "ai.already" : "ai.done")}</span></p>
      </div>
    );
  }

  return (
    <div className="pwi">
      {android && offer.available ? (
        <>
          <button type="button" className="btn btn-primary btn-block" onClick={() => void promptInstall().then((r) => setResult(r === "dismissed" ? "dismissed" : null))}>
            <Icon name="download" size={16} />{t("ai.btn")}
          </button>
          <p className="pwi-meta">{t("ai.btn.meta")}</p>
        </>
      ) : (
        <div className="pwi-how">
          <p className="pwi-how-title">{android ? t("ai.steps.title") : t("ai.onPhone", { host })}</p>
          <div className="segmented pwi-pick" role="radiogroup" aria-label={t("ai.browser")}>
            {BROWSERS.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={pick === b.id} className={pick === b.id ? "is-active" : ""} onClick={() => setPick(b.id)}>{b.name}</button>
            ))}
          </div>
          <ol className="pwi-steps" aria-label={t("ai.steps.in", { browser: browser.name })}>
            {browser.steps.map(([text, art], i) => (
              <li key={text}>
                <span className="pwi-n" aria-hidden="true">{i + 1}</span>
                <span className="pwi-step-text">{t(text)}</span>
                <StepArt art={art} />
              </li>
            ))}
          </ol>
          {android && detected === "other" && <p className="pwi-meta">{t("ai.other")}</p>}
        </div>
      )}
      {result === "dismissed" && <p className="pwi-meta" role="status">{t("ai.dismissed")}</p>}
      <p className="pwi-what">{t("ai.what")}</p>
    </div>
  );
}

/** The APK, second and folded: what may block it, how to go on only if you trust it, and what it adds. */
export function ApkAdvanced({ data }: { data: AppDownloads | null | undefined }) {
  const t = useT();
  const apk = data?.android ?? null;
  return (
    <details className="pwi-apk">
      <summary><Icon name="chevronRight" size={14} />{t("ai.apk.summary")}</summary>
      <div className="pwi-apk-body">
        <p className="pwi-apk-warn"><Icon name="shield" size={14} /><span>{t("ai.apk.warn")}</span></p>
        <p>{t("ai.apk.samsung")}</p>
        <p>{t(apk?.legacy ? "ln.dl.android.legacy" : "ai.apk.adds")}</p>
        {apk ? (
          <>
            <a className="btn btn-block" href={apk.url} download={apk.name ?? "sklubot.apk"}><Icon name="download" size={15} />{t("ai.apk.btn")}</a>
            <p className="pwi-meta">{apk.version ? t("lp.dl.meta", { v: apk.version, mb: mb(apk.size) }) : t("lp.dl.size", { mb: mb(apk.size) })}</p>
          </>
        ) : data !== undefined ? <p className="pwi-meta">{t("lp.apps.none")}</p> : null}
      </div>
    </details>
  );
}

/** « Bientôt sur Google Play », said plainly under the Android choices. */
export function PlaySoon() {
  const t = useT();
  return <p className="pwi-play"><Icon name="clock" size={14} /><span>{t("ai.play")}</span></p>;
}

/** Settings → Général → « Sur ton téléphone »: the install button when the browser offers it, else the way to the steps. */
export function PhoneInstallRow({ os, href }: { os: Os | null; href: string }) {
  const t = useT();
  const offer = useInstallPrompt();
  const already = useMemo(runsInstalled, []);
  return (
    <li className="list-row is-card">
      <div className="list-row-text">
        <span className="list-row-title">{t("general.phone.android")}</span>
        <span className="list-row-sub">{t(already || offer.installed ? "ai.already" : "general.phone.androidHint")}</span>
      </div>
      {os === "android" && offer.available ? (
        <button type="button" className="btn btn-small btn-primary" onClick={() => void promptInstall()}><Icon name="download" size={14} />{t("ai.btn.short")}</button>
      ) : !already && !offer.installed ? (
        <a className="btn btn-small" href={href}>{t("general.phone.androidGet")}</a>
      ) : null}
    </li>
  );
}
