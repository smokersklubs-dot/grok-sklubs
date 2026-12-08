/**
 * A made-up team for the constellation: the landing page's « Ton équipe, en direct » (about 60 bots, no real data at
 * all) and the dev gallery (120 bots). Deterministic: the same size and seed give the same team, looks, states and
 * links. Pure (no app imports), tested in web/scripts/constellation.test.mjs. The characters are « Compagnons » of the
 * official collection (server/src/companions.ts, docs/COMPAGNONS.md), in their own colours.
 */
import { hash, seeded, type NodeState } from "./constellation.ts";
import { COMPANION_IDS } from "../../../server/src/companions.ts";
import type { AvatarColor, AvatarShape, Character, CommandLink, CommandModel } from "../types";

export interface DemoBot {
  id: string;
  name: string;
  label: string;
  group: string;
  primary: boolean;
  shape: AvatarShape;
  color: AvatarColor;
  character: Character;
  state: NodeState;
  speaking: boolean;
  task: string;
  /** The model it thinks with (a plausible mix: teams use several models). */
  model: CommandModel;
}

const SHAPES: AvatarShape[] = ["pebble", "egg", "mochi", "bean", "cloud", "cat", "bear", "ghost", "circle", "squircle", "hexagon", "drop", "arch", "clover", "pill", "shield"];
/** Old body colours (kept on the look: the fallback of a character without a companion). */
const COLORS: AvatarColor[] = ["sky", "teal", "moss", "slate", "ink", "sky", "teal", "rose", "clay", "moss", "sky", "slate"];
const EYES: Character["eyes"][] = ["round", "oval", "dot", "wide", "sleepy", "googly", "visor"];
const ACCESSORIES: Character["accessory"][] = ["none", "none", "none", "antenna", "sprout", "headset", "cap", "bow", "none", "halo"];
/** The lead's companion (the « cheffe d'équipe »): the same face on the landing page and in the gallery. */
const LEAD_COMPANION = "galet-bleu-ciel";
const NAMES = ["Juno", "Atlas", "Nova", "Orbit", "Pixel", "Sage", "Rio", "Mira", "Iris", "Kai", "Lumo", "Nilo", "Otto", "Pia", "Quill", "Remy", "Sol", "Tao", "Uma", "Vega", "Wren", "Yuki", "Zed", "Ada", "Bao", "Cleo", "Dune", "Echo", "Fern", "Gus", "Hana", "Ivo", "Jade", "Kiki", "Leo", "Moss", "Nell", "Oslo", "Pip", "Rafa", "Sky", "Tess", "Ugo", "Vito", "Wally", "Yara", "Zora", "Alba", "Beni", "Coco", "Dino", "Elio", "Flo", "Gaia", "Hugo", "Indi", "Jojo", "Kira", "Lino", "Mika"];

type Lang = "fr" | "en";
/** Made-up data of the dev gallery and the landing page (never shown there): [French, English]. */
const LANG_AT: Record<Lang, 0 | 1> = { fr: 0, en: 1 };
const LEAD: [string, string] = ["Cheffe d'équipe", "Chief of staff"];
const TEAMS: { id: string; fr: string; en: string; roles: [string, string][] }[] = [
  { id: "demo_growth", fr: "Croissance", en: "Growth", roles: [["Marketing", "Marketing"], ["Analyste SEO", "SEO analyst"], ["Réseaux sociaux", "Social media"], ["Publicité", "Ads"], ["Newsletter", "Newsletter"]] },
  { id: "demo_content", fr: "Contenu", en: "Content", roles: [["Rédactrice", "Writer"], ["Design", "Design"], ["Vidéo", "Video"], ["Traduction", "Translation"], ["Podcast", "Podcast"]] },
  { id: "demo_ops", fr: "Opérations", en: "Operations", roles: [["Support client", "Customer support"], ["Comptabilité", "Bookkeeping"], ["Logistique", "Logistics"], ["Veille juridique", "Legal watch"], ["Agenda", "Calendar"]] },
  { id: "demo_product", fr: "Produit", en: "Product", roles: [["Développeur", "Developer"], ["Données", "Data"], ["Stratégie produit", "Product strategy"], ["Recherche", "Research"], ["Sécurité", "Security"]] },
  { id: "demo_sales", fr: "Ventes", en: "Sales", roles: [["Ventes", "Sales"], ["Appels", "Calls"], ["Recrutement", "Recruiting"], ["Formation", "Training"]] },
];
const TASKS: [string, string][] = [
  ["Prépare le rapport de la semaine", "Preparing the weekly report"], ["Répond à trois clients", "Answering three customers"], ["Compare les prix de quatre fournisseurs", "Comparing four suppliers' prices"],
  ["Écrit l'article du blog", "Writing the blog post"], ["Relit le contrat", "Reviewing the contract"], ["Trie la boîte mail", "Sorting the inbox"], ["Planifie les posts de la semaine", "Planning the week's posts"],
  ["Corrige un bug du site", "Fixing a bug on the site"], ["Analyse les ventes d'hier", "Analysing yesterday's sales"], ["Monte la vidéo de lancement", "Editing the launch video"],
];

