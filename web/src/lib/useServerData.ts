import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errText } from "../api";
import { onServerEvent } from "../events";
import { t } from "../i18n";

/**
 * Lot D — one server answer for a page (Applications, Connaissances), checked by `parse` before it is shown: a wrong
 * shape is an error (« L'état n'a pas pu être lu »), never an empty page that looks fine. Read again when one of
 * `events` arrives on the account's stream, when the connection comes back, or on `reload()`. `notFound`: a 404 (the
 * app or the source is not this account's).
 */
export function useServerData<T>(path: string | null, parse: (raw: unknown) => T | null, events: readonly string[] = []): { data: T | null; error: string | null; notFound: boolean; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null; notFound: boolean; loading: boolean }>({ data: null, error: null, notFound: false, loading: !!path });
  const seq = useRef(0);
  const parseRef = useRef(parse);
  parseRef.current = parse;
  const load = useCallback(() => {
    if (!path) return;
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    api("GET", path).then(
      (raw) => {
        if (mine !== seq.current) return;
        const data = parseRef.current(raw);
        setState(data === null ? { data: null, error: t("cap.reason.loadFailed"), notFound: false, loading: false } : { data, error: null, notFound: false, loading: false });
      },
      (e: unknown) => { if (mine === seq.current) setState({ data: null, error: errText(e), notFound: e instanceof ApiError && e.status === 404, loading: false }); },
    );
  }, [path]);
  useEffect(() => {
    load();
    const watched = new Set<string>(["hello", ...events]);
    return onServerEvent((ev) => { if (watched.has(ev.type)) load(); });
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: load };
}
