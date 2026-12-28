/**
 * Statut du bot épuré (28/12/2026, retour du propriétaire avec capture : pastilles
 * turquoise répétées « … ne répondait pas », « semblait bloqué depuis 5 min »,
 * « continue sur NVIDIA Build… Qwen ne répond pas », « ne répond pas encore »,
 * boutons Attendre / Changer d'IA, gros badge noir « réfléchit » — « ça fait peur
 * à un utilisateur, trop de données »). Même niveau d'épure que les grands
 * modèles, cohérent avec le Mode Simple (web/src/lib/cleanchat.ts) et les
 * alertes dédupliquées (clientshared/alerts.ts). La partie pure, partagée
 * web + mobile :
 *
 * - le statut du bot pendant un tour (silence, blocage, bascule sur le modèle
 *   de secours, retour au modèle habituel, abonnement à sa limite passé en
 *   secours) forme UN segment : une seule ligne discrète visible, qui se met à
 *   jour sur place quand l'état change, l'historique des bascules dans le
 *   détail dépliant de cette ligne ;
 * - un segment se clôt sur un message (utilisateur ou réponse du bot) ou une
 *   carte (décision) : le tour suivant a sa propre ligne, jamais un empilement ;
 * - si une notice watch attend encore un choix (Attendre / Changer d'IA /
 *   Arrêter et reprendre), c'est elle la ligne visible : l'actionnable n'est
 *   jamais caché derrière une mention plus récente ;
 * - un simple silence résolu par la réponse du bot (« ne répond pas encore »
 *   puis « a commencé à répondre », réponse juste après) ne laisse aucune
 *   ligne : la réponse elle-même est la preuve, comme chez Muse/ChatGPT ;
 * - rien d'autre n'est touché : erreurs, cartes, actions ponctuelles et
 *   alertes (crédit…) gardent leurs règles (alerts.ts). Aucune donnée n'est
 *   supprimée, c'est un regroupement d'affichage ; le mode complet web garde
 *   l'affichage d'avant.
 *
 * Les anciennes lignes (avant le champ `botStatus` de shared.ts) sont reconnues
 * par leurs formules serveur exactes (primaryrest.ts, sublimit.ts), dans les
 * 10 langues : l'historique déjà empilé chez l'utilisateur se replie aussi.
 *
 * Testé dans web/scripts/botstatus.test.mjs.
 */
import type { RowBody } from "../shared.js";

export type BotStatusKind = "silent" | "stalled" | "switch" | "back" | "limit";

export interface BotStatusInfo {
  kind: BotStatusKind;
  /** La ligne attend encore un choix de l'utilisateur (notice watch ouverte). */
  open: boolean;
  /** Issue de la ligne : watch (pending/waiting/switched/stopped/settled/over) ou simple mention. */
  outcome: "pending" | "waiting" | "switched" | "stopped" | "settled" | "over" | "info";
}

/**
 * Les formules serveur des bascules, avant le champ `botStatus` : la phrase de
 * retour automatique (primaryrest.ts SWITCH, 10 langues) ne peut venir que
 * d'une bascule ; le retour au modèle habituel (BACK) et l'abonnement à sa
 * limite passé en secours (sublimit.ts) ont leurs formules propres. Uniquement
 * sur une notice info sans action : une erreur ou une action ponctuelle n'est
 * jamais un statut.
 */
const LEGACY_SWITCH = [
  "Retour automatique dès que possible.", "Automatic return as soon as possible.",
  "Vuelta automática en cuanto sea posible.", "Automatische Rückkehr, sobald es geht.",
  "Ritorno automatico appena possibile.", "Volta automática assim que possível.",
  "一旦可以就会自动切回。", "できるだけ早く自動で戻ります。", "سيعود تلقائيًا في أقرب وقت.",
  "जल्द से जल्द अपने-आप वापस आएगा।",
];
const LEGACY_BACK = [
  / reprend avec /, / is back on /, / vuelve a /, / ist wieder bei /, / torna a /,
  / voltou para /, / 已切回 /, / に戻りました。?$/, /عاد .+ إلى /, /वापस .+ पर है।?$/,
];
const LEGACY_LIMIT = [
  /est à sa limite jusqu'à .+ : je passe par /, /is at its limit until .+: I am using /,
  /está en su límite hasta las .+: estoy usando /, /ist bis .+ am Limit: Ich nutze /,
  /è al limite fino alle .+: uso /, /está no limite até .+: estou usando /,
  /订阅在 .+ 前已达上限：我正在使用 /, /のサブスクリプションは .+ まで上限に達しています：.+ を使っています/,
  /اشتراكك في .+ وصل إلى حدّه حتى .+: أستخدم /, /सब्सक्रिप्शन .+ तक अपनी लिमिट पर है: मैं .+ इस्तेमाल कर रहा हूं/,
];

