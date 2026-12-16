import { useEffect, useState } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { desktopApp } from "../lib/desktop";
import { Icon } from "./Icon";

/**
 * ART-08 — « Installer comme application » for the current creation: the owner's (Atelier) or, ART-14, one shared with
 * the person (SharingDialog, guest). In the desktop app, it asks the app
 * (window.sklubotDesktop.apps), which shows its own confirmation and writes the shortcut; once installed, the button
 * opens it and offers to uninstall (the creation and its data stay). In a browser, it opens the creation alone in a
 * new tab (`/?app=<token>`, AppMode.tsx).
 */
export function InstallAppButton({ token, title }: { token: string; title: string }) {
  const t = useT();
  const desk = desktopApp()?.apps;
  const [installed, setInstalled] = useState<boolean | null>(desk ? null : false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!desk) return;
    let live = true;
    desk.list().then((list) => { if (live) setInstalled(list.some((a) => a.id === token)); }, () => { if (live) setInstalled(false); });
    return () => { live = false; };
  }, [desk, token]);

  if (!desk) {
    return (
      <a className="btn btn-small btn-ghost" href={`/?app=${encodeURIComponent(token)}`} target="_blank" rel="noopener">
        <Icon name="external" size={14} />{t("appMode.openAlone")}
      </a>
    );
  }
  if (installed === null) return null;
  const run = async (fn: () => Promise<{ ok: boolean; reason?: string }>, done: boolean) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r.ok) setInstalled(done);
      else if (r.reason && r.reason !== "declined") useStore.getState().showToast(t("appMode.installFailed"));
    } finally { setBusy(false); }
  };
  if (!installed) {
    return (
      <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void run(() => desk.install(token, title), true)}>
        <Icon name="download" size={14} />{t("appMode.install")}
      </button>
    );
  }
  return (
    <span className="app-install-row">
      <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void desk.open(token)}>
        <Icon name="monitor" size={14} />{t("appMode.openInstalled")}
      </button>
      <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void run(() => desk.uninstall(token), false)}>
        <Icon name="trash" size={14} />{t("appMode.uninstall")}
      </button>
    </span>
  );
}
