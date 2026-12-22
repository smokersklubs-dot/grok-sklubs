import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { applyCustomTheme } from "../lib/customtheme";
import type { RowBody } from "../types";
import { Icon } from "./Icon";

type NoticeBody = Extract<RowBody, { kind: "notice" }>;
type ProposalAction = Extract<NonNullable<NoticeBody["action"]>, { kind: "proposal" }>;

/**
 * A bot's proposal (a fact to validate, a colour theme): answered here, never in Réglages (AGENTS.md, « une décision
 * se prend sur place »). POST /bots/:id/rows/:seq/proposal; once answered the notice only says what was chosen.
 */
export function ProposalNoticeActions({ action, botId, seq, readOnly }: { action: ProposalAction; botId: string; seq: number; readOnly: boolean }) {
  const t = useT();
  const [status, setStatus] = useState(action.status);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => setStatus(action.status), [action.status]);
  const fact = action.target === "fact";
  if (status === "accepted") return <em className="notice-done"><Icon name="check" size={13} /> {t(fact ? "claims.validated" : "botThemes.applied")}</em>;
  if (status === "declined") return <em className="notice-done">{t("proposal.declined")}</em>;
  if (readOnly) return null;
  const choose = async (choice: "accept" | "decline") => {
    setBusy(choice);
    setFailed(null);
    try {
      const r = await api<{ row: NoticeBody; themes?: { applied: Parameters<typeof applyCustomTheme>[0] } }>("POST", `/bots/${enc(botId)}/rows/${seq}/proposal`, { choice });
      if (r.themes) applyCustomTheme(r.themes.applied);
      setStatus(choice === "accept" ? "accepted" : "declined");
    } catch (e) { setFailed(errText(e)); }
    setBusy(null);
  };
  return (
    <div className="notice-actions" role="group">
      <button type="button" className="btn btn-small btn-accent" disabled={busy !== null} onClick={() => void choose("accept")}>
        <Icon name="check" size={13} /> {t(busy === "accept" ? "common.working" : fact ? "facts.validate" : "botThemes.apply")}
      </button>
      <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void choose("decline")}>{t("claims.dismiss")}</button>
      {failed && <span className="notice-error" role="alert">{failed}</span>}
    </div>
  );
}
