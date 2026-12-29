/**
 * Social Studio — the publisher: sends approved deliveries at their time, exactly once.
 *
 * For each due delivery (social-store.ts `pub.due`):
 *  1. it is CLAIMED with a lease (one worker, one try; a server that stops mid-way leaves the lease to expire);
 *  2. the owner's APPROVAL must exist for this exact content hash, account and time — otherwise back to draft;
 *  3. the payload is VALIDATED again against the network's limits;
 *  4. if the previous try was AMBIGUOUS (timeout, connection cut, server stopped while « publishing »), the network is
 *     ASKED first (module.find): found → recorded as published, never sent again; surely absent → sent again; cannot tell
 *     → « à vérifier » for the owner. A network that deduplicates by itself (Mastodon's Idempotency-Key, Nostr's event id)
 *     is simply sent again with the same key;
 *  5. RATE LIMITS per account (social-registry.ts RATE) defer instead of hammering the network;
 *  6. tokens about to expire are REFRESHED; a refused token marks the account « à reconnecter »;
 *  7. every try is an ATTEMPT row, every outcome an AUDIT line.
 * Retryable refusals (429, 5xx before sending) back off 1, 5, 15, 60 minutes; five tries at most.
 */
import { config } from "./config.js";
import { suspended } from "./hosted.js";
import { socialHttp } from "./social-http.js";
import { socialRemoteNetworkAllowed } from "./social-local-policy.js";
import { NETWORKS, rateOf } from "./social-registry.js";
import { blocking } from "./social-text.js";
import type { SocialStore } from "./social-store.js";
import { AmbiguousError, ProviderError, type Http, type NetworkId } from "./social-types.js";

export const LEASE_MS = 10 * 60_000;
export const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
export const MAX_TRIES = 5;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400);

