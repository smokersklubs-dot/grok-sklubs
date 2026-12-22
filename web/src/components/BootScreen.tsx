import { useT } from "../i18n";
import "./BootScreen.css";

/**
 * The first screen, kept until the account is known: the same logo as index.html draws before this code arrives, so that
 * nothing blinks. `lost`: the server does not answer (store.ts init tries again by itself), which is not being signed out.
 */
export function BootScreen({ lost = false }: { lost?: boolean }) {
  const t = useT();
  const logo = (
    <svg viewBox="0 0 512 512" aria-hidden="true">
      <defs><linearGradient id="sk-g" x1="0.08" y1="0" x2="0.92" y2="1"><stop offset="0" stopColor="#1d5bff" /><stop offset="1" stopColor="#3ee6a0" /></linearGradient></defs>
      <rect x="24" y="24" width="464" height="464" rx="132" fill="url(#sk-g)" />
      <path fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" d="M330 186c-14-30-40-46-76-46-46 0-78 24-78 58 0 36 30 48 80 58 52 10 84 24 84 62 0 36-34 62-84 62-40 0-70-18-84-50" />
    </svg>
  );
  if (!lost) return <div className="boot first-screen" role="status" aria-busy="true" aria-label={t("common.loading")}>{logo}</div>;
  return (
    <div className="boot first-screen" role="status">
      {logo}
      <strong className="first-screen-title">{t("details.serverLost")}</strong>
      <p className="first-screen-text">{t("details.serverLostHint")}</p>
    </div>
  );
}
