import { q } from "./db.js";
import { config } from "./config.js";
import { ConvError } from "./convs.js";
import { audit, now, randomToken, users, type BotRecord, type UserRecord } from "./store.js";
import { SHARE_DAYS } from "./convshare.js";
import { parseTeamMd, TeamMdError } from "./teammd.js";
import { commitTeamMd, exportTeamMd, previewTeamMd } from "./teammdimport.js";
import { tr } from "./i18n.js";
import { textDir } from "./clientshared/locales.js"; import { operatorHeld } from "./hosted.js";

/**
 * Partager un bot par lien (« Share a bot or a department », OpenMausBot/Rakazo — idées seulement, notre code) :
 * un lien public (/api/bot-share/<token>, sans connexion) montre la fiche du bot (nom, aperçu de ses consignes —
 * déjà masquées à l'export) et permet à un visiteur connecté de l'ajouter à son compte, comme une copie.
 *
 * Le lien fige un instantané du fichier d'équipe existant (teammdimport.ts, exportTeamMd d'UN bot : ni clés, ni
 * vault, ni conversations, ni mémoire — les textes passent le masque de secrets de l'export) ; l'import rejoue le
 * chemin natif preview → commit (« create », ou « copy » si ce compte avait déjà importé ce fichier), avec les
 * limites du compte importateur. Le lien expire (1, 7 ou 30 jours, comme convshare.ts) et l'owner peut l'arrêter ;
 * 20 liens vivants par compte. Le token (32 octets aléatoires) est le secret : jamais dans le journal d'audit.
 */
q.run(`CREATE TABLE IF NOT EXISTS bot_link_shares (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, source_bot_id TEXT NOT NULL,
  bot_name TEXT NOT NULL, snapshot TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
)`);

export const MAX_BOT_SHARES_PER_USER = 20;
export interface BotShare { id: string; url: string; botName: string; createdAt: number; expiresAt: number }

interface ShareRow { id: string; token: string; user_id: string; source_bot_id: string; bot_name: string; snapshot: string; created_at: number; expires_at: number; revoked_at: number | null }
const view = (r: ShareRow): BotShare => ({ id: r.id, url: `${config.publicUrl}/api/bot-share/${r.token}`, botName: r.bot_name, createdAt: r.created_at, expiresAt: r.expires_at });

const asConv = (err: unknown): never => {
  if (err instanceof TeamMdError) throw new ConvError(err.status === 413 ? 400 : err.status, err.english);
  throw err;
};

