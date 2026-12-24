import { brandSection, requestedSection } from "./brand-scope.js";
import type { Context, Hono } from "hono";
import { emit } from "./bus.js";
import { brandName, checkForUser, FactError, facts, factSettings } from "./facts.js";
import { looksMarketing } from "./claimcheck.js";
import type { ClaimsCard } from "./facttypes.js";
import { tr } from "./i18n.js";
import { body, fail } from "./routeinput.js";
import { audit, clip, rows, type BotRecord, type UserRecord } from "./store.js";
import { applyTheme, removeTheme, ThemeError } from "./botthemes.js";
import type { RowBody } from "./shared.js";

/**
 * « Faits validés » (facts.ts), owner side. Behind the session like every /api route: only the signed-in owner of the
 * account reaches its facts (a bot never calls these: it can only propose, agent/facttools.ts).
 *   GET    /facts                          the facts, and whether the claims check is on
 *   POST   /facts                          { text, category?, source? }  a fact written by the owner (validated at once)
 *   PUT    /facts/:id                      { text?, category?, source? } corrects one (a validated one stays validated)
 *   POST   /facts/:id/validate             { text?, category?, source? } validates a proposal (or puts back a retracted one)
 *   POST   /facts/:id/retract              no longer true: it backs nothing any more
 *   DELETE /facts/:id
 *   PUT    /facts-settings                 { checkClaims: boolean }
 *   POST   /bots/:id/rows/:seq/proposal    { choice: "accept" | "decline" }  a bot's proposal answered in the conversation:
 *                                           a fact validated or deleted, a colour theme applied or deleted
 *   POST   /facts/check                    { text }  the claims of a pasted text, backed or not
 *   POST   /bots/:id/rows/:seq/claims      { action: "validate", index, text?, category?, source? } | { action: "dismiss" }
 */
type E = { Variables: { user: UserRecord } };
const no = (c: Context<E>, status: 400 | 404 | 409, text: string): never => fail(status, tr(c.get("user").locale, text));
const changed = (userId: string) => emit(userId, { type: "pages" }); // the list lives in Réglages → Pages

