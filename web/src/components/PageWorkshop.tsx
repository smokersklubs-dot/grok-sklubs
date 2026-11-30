import { useT } from "../i18n";
import { useStore } from "../store";
import type { SharedPage } from "../types";
import { Icon } from "./Icon";

/* P0-6: from Settings → Pages, an artifact opens in the workshop panel (as /?artifact=<token> does, App.tsx), even when the
   conversation that made it is gone; a change asked there goes to the bot's open conversation. And its ZIP download. */
export function OpenInWorkshop({ page }: { page: SharedPage }) {
  const t = useT();
  const open = () => {
    const s = useStore.getState();
    s.closeAppSettings();
    s.selectBot(page.botId);
    s.showArtifact({ token: page.token, title: page.title, botId: page.botId });
  };
  return (
    <>
      <button type="button" className="btn btn-small" onClick={open}><Icon name="panel" size={13} /> {t("pages.openWorkshop")}</button>
      <a className="btn btn-small" href={`/api/pages/${encodeURIComponent(page.token)}/export?format=zip`} download><Icon name="download" size={13} /> {t("pages.zip")}</a>
    </>
  );
}