export function createPublisher(store: SocialStore, http: Http = socialHttp, clock: () => number = Date.now) {
  const { pub } = store;
  type D = NonNullable<ReturnType<typeof pub.delivery>>;
  const later = (tries: number) => clock() + BACKOFF_MS[Math.max(0, Math.min(tries, BACKOFF_MS.length) - 1)];

  async function processOne(d0: D): Promise<string> {
    if (!pub.claim(d0, LEASE_MS)) return "busy";
    const d = pub.delivery(d0.post_id, d0.account_id)!;
    const p = pub.post(d.owner_id, d.post_id);
    if (!p) { pub.set(d, { status: "cancelled", lease_until: null }); return "gone"; }
    const owner = d.owner_id, target = `${d.post_id}/${d.account_id}`;
    const fail = (error: string, status: "failed" | "needs_check" | "draft" = "failed") => { pub.set(d, { status, lease_until: null, next_try_at: null, last_error: error }); pub.audit(owner, "publisher", `publish.${status}`, target, error); return status; };

    // Read policy and permission immediately before each provider effect, including after an asynchronous lookup/refresh.
    const unavailable = () => {
      const row = store.accounts.row(owner, d.account_id);
      if (!row || row.status !== "connected") return "The social account is disconnected or needs reauthorization.";
      if (!socialRemoteNetworkAllowed(row.network)) return "This social network is not enabled. Approve it again after enabling it.";
      if (suspended(owner)) return "Not sent: the account was suspended. Approve it again.";
      const current = pub.delivery(d.post_id, d.account_id);
      const project = pub.post(owner, d.post_id);
      if (!current || current.status !== "publishing" || current.lease_until !== d.lease_until ||
          !project || !pub.approval(project, current) || pub.hash(project, current) !== d.content_hash)
        return "No owner approval for this exact content, account and time: approve it again.";
      return null;
    };
    const stop = (reason: string) => pub.block(d, reason, !!d.reconcile);
    const before = unavailable();
    if (before) return stop(before);
    // Modules can make multiple requests (upload, publish, first comment). Revalidate before each one.
    // Revocation after any prior request is ambiguous, not permission to retry the partial operation.
    const checkedHttp: Http = async request => {
      const blocked = unavailable();
      if (blocked) throw new AmbiguousError(blocked);
      return http(request);
    };
    let acct;
    try { acct = store.accounts.ctx(owner, d.account_id); } catch (e) { return fail(msg(e)); }
    const mod = NETWORKS[acct.network as NetworkId];
    const issues = pub.issues(p, d);
    if (blocking(issues)) return fail(`Refused before sending: ${issues.filter((i) => i.blocking).map((i) => i.code).join(", ")}`);
    // Sent at its time by this scheduler: the network is not asked to schedule it again (YouTube, WordPress, Mastodon).
    const payload = { ...pub.payload(p, d), scheduledAt: null, stableTime: p.scheduled_at ?? undefined };
    const since = pub.firstTry(d) ?? clock();

    // 4. After an ambiguous outcome: ask the network before anything is sent again.
    if (d.reconcile && !mod.idempotentRetry) {
      if (!mod.find) return fail("The network may have this post but cannot be asked: check on the network, then mark it published or send it again.", "needs_check");
      const a = pub.attemptStart(d, clock());
      try {
        const found = await mod.find(checkedHttp, acct, payload, since);
        if (found) {
          pub.attemptEnd(a, "reconciled", { externalId: found.externalId });
          pub.set(d, { status: "published", external_id: found.externalId, external_url: found.url ?? null, remote_status: found.status, published_at: clock(), lease_until: null, reconcile: 0, last_error: null });
          pub.audit(owner, "publisher", "publish.reconciled", target, found.externalId);
          return "reconciled";
        }
        pub.attemptEnd(a, "deferred", { error: "not found on the network" });
        const blocked = unavailable();
        if (blocked) return stop(blocked);
      } catch (e) {
        pub.attemptEnd(a, "error", { error: `reconcile: ${msg(e)}` });
        const blocked = unavailable(); if (blocked) return stop(blocked);
        const tries = d.attempts + 1;
        if (tries >= MAX_TRIES) return fail(`Could not ask the network whether the post exists (${msg(e)}).`, "needs_check");
        pub.set(d, { status: "scheduled", attempts: tries, next_try_at: later(tries), lease_until: null, last_error: `reconcile: ${msg(e)}` });
        return "retry";
      }
    }

    // 5. Rate limits.
    const rate = rateOf(mod.id), sent = pub.sentRecently(acct.id, clock() - 86_400_000);
    const gapLeft = sent.last ? rate.minGapMs - (clock() - sent.last) : 0;
    if (sent.n >= rate.perDay || gapLeft > 0) {
      pub.set(d, { status: "scheduled", next_try_at: clock() + (sent.n >= rate.perDay ? 3_600_000 : gapLeft + 1000), lease_until: null, last_error: "rate limit: waiting" });
      return "deferred";
    }

    // 6. Token refresh.
    const row = store.accounts.row(owner, acct.id)!;
    if (mod.refresh && row.expires_at && row.expires_at < clock() + 5 * 60_000) {
      try {
        const r = await mod.refresh(checkedHttp, acct);
        const blocked = unavailable(); if (blocked) return stop(blocked);
        store.accounts.setCreds(owner, acct.id, { ...acct.creds, ...r.creds }, r.expiresAt);
        acct = store.accounts.ctx(owner, acct.id);
      } catch (e) {
        const blocked = unavailable(); if (blocked) return stop(blocked);
        store.accounts.mark(owner, acct.id, "needs_reauth", msg(e));
        return fail(`The account must be connected again (${msg(e)}).`);
      }
    }

    // 7. Send.
    const blocked = unavailable(); if (blocked) return stop(blocked);
    const a = pub.attemptStart(d, clock());
    const tries = d.attempts + 1;
    try {
      const res = await mod.publish(checkedHttp, acct, payload, d.idem_key);
      pub.attemptEnd(a, "ok", { externalId: res.externalId });
      pub.set(d, { status: "published", attempts: tries, external_id: res.externalId, external_url: res.url ?? null, remote_status: res.status, published_at: clock(), verified_at: res.status === "published" ? clock() : null, lease_until: null, reconcile: 0, last_error: null });
      pub.audit(owner, "publisher", "publish.ok", target, `${mod.id} ${res.externalId}`);
      return "published";
    } catch (e) {
      if (e instanceof ProviderError) {
        pub.attemptEnd(a, "error", { http: e.status, error: msg(e) });
        const blocked = unavailable(); if (blocked) return stop(blocked);
        if (e.code === "auth") store.accounts.mark(owner, acct.id, "needs_reauth", msg(e));
        if (e.retryable && tries < MAX_TRIES) {
          pub.set(d, { status: "scheduled", attempts: tries, next_try_at: later(tries), lease_until: null, last_error: msg(e) });
          pub.audit(owner, "publisher", "publish.retry", target, msg(e));
          return "retry";
        }
        pub.set(d, { attempts: tries });
        return fail(msg(e));
      }
      // Ambiguous (or an unexpected error after the request may have left): never resent blindly.
      pub.attemptEnd(a, "ambiguous", { error: msg(e) });
      const blocked = unavailable(); if (blocked) { pub.set(d, { attempts: tries, reconcile: 1 }); return pub.block(d, blocked, true); }
      if (tries >= MAX_TRIES) { pub.set(d, { attempts: tries, reconcile: 1 }); return fail(`No clear answer from the network after ${tries} tries (${msg(e)}).`, "needs_check"); }
      pub.set(d, { status: "scheduled", attempts: tries, reconcile: 1, next_try_at: clock() + 60_000, lease_until: null, last_error: `${e instanceof AmbiguousError ? "ambiguous" : "error"}: ${msg(e)}` });
      pub.audit(owner, "publisher", "publish.ambiguous", target, msg(e));
      return "ambiguous";
    }
  }

  let running = false;
  /** One pass: every due delivery, one after the other (a network call at a time keeps rate limits honest). */
  async function tick(): Promise<string[]> {
    if (running) return [];
    running = true;
    try {
      const out: string[] = [];
      for (const d of pub.due(clock())) out.push(await processOne(d).catch((e) => { console.error("[social] publish", e); return "crash"; }));
      return out;
    } finally { running = false; }
  }

  /** Reads back what the networks say of posts still processing (videos, scheduled posts). */
  async function verify(): Promise<void> {
    for (const d of pub.toVerify(clock())) {
      try {
        const row = store.accounts.row(d.owner_id, d.account_id);
        if (!row || row.status !== "connected" || !socialRemoteNetworkAllowed(row.network) || suspended(d.owner_id)) continue;
        const acct = store.accounts.ctx(d.owner_id, d.account_id);
        const mod = NETWORKS[acct.network];
        if (!mod?.status || !d.external_id) { pub.set(d, { remote_status: "unknown", verified_at: clock() }); continue; }
        const s = await mod.status(http, acct, d.external_id);
        pub.set(d, { remote_status: s.status, verified_at: clock(), ...(s.url ? { external_url: s.url } : {}), ...(s.status === "failed" ? { status: "failed", last_error: s.detail ?? "the network rejected it after accepting it" } : {}) });
      } catch (e) { pub.set(d, { verified_at: clock(), last_error: `check: ${msg(e)}` }); }
    }
  }

  /** The metrics each network grants for a post's published deliveries (none invented: « indisponible » otherwise). */
  async function refreshMetrics(ownerId: string, postId: string): Promise<Record<string, Record<string, number> | "unavailable" | { error: string }>> {
    const view = store.posts.view(ownerId, postId);
    const out: Record<string, Record<string, number> | "unavailable" | { error: string }> = {};
    for (const d of view?.deliveries ?? []) {
      if (d.status !== "published" || !d.externalId) continue;
      const row = store.accounts.row(ownerId, d.accountId);
      if (!row || row.status !== "connected" || !socialRemoteNetworkAllowed(row.network) || suspended(ownerId)) { out[d.accountId] = "unavailable"; continue; }
      const acct = store.accounts.ctx(ownerId, d.accountId);
      const mod = NETWORKS[acct.network];
      if (!mod?.metrics || !mod.caps.metrics) { out[d.accountId] = "unavailable"; continue; }
      if (clock() - store.metrics.fetchedAt(ownerId, postId, d.accountId) < 10 * 60_000 && d.metrics) { out[d.accountId] = d.metrics; continue; }
      try { const m = await mod.metrics(http, acct, d.externalId); store.metrics.save(ownerId, postId, d.accountId, m); out[d.accountId] = m; }
      catch (e) { out[d.accountId] = { error: msg(e) }; }
    }
    return out;
  }

  /** Deletes a published post on the network (where the API allows it). */
  async function removeRemote(ownerId: string, postId: string, accountId: string) {
    const view = store.posts.view(ownerId, postId);
    const d = view?.deliveries.find((x) => x.accountId === accountId);
    if (!d?.externalId || d.status !== "published") throw new ProviderError("Nothing published to delete.", 409, false);
    const account = store.accounts.row(ownerId, accountId);
    if (!account || account.status !== "connected" || !socialRemoteNetworkAllowed(account.network) || suspended(ownerId))
      throw new ProviderError("This social network is not enabled or connected.", 403, false, "config");
    const acct = store.accounts.ctx(ownerId, accountId);
    const mod = NETWORKS[acct.network];
    if (!mod?.remove || !mod.caps.delete) throw new ProviderError("This network's API does not allow deleting a post.", 400, false, "unsupported");
    await mod.remove(http, acct, d.externalId);
    const row = pub.delivery(postId, accountId)!;
    pub.set(row, { remote_status: "deleted", last_error: null });
    pub.audit(ownerId, "user", "publish.deleted", `${postId}/${accountId}`, d.externalId);
  }

  return { processOne, tick, verify, refreshMetrics, removeRemote };
}
export type Publisher = ReturnType<typeof createPublisher>;

let timer: NodeJS.Timeout | null = null;
export function startSocialPublisher(p: Publisher) {
  if (config.schedulerOff || timer) return;
  const run = () => { void p.tick().then(() => p.verify()).catch((e) => console.error("[social]", e)); };
  timer = setInterval(run, 20_000);
  timer.unref();
  run();
}