/** Cette ligne est-elle un statut du bot (silence, blocage, bascule) ? Sinon null. */
export function botStatusOf(body: RowBody): BotStatusInfo | null {
  if (body.kind !== "notice") return null;
  const action = body.action;
  if (action?.kind === "watch") {
    return { kind: action.watch, open: action.status === "pending" || action.status === "waiting", outcome: action.status };
  }
  if (body.botStatus) return { kind: body.botStatus, open: false, outcome: "info" };
  if (body.tone !== "info" || action) return null;
  if (LEGACY_SWITCH.some((tail) => body.text.includes(tail))) return { kind: "switch", open: false, outcome: "info" };
  if (LEGACY_LIMIT.some((re) => re.test(body.text))) return { kind: "limit", open: false, outcome: "info" };
  if (LEGACY_BACK.some((re) => re.test(body.text))) return { kind: "back", open: false, outcome: "info" };
  return null;
}

export interface BotStatusHistoryEntry { seq: number; text: string; kind: BotStatusKind }
export interface BotStatusGroup {
  /** Les bascules précédentes du segment, dans l'ordre, pour le détail dépliant. */
  history: BotStatusHistoryEntry[];
  /** Le segment attend encore un choix (la ligne visible porte les boutons). */
  live: boolean;
}
export interface BotStatusGrouping {
  /** Les seq à ne pas afficher (remplacées par la ligne unique de leur segment). */
  hidden: Set<number>;
  /** Par seq de la ligne visible : son historique dépliant. */
  groups: Map<number, BotStatusGroup>;
  /** La ligne de statut encore ouverte du dernier segment, s'il y en a une (l'indicateur d'activité ne la doublonne pas). */
  liveSeq: number | null;
}

export interface BotStatusRowLike { seq: number; body: RowBody }

/**
 * Regroupe les lignes de statut par segment de tour : une ligne visible par
 * segment (l'ouverte si elle attend un choix, sinon la dernière), les autres
 * dans son historique dépliant. Un segment de simple silence résolu, suivi de
 * la réponse du bot, ne laisse aucune ligne.
 */
export function groupBotStatus(rows: readonly BotStatusRowLike[]): BotStatusGrouping {
  const hidden = new Set<number>();
  const groups = new Map<number, BotStatusGroup>();
  let liveSeq: number | null = null;
  let segment: { row: BotStatusRowLike; info: BotStatusInfo }[] = [];

  const close = (closedByReply: boolean, atEnd = false) => {
    if (!segment.length) return;
    const open = [...segment].reverse().find((s) => s.info.open);
    const onlyResolvedSilence = segment.every(
      (s) => (s.info.kind === "silent" || s.info.kind === "stalled") && (s.info.outcome === "settled" || s.info.outcome === "over"),
    );
    if (!open && onlyResolvedSilence && closedByReply) {
      for (const s of segment) hidden.add(s.row.seq);
      segment = [];
      return;
    }
    const visible = open ?? segment[segment.length - 1];
    const history: BotStatusHistoryEntry[] = [];
    for (const s of segment) {
      if (s.row.seq === visible.row.seq) continue;
      hidden.add(s.row.seq);
      const text = s.row.body.kind === "notice" ? s.row.body.text : "";
      if (text && history[history.length - 1]?.text !== text) history.push({ seq: s.row.seq, text, kind: s.info.kind });
    }
    groups.set(visible.row.seq, { history, live: !!open });
    // Seul le segment en cours (après le dernier message/carte) peut masquer
    // l'indicateur d'activité : une ligne ouverte d'un tour ancien, close par
    // un message, ne doit pas éteindre l'indicateur du tour suivant.
    if (atEnd && open) liveSeq = visible.row.seq;
    segment = [];
  };

  for (const row of rows) {
    const info = botStatusOf(row.body);
    if (info) { segment.push({ row, info }); continue; }
    if (row.body.kind === "message") close(row.body.role === "assistant");
    else if (row.body.kind === "card") close(false);
    // Étapes, événements, autres notices (alertes…) : le segment continue,
    // la ligne unique reste à sa place et les autres lignes gardent la leur.
  }
  close(false, true);
  return { hidden, groups, liveSeq };
}
