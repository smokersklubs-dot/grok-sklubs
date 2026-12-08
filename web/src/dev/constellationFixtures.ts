/**
 * Fake data for « Constellation de l'équipe » in the dev gallery (section=constellation): the demo team of
 * lib/constellationDemo.ts (120 bots by default, `n=` in the address) as a command view — cards with live states,
 * sections, links (a few used in the last minutes) — and the store's matching bots and sections. Never shipped.
 */
import { demoTeam } from "../lib/constellationDemo";
import type { Bot, BotSection, CommandCard, CommandView, Live } from "../types";
import { NOW, type FixtureOptions } from "./fixtures";

const MIN = 60_000;
const idle: Live = { running: false, activity: null, awaiting: null, startedAt: null, queued: 0 };

export function constellationFixture(o: FixtureOptions & { empty: boolean; n: number }): CommandView {
  const team = demoTeam(o.empty ? 0 : o.n, o.lang);
  const bots = o.empty ? [] : team.bots;
  const sectionOf = (g: string) => (g === "demo_lead" ? "demo_growth" : g);
  const cards: CommandCard[] = bots.map((b, i) => {
    const live: Live = b.state === "working"
      ? { running: true, activity: { kind: b.speaking ? "messaging" : "browsing", since: NOW - 30_000 }, awaiting: null, startedAt: NOW - 3 * MIN, queued: 0, caption: b.task }
      : b.state === "waiting" ? { ...idle, awaiting: { reason: b.task, since: NOW - 4 * MIN } } : idle;
    return {
      botId: b.id, name: o.long && i === 0 ? `${b.name} ${o.lang === "fr" ? "la très grande organisatrice de toute l'équipe" : "the very great organiser of the whole team"}` : b.name, label: b.label,
      shape: b.shape, color: b.color, primary: b.primary, character: b.character, sectionId: sectionOf(b.group), shared: null,
      state: b.state, live, pause: null, mission: null, missions: b.state === "working" ? 1 : 0, awaiting: b.state === "waiting" ? 1 : 0,
      incidents: 0, incidentsWaiting: 0, lastResult: null, usage: { usd: 0, tokens: 0 }, computer: null,
      can: { pause: true, stop: true, chat: true, computer: false, incidents: true }, lastActivityAt: NOW - i * MIN, model: b.model,
    };
  });
  const links = o.empty ? [] : team.links.map((l, i) => ({ ...l, lastAt: NOW - (i % 5 === 0 ? 2 * MIN : (i + 1) * 40 * MIN) }));
  // « live » (GalleryConstellation.tsx): at each reload a few hand-offs are newer, so their document travels.
  if (new URLSearchParams(location.search).get("live") === "1") {
    const step = Math.floor(Date.now() / 3000);
    const handoffs = links.filter((l) => l.kind === "handoff");
    handoffs.forEach((l, i) => { if (i % 4 === step % 4) l.lastAt = NOW + step; });
  }
  return {
    generatedAt: NOW, windowMs: 24 * 60 * MIN, cards, links, pausedAll: false,
    sections: o.empty ? [] : team.groups.filter((g) => g.id !== "demo_lead").map((g) => ({ id: g.id, name: g.name, paused: false })),
    kpis: {
      working: cards.filter((c) => c.state === "working").length, waiting: cards.filter((c) => c.state === "waiting").length, incidents: 0, paused: 0,
      usage: { usd: 0, tokens: 0, eur: null }, eurPerUsd: null, display: "usd", computersOn: 0, computersMax: 0,
    },
  };
}

/** The store's side: the bots (sidebar and actions), their live states and the sidebar sections. */
export function constellationStoreState(v: CommandView): { bots: Record<string, Bot>; live: Record<string, Live>; sections: BotSection[] } {
  const bots: Record<string, Bot> = {};
  const live: Record<string, Live> = {};
  for (const c of v.cards) {
    bots[c.botId] = { id: c.botId, kind: "agent", name: c.name, label: c.label, description: "", instructions: "", shape: c.shape, color: c.color, primary: c.primary, character: c.character, pause: null, sectionId: c.sectionId, unread: 0, memberIds: [], disabledTools: [], generation: 1, lastActivityAt: c.lastActivityAt, preview: "", pinned: false, listHidden: false } as unknown as Bot;
    live[c.botId] = c.live;
  }
  const sections: BotSection[] = v.sections.map((s, i) => ({ id: s.id, name: s.name, position: i, createdAt: NOW, paused: false }));
  return { bots, live, sections };
}
