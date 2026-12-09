/**
 * The landing page's fixed data: the companions each section shows, the AI models (real third-party marks, shown to
 * say compatibility, with the ownership notice next to them), the scene videos and the role scripts. Visible texts are
 * i18n keys ("lx.*"); bot names (Sage, Juno…) and client names of the examples are proper nouns of the demos, and the
 * tools and models are their makers' names. Every illustrated figure lives inside a demo marked as one.
 */
import type { Key } from "../../i18n";

/** The companions' fur colours (tokens.css --bot-*, plus the contrasts' own tones), for halos and colour filters. */
export const FUR: Record<string, string> = {
  violet: "#b46ddb", lilas: "#cb9be4", rose: "#f1829f", corail: "#f06f72", peche: "#f59d83", orange: "#f17322",
  jaune: "#f6cd58", soleil: "#f7c12c", menthe: "#85d6a5", emeraude: "#0f8b4f", turquoise: "#1cafa8", "bleu-ciel": "#8ab9ea",
  nuit: "#3b5a9c", cerise: "#e0485e", perle: "#d9d2ca", charbon: "#6e6e76",
};
export const furOf = (id: string): string => FUR[id.slice(id.indexOf("-") + 1)] ?? FUR["bleu-ciel"];

/** A role's label key. */
export const ROLE = {
  lead: "lx.role.lead", seo: "lx.role.seo", calls: "lx.role.calls", sales: "lx.role.sales", gems: "lx.role.gems", support: "lx.role.support",
  books: "lx.role.books", assistant: "lx.role.assistant", watch: "lx.role.watch", leads: "lx.role.leads", social: "lx.role.social", followups: "lx.role.followups",
} as const satisfies Record<string, Key>;
export type Role = keyof typeof ROLE;

/** The recurring cast of the demos: one companion per job. */
export const CAST = {
  sage: { id: "boule-violet", name: "Sage", role: "seo" },
  juno: { id: "flamme-orange", name: "Juno", role: "sales" },
  mint: { id: "coeur-menthe", name: "Mint", role: "calls" },
  lumo: { id: "etoile-jaune", name: "Lumo", role: "gems" },
  bento: { id: "cube-orange", name: "Bento", role: "books" },
  mochi: { id: "champignon-rose", name: "Mochi", role: "social" },
  tao: { id: "capsule-turquoise", name: "Tao", role: "support" },
  nox: { id: "lune-nuit", name: "Nox", role: "watch" },
  nimbus: { id: "nuage-bleu-ciel", name: "Nimbus", role: "assistant" },
} as const satisfies Record<string, { id: string; name: string; role: Role }>;
export type CastKey = keyof typeof CAST;

/** The hero's seven, left to right (the middle one is the biggest). */
export const HERO_CREW: CastKey[] = ["mochi", "mint", "sage", "nimbus", "juno", "lumo", "nox"];

/** The 46 companions of the network, the lead first, and their names (proper nouns of the demo). */
export const NET_IDS = "nuage-bleu-ciel boule-violet coeur-menthe flamme-orange etoile-jaune boule-cerise cube-orange capsule-turquoise lune-nuit poire-emeraude champignon-rose anneau-cerise eclair-jaune fantome-lilas galet-peche haricot-soleil losange-violet trefle-menthe triangle-rose coeur-corail cube-bleu-ciel boule-soleil capsule-rose champignon-lilas etoile-turquoise galet-bleu-ciel haricot-orange lune-rose poire-violet triangle-menthe anneau-violet boule-turquoise capsule-jaune champignon-emeraude coeur-rose cube-nuit eclair-violet etoile-rose fantome-soleil flamme-violet galet-turquoise haricot-violet losange-menthe nuage-rose trefle-violet poire-orange".split(" ");
export const NET_NAMES = "Nimbus Sage Mint Juno Lumo Kiki Bento Tao Nox Basile Mochi Rubis Zap Lila Opale Sunny Iris Trèfle Pixel Coco Milo Yuzu Rosa Nova Echo Indy Sacha Luna Prune Mila Biscuit Câlin Flocon Gaufre Praline Toffee Nougat Sirius Orion Vega Pollux Céleste Ambre Jade Saphir Pépin".split(" ");
/** The AI models: logo file (web/public/landing/models), name, maker, what it is good at, its brand colour. */
export interface Model { logo: string; name: string; maker: string; desc: Key; color: string }
export const MODELS: Model[] = [
  { logo: "openai", name: "ChatGPT", maker: "OpenAI", desc: "lx.mod.d.openai", color: "#10a37f" },
  { logo: "claude-color", name: "Claude", maker: "Anthropic", desc: "lx.mod.d.claude", color: "#d97757" },
  { logo: "gemini-color", name: "Gemini", maker: "Google", desc: "lx.mod.d.gemini", color: "#4285f4" },
  { logo: "grok", name: "Grok", maker: "xAI", desc: "lx.mod.d.grok", color: "#1d1a22" },
  { logo: "deepseek-color", name: "DeepSeek", maker: "DeepSeek", desc: "lx.mod.d.deepseek", color: "#4d6bfe" },
  { logo: "kimi-color", name: "Kimi", maker: "Moonshot AI", desc: "lx.mod.d.kimi", color: "#1d1a22" },
  { logo: "qwen-color", name: "Qwen", maker: "Alibaba", desc: "lx.mod.d.qwen", color: "#615ced" },
  { logo: "mistral-color", name: "Mistral", maker: "Mistral AI", desc: "lx.mod.d.mistral", color: "#fa520f" },
  { logo: "meta-color", name: "Llama", maker: "Meta", desc: "lx.mod.d.meta", color: "#0668e1" },
  { logo: "perplexity-color", name: "Perplexity", maker: "Perplexity", desc: "lx.mod.d.perplexity", color: "#20808d" },
  { logo: "minimax-color", name: "MiniMax", maker: "MiniMax", desc: "lx.mod.d.minimax", color: "#e2167e" },
  { logo: "zhipu-color", name: "GLM", maker: "Zhipu AI", desc: "lx.mod.d.zhipu", color: "#3859ff" },
];
export const logoOf = (m: Model): string => `/landing/models/${m.logo}.svg`;

