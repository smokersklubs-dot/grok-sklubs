import { useT } from "../i18n";
import "./ViewSkeleton.css";

/**
 * A lazy view while its chunk (and then its first data) arrives — audit UX/UI 29/12/2026 : the fallbacks used to be
 * a completely empty panel, which read as « the app is broken » for the 10–15 s a studio could take to open.
 * This draws the shape of a page instead : a title, two lines, two cards, with a quiet shimmer. Nothing here is
 * content : the bars are aria-hidden and the box itself only says « Chargement… » to a screen reader.
 */
export function ViewSkeleton() {
  const t = useT();
  return (
    <div className="view-skeleton" role="status" aria-busy="true" aria-label={t("common.loading")}>
      <div className="sk-bar sk-title" aria-hidden="true" />
      <div className="sk-bar sk-line" aria-hidden="true" />
      <div className="sk-bar sk-line is-short" aria-hidden="true" />
      <div className="sk-card" aria-hidden="true">
        <div className="sk-bar sk-line" />
        <div className="sk-bar sk-line is-short" />
      </div>
      <div className="sk-card" aria-hidden="true">
        <div className="sk-bar sk-line" />
        <div className="sk-bar sk-line is-short" />
      </div>
    </div>
  );
}
