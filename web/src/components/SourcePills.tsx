import { useState } from "react";
import { useT } from "../i18n";
import { answerPills, faviconUrl, type Pill } from "../lib/sourcepills";
import { useStore } from "../store";
import type { Row } from "../types";
import { Icon } from "./Icon";
import { pageLinkIn } from "./PagePreview";
import { sourcesFold } from "../lib/cleanchat"; import { useSimpleMode } from "../lib/simplemode";
import { newUuid } from "../lib/uuid";

/** The site's icon, from the server; a neutral globe when it has none (lib/sourcepills.ts, server favicon.ts). */
function SiteIcon({ site }: { site: string }) {
  // A local name or an address (localhost, 192.168.1.2) has no public icon: the server would refuse it anyway.
  const [failed, setFailed] = useState(() => !/\.[a-z]{2,63}$/i.test(site) || /^[\d.]+$/.test(site));
  if (failed) return <Icon name="globe" size={12} />;
  return <img className="source-icon" src={faviconUrl(site)} alt="" width={12} height={12} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} onLoad={(e) => { if (!e.currentTarget.naturalWidth) setFailed(true); }} />;
}

/** One pill per web address the answer relies on: its sources and every link in its text. */
export function SourcePills({ row, text, sources, readOnly }: { row: Row; text: string; sources?: { url: string; title?: string }[]; readOnly: boolean }) {
  const t = useT();
  const simple = useSimpleMode((s) => s.simple);
  const [expanded, setExpanded] = useState(false);
  // An internal page already has a title, preview and Open button. Don't add
  // a bare hostname for it. Preserve explicitly cited sources, even local ones.
  const preview = text.includes("/p/") && pageLinkIn(text);
  const { pills, more } = answerPills(sources, preview ? text.replaceAll(preview.url, "") : text);
  if (!pills.length) return null;
  const open = (p: Pill, event: React.MouseEvent) => {
    const store = useStore.getState();
    const bot = store.bots[row.botId];
    // In the owner's own agent chat, a source opens in the bot's web workspace beside the chat (modifier keys: a new tab).
    if (readOnly || store.selectedId !== row.botId || bot?.kind !== "agent" || bot.access || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    store.showArtifact({ kind: "web", token: newUuid(), botId: row.botId, url: p.url, title: p.site });
  };
  // Conversation épurée : plusieurs sources = une ligne « Sources (n) » dépliante, pas un mur de pills.
  if (sourcesFold(pills.length + more, simple) && !expanded) {
    return (
      <div className="sources sources-folded">
        <button type="button" className="sources-toggle" aria-expanded={false} onClick={() => setExpanded(true)}>
          <Icon name="globe" size={12} /> {t("sources.count", { n: pills.length + more })}
          <Icon name="chevronRight" size={12} />
        </button>
      </div>
    );
  }
  return (
    <div className="sources" aria-label={t("sources.label")}>
      {pills.map((p) => (
        <a key={p.url} className="chip chip-link source-pill" href={p.url} target="_blank" rel="noopener noreferrer" title={p.title ? `${p.title} — ${p.url}` : p.url} onClick={(e) => open(p, e)}>
          <SiteIcon site={p.site} />
          <span className="truncate">{p.site}</span>
        </a>
      ))}
      {more > 0 && <span className="chip source-more">{t("sources.more", { n: more })}</span>}
    </div>
  );
}