/** Sites a bot can use from its own computer's browser (makers' names, shown as words, no logos). */
export const TOOLS = ["Gmail", "Google Agenda", "Search Console", "Slack", "Notion", "Shopify", "Stripe", "HubSpot", "Google Drive", "Outlook", "Telegram", "Discord", "Canva", "WordPress", "LinkedIn", "Calendly", "Excel"];

/** The scene videos (web/public/landing/video/<name>.mp4 + .jpg): who is in it, the role shown, three steps. */
export interface Scene { name: string; who: CastKey | null; whoKey?: Key; role: Key; steps: [Key, Key, Key] }
export const SCENES: Scene[] = [
  { name: "seo", who: "sage", role: "lx.role.seo", steps: ["lx.vid.seo1", "lx.vid.seo2", "lx.vid.seo3"] },
  { name: "appel", who: "mint", role: "lx.vid.callRole", steps: ["lx.vid.call1", "lx.vid.call2", "lx.vid.call3"] },
  { name: "ordinateur", who: "juno", role: "lx.vid.pcRole", steps: ["lx.vid.pc1", "lx.vid.pc2", "lx.vid.pc3"] },
  { name: "pepite", who: "lumo", role: "lx.role.gems", steps: ["lx.vid.gem1", "lx.vid.gem2", "lx.vid.gem3"] },
  { name: "compta", who: "bento", role: "lx.role.books", steps: ["lx.vid.book1", "lx.vid.book2", "lx.vid.book3"] },
  { name: "reseaux", who: "mochi", role: "lx.vid.socialRole", steps: ["lx.vid.soc1", "lx.vid.soc2", "lx.vid.soc3"] },
  { name: "support", who: "tao", role: "lx.vid.supportRole", steps: ["lx.vid.sup1", "lx.vid.sup2", "lx.vid.sup3"] },
  { name: "commande", who: null, whoKey: "lx.vid.team", role: "lx.vid.cmdRole", steps: ["lx.vid.cmd1", "lx.vid.cmd2", "lx.vid.cmd3"] },
  { name: "nuit", who: null, whoKey: "lx.vid.night", role: "lx.vid.nightRole", steps: ["lx.vid.night1", "lx.vid.night2", "lx.vid.night3"] },
  { name: "telechargement", who: null, whoKey: "lx.vid.yours", role: "lx.vid.homeRole", steps: ["lx.vid.home1", "lx.vid.home2", "lx.vid.home3"] },
];
/** The face shown for a scene without a single bot. */
export const SCENE_FACE: Record<string, CastKey> = { commande: "nimbus", nuit: "nox", telechargement: "mint" };

/** « Métiers »: what each bot does, what it waits for, and a short exchange on the phone. */
export interface RoleScript { who: CastKey; text: Key; does: Key[]; waits: Key[]; chat: Key[]; ask: Key }
const r = (who: CastKey, k: string, waits: number, chat: number): RoleScript => ({
  who,
  text: `lx.job.${k}.d` as Key,
  does: [1, 2, 3].map((i) => `lx.job.${k}.do${i}` as Key),
  waits: Array.from({ length: waits }, (_, i) => `lx.job.${k}.w${i + 1}` as Key),
  chat: Array.from({ length: chat }, (_, i) => `lx.job.${k}.c${i + 1}` as Key),
  ask: `lx.job.${k}.ask` as Key,
});
export const JOBS: RoleScript[] = [
  r("sage", "seo", 2, 2), r("juno", "sales", 2, 2), r("mint", "calls", 1, 2), r("tao", "support", 1, 2),
  r("bento", "books", 1, 2), r("nox", "watch", 1, 2), r("mochi", "social", 1, 2), r("nimbus", "assistant", 1, 2),
];

/** « Bonjour » in ten languages (each in its own words and script, the same on every page language). */
export const HELLOS: { lang: string; name: string; word: string }[] = [
  { lang: "fr", name: "Français", word: "Bonjour" }, { lang: "en", name: "English", word: "Hello" }, { lang: "es", name: "Español", word: "Hola" },
  { lang: "de", name: "Deutsch", word: "Hallo" }, { lang: "it", name: "Italiano", word: "Ciao" }, { lang: "pt", name: "Português", word: "Olá" },
  { lang: "ja", name: "日本語", word: "こんにちは" }, { lang: "zh", name: "中文", word: "你好" }, { lang: "ar", name: "العربية", word: "مرحبا" },
  { lang: "hi", name: "हिन्दी", word: "नमस्ते" },
];
