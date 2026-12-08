import { useEffect } from "react";
import { errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { BotCard } from "../types";
import { useBotCards } from "../lib/botcards";
import { sparkBars, sparkPath } from "../lib/sparkline";
import { relTime } from "../lib/format";
import { BotAvatar } from "./Avatar";
import { Icon } from "./Icon";
import { IconButton } from "./ui";
import "./BotCards.css";

/**
 * « Tenu par tes bots »: the cards the bots keep on the dashboard with their `dashboard_card` tool (server botcards.ts,
 * docs/TABLEAU-DE-BORD.md). Shown on Today (full) and in the Command Center (compact). Every field is plain text drawn
 * by React (escaped); the small chart is our own SVG, hidden from screen readers, which read its first and last value.
 * Live: the store reloads on each `dashboardCards` event (lib/botcards.ts). `start`: the gallery's fixed cards.
 */
export function BotCardsSection({ compact, start }: { compact?: boolean; start?: BotCard[] }) {
  const t = useT();
  const live = useBotCards((s) => s.cards);
  const load = useBotCards((s) => s.load);
  useEffect(() => { if (!start) void load(); }, [start, load]);
  const cards = start ?? live;
  if (!cards?.length) return null;
  return (
    <section className={`bcards ${compact ? "is-compact" : ""}`} aria-labelledby={compact ? "bcards-title-c" : "bcards-title"}>
      <h2 id={compact ? "bcards-title-c" : "bcards-title"} className="bcards-title"><Icon name="chart" size={15} /> {t("bcards.title")}</h2>
      <ul className="bcards-grid">
        {cards.map((c) => <BotCardView key={c.id} card={c} readOnly={!!start} />)}
      </ul>
    </section>
  );
}

const TREND_ICON = { up: "arrowUp", down: "arrowDown", flat: "arrowLeft" } as const;

function BotCardView({ card, readOnly }: { card: BotCard; readOnly: boolean }) {
  const t = useT();
  const bot = useStore((s) => s.bots[card.botId]);
  const remove = async () => {
    try { await useBotCards.getState().remove(card.id); useStore.getState().showToast(t("bcards.removed", { title: card.title })); } catch (e) { useStore.getState().showToast(errText(e)); }
  };
  const trendWord = card.trend ? t(`bcards.trend.${card.trend.dir}` as Key) : "";
  return (
    <li className="bcard">
      <div className="bcard-head">
        <h3 className="bcard-title">{card.title}</h3>
        {!readOnly && <IconButton icon="close" size={14} label={t("bcards.remove", { title: card.title })} onClick={() => void remove()} />}
      </div>
      <p className="bcard-value">{card.value}</p>
      {card.trend && (
        <p className={`bcard-trend is-${card.trend.dir}`}>
          <span className="bcard-trend-mark" aria-hidden="true"><Icon name={TREND_ICON[card.trend.dir]} size={12} /></span>
          <span className="sr-only">{trendWord}{card.trend.label ? " : " : ""}</span>
          {card.trend.label || <span aria-hidden="true">{trendWord}</span>}
        </p>
      )}
      {card.chart && <Spark chart={card.chart} />}
      {card.note && <p className="bcard-note">{card.note}</p>}
      <p className="bcard-foot">
        {bot && <BotAvatar bot={bot} size={16} />}
        <span>{t("bcards.by", { bot: card.botName, when: relTime(card.updatedAt) })}</span>
      </p>
    </li>
  );
}

const W = 120, H = 32;
function Spark({ chart }: { chart: NonNullable<BotCard["chart"]> }) {
  const t = useT();
  const pts = chart.points;
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const bw = (W - 4) / pts.length;
  const heights = sparkBars(pts, H);
  return (
    <div className="bcard-spark">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" focusable="false">
        {chart.kind === "bar"
          ? heights.map((h, i) => <rect key={i} className="bcard-bar" x={2 + i * bw + bw * 0.15} y={H - 2 - h} width={bw * 0.7} height={h} rx={1} />)
          : <path className="bcard-line" d={sparkPath(pts, W, H)} />}
      </svg>
      <span className="sr-only">{t("bcards.spark", { n: pts.length, first: fmt(pts[0]), last: fmt(pts[pts.length - 1]) })}</span>
    </div>
  );
}
