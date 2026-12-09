/**
 * Spec 09, V1-062 / V1-063 — what the check before sharing found, in the chat.
 *  - RedactionPanel: on an approval card for an email to someone outside the team, a Slack post or a public page
 *    (server agent/sharegate.ts): the findings, and « Utiliser la version expurgée », which fills the card's words with the
 *    redacted text (and swaps text attachments for their redacted copies) before « Autoriser ». The owner may still edit,
 *    go back to the original, or refuse.
 *  - AudienceHoldPanel: under the notice of a message held back from a group chat (server audiencecheck.ts): the safe
 *    version and the original, and the owner's choice — post the safe version, the original, an edited text, or nothing.
 */
import { useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import type { AudienceNoticeAction, RedactionOffer, ShareFinding } from "../types";
import { Icon } from "./Icon";
import "../styles/sharecheck.css";

function Findings({ findings }: { findings: ShareFinding[] }) {
  const t = useT();
  return (
    <ul className="share-findings">
      {findings.map((f) => (
        <li key={f.kind}>
          <span className="share-kind">{t(`redact.kind.${f.kind}` as "redact.kind.secret")}{f.count > 1 ? ` ×${f.count}` : ""}</span>
          {f.example && <code className="share-example">{f.example}</code>}
        </li>
      ))}
    </ul>
  );
}

/** The approval card's part. `using`: the redacted version is chosen (the card sends it with « Autoriser »). */
export function RedactionPanel({ offer, canEdit, using, onUse, onOriginal }: { offer: RedactionOffer; canEdit: boolean; using: boolean; onUse: () => void; onOriginal: () => void }) {
  const t = useT();
  const ready = Object.keys(offer.redacted).length > 0 || (offer.files?.length ?? 0) > 0;
  return (
    <div className="share-box" role="group" aria-label={t("redact.title")}>
      <p className="share-title"><Icon name="shield" size={14} /> <span>{t("redact.title")}</span></p>
      <Findings findings={offer.findings} />
      {offer.outside?.length ? <p className="share-sub">{t("redact.outside", { list: offer.outside.join(", ") })}</p> : null}
      {!ready ? <p className="share-sub">{t("redact.noRedact")}</p> : canEdit && (
        <div className="share-actions">
          {using ? (
            <>
              <span className="share-on"><Icon name="check" size={13} /> {t("redact.using")}</span>
              <button type="button" className="link" onClick={onOriginal}>{t("redact.original")}</button>
            </>
          ) : <button type="button" className="btn btn-small" onClick={onUse}><Icon name="shield" size={13} /> {t("redact.use")}</button>}
        </div>
      )}
      {using && offer.files?.length ? <p className="share-sub">{t("redact.files", { names: offer.files.map((f) => f.name).join(", ") })}</p> : null}
    </div>
  );
}

/** Under the notice of a held group message. */
export function AudienceHoldPanel({ action, botId, readOnly }: { action: AudienceNoticeAction; botId: string; readOnly: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(action.safe);
  const pending = action.status === "pending";
  const choose = async (choice: "safe" | "original" | "edited" | "drop") => {
    setBusy(choice); setError(null);
    try { await api("POST", `/bots/${botId}/audience-holds/${encodeURIComponent(action.holdId)}`, { choice, ...(choice === "edited" ? { text } : {}) }); setEditing(false); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(null); }
  };
  return (
    <div className="audience-hold">
      <p className="share-sub">{t("audience.where", { place: action.place })}</p>
      <Findings findings={action.findings} />
      {editing ? (
        <label className="audience-edit">
          <span className="share-sub">{t("audience.editLabel")}</span>
          <textarea className="input" rows={5} value={text} maxLength={20_000} onChange={(e) => setText(e.target.value)} disabled={busy !== null} />
        </label>
      ) : (
        <div className="audience-texts">
          <div className="audience-text is-safe"><p className="share-label">{t("audience.safe")}</p><pre>{action.safe}</pre></div>
          <details className="audience-text"><summary className="share-label">{t("audience.original")}</summary><pre>{action.original}</pre></details>
        </div>
      )}
      {pending && !readOnly ? (
        <div className="card-actions">
          {editing ? (
            <>
              <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => setEditing(false)}>{t("audience.cancelEdit")}</button>
              <button type="button" className="btn btn-accent" disabled={busy !== null || !text.trim()} onClick={() => void choose("edited")}><Icon name="send" size={13} /> {t("audience.sendEdited")}</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void choose("drop")}>{t("audience.drop")}</button>
              <span className="spacer" />
              <button type="button" className="btn" disabled={busy !== null} onClick={() => setEditing(true)}><Icon name="edit" size={13} /> {t("audience.edit")}</button>
              <button type="button" className="btn" disabled={busy !== null} onClick={() => void choose("original")}>{t("audience.sendOriginal")}</button>
              <button type="button" className="btn btn-accent" disabled={busy !== null} onClick={() => void choose("safe")}><Icon name="shield" size={13} /> {t("audience.sendSafe")}</button>
            </>
          )}
        </div>
      ) : !pending ? <p className="card-outcome is-allowed"><Icon name="check" size={13} /> {t(`audience.done.${action.status}` as "audience.done.safe")}</p> : null}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}
