import { useT, type Key } from "../i18n";
import { useStore, type AppSection } from "../store";
import { Icon, type IconName } from "./Icon";
import { listedInSimple, useSimpleMode } from "../lib/simplemode";
import "./SimpleMode.css";
import { DictationSetting, EnterKeySetting } from "./ChatInputPrefs";

type Entry = [AppSection, IconName, string?];
const groups: { title: Key; entries: Entry[] }[] = [
  { title: "settings.group.personal", entries: [
    ["general", "settings", "theme thème langue apparence language appearance"], ["profile", "user"],
    ["notifications", "bell"], ["voice", "mic", "micro audio lecture"], ["shortcuts", "settings", "clavier keyboard"],
  ] },
  { title: "settings.group.team", entries: [
    ["today", "sun"], ["team", "users"], ["workspaces", "users"], ["memory", "brain"],
    ["skills", "book"], ["pages", "globe"], ["checkins", "bell"], ["activity", "history"],
  ] },
  { title: "settings.group.tools", entries: [
    ["models", "brain", "chatgpt codex claude abonnement subscription cerveau llm api"],
    ["computer", "monitor", "ordinateur linux cloud navigateur browser"], ["devices", "cursor", "ordinateur pc windows mac relais relay"],
    ["connectors", "plug", "plugins extensions integrations"], ["vault", "key", "mots de passe passwords"], ["masking", "shield", "masquage secrets cles keys mask redact"],
    ["permissions", "shield"], ["rules", "book"], ["keys", "shield"], ["email", "mail"], ["telephony", "phone", "telephonie telephone appels calls sms whatsapp twilio numero number"],
  ] },
  { title: "settings.group.owner", entries: [
    ["account", "user"], ["doctor", "wrench", "docteur diagnostic dépannage securite security health santé"], ["usage", "chart", "facturation billing"], ["subscription", "star"], ["surveillance", "shield"], ["admin", "shield"],
  ] },
];
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function SettingsNavigation({ section, query = "" }: { section: AppSection; query?: string }) {
  const t = useT();
  const hosted = useStore((s) => s.hosted);
  const sentinel = useStore((s) => s.sentinel);
  const { openAppSettings } = useStore.getState();
  const label = (id: AppSection) => t(id === "subscription" && !hosted?.creditsForSale ? "settings.section.aiAccounts" : `settings.section.${id}`);
  const visible = (id: AppSection) => id === "subscription" ? !!hosted : id === "admin" ? !!hosted?.operator : id === "surveillance" ? sentinel : true;
  const { simple, set: setSimple } = useSimpleMode(); // L145 « mode Simple »: advanced sections step aside (a search still finds them)
  const terms = fold(query).trim().split(/\s+/);
  const available = groups.map((group) => ({ ...group, entries: group.entries.filter(([id]) => visible(id) && listedInSimple(id, simple, !!query.trim(), section)) }));
  // Hard test 3: 14 of 27 sections vanished with no hint. Count what Simple mode hides and offer to show it all.
  const hiddenCount = simple ? groups.flatMap((g) => g.entries).filter(([id]) => visible(id) && !listedInSimple(id, true, false, section)).length : 0;
  const matches = available.map((group) => ({ ...group, entries: group.entries.filter(([id, , aliases]) =>
    terms.every((term) => fold(`${label(id)} ${aliases ?? ""} ${t(group.title)}`).includes(term))) }));
  return <nav className="app-settings-nav" aria-label={t("settings.sections")}>
    <label className="check-row settings-simple" title={t("simple.hint")}><input type="checkbox" checked={simple} onChange={(e) => setSimple(e.target.checked)} /> <span>{t("simple.label")}</span></label>
    {hiddenCount > 0 && <p className="muted small settings-simple-hidden" role="status">{t("simple.hidden", { n: hiddenCount })} <button type="button" className="btn btn-small btn-ghost" onClick={() => setSimple(false)}>{t("simple.showAll")}</button></p>}
    <select className="input settings-mobile-select" value={section} aria-label={t("settings.sections")} onChange={(e) => openAppSettings(e.target.value as AppSection)}>
      {available.map((g) => <optgroup key={g.title} label={t(g.title)}>{g.entries.map(([id]) => <option key={id} value={id}>{label(id)}</option>)}</optgroup>)}
    </select>
    <div className="settings-desktop-index">
      {matches.map((g) => g.entries.length > 0 && <div key={g.title} className="settings-nav-group">
        <h2>{t(g.title)}</h2>
        {g.entries.map(([id, icon]) => <button key={id} type="button" className={`settings-nav-item ${section === id ? "is-active" : ""}`} aria-current={section === id ? "page" : undefined} onClick={() => openAppSettings(id)}>
          <Icon name={icon} size={16} /> <span>{label(id)}</span>
        </button>)}
      </div>)}
      {!matches.some((g) => g.entries.length) && <p className="muted small" role="status">{t("settings.emptySearch")}</p>}
    </div>
  </nav>;
}

const shortcuts: [Key, string][] = [
  ["keys.searchAction", "K"], ["keys.sidebarAction", "B"], ["keys.settingsAction", ","],
  ["keys.detailsAction", "Shift + ,"], ["keys.composeAction", "I"],
];
export function KeyboardShortcuts() {
  const t = useT();
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  return <><h2>{t("settings.section.shortcuts")}</h2><dl className="settings-shortcuts">
    {shortcuts.map(([key, combo]) => <div key={key}><dt>{t(key)}</dt><dd><kbd>{modifier} + {combo}</kbd></dd></div>)}
  </dl><EnterKeySetting /><DictationSetting /></>;
}
