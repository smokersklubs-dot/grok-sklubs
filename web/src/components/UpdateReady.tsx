import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import "../styles/update-ready.css";

/**
 * « Une nouvelle version de Sklubot est prête » — a page left open (an installed app on a phone stays in memory for days)
 * keeps running the scripts it loaded, so a deploy reaches it only once it is reloaded. The build that answers is in
 * GET /api/health (`commit`, server buildinfo.ts): the one seen when the page opened is compared with the current one
 * when the page comes back to the front and every 5 minutes while it is shown. A different build → one tap reloads.
 */
const EVERY_MS = 5 * 60_000;

async function buildNow(): Promise<string | null> {
  try {
    const r = await fetch("/api/health", { cache: "no-store", credentials: "same-origin" });
    const j = (await r.json()) as { commit?: unknown };
    return typeof j.commit === "string" && j.commit ? j.commit : null;
  } catch { return null; }
}

export function UpdateReady() {
  const t = useT();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let first: string | null = null;
    let gone = false;
    const check = async () => {
      if (gone || document.visibilityState !== "visible") return;
      const now = await buildNow();
      if (!now || gone) return;
      if (!first) first = now;
      else if (now !== first) setReady(true);
    };
    void check();
    const timer = window.setInterval(() => void check(), EVERY_MS);
    const onShow = () => void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => { gone = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("focus", onShow); };
  }, []);
  if (!ready) return null;
  return (
    <div className="update-ready" role="status">
      <Icon name="refresh" size={16} />
      <span>{t("app.updateReady")}</span>
      <button type="button" className="btn btn-small btn-primary" onClick={() => location.reload()}>{t("app.updateReload")}</button>
    </div>
  );
}
