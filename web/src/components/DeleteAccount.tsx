import { useEffect, useId, useState } from "react";
import { api, ApiError, errText } from "../api";
import { useT } from "../i18n";
import { ConfirmButton, ErrorNote } from "./ui";

/**
 * « Supprimer mon compte » (Apple 5.1.1(v), Google Play account deletion; server/src/accountdeletion.ts). An account with
 * a password confirms with it; one made with Google or an e-mail link (no password) types its own address again
 * (GET /api/account/deletion says which). Without access at all: the public page /account-deletion.
 */
export function DeleteAccount() {
  const t = useT();
  const [proof, setProof] = useState("");
  const [needsPassword, setNeedsPassword] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const uid = useId();

  useEffect(() => {
    const controller = new AbortController();
    api<{ needsPassword: boolean }>("GET", "/account/deletion", undefined, controller.signal)
      .then((r) => setNeedsPassword(r.needsPassword !== false), () => setNeedsPassword(true));
    return () => controller.abort();
  }, []);

  const remove = async () => {
    setError(null);
    try {
      await api("DELETE", "/account", needsPassword ? { password: proof } : { confirm: proof.trim() });
      window.location.reload();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 && needsPassword ? t("account.wrongPassword") : errText(err));
    }
  };

  return (
    <div className="danger-box">
      <div>
        <p className="action-title">{t("account.delete")}</p>
        <p className="muted small">{t("account.deleteHint")} {t("account.deleteFiles")}</p>
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}p`}>{t(needsPassword ? "account.deletePassword" : "account.deleteEmail")}</label>
        <div className="row-gap">
          {needsPassword
            ? <input id={`${uid}p`} className="input" type="password" value={proof} onChange={(e) => setProof(e.target.value)} autoComplete="current-password" />
            : <input id={`${uid}p`} className="input" type="email" value={proof} onChange={(e) => setProof(e.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} />}
          <ConfirmButton className="btn btn-small btn-danger" label={t("account.delete")} confirmLabel={t("account.deleteConfirm")} busyLabel={t("common.deleting")} disabled={!proof.trim()} onConfirm={remove} />
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
