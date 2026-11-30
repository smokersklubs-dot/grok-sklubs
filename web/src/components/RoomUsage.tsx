/**
 * What a group chat costs (server roomusage.ts, GET /rooms/:id/usage): this month and today, and the members who cost the
 * most. An estimate: a member working elsewhere at the same moment may be counted for the group (said so).
 */
import { useEffect, useState } from "react";
import { api } from "../api";
import { useT } from "../i18n";
import { money } from "../lib/format";
import type { Bot } from "../types";

interface Usage { todayUsd: number; monthUsd: number; byMember: { botId: string; name: string; monthUsd: number }[] }

export function RoomUsage({ room }: { room: Bot }) {
  const t = useT();
  const [u, setU] = useState<Usage | null>(null);
  useEffect(() => { let live = true; api<{ usage: Usage }>("GET", `/rooms/${room.id}/usage`).then((r) => { if (live) setU(r.usage); }, () => {}); return () => { live = false; }; }, [room.id]);
  if (!u) return null;
  return (
    <div className="field room-usage">
      <span className="field-label">{t("room.usage")}</span>
      <p className="small">{u.monthUsd > 0 ? t("room.usageMonth", { month: money(u.monthUsd), today: money(u.todayUsd) }) : t("room.usageNone")}</p>
      {u.byMember.length > 0 && <p className="muted small">{u.byMember.slice(0, 5).map((m) => `${m.name} ${money(m.monthUsd)}`).join(" · ")}</p>}
      <p className="field-hint">{t("room.usageHint")}</p>
    </div>
  );
}
