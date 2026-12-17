/**
 * Sample data for the « fonctions » page of the dev gallery (GalleryFeatures.tsx) and its fake API (fakeApi.ts):
 * the team's week of routines (routineweek.ts), « qui peut demander quoi à qui » (agent/askmatrix.ts), the night shift
 * and the morning digest settings, the ready-made model providers. Nothing here reaches a server, Stripe or a provider.
 */
import type { AskMatrixView } from "../lib/askMatrix";
import type { WeekView } from "../components/RoutineWeek";
import { weekStart } from "../components/RoutineWeek";
import type { NightShiftState } from "../components/NightShiftSettings";
import type { Presets } from "../components/ProviderPresets";
import { DEFAULT_MINUTES, type TodaySettingsView } from "../types";
import { NOW, type FixtureOptions } from "./fixtures";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The three bots of the page (same ids as the « boucle » section). */
export const FEATURE_BOTS = [
  { id: "bot_lea", name: "Léa", sectionId: "sec_sales" },
  { id: "bot_max", name: "Max", sectionId: "sec_sales" },
  { id: "bot_sam", name: "Sam", sectionId: "sec_support" },
] as const;

export function routineWeekFixture(o: FixtureOptions, empty: boolean): WeekView {
  const fr = o.lang === "fr";
  const from = weekStart(NOW);
  const at = (day: number, h: number, m = 0) => from + day * DAY + h * HOUR + m * 60_000;
  const slots = empty ? [] : [
    ...[0, 1, 2, 3, 4].map((d) => ({ routineId: "rt_veille", botId: "bot_lea", name: fr ? "Veille concurrents" : "Competitor watch", at: at(d, 8), night: false })),
    ...[0, 2, 4].map((d) => ({ routineId: "rt_relances", botId: "bot_max", name: o.long ? (fr ? "Relances des devis envoyés aux clients professionnels" : "Follow-ups of quotes sent to business customers") : (fr ? "Relances devis" : "Quote follow-ups"), at: at(d, 10, 30), night: false })),
    { routineId: "rt_rapport", botId: "bot_sam", name: fr ? "Rapport du support" : "Support report", at: at(4, 17), night: false },
    ...[0, 1, 2, 3, 4, 5, 6].map((d) => ({ routineId: "rt_export", botId: "bot_max", name: fr ? "Export complet du catalogue" : "Full catalogue export", at: at(d, 23), night: true })),
    { routineId: "rt_rappel", botId: "bot_lea", name: fr ? "Rappel salon" : "Trade fair reminder", at: at(2, 14, 15), night: false },
  ].sort((a, b) => a.at - b.at);
  const events = empty ? [] : [
    { routineId: "rt_stripe", botId: "bot_max", name: fr ? "Gros paiement" : "Big payment", trigger: "webhook" as const, describe: fr ? "Quand un paiement Stripe d'au moins 1 000 € réussit" : "When a Stripe payment of at least €1,000 succeeds" },
    { routineId: "rt_mail", botId: "bot_sam", name: fr ? "Nouvelle réclamation" : "New complaint", trigger: "email" as const, describe: fr ? "Quand un nouvel e-mail correspond à « réclamation » dans Gmail — support" : "When a new email matches “complaint” in Gmail — support" },
  ];
  return { from, end: from + 7 * DAY, slots, events, cut: false };
}

export function askMatrixFixture(empty: boolean): AskMatrixView {
  const bots = FEATURE_BOTS.map((b) => ({ id: b.id, name: b.name, sectionId: b.sectionId, lead: b.id === "bot_max" || b.id === "bot_sam", primary: b.id === "bot_lea" }));
  if (empty) return { mode: "open", bots, cells: Object.fromEntries(bots.map((f) => [f.id, Object.fromEntries(bots.filter((t) => t.id !== f.id).map((t) => [t.id, { ok: true, via: null }]))])), maxHelpers: 4, queued: 0 };
  // Hierarchy: Léa is the main bot (asks anyone); Max leads Sales, Sam leads Support; leads talk to each other.
  const cells: AskMatrixView["cells"] = {
    bot_lea: { bot_max: { ok: true, via: null }, bot_sam: { ok: true, via: null } },
    bot_max: { bot_lea: { ok: true, via: null }, bot_sam: { ok: true, via: null } },
    bot_sam: { bot_lea: { ok: true, via: null }, bot_max: { ok: true, via: null } },
  };
  return { mode: "hierarchy", bots, cells, maxHelpers: 4, queued: 2 };
}

