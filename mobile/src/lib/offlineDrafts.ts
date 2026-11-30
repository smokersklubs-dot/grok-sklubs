/**
 * Platform item 10 (CLI05) — writing without network on the phone. Same idea as the web app's kept drafts
 * (web/src/lib/draftkeep.ts), adapted to the app:
 *  - Drafts: what is typed in a bot's box is kept on the device (one per bot, 30 days, at most 30), so it survives a lost
 *    network, a closed app or a restart. Cleared when sent or emptied.
 *  - Outbox: a message sent while the phone has no network (or the server cannot be reached / answers 5xx or 429) is
 *    kept WITH its send key (mobile/shared/sendKey.ts) and sent again, in order, when the network is back. The server
 *    makes a message only once per key (server/src/sendkeys.ts, 24-hour window), so a send that did reach it before the
 *    reply was lost is never doubled. A refusal from the server (4xx) stops: the text is given back to the owner. A
 *    message older than OUTBOX_MAX_AGE (under the server's 24 h) is not sent on its own any more: it becomes the draft.
 * Only text: files need the network to be uploaded first. Nothing here calls a model: it waits for the server.
 * Storage is injected (expo-file-system in the app, memory in tests).
 */
export const DRAFT_MAX_AGE = 30 * 86_400_000;
export const DRAFT_MAX_COUNT = 30;
export const OUTBOX_MAX_AGE = 20 * 3_600_000;
const MAX_TEXT = 100_000;

export interface Storage { read(): Promise<string | null>; write(s: string): Promise<void> }
export interface Outgoing { botId: string; text: string; key: string; at: number }
interface State { drafts: Record<string, { text: string; at: number }>; outbox: Outgoing[] }

/** No network at all (the client's ApiError status 0, or fetch's own TypeError). */
export const isOfflineError = (e: unknown) => (e as { status?: unknown })?.status === 0 || (e instanceof TypeError && /network|fetch/i.test(e.message));
const retryable = (e: unknown) => { const s = (e as { status?: unknown })?.status; return isOfflineError(e) || (typeof s === "number" && (s >= 500 || s === 429)); };

export function createOfflineStore(storage: Storage, now: () => number = Date.now) {
  let state: State | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const load = async (): Promise<State> => {
    if (state) return state;
    try {
      const v = JSON.parse((await storage.read()) ?? "{}");
      state = { drafts: v && typeof v.drafts === "object" && v.drafts ? v.drafts : {}, outbox: Array.isArray(v?.outbox) ? v.outbox.filter((m: Outgoing) => m && typeof m.text === "string" && typeof m.key === "string" && typeof m.botId === "string") : [] };
    } catch { state = { drafts: {}, outbox: [] }; }
    return state;
  };
  const save = () => storage.write(JSON.stringify(state)).catch(() => undefined);
  /** One change at a time, in order (two quick edits never write over each other). */
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn, fn); chain = p.catch(() => undefined); return p; };
  const prune = (s: State) => {
    const t = now();
    for (const [k, d] of Object.entries(s.drafts)) if (!d || typeof d.text !== "string" || t - d.at > DRAFT_MAX_AGE) delete s.drafts[k];
    const keys = Object.keys(s.drafts).sort((a, b) => s.drafts[b].at - s.drafts[a].at);
    for (const k of keys.slice(DRAFT_MAX_COUNT)) delete s.drafts[k];
  };
  return {
    async draft(botId: string): Promise<string> {
      const s = await load();
      const d = s.drafts[botId];
      return d && now() - d.at <= DRAFT_MAX_AGE ? d.text : "";
    },
    setDraft: (botId: string, text: string) => serial(async () => {
      const s = await load();
      if (text.trim()) s.drafts[botId] = { text: text.slice(0, MAX_TEXT), at: now() }; else delete s.drafts[botId];
      prune(s); await save();
    }),
    queue: (m: Omit<Outgoing, "at">) => serial(async () => {
      const s = await load();
      if (!s.outbox.some((x) => x.key === m.key && x.botId === m.botId)) s.outbox.push({ ...m, text: m.text.slice(0, MAX_TEXT), at: now() });
      await save();
    }),
    async pending(botId: string): Promise<Outgoing[]> { return (await load()).outbox.filter((m) => m.botId === botId); },
    /** Sends this bot's waiting messages in order; stops at the first one the network still refuses. */
    flush: (botId: string, send: (m: Outgoing) => Promise<void>) => serial(async () => {
      const s = await load();
      let sent = 0;
      const failed: { text: string; error: string }[] = [];
      for (const m of s.outbox.filter((x) => x.botId === botId)) {
        if (now() - m.at > OUTBOX_MAX_AGE) {
          const cur = s.drafts[botId]?.text ?? "";
          s.drafts[botId] = { text: cur ? `${m.text}\n\n${cur}` : m.text, at: now() };
          s.outbox = s.outbox.filter((x) => x !== m); continue;
        }
        try { await send(m); sent++; s.outbox = s.outbox.filter((x) => x !== m); }
        catch (e) {
          if (retryable(e)) break;
          failed.push({ text: m.text, error: e instanceof Error ? e.message : String(e) });
          s.outbox = s.outbox.filter((x) => x !== m);
        }
      }
      await save();
      return { sent, left: s.outbox.filter((x) => x.botId === botId).length, failed };
    }),
  };
}
export type OfflineStore = ReturnType<typeof createOfflineStore>;
