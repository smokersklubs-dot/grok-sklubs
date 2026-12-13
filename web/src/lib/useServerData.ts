import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errText } from "../api";
import { onServerEvent } from "../events";
import { t } from "../i18n";
import { useStore } from "../store";
import { readScope, emptyRead, visibleRead, type ReadSnapshot } from "./scopedRead";

/**
 * Lot D — one server answer for a page (Applications, Connaissances), checked by `parse` before it is shown: a wrong
 * shape is an error (« L'état n'a pas pu être lu »), never an empty page that looks fine. Read again when one of
 * `events` arrives on the account's stream, when the connection comes back, or on `reload()`. `notFound`: a 404 (the
 * app or the source is not this account's).
 */
export function useServerData<T>(path: string | null, parse: (raw: unknown) => T | null, events: readonly string[] = []): { data: T | null; error: string | null; notFound: boolean; loading: boolean; reload: () => void } {
  const account = useStore((s) => s.user?.id ?? null);
  const scope = readScope(account, path);
  const [state, setState] = useState<ReadSnapshot<T>>(() => emptyRead(scope));
  const pending = useRef<AbortController | null>(null);
  const parseRef = useRef(parse);
  parseRef.current = parse;
  const load = useCallback(() => {
    pending.current?.abort();
    if (!path || !account || !scope || useStore.getState().user?.id !== account) return;
    const controller = new AbortController();
    pending.current = controller;
    const current = () => pending.current === controller && !controller.signal.aborted && useStore.getState().user?.id === account;
    setState((s) => ({ ...visibleRead(s, scope), loading: true }));
    api("GET", path, undefined, controller.signal, account).then(
      (raw) => {
        if (!current()) return;
        let data: T | null = null;
        try { data = parseRef.current(raw); } catch { /* malformed response is a read error */ }
        setState(data === null ? { scope, data: null, error: t("cap.reason.loadFailed"), notFound: false, loading: false } : { scope, data, error: null, notFound: false, loading: false });
      },
      (e: unknown) => { if (current()) setState({ scope, data: null, error: errText(e), notFound: e instanceof ApiError && e.status === 404, loading: false }); },
    );
  }, [path, account, scope]);
  const eventKey = events.join("\u0000");
  useEffect(() => {
    load();
    const watched = new Set(["hello", ...eventKey.split("\u0000").filter(Boolean)]);
    const off = onServerEvent((ev) => { if (watched.has(ev.type)) load(); });
    return () => { off(); pending.current?.abort(); pending.current = null; };
  }, [load, eventKey]);
  const { scope: _scope, ...visible } = visibleRead(state, scope);
  return { ...visible, reload: load };
}