/** A larger team for the matrix, where some bots go through their section's lead. */
export function askMatrixHierarchyFixture(): AskMatrixView {
  const bots = [
    { id: "bot_lea", name: "Léa", sectionId: null, lead: false, primary: true },
    { id: "bot_max", name: "Max", sectionId: "sec_sales", lead: true, primary: false },
    { id: "bot_ines", name: "Inès", sectionId: "sec_sales", lead: false, primary: false },
    { id: "bot_sam", name: "Sam", sectionId: "sec_support", lead: true, primary: false },
    { id: "bot_tom", name: "Tom", sectionId: "sec_support", lead: false, primary: false },
  ];
  const ok = { ok: true, via: null };
  const via = (id: string) => ({ ok: false, via: id });
  return {
    mode: "hierarchy", bots, maxHelpers: 4, queued: 1,
    cells: {
      bot_lea: { bot_max: ok, bot_ines: ok, bot_sam: ok, bot_tom: ok },
      bot_max: { bot_lea: ok, bot_ines: ok, bot_sam: ok, bot_tom: via("bot_sam") },
      bot_ines: { bot_lea: ok, bot_max: ok, bot_sam: via("bot_max"), bot_tom: via("bot_max") },
      bot_sam: { bot_lea: ok, bot_max: ok, bot_ines: via("bot_max"), bot_tom: ok },
      bot_tom: { bot_lea: ok, bot_max: via("bot_sam"), bot_ines: via("bot_sam"), bot_sam: ok },
    },
  };
}

export function nightShiftFixture(empty: boolean): NightShiftState {
  return empty ? { enabled: false, heavy: false, botIds: [], start: "23:00", end: "07:00" } : { enabled: true, heavy: true, botIds: ["bot_max"], start: "22:00", end: "07:00" };
}

export function todaySettingsFixture(empty: boolean): TodaySettingsView {
  return {
    digest: { enabled: !empty, hour: 7, push: !empty, email: false },
    overrides: {}, defaults: { ...DEFAULT_MINUTES }, timezone: "Europe/Paris", mailConfigured: false, pushDevices: empty ? 0 : 1, lastSent: null,
  };
}

/** The tiles of Settings → Models, the three providers added on 2026-12-09 among a few others (modelpresets.ts). */
export function presetsFixture(): Presets {
  const tile = (preset: string, name: string, baseUrl: string, extra: Partial<Presets[string]> = {}) =>
    ({ preset, name, baseUrl, images: false, models: [], keysUrl: "https://example.com/keys", source: "https://example.com/docs", checkedOn: "2026-11-30", listsModels: true, ...extra });
  return {
    openai: tile("openai", "OpenAI", "https://api.openai.com/v1"),
    mistral: tile("mistral", "Mistral", "https://api.mistral.ai/v1"),
    groq: tile("groq", "Groq", "https://api.groq.com/openai/v1", { free: true }),
    perplexity: tile("perplexity", "Perplexity", "https://api.perplexity.ai", { keysUrl: "https://console.perplexity.ai/project/keys", source: "https://docs.perplexity.ai/docs/sonar/openai-compatibility", checkedOn: "2026-12-09", listsModels: false, modelsUrl: "https://docs.perplexity.ai/docs/sonar/openai-compatibility", modelIds: ["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"] }),
    qwen: tile("qwen", "Qwen (Alibaba Model Studio)", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", { keysUrl: "https://modelstudio.console.alibabacloud.com/model/settings/api-key", source: "https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope", checkedOn: "2026-12-09", listsModels: false, modelsUrl: "https://www.alibabacloud.com/help/en/model-studio/models", modelIds: ["qwen-plus", "qwen-max", "qwen-flash"] }),
    minimax: tile("minimax", "MiniMax", "https://api.minimax.io/v1", { keysUrl: "https://platform.minimax.io/user-center/basic-information/interface-key", source: "https://platform.minimax.io/docs/api-reference/text-openai-api", checkedOn: "2026-12-09", listsModels: false, modelsUrl: "https://platform.minimax.io/docs/api-reference/text-openai-api", modelIds: ["MiniMax-M4", "MiniMax-M3.1-Flash", "MiniMax-M3"] }),
  };
}

/** The fake API's answers for these screens (fakeApi.ts); undefined: not one of them. */
export function featuresGet(path: string, s: FixtureOptions & { empty: boolean }): unknown {
  if (path === "/team/ask-matrix") return askMatrixFixture(s.empty);
  if (path.startsWith("/routines/week")) return routineWeekFixture(s, s.empty);
  if (path === "/night-shift") return nightShiftFixture(s.empty);
  if (path === "/today/settings") return todaySettingsFixture(s.empty);
  return undefined;
}
