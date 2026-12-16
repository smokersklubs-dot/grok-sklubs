/** Wire types shared with the server (type-only, plus the avatar and tool-group constant lists). */
export type * from "../../server/src/shared";
export { CLOUDFLARE_FREE_MODEL, CLOUDFLARE_FREE_PRESET, CLOUDFLARE_WORKERS_URL } from "../../server/src/cloudflare-config";
export { isNvidiaFreeConnection, NVIDIA_BUILD_URL, NVIDIA_FREE_PRESET } from "../../server/src/nvidia-build-config";
/** « Bibliothèque de compétences »: the bundled skills and the GitHub import. */
export type * from "../../server/src/skillstypes";
/** « Équipe Sklubot (.md) »: a whole team in one Markdown file (import with review, share). */
export type * from "../../server/src/teammdtypes";
/** « Autoriser pour cette conversation »: the owner's active grants (Settings → Permissions). */
export type * from "../../server/src/conversationgranttypes";
/** « Contrôle de sécurité des compétences »: what the check found in a skill's text. */
export type * from "../../server/src/skillscantypes";
/** « Santé des compétences », « Catalogue de l'équipe », banc d'essai (skillhealth.ts, skillcatalog.ts). */
export type * from "../../server/src/skillhealthtypes";
/** L162 « Canaux »: Slack, Discord, IMAP and who besides the owner may talk to a bot (channelroutes.ts). */
export type * from "../../server/src/channeltypes";
export type * from "../../server/src/channelgrouptypes";
export type * from "../../server/src/channelhandofftypes";
export type * from "../../server/src/viewtypes";
/** Cards the bots keep on the dashboard (botcards.ts). */
export type * from "../../server/src/botcardtypes";
/** « Catalogue de bots et compétences » (botcatalogue.ts). */
export type * from "../../server/src/cataloguetypes";
export type * from "../../server/src/creationtypes";
/** L184 « sondages » (polls.ts). */
export type * from "../../server/src/polltypes";
/** L99 « lots en parallèle » (agent/batches.ts). */
export type * from "../../server/src/batchtypes";
/** Mémoire : « Ce que reçoit ce bot », « Voir le résumé », « Mémoire par le sens », « Messages autour » (L71–L138). */
export type * from "../../server/src/memorytypes";
export { AVATAR_SHAPES, AVATAR_COLORS, TOOL_GROUPS, EYE_STYLES, ACCESSORIES, IDLE_MOTIONS, CHARACTER_TYPES, DEFAULT_CHARACTER, REACTIONS, GROK_EXPORT_PROMPT_FR, GROK_EXPORT_PROMPT_EN, TEMPLATE_ICONS, TEMPLATE_CATEGORIES, BOT_API_SCOPES } from "../../server/src/shared";
/** « Compagnons »: the official character collection (server/src/companions.ts). */
export { COMPANION_SHAPES, COMPANION_COLORS, COMPANION_COLOR_FAMILIES, COMPANION_IDS, companionColorsOf, companionFor, companionOf, isCompanionId, splitCompanion, pickCompanion } from "../../server/src/companions";
/** "Aujourd'hui": the time-saved table (kinds, default minutes, how research and file edits are counted). */
export type { TodayKind } from "../../server/src/todayminutes";
/** « Annonces »: wire types, limits and the plain-text helpers (https links only). */
export type * from "../../server/src/announcetext";
export { ANNOUNCE_KINDS, ANNOUNCE_LIMITS, linkify, safeHttpsUrl } from "../../server/src/announcetext";
export { TODAY_KINDS, DEFAULT_MINUTES, FILES_PER_TURN, RESEARCH_MIN_READS, RESEARCH_GAP_MIN, MAX_MINUTES } from "../../server/src/todayminutes";
/** « Centre de commandement » (server command.ts): the wire types and the state rule. */
export type * from "../../server/src/commandtypes";
export { COMMAND_STATES, commandStateOf } from "../../server/src/commandtypes";
export type * from "../../server/src/peerreviewtypes";
export type { ResearchWindow, ResearchExtra, SourceState } from "../../server/src/researchsignals";
/** L161 « thèmes créés par le bot » and « récapitulatif global » (botthemes.ts, globalrecap.ts). */
export type * from "../../server/src/botthemetypes";
export type * from "../../server/src/globalrecaptypes";
/** Named model groups, the quota gauge per key, the usage by key (modelgroups.ts, keyquota.ts, usagekeys.ts). */
export type * from "../../server/src/modelgrouptypes";

/** Original mission and creation wire contracts, recovered for UI reconciliation. */
export type * from "../../server/src/missiontypes";