/** A plausible mix of models ([weight, ref, provider name, local]): a team rarely thinks with one model only. */
const MODELS: [number, string, string, boolean][] = [
  [30, "claude-code:sonnet", "claude-code", false], [8, "anthropic:claude-opus", "anthropic", false],
  [14, "codex:gpt", "codex", false], [6, "up-demo-or:openai/gpt-mini", "OpenRouter", false],
  [12, "up-demo-gg:gemini-pro", "Google AI Studio", false], [7, "up-demo-mi:mistral-large-latest", "Mistral", false],
  [6, "xai:grok", "xai", false], [6, "up-demo-ds:deepseek-chat", "DeepSeek", false],
  [4, "up-demo-or:meta-llama/llama-instruct", "OpenRouter", false], [3, "up-demo-or:qwen/qwen-large", "OpenRouter", false],
  [2, "up-demo-ol:llama", "Ollama (local)", true], [2, "up-demo-or:moonshotai/kimi", "OpenRouter", false],
];
const MODEL_TOTAL = MODELS.reduce((s, m) => s + m[0], 0);
/** The demo bot's model: from its id alone (the rest of the team does not change when this list does). */
function demoModel(id: string, primary: boolean): CommandModel {
  if (primary) return { ref: "claude-code:opus", provider: "claude-code", local: false };
  let roll = hash(`${id}|model`) % MODEL_TOTAL;
  for (const [w, ref, provider, local] of MODELS) { if (roll < w) return { ref, provider, local }; roll -= w; }
  return { ref: MODELS[0][1], provider: MODELS[0][2], local: false };
}

/** `n` bots in five teams around one master bot. `seed` changes who is who; the same seed gives the same team. */
export function demoTeam(n: number, lang: Lang = "en", seed = 7): { bots: DemoBot[]; groups: { id: string; name: string }[]; links: CommandLink[] } {
  const rnd = seeded(seed);
  const at = LANG_AT[lang];
  const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)];
  const bots: DemoBot[] = [];
  const count = Math.max(1, Math.floor(n));
  for (let i = 0; i < count; i++) {
    const primary = i === 0;
    const team = TEAMS[i % TEAMS.length];
    const role = team.roles[Math.floor(i / TEAMS.length) % team.roles.length];
    const base = NAMES[i % NAMES.length];
    const name = i < NAMES.length ? base : `${base} ${Math.floor(i / NAMES.length) + 1}`;
    const roll = rnd();
    const state: NodeState = primary ? "working" : roll < 0.12 ? "waiting" : roll < 0.5 ? "working" : "idle";
    const companion = primary ? LEAD_COMPANION : pick(COMPANION_IDS as string[]);
    bots.push({
      id: `demo_${String(i).padStart(3, "0")}`,
      name,
      label: primary ? LEAD[at] : role[at],
      group: primary ? "demo_lead" : team.id,
      primary,
      shape: primary ? "mochi" : pick(SHAPES),
      color: primary ? "sky" : pick(COLORS),
      character: { type: "companion", companion, customColor: null, eyes: pick(EYES), mouth: true, cheeks: rnd() < 0.4, accessory: primary ? "headset" : pick(ACCESSORIES), idle: "breathe", intensity: 0.6, followCursor: false, blink: true, euphoria: false, shout: false, gemThreshold: 85 },
      state,
      speaking: state === "working" && rnd() < 0.25,
      task: state === "idle" ? "" : pick(TASKS)[at],
      model: demoModel(`demo_${String(i).padStart(3, "0")}`, primary),
    });
  }
  // Links: teammates of a team talk; some talk across teams; the master talks with a few of each team.
  const links: CommandLink[] = [];
  const add = (a: DemoBot, b: DemoBot, kind: CommandLink["kind"]) => {
    if (a.id === b.id) return;
    const id = `${kind}:${a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`}`;
    if (links.some((l) => l.id === id)) return;
    links.push({ id, kind, from: a.id, to: b.id, count: 1 + Math.floor(rnd() * 6), lastAt: 0, roomId: kind === "room" ? `room_${a.group}` : null, roomName: "", exchange: [] });
  };
  const byTeam = new Map<string, DemoBot[]>();
  for (const b of bots.slice(1)) byTeam.set(b.group, [...(byTeam.get(b.group) ?? []), b]);
  for (const list of byTeam.values()) {
    list.forEach((b, i) => {
      if (i > 0 && rnd() < 0.8) add(list[Math.floor(rnd() * i)], b, rnd() < 0.3 ? "room" : "message");
      if (i < 2 || rnd() < 0.06) add(bots[0], b, rnd() < 0.2 ? "handoff" : "message");
    });
  }
  const others = bots.slice(1);
  for (let k = 0; k < Math.round(count / 9); k++) {
    const a = pick(others), b = pick(others);
    if (a && b && a.group !== b.group) add(a, b, "handoff");
  }
  const groups = [{ id: "demo_lead", name: "" }, ...TEAMS.map((t) => ({ id: t.id, name: t[lang] }))];
  return { bots, groups, links };
}

/** A stable look key: bots that look alike share one cached image. */
export function lookKey(b: { shape: string; color: string; character?: Partial<Character> | null }, size: number): string {
  return `${size}|${b.shape}|${b.color}|${hash(JSON.stringify(b.character ?? {}))}`;
}