export function registerFactsRoutes(api: Hono<E>, ownAgent: (c: Context<E>) => BotRecord) {
  const user = (c: Context<E>) => c.get("user");
  const guard = async <T>(c: Context<E>, f: () => T | Promise<T>) => {
    try { return await f(); } catch (e) { if (e instanceof FactError) return no(c, e.status, e.message); throw e; }
  };
  api.get("/facts", (c) => { c.header("Cache-Control", "private, no-store"); return c.json({ facts: facts.list(user(c).id, requestedSection(c)), checkClaims: factSettings.checkClaims(user(c).id) }); });
  api.post("/facts", async (c) => {
    const b = await body(c);
    return guard(c, () => {
      const fact = facts.addByOwner(user(c).id, b, requestedSection(c, b));
      audit(user(c).id, "account", tr(user(c).locale, "Validated fact added: “{text}”", { text: clip(fact.text, 200) }));
      changed(user(c).id);
      return c.json({ fact });
    });
  });
  api.put("/facts/:id", async (c) => {
    const b = await body(c);
    return guard(c, () => { const fact = facts.update(user(c).id, c.req.param("id"), b, requestedSection(c, b)); changed(user(c).id); return c.json({ fact }); });
  });
  api.post("/facts/:id/validate", async (c) => {
    const b = await body(c);
    return guard(c, () => {
      const fact = facts.validate(user(c).id, c.req.param("id"), b, requestedSection(c, b));
      audit(user(c).id, "account", tr(user(c).locale, "Fact validated: “{text}”", { text: clip(fact.text, 200) }));
      changed(user(c).id);
      return c.json({ fact });
    });
  });
  api.post("/facts/:id/retract", (c) => guard(c, () => {
    const fact = facts.retract(user(c).id, c.req.param("id"), requestedSection(c));
    audit(user(c).id, "account", tr(user(c).locale, "Fact retracted: “{text}”", { text: clip(fact.text, 200) }));
    changed(user(c).id);
    return c.json({ fact });
  }));
  api.delete("/facts/:id", (c) => {
    if (!facts.remove(user(c).id, c.req.param("id"), requestedSection(c))) return no(c, 404, "That fact does not exist.");
    changed(user(c).id);
    return c.json({ ok: true });
  });
  api.put("/facts-settings", async (c) => {
    const b = await body(c);
    if (typeof b.checkClaims !== "boolean") return no(c, 400, "checkClaims must be true or false.");
    factSettings.setCheckClaims(user(c).id, b.checkClaims);
    return c.json({ checkClaims: factSettings.checkClaims(user(c).id) });
  });
  api.post("/facts/check", async (c) => {
    const b = await body(c);
    const sectionId = requestedSection(c, b);
    const text = String(b.text ?? "").slice(0, 60_000);
    return c.json({ claims: checkForUser(user(c).id, text, sectionId), marketing: looksMarketing(text, brandName(user(c).id, sectionId)) });
  });
  api.post("/bots/:id/rows/:seq/proposal", async (c) => {
    const bot = ownAgent(c);
    const b = await body(c);
    if (b.choice !== "accept" && b.choice !== "decline") return no(c, 400, "Choose accept or decline.");
    const seq = Number(c.req.param("seq"));
    const row = rows.get(bot.id, bot.generation, seq);
    const notice = row?.body.kind === "notice" ? row.body : null;
    const action = notice?.action?.kind === "proposal" ? notice.action : null;
    if (!row || !notice || !action) return no(c, 404, "There is no such card here.");
    if (action.status !== "pending") return no(c, 409, "This card was already answered.");
    const u = user(c);
    let themes: unknown;
    try {
      if (action.target === "fact") {
        const section = action.sectionId ?? null;
        const cur = facts.byId(u.id, action.id, section);
        if (!cur) return no(c, 404, "That fact does not exist.");
        // Ignoring deletes the proposal only: a fact the owner validated meanwhile (in Réglages) is never deleted from here.
        if (b.choice === "decline" && cur.status !== "proposed") return no(c, 409, "This card was already answered.");
        if (b.choice === "accept") {
          const fact = facts.validate(u.id, action.id, {}, section);
          audit(u.id, "account", tr(u.locale, "Fact validated: “{text}”", { text: clip(fact.text, 200) }));
        } else facts.remove(u.id, action.id, section);
        changed(u.id);
      } else themes = b.choice === "accept" ? applyTheme(u.id, action.id) : removeTheme(u.id, action.id);
    } catch (e) {
      if (e instanceof FactError || e instanceof ThemeError) return no(c, e.status, e.message);
      throw e;
    }
    const next: RowBody = { ...notice, action: { ...action, status: b.choice === "accept" ? "accepted" : "declined" } };
    rows.rewrite(bot, row.generation, seq, next);
    return c.json({ row: next, ...(themes ? { themes } : {}) });
  });
  api.post("/bots/:id/rows/:seq/claims", async (c) => {
    const bot = ownAgent(c);
    const b = await body(c);
    const seq = Number(c.req.param("seq"));
    const row = rows.get(bot.id, bot.generation, seq);
    if (row?.body.kind !== "card" || row.body.card.type !== "claims") return no(c, 404, "There is no such card here.");
    const card = row.body.card;
    if (card.status !== "pending") return no(c, 409, "This card was already answered.");
    if (b.action === "dismiss") {
      const next: ClaimsCard = { ...card, status: "dismissed" };
      rows.updateCard(bot, row.generation, seq, () => next);
      return c.json({ card: next });
    }
    if (b.action !== "validate") return no(c, 400, "action must be validate or dismiss.");
    const sectionId = brandSection(bot);
    // A card asked before projects had their own facts names none: it is still the owner's to answer.
    if (card.sectionId !== undefined && card.sectionId !== sectionId) return no(c, 409, "This bot changed project. Check the claim again.");
    const i = Number(b.index);
    const claim = Number.isInteger(i) ? card.claims[i] : undefined;
    if (!claim) return no(c, 400, "That claim is not on the card.");
    return guard(c, () => {
      // The owner's own words: the claim as written, or their correction of it.
      const fact = facts.addByOwner(user(c).id, { text: typeof b.text === "string" && b.text.trim() ? b.text : claim.text, category: b.category ?? claim.kinds[0] ?? "other", source: b.source ?? "" }, sectionId);
      audit(user(c).id, "account", tr(user(c).locale, "Fact validated: “{text}”", { text: clip(fact.text, 200) }), bot.id);
      const claims = card.claims.map((x, k) => (k === i ? { ...x, validated: true } : x));
      const next: ClaimsCard = { ...card, claims, status: claims.every((x) => x.validated) && card.total <= claims.length ? "done" : "pending" };
      rows.updateCard(bot, row.generation, seq, () => next);
      changed(user(c).id);
      return c.json({ card: next, fact });
    });
  });
}
