import { q } from "./db.js";
import { classifyFailure } from "./agent/failures.js";
import { FREE_ID, isFreeId } from "./freemodels.js";
import { requireFreeService } from "./freeservice.js";
import { accessOf, hostedMode, isHostedStop } from "./hosted.js";
import { byLocale } from "./lang/index.js";
import { awaitsAgreement, modelAvailable, ProviderError, resolveModel, setGroupRoute, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/index.js";
import { MODEL_GROUP_RULES, type ModelGroupRule, type ModelGroupView, type ModelSwitchReason } from "./modelgrouptypes.js";
import { noteModelSwitch, switchReasonOf } from "./modelswitches.js";
import { priceFor } from "./usage.js";
import { audit, now, rowScope, users } from "./store.js";

/**
 * Named model groups (audit magpie, À faire n° 1; our own code, magpie's « groups » plugin read only for the idea).
 *
 * The operator (hosted.ts isOperator: the instance owner, or an account made operator) sets a group up once in
 * Settings → Models: a name, members (model references, in order) and a rule —
 *   order       the first member that works answers;
 *   rotate      the members take turns, one call each (a counter per group, kept in memory);
 *   free_first  free members first (a free OpenRouter model, or a price of 0 in usage.ts), then the others in order;
 *   cheapest    cheapest first, from the prices of usage.ts (input + output per million tokens); unknown prices last.
 * A bot (or a project, a team role…) picks it like a model: "group:<name>". Every account using it follows the operator's
 * changes at once (the group is read at each call, never copied into the bot).
 *
 * Moving on: when a member fails with a class that says "this model, not the request" — limit or quota (429, no credit,
 * the free share used up), the service down (5xx, timeout), the key refused, or the model gone (404) — the next member
 * answers within the same call, so the turn keeps going, and the chat says so (modelswitches.ts). A refusal, the
 * provider's content filter, a request too long or malformed never moves on: another model would only hide it. A member
 * that already started writing is not replaced (the turn's own retry takes over: agent/loop.ts).
 *
 * Free plan (hosted mode): an account on a free plan may only use groups marked `free`, whose members are all free
 * OpenRouter models ("orfree:openrouter/free" or "orfree:<id>:free", freemodels.ts rules); and even then a member that is
 * not free is skipped at call time — never a paid model. The group marked `freeDefault` is the free plan's default model:
 * it answers where such an account's bot would otherwise fall back to the free models.
 * Isolation: a group holds model references only, never a key; each member is resolved for the calling account
 * (resolveModel), so it can only reach what that account may use, metered as usual.
 */
q.run(`CREATE TABLE IF NOT EXISTS model_groups (
  name TEXT PRIMARY KEY, rule TEXT NOT NULL, members TEXT NOT NULL DEFAULT '[]', free INTEGER NOT NULL DEFAULT 0,
  free_default INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)`);

export const GROUP_ID = "group";
export const MAX_GROUPS = 30;
export const MAX_MEMBERS = 5;
const NAME = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const REF = /^[A-Za-z0-9._@+-]{1,60}:[A-Za-z0-9._:/@+-]{1,160}$/;

export class GroupError extends Error { constructor(public status: 400 | 404 | 409, message: string) { super(message); } }

interface Row { name: string; rule: string; members: string; free: number; free_default: number; updated_at: number }
const parse = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
const toView = (r: Row): ModelGroupView => ({ name: r.name, rule: (MODEL_GROUP_RULES as string[]).includes(r.rule) ? (r.rule as ModelGroupRule) : "order", members: parse(r.members), free: !!r.free, freeDefault: !!r.free_default, updatedAt: r.updated_at });

/** A free OpenRouter model reference, by freemodels.ts rules (openrouter/free or an id ending in ":free"). */
export const isFreeMemberRef = (ref: string) => ref.startsWith(`${FREE_ID}:`) && isFreeId(ref.slice(FREE_ID.length + 1));
/** An account on a free plan (hosted mode only; an operator never is). */
export function onFreePlan(userId: string): boolean {
  if (!hostedMode()) return false;
  const a = accessOf(userId);
  return !a.operator && a.plan?.kind === "free";
}

export const modelGroups = {
  all: (): ModelGroupView[] => q.all<Row>("SELECT * FROM model_groups ORDER BY name").map(toView),
  get: (name: string): ModelGroupView | null => { const r = q.get<Row>("SELECT * FROM model_groups WHERE name = ?", name); return r ? toView(r) : null; },
  /** Creates or replaces a group (the operator only: checked by the route). */
  save(name: string, raw: { rule?: unknown; members?: unknown; free?: unknown; freeDefault?: unknown }, by: string): ModelGroupView {
    if (!NAME.test(name)) throw new GroupError(400, "A group name is 1 to 40 lowercase letters, digits, dots, dashes or underscores (for example « gratuit-solide »).");
    const rule = String(raw.rule ?? "order");
    if (!(MODEL_GROUP_RULES as string[]).includes(rule)) throw new GroupError(400, "Choose how the group picks its model: in order, taking turns, free first or cheapest first.");
    const members = [...new Set(Array.isArray(raw.members) ? raw.members.map((m) => String(m).trim()).filter(Boolean) : [])];
    if (!members.length) throw new GroupError(400, "Add at least one model to the group.");
    if (members.length > MAX_MEMBERS) throw new GroupError(400, `A group holds at most ${MAX_MEMBERS} models.`);
    if (members.some((m) => !REF.test(m) || m.startsWith(`${GROUP_ID}:`))) throw new GroupError(400, "A group holds models only (no group inside a group).");
    const free = raw.free === true;
    if (free && members.some((m) => !isFreeMemberRef(m))) throw new GroupError(400, "A free group may only hold free models (openrouter/free or a « :free » model): never a paid one.");
    const freeDefault = raw.freeDefault === true;
    if (freeDefault && !free) throw new GroupError(400, "Only a free group can be the free plan's default.");
    if (!modelGroups.get(name) && q.get<{ n: number }>("SELECT COUNT(*) AS n FROM model_groups")!.n >= MAX_GROUPS) throw new GroupError(409, `At most ${MAX_GROUPS} groups.`);
    q.tx(() => {
      if (freeDefault) q.run("UPDATE model_groups SET free_default = 0");
      q.run(`INSERT INTO model_groups (name, rule, members, free, free_default, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET rule = excluded.rule, members = excluded.members, free = excluded.free, free_default = excluded.free_default, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        name, rule, JSON.stringify(members), free ? 1 : 0, freeDefault ? 1 : 0, by, now());
    });
    audit(by, "account", `Model group ${name} saved (${rule}: ${members.join(", ")}${free ? ", free" : ""}${freeDefault ? ", free plan's default" : ""})`);
    return modelGroups.get(name)!;
  },
  remove(name: string, by: string): boolean {
    const ok = q.run("DELETE FROM model_groups WHERE name = ?", name).changes > 0;
    if (ok) audit(by, "account", `Model group ${name} removed`);
    return ok;
  },
  /** The groups an account may choose: free ones only on a free plan; at least one member it can use. */
  offeredTo(userId: string): ModelGroupView[] {
    const free = onFreePlan(userId);
    return modelGroups.all().filter((g) => (!free || g.free) && membersFor(userId, g).length > 0);
  },
};

// ── Picking the members ──────────────────────────────────────────────────────────────────────────────────────────
const rotation = new Map<string, number>();
/** Tests: the turn counters start again. */
export const resetGroupRotation = () => rotation.clear();

const bare = (ref: string) => ref.slice(ref.indexOf(":") + 1);
/** Price per million tokens (input + output), 0 for a free model, null when unknown (usage.ts prices). */
export function memberPrice(ref: string, userId: string): number | null {
  if (isFreeMemberRef(ref)) return 0;
  const p = priceFor(ref, userId) ?? priceFor(bare(ref), userId);
  return p ? p[0] + p[1] : null;
}

/** The members this account may use, in the order the rule gives (without advancing a turn counter). */
export function membersFor(userId: string, g: ModelGroupView, rotateFrom = 0): string[] {
  const freeOnly = onFreePlan(userId);
  const usable = g.members.filter((m) => (!freeOnly || isFreeMemberRef(m)) && modelAvailable(m, userId));
  if (g.rule === "rotate" && usable.length > 1) { const i = rotateFrom % usable.length; return [...usable.slice(i), ...usable.slice(0, i)]; }
  if (g.rule === "free_first") return [...usable.filter((m) => memberPrice(m, userId) === 0), ...usable.filter((m) => memberPrice(m, userId) !== 0)];
  if (g.rule === "cheapest") {
    const key = (m: string) => memberPrice(m, userId) ?? Number.POSITIVE_INFINITY;
    return usable.map((m, i) => ({ m, i })).sort((a, b) => key(a.m) - key(b.m) || a.i - b.i).map((x) => x.m);
  }
  return usable;
}

/** The members for one call: a group that takes turns moves its counter by one. */
function orderForCall(userId: string, g: ModelGroupView): string[] {
  if (g.rule !== "rotate") return membersFor(userId, g);
  const n = rotation.get(g.name) ?? 0;
  rotation.set(g.name, n + 1);
  return membersFor(userId, g, n);
}

const MODEL_GONE = /model[^.]{0,60}(not found|does not exist|is not available|no longer available|deprecated|decommissioned)|no endpoints found|unknown model|invalid model/i;
/** Why another member may answer after this error; null when it must not (refusal, filter, bad request, the user's stop). */
export function moveOnReason(err: unknown): ModelSwitchReason | null {
  if (isHostedStop(err)) return (err as { reason?: string }).reason === "suspended" ? null : "limit";
  const c = classifyFailure({ err });
  const r = switchReasonOf(c.cls);
  if (r) return r;
  const text = String((err as Error)?.message ?? err);
  if (c.cls === "bad_input" && !(err instanceof ProviderError && err.code === "context_length") && (c.status === 404 || c.status === 410 || MODEL_GONE.test(text))) return "gone";
  return null;
}

const LABEL = { fr: "Groupe de modèles", en: "Model group", es: "Grupo de modelos", de: "Modellgruppe", it: "Gruppo di modelli", pt: "Grupo de modelos", zh: "模型组", ja: "モデルグループ", ar: "مجموعة نماذج", hi: "मॉडल ग्रुप" };

/** The groups of one account, as one provider whose "models" are the group names (pickers list them like models). */
class GroupProvider implements LlmProvider {
  readonly id = GROUP_ID;
  constructor(private userId: string) {}
  get label() { return byLocale(users.localeOf(this.userId), LABEL); }
  get models() { return modelGroups.offeredTo(this.userId).map((g) => g.name); }
  available() { return this.models.length > 0; }
  /** Each member reads pictures for itself (its own image reading, llm/imagetext.ts): the group never replaces them. */
  readsImages() { return true; }
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const g = modelGroups.offeredTo(this.userId).find((x) => x.name === req.model);
    const order = g ? orderForCall(this.userId, g) : [];
    if (g && !order.length && g.members.some((m) => awaitsAgreement(m, this.userId))) requireFreeService(this.userId);
    if (!g || !order.length) throw new ProviderError(`No model of the group "${req.model}" is available for this account.`, { transient: false, status: 404 });
    let first: { ref: string; reason: ModelSwitchReason } | null = null;
    let last: unknown = null;
    for (const ref of order) {
      const r = resolveModel(ref, this.userId);
      if (r.provider.id === GROUP_ID) continue; // never a group inside a group (nor the free plan's default group again)
      let started = false;
      try {
        const res = await r.provider.runTurn({ ...req, model: r.model, onText: (d) => { started = true; req.onText?.(d); }, onToolStart: (id, name) => { started = true; req.onToolStart?.(id, name); } });
        const botId = rowScope.getStore()?.botId;
        if (first && botId && !req.probe) noteModelSwitch(botId, first.ref, ref, first.reason, { group: g.name, chat: true });
        return res;
      } catch (err) {
        if (req.signal?.aborted || started) throw err;
        const why = moveOnReason(err);
        if (!why) throw err;
        first ??= { ref, reason: why };
        last = err;
      }
    }
    throw last ?? new ProviderError(`No model of the group "${g.name}" is available for this account.`, { transient: false, status: 404 });
  }
}

const instances = new Map<string, GroupProvider>();
const providerOf = (userId: string) => { let p = instances.get(userId); if (!p) { if (instances.size > 5000) instances.clear(); instances.set(userId, (p = new GroupProvider(userId))); } return p; };

setGroupRoute({
  id: GROUP_ID,
  provider: (userId) => (modelGroups.offeredTo(userId).length ? providerOf(userId) : null),
  has: (userId, name) => modelGroups.offeredTo(userId).some((g) => g.name === name),
  freeDefault(userId) {
    const g = q.get<Row>("SELECT * FROM model_groups WHERE free_default = 1 AND free = 1 LIMIT 1");
    return g && membersFor(userId, toView(g)).length ? g.name : null;
  },
});
