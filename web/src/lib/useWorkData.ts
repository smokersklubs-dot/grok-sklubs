import { useCallback, useEffect, useRef, useState } from "react";
import { errText } from "../api";
import { useStore } from "../store";
import type { CreationCatalogue, CreationDetail, CreationSummary, MissionDetail, MissionSummary } from "../types";
import { getCreation, getMission, listCreationCatalogue, listCreations, listMissions, type CreationListFilter, type MissionListFilter } from "./workApi";
import { onWorkEvent } from "./workEvents";
import { useWorkRevision } from "./useWorkRevision";

/**
 * Missions and Créations — reading them for the screens, kept live: a list reloads (once, shortly after) when a `work`
 * event names an object of its kind; a page reloads when the server announces a newer revision of its object
 * (lib/workEvents.ts, useWorkRevision). After the connection comes back, everything shown is read again. Every state is
 * real: `data` is what the server said, `error` why it could not be read, `loadedAt` when (shown while offline).
 */
export interface Loaded<T> { data: T | null; error: string | null; loading: boolean; loadedAt: number | null; reload: () => void; /** What a write answered (the newest state). */ set: (data: T) => void }

function useLoaded<T>(load: (() => Promise<T>) | null, deps: unknown[], liveObject: "mission" | "creation" | null): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean; loadedAt: number | null }>({ data: null, error: null, loading: !!load, loadedAt: null });
  const seq = useRef(0);
  const online = useStore((s) => s.online);
  const reload = useCallback(() => {
    if (!load) return;
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    load().then(
      (data) => { if (mine === seq.current) setState({ data, error: null, loading: false, loadedAt: Date.now() }); },
      (e: unknown) => { if (mine === seq.current) setState((s) => ({ ...s, error: errText(e), loading: false })); },
    );
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setState({ data: null, error: null, loading: !!load, loadedAt: null }); reload(); }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back online: read again what is shown.
  const wasOnline = useRef(online);
  useEffect(() => { if (online && !wasOnline.current) reload(); wasOnline.current = online; }, [online, reload]);
  // A list: any change of an object of its kind (a création appears, a mission changes state) reloads it, once.
  useEffect(() => {
    if (!liveObject) return;
    let timer = 0;
    const off = onWorkEvent((ev) => { if (ev.object === liveObject) { window.clearTimeout(timer); timer = window.setTimeout(reload, 300); } });
    return () => { off(); window.clearTimeout(timer); };
  }, [liveObject, reload]);
  const set = useCallback((data: T) => setState({ data, error: null, loading: false, loadedAt: Date.now() }), []);
  return { ...state, reload, set };
}

export function useMissionList(filter: MissionListFilter = {}, enabled = true): Loaded<MissionSummary[]> {
  const key = JSON.stringify(filter);
  return useLoaded(enabled ? () => listMissions(filter) : null, [key, enabled], "mission");
}

export function useCreationList(filter: CreationListFilter = {}, enabled = true): Loaded<CreationSummary[]> {
  const key = JSON.stringify(filter);
  return useLoaded(enabled ? () => listCreations(filter) : null, [key, enabled], "creation");
}

/** Only this destination requests the projection of standalone pages. Existing creation pickers
 * and mission links must always keep resolving to a real creation id. */
export function useCreationCatalogue(filter: Parameters<typeof listCreationCatalogue>[0]): Loaded<CreationCatalogue> {
  const account = useStore((s) => s.user?.id);
  const pages = useStore((s) => s.pagesTick);
  const list = useLoaded(() => listCreationCatalogue(filter, account), [account, JSON.stringify(filter), pages], "creation");
  return list;
}

/** One mission, read again whenever the server announces a newer revision than the one shown. */
export function useMission(id: string | null): Loaded<MissionDetail> {
  const r = useLoaded(id ? () => getMission(id) : null, [id], null);
  const announced = useWorkRevision("mission", id);
  const shown = r.data?.rev ?? 0;
  useEffect(() => { if (id && r.data && announced > shown) r.reload(); }, [announced]); // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}

/** One création, read again whenever the server announces a newer revision (a new version, a status). */
export function useCreation(id: string | null): Loaded<CreationDetail> {
  const r = useLoaded(id ? () => getCreation(id) : null, [id], null);
  const announced = useWorkRevision("creation", id);
  const shown = r.data?.rev ?? 0;
  useEffect(() => { if (id && r.data && announced > shown) r.reload(); }, [announced]); // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}