export function createBotShare(user: UserRecord, bot: BotRecord, days: unknown, at = now()): BotShare {
  if (bot.userId !== user.id) throw new ConvError(404, "That bot does not exist.");
  const d = Number(days);
  if (!(SHARE_DAYS as readonly number[]).includes(d)) throw new ConvError(400, "Choose how long the link works: 1, 7 or 30 days.");
  const alive = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_link_shares WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?", user.id, at)?.n ?? 0;
  if (alive >= MAX_BOT_SHARES_PER_USER) throw new ConvError(409, "You already have 20 share links that work: stop some first.");
  let snapshot: string;
  try { snapshot = exportTeamMd(user, { botIds: [bot.id], includeApps: false }).text; } catch (err) { asConv(err); }
  const row: ShareRow = { id: `bs_${randomToken(9)}`, token: randomToken(32), user_id: user.id, source_bot_id: bot.id, bot_name: bot.name, snapshot: snapshot!, created_at: at, expires_at: at + d * 86_400_000, revoked_at: null };
  q.run("INSERT INTO bot_link_shares (id, token, user_id, source_bot_id, bot_name, snapshot, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    row.id, row.token, row.user_id, row.source_bot_id, row.bot_name, row.snapshot, row.created_at, row.expires_at);
  audit(user.id, "system", `${bot.name}: a share link to this bot, for ${d} day${d > 1 ? "s" : ""}`, bot.id);
  return view(row);
}

export const listBotShares = (user: UserRecord, bot: BotRecord, at = now()): BotShare[] =>
  q.all<ShareRow>("SELECT * FROM bot_link_shares WHERE user_id = ? AND source_bot_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC", user.id, bot.id, at).map(view);

/** « Arrêter le partage »: true when a link of this bot was stopped. */
export function revokeBotShare(user: UserRecord, bot: BotRecord, id: string): boolean {
  const r = q.run("UPDATE bot_link_shares SET revoked_at = ? WHERE id = ? AND user_id = ? AND source_bot_id = ? AND revoked_at IS NULL", now(), id, user.id, bot.id);
  if (r.changes) audit(user.id, "system", `${bot.name}: a bot share link stopped`, bot.id);
  return r.changes > 0;
}

const aliveRow = (token: string, at = now()): ShareRow | null => {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const s = q.get<ShareRow>("SELECT * FROM bot_link_shares WHERE token = ?", token);
  return s && !s.revoked_at && s.expires_at > at && !operatorHeld(s.user_id) ? s : null;
};
/** The link exists, but the operator suspended its owner's account: 410 rather than 404. */
export const botShareHeld = (token: string) => { const s = q.get<{ user_id: string }>("SELECT user_id FROM bot_link_shares WHERE token = ?", token); return !!s && operatorHeld(s.user_id); };

export interface SharedBot { botName: string; preview: string; locale: string }

/** What a link shows, or null when it does not exist, has ended or was stopped (all the same to the visitor). */
export function sharedBot(token: string, at = now()): SharedBot | null {
  const s = aliveRow(token, at);
  if (!s) return null;
  let preview = "";
  try {
    const parsed = parseTeamMd(s.snapshot, {});
    const first = parsed.bots[0];
    const text = `${first?.role ? `${first.role}\n\n` : ""}${first?.instructions ?? ""}`.trim();
    preview = text.length > 1200 ? `${text.slice(0, 1199)}…` : text;
  } catch { preview = ""; }
  return { botName: s.bot_name, preview, locale: users.localeOf(s.user_id) };
}

/** « Ajouter à mon compte »: rejoue l'import natif (preview → commit) depuis l'instantané du lien. */
export async function importSharedBot(user: UserRecord, token: string): Promise<{ id: string; name: string }> {
  const s = aliveRow(token);
  if (!s) throw new ConvError(404, "This share link does not exist or has ended.");
  const preview = await previewTeamMd(user, { text: s.snapshot }).catch((err) => asConv(err));
  const mode = preview.existing ? "copy" as const : "create" as const;
  const choices = preview.bots.map((_, i) => ({ index: i, include: true }));
  let report;
  try { report = commitTeamMd(user, { previewId: preview.previewId, mode, bots: choices }); } catch (err) { asConv(err); }
  const created = report!.created[0];
  if (!created) throw new ConvError(409, "Nothing could be created from this link.");
  audit(user.id, "system", `Bot added from a share link: ${created.name}`, created.id);
  return created;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The public page: the bot's card and, for a signed-in visitor, the import button (a plain form, no script). */
export function sharedBotPage(b: SharedBot | null, token: string, signedIn: boolean, fallbackLocale = "en"): string {
  const loc = b?.locale ?? fallbackLocale;
  const head = (title: string) => `<!doctype html><html lang="${esc(loc)}" dir="${textDir(loc)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:#f5f6f7;--card:#fff;--text:#1e2024;--muted:#5a5f67;--border:#e0e3e7;--accent:#6d28d9}
@media (prefers-color-scheme:dark){:root{--bg:#131416;--card:#1a1c1f;--text:#eceef1;--muted:#a7adb5;--border:#2c2f33;--accent:#a78bfa}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 16px 40px}h1{font-size:21px;margin:0 0 4px}.sub{color:var(--muted);font-size:13px;margin:0 0 18px}
.card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px;margin:0 0 16px;white-space:pre-wrap;overflow-wrap:anywhere}
button,.go{display:inline-block;background:var(--accent);color:#fff;border:0;border-radius:10px;padding:10px 16px;font-size:15px;text-decoration:none;cursor:pointer}
</style></head><body><main>`;
  if (!b) return `${head(tr(loc, "Link no longer valid"))}<h1>${esc(tr(loc, "Link no longer valid"))}</h1><p class="sub">${esc(tr(loc, "This shared bot has ended or was stopped by its owner."))}</p></main></body></html>`;
  const action = signedIn
    ? `<form method="post" action="/api/bot-share/${esc(token)}/import"><button type="submit">${esc(tr(loc, "Add this bot to my account"))}</button></form>`
    : `<a class="go" href="${esc(config.publicUrl)}/">${esc(tr(loc, "Sign in to Sklubot, then open this link again to add the bot"))}</a>`;
  return `${head(b.botName)}<h1>${esc(b.botName)}</h1><p class="sub">${esc(tr(loc, "A Sklubot bot, shared by its owner. Adding it creates your own copy: its instructions and skills, on your account's default model. No conversation, memory or key travels with it."))}</p>`
    + (b.preview ? `<div class="card">${esc(b.preview)}</div>` : "")
    + `${action}</main></body></html>`;
}
