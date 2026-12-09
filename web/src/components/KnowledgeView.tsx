import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { DestinationHeader } from "./DestinationNav";
import { Icon, type IconName } from "./Icon";

/**
 * Connaissances (docs/experience/MISE-EN-OEUVRE.md): the sources the team can consult, as distinct from what it
 * produced (Créations). Lot A gathers the existing screens here — the shared memory (Réglages → Mémoire), an agent's
 * memory with its imported archives (its settings → Mémoires), and its files with the team folder (the details panel) —
 * each opening the real screen. The dedicated page (collections, sources, search, provenance) is lot D.
 */
interface Entry { id: "memory" | "botMemory" | "files"; icon: IconName; needsBot: boolean; open: (botId: string | null) => void }
const ENTRIES: Entry[] = [
  { id: "memory", icon: "brain", needsBot: false, open: () => useStore.getState().openAppSettings("memory") },
  { id: "botMemory", icon: "book", needsBot: true, open: (id) => { if (id) useStore.getState().openBotSettings(id, "memories"); } },
  { id: "files", icon: "folder", needsBot: true, open: (id) => { if (!id) return; const s = useStore.getState(); s.selectBot(id); s.toggleDetails(true); } },
];

export function KnowledgeView() {
  const t = useT();
  const botId = useStore((s) => {
    const own = (id: string | null) => !!id && !!s.bots[id] && s.bots[id].kind === "agent" && !s.bots[id].access;
    return own(s.selectedId) ? s.selectedId : Object.values(s.bots).find((b) => b.primary && !b.access)?.id ?? null;
  });
  const botName = useStore((s) => (botId ? s.bots[botId]?.name ?? "" : ""));
  return (
    <section className="main dest-page knowledge-view" aria-labelledby="knowledge-title">
      <DestinationHeader titleId="knowledge-title" title={t("dest.knowledge")} lead={t("knowledge.lead")} />
      <div className="dest-body">
        <ul className="hub-grid">
          {ENTRIES.map((e) => {
            const blocked = e.needsBot && !botId;
            const title = t(`knowledge.${e.id}.title` as Key, { name: botName });
            return (
              <li key={e.id} className="hub-card">
                <span className="hub-card-icon" aria-hidden="true"><Icon name={e.icon} size={22} /></span>
                <h2 className="hub-card-title">{title}</h2>
                <p className="hub-card-text">{t(`knowledge.${e.id}.text` as Key)}</p>
                {blocked && <p className="hub-card-why"><Icon name="info" size={14} />{t("knowledge.needsBot")}</p>}
                <button type="button" className="btn btn-small" disabled={blocked} onClick={() => e.open(botId)}>{t("knowledge.open")}<span className="sr-only"> — {title}</span></button>
              </li>
            );
          })}
        </ul>
        <p className="dest-note"><Icon name="info" size={14} />{t("knowledge.later")}</p>
      </div>
    </section>
  );
}
