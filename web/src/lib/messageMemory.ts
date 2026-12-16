import { useEffect } from "react";
import { create } from "zustand";
import { api, enc, errText } from "../api";
import { t } from "../i18n";
import { useStore } from "../store";

interface Marks { loaded: boolean; loading: boolean; seqs: number[]; pending: number[] }
const EMPTY: Marks = { loaded: false, loading: false, seqs: [], pending: [] };
const useMarks = create<{ entries: Record<string, Marks> }>(() => ({ entries: {} }));
const loads = new Map<string, Promise<void>>();
let session = 0;
useStore.subscribe((state, previous) => {
  if (state.user?.id === previous.user?.id) return;
  session++;
  loads.clear();
  useMarks.setState({ entries: {} });
});

/** One server read per account, bot and conversation; every rendering of a message shares the same mark. */
export function useMessageMemory(botId: string, generation: number, seq: number, enabled: boolean) {
  const account = useStore(state => state.user?.id);
  const key = JSON.stringify([account, botId, generation]);
  const marks = useMarks(state => state.entries[key]);
  const epoch = session;
  const current = () => {
    const state = useStore.getState();
    return session === epoch && !!account && state.user?.id === account &&
      state.bots[botId]?.generation === generation &&
      (!state.threads[botId] || state.threads[botId].generation === generation);
  };
  const patch = (change: (entry: Marks) => Marks) => {
    if (!current()) return;
    useMarks.setState(state => ({ entries: { ...state.entries, [key]: change(state.entries[key] ?? EMPTY) } }));
  };
  const load = (): Promise<void> => {
    if (!current() || useMarks.getState().entries[key]?.loaded) return Promise.resolve();
    const existing = loads.get(key);
    if (existing) return existing;
    patch(entry => ({ ...entry, loading: true }));
    const request = api<{ seqs: number[] }>("GET", `/bots/${enc(botId)}/no-memory`, undefined, undefined, account)
      .then(result => {
        patch(entry => ({ ...entry, seqs: result.seqs.filter(Number.isSafeInteger), loaded: true }));
      }).catch(error => { if (current()) useStore.getState().showToast(errText(error)); })
      .finally(() => {
        patch(entry => ({ ...entry, loading: false }));
        if (loads.get(key) === request) loads.delete(key);
      });
    loads.set(key, request);
    return request;
  };
  useEffect(() => { if (enabled) void load(); }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async () => {
    if (!enabled || !current()) return;
    const entry = useMarks.getState().entries[key];
    // A failed read offers a retry; an unknown state never sends a guessed toggle.
    if (!entry?.loaded) { await load(); return; }
    if (entry.pending.includes(seq)) return;
    const on = !entry.seqs.includes(seq);
    patch(value => ({ ...value, pending: [...value.pending, seq] }));
    try {
      const result = await api<{ noMemory: boolean }>("PUT", `/bots/${enc(botId)}/rows/${seq}/no-memory`, { on }, undefined, account);
      patch(value => ({ ...value, seqs: result.noMemory ? [...value.seqs.filter(item => item !== seq), seq] : value.seqs.filter(item => item !== seq) }));
      if (current() && result.noMemory) useStore.getState().showToast(t("msg.noMemoryDone"));
    } catch (error) { if (current()) useStore.getState().showToast(errText(error)); }
    finally { patch(value => ({ ...value, pending: value.pending.filter(item => item !== seq) })); }
  };
  return {
    noMemory: marks?.loaded ? marks.seqs.includes(seq) : undefined,
    loading: enabled && (!marks || marks.loading),
    busy: !!marks?.pending.includes(seq),
    toggle,
  };
}
