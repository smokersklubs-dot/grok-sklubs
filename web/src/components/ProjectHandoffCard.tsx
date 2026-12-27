import { useRef, useState } from "react";
import { useLocale } from "../i18n";
import { useStore } from "../store";
import type { ProjectHandoffCard } from "../../../server/src/clientshared/projecthandoff";
import { socialHandoffWords,videoHandoffWords,designHandoffWords } from "../../../server/src/clientshared/projecthandoffwords";
import { openSocialHandoff } from "../lib/socialProjectHandoff";
import { openVideoHandoff } from "../lib/videoProjectHandoff";
import { openDesignHandoff } from "../lib/openDesignHandoff";
import { Icon } from "./Icon";

export function ProjectHandoffCardView({card}: {card:ProjectHandoffCard}) {
  const locale=useLocale();
  const words=card.project.studio==="design"?designHandoffWords(locale):card.project.studio==="video"?videoHandoffWords(locale):socialHandoffWords(locale);
  const owner = useStore(s => s.user?.id);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const loading = useRef(false);
  if (!["social","video","design"].includes(card.project.studio) || card.project.ownerId !== owner) return null;
  const open = async () => {
    if (loading.current) return;
    loading.current = true; setBusy(true); setError("");
    try {
      const result = await (card.project.studio==="design"?openDesignHandoff(card.project):card.project.studio==="video"?openVideoHandoff(card.project):openSocialHandoff(card.project));
      if(result==="busy")setError(card.project.studio==="design"?designHandoffWords(locale).busy:videoHandoffWords(locale).busy);
      else if (result === "changed") setError(words.changed);
      else if (result !== "ready" && result !== "obsolete") setError(words.unavailable);
    } finally { loading.current = false; setBusy(false); }
  };
  return <div className="card">
    <div className="card-head"><div className="card-head-text"><p className="card-title">{words.saved}</p></div></div>
    <div className="card-actions"><button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void open()}><Icon name="send" size={14}/>{words.open}</button></div>
    {error && <p className="card-error" role="status">{error}</p>}
  </div>;
}
