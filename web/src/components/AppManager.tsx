import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { useT, type Key } from "../i18n";
import { listCreationCatalogue } from "../lib/workApi";
import { desktopApp, type InstalledDesktopApp } from "../lib/desktop";
import { appRows, appTab, appUrl, type AppRow, type AppSource, type SharedInput } from "../lib/appManager";
import { mayLeaveAllArtifacts } from "../lib/reactArtifact";
import { relTime } from "../lib/format";
import { guestRoles } from "../lib/artifactCollaboration";
import { useSharingText } from "./artifactSharingText";
import { Icon } from "./Icon";
import { ErrorNote, Loading } from "./ui";

/** Opens one of the person's own artifacts in the Atelier of its agent (as a Créations card does). */
export function openWorkshop(item: { token: string; botId: string; title: string }, account: string | undefined): void {
  const s = useStore.getState();
  if (!account || s.user?.id !== account || !s.bots[item.botId]) return;
  if (s.selectedId !== item.botId && !mayLeaveAllArtifacts(() => openWorkshop(item, account))) return;
  s.selectBot(item.botId);
  if (useStore.getState().selectedId === item.botId) s.showArtifact({ token: item.token, botId: item.botId, title: item.title });
}

/**
 * ART-12 — « Applications » in Créations: the creations the person can open as an application (lib/appManager.ts).
 * Created by them, shared with them, and — in the desktop app only — installed on this computer. Each row opens the
 * application (`/?app=`, or its own window when installed), installs / uninstalls it (desktop app, with its native
 * question) and, for an owned creation, opens it in the Atelier. Loaded only when the section is opened.
 */
export function AppManager() {
  const account = useStore((s) => s.user?.id);
  return account ? <Manager key={account} account={account} /> : null;
}

const TABS: AppSource[] = ["created", "shared", "installed"];

function Manager({ account }: { account: string }) {
  const t = useT();
  const role = useSharingText();
  const online = useStore((s) => s.online);
  const desk = desktopApp()?.apps;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<AppSource>("created");
  const [rows, setRows] = useState<AppRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open || !online) return;
    const controller = new AbortController();
    let live = true;
    Promise.all([
      listCreationCatalogue({ kind: "artifact", period: "all", offset: 0, limit: 100 }, account),
      api<{ artifacts: SharedInput[] }>("GET", "/artifact-invitations?limit=100", undefined, controller.signal, account),
      desk ? desk.list().catch((): InstalledDesktopApp[] => []) : Promise.resolve(null),
    ]).then(([created, shared, installed]) => {
      if (!live) return;
      setError("");
      setRows(appRows(created.creations, Array.isArray(shared?.artifacts) ? shared.artifacts : [], installed));
    }, (e) => { if (live) { setRows(null); setError(errText(e)); } });
    return () => { live = false; controller.abort(); };
  }, [open, online, account, desk, tick]);

  const change = async (row: AppRow, install: boolean) => {
    if (!desk) return;
    setBusy(row.token);
    try {
      const r = await (install ? desk.install(row.token, row.title) : desk.uninstall(row.token));
      if (!r.ok && r.reason !== "declined") useStore.getState().showToast(t("appMode.installFailed"));
    } finally { setBusy(""); setTick((n) => n + 1); }
  };

  const tabs = desk ? TABS : TABS.filter((x) => x !== "installed");
  const shown = rows ? appTab(rows, tab) : [];
  const now = Date.now();
  return (
    <details className="app-manager" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t("appManager.title")}</summary>
      <div className="work-toolbar">
        <div className="modal-foot">
          <div className="segmented" role="group" aria-label={t("appManager.title")}>
            {tabs.map((x) => <button key={x} type="button" aria-pressed={tab === x} className={tab === x ? "is-active" : ""} onClick={() => setTab(x)}>
              {t(`appManager.${x}` as Key)} <span className="inbox-tab-n">{rows ? appTab(rows, x).length : "–"}</span>
            </button>)}
          </div>
          <button type="button" className="btn btn-small" onClick={() => setTick((n) => n + 1)} disabled={!online}>{role("refresh")}</button>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {open && !rows && !error && <Loading />}
        {rows && !shown.length && <p className="muted small">{t("appManager.empty")}</p>}
        {shown.length > 0 && <ul className="work-list is-compact" aria-label={t(`appManager.${tab}` as Key)}>
          {shown.map((r) => <li key={r.token} className="work-card is-compact" data-app={r.token}>
            <span className="work-card-title">{r.title || t("appMode.untitled")}</span>
            <span className="work-card-meta">
              {r.source === "shared" ? (guestRoles.find((g) => g === r.role) ? role(guestRoles.find((g) => g === r.role)!) : t("appManager.shared")) : r.source === "installed" ? t("appManager.installedOnly") : t("appManager.mine")}
              {r.at ? <span className="work-card-when">{relTime(r.at, now)}</span> : null}
            </span>
            <span className="app-install-row">
              {desk && r.installed
                ? <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void desk.open(r.token)}><Icon name="monitor" size={14} />{t("appManager.open")}</button>
                : <a className="btn btn-small" href={appUrl(r.token)} target="_blank" rel="noopener"><Icon name="external" size={14} />{t("appManager.open")}</a>}
              {r.botId && <button type="button" className="btn btn-small btn-ghost" onClick={() => openWorkshop({ token: r.token, botId: r.botId!, title: r.title }, account)}>
                <Icon name="edit" size={14} />{t("appManager.atelier")}</button>}
              {desk && (r.installed
                ? <button type="button" className="btn btn-small btn-ghost" disabled={!!busy} onClick={() => void change(r, false)}><Icon name="trash" size={14} />{t("appMode.uninstall")}</button>
                : <button type="button" className="btn btn-small btn-ghost" disabled={!!busy || !online} onClick={() => void change(r, true)}><Icon name="download" size={14} />{t("appMode.install")}</button>)}
            </span>
          </li>)}
        </ul>}
      </div>
    </details>
  );
}
