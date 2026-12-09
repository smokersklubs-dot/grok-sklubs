import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";

/**
 * Spec 09 V1-065: the « autoriser / bloquer » lists the automatic reviewer reads (server/src/reviewlists.ts). One line
 * per entry, in the user's own words. A blocked action does not run; the bot says so and how to undo it.
 */
interface Lists { allow: string[]; block: string[] }
const toText = (l: string[]) => l.join("\n");
const toLines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function ReviewLists() {
  const t = useT();
  const base = useId();
  const [saved, setSaved] = useState<Lists | null>(null);
  const [allow, setAllow] = useState("");
  const [block, setBlock] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Lists>("GET", "/rules/lists").then((l) => { setSaved(l); setAllow(toText(l.allow)); setBlock(toText(l.block)); }).catch((e) => setError(errText(e)));
  }, []);
  const dirty = !!saved && (toText(toLines(allow)) !== toText(saved.allow) || toText(toLines(block)) !== toText(saved.block));
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const l = await api<Lists>("PUT", "/rules/lists", { allow: toLines(allow), block: toLines(block) });
      setSaved(l); setAllow(toText(l.allow)); setBlock(toText(l.block)); setDone(true);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const area = (id: string, label: string, hint: string, value: string, set: (v: string) => void, tone: "allow" | "block") => (
    <div className={`field review-list is-${tone}`}>
      <label className="field-label" htmlFor={`${base}-${id}`}><Icon name={tone === "allow" ? "check" : "shield"} size={13} /> {label}</label>
      <textarea id={`${base}-${id}`} className="input" rows={4} value={value} placeholder={hint} onChange={(e) => { set(e.target.value); setDone(false); }} />
    </div>
  );
  return (
    <section className="review-lists" aria-label={t("rules.lists")}>
      <h3 className="pane-heading">{t("rules.lists")}</h3>
      <p className="muted small">{t("rules.listsIntro")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      <div className="review-lists-grid">
        {area("allow", t("rules.allowList"), t("rules.allowHint"), allow, setAllow, "allow")}
        {area("block", t("rules.blockList"), t("rules.blockHint"), block, setBlock, "block")}
      </div>
      <div className="action-row review-lists-actions">
        <p className="muted small">{t("rules.listsNote")}</p>
        <div>
          {done && !dirty && <span className="muted small" role="status">{t("rules.listsSaved")} </span>}
          <button type="button" className="btn btn-primary btn-small" disabled={busy || !dirty} onClick={() => void save()}>{t("rules.listsSave")}</button>
        </div>
      </div>
    </section>
  );
}
