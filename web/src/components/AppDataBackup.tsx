import { useState } from "react";
import { useStore } from "../store";
import { api } from "../api";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { downloadText } from "../lib/artifactSystem";
import { BACKUP_MAX_BYTES, backupApp, backupFileName, parseBackup, restoreApp, type AppBackup } from "../lib/appBackup";

/** Asks for a .json file; null when the person closes the picker. */
function pickJson(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
    input.click();
  });
}

/**
 * ART-10 — the owner saves a creation's data to a JSON file and adds it back later, without overwriting anything.
 * The confirmation is shown inline: this sits inside the sharing dialog, above which a second dialog would be hidden.
 */
export function AppDataBackup({ token, title }: { token: string; title: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<AppBackup | null>(null);
  const toast = (text: string) => useStore.getState().showToast(text);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(e instanceof Error && e.message ? e.message : t("appBackup.failed")); } finally { setBusy(false); }
  };

  const save = () => run(async () => {
    const backup = await backupApp(api, token);
    downloadText(backupFileName(title), JSON.stringify(backup, null, 2), "application/json");
    toast(t("appBackup.saved"));
  });

  const restore = () => run(async () => {
    const file = await pickJson();
    if (!file) return;
    const backup = file.size <= BACKUP_MAX_BYTES ? parseBackup(await file.text()) : null;
    if (!backup) { toast(t("appBackup.invalid")); return; }
    setPending(backup);
  });

  const apply = (backup: AppBackup) => run(async () => {
    setPending(null);
    const r = await restoreApp(api, token, backup);
    toast(t("appBackup.restored", { added: r.added, skipped: r.skipped + r.valuesKept, values: r.values }));
  });

  if (pending) {
    return (
      <div className="field" role="group" aria-label={t("appBackup.restore")}>
        <p className="field-hint">{t("appBackup.confirm")}</p>
        <span className="app-install-row">
          <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => setPending(null)}>{t("appBackup.cancel")}</button>
          <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void apply(pending)}>{t("appBackup.apply")}</button>
        </span>
      </div>
    );
  }

  return (
    <span className="app-install-row">
      <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void save()}>
        <Icon name="download" size={14} />{t("appBackup.save")}
      </button>
      <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void restore()}>
        <Icon name="upload" size={14} />{t("appBackup.restore")}
      </button>
    </span>
  );
}
