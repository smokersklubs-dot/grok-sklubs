import { useEffect, useRef, useState } from "react";
import { api, apiKeepalive, errText } from "../api";
import { t as tr } from "../i18n";
import { autosaver, type Autosaver, type SaveState } from "../lib/studioAutosave";
import type { Story } from "../lib/studioStory";

/**
 * The editor saves by itself (lib/studioAutosave.ts): 1.5 s after the last change, at once when the window loses focus
 * or the page is left (with a request that outlives the page when it is small enough, and the browser's « leave this
 * page? » question while something is not written). Each save is a draft the server folds into the previous one
 * (server/src/videostudio.ts); `keep(name)` saves a named version that stays in the history.
 * `check` returns an error text when the montage cannot be saved as it is (the save then waits for a fix).
 */
export function useStudioAutosave({ bot, name, story, dirty, editable, version, check, onSaved, onClean }: {
  bot: string; name: string; story: Story | null; dirty: boolean; editable: boolean; version: number;
  check: (story: Story) => string; onSaved: (version: number) => void; onClean: () => void;
}) {
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const live = useRef({ story, version, check, onSaved, onClean });
  live.current.story = story; live.current.check = check; live.current.onSaved = onSaved; live.current.onClean = onClean;
  const urgent = useRef(false);
  const saver = useRef<Autosaver | null>(null);
  // A new project or a version chosen from outside: start again from it.
  useEffect(() => {
    live.current.version = version;
    const s = autosaver({
      onState: (next, problem) => { setState(next); setError(next === "error" ? (problem instanceof Error && !("status" in problem) ? problem.message : errText(problem)) : ""); },
      save: async (note) => {
        const sent = live.current.story;
        if (!sent) return;
        const problem = live.current.check(sent);
        if (problem) throw new Error(problem);
        const body = { key: name.slice("artifact-video-".length), version: live.current.version, story: sent, ...(note === undefined ? { draft: true } : { note }) };
        const leaving = urgent.current && JSON.stringify(body).length < 60_000;
        const saved = await (leaving ? apiKeepalive : api)<{ version: number }>("POST", "/bots/" + bot + "/video-studio", body);
        live.current.version = saved.version;
        live.current.onSaved(saved.version);
        if (live.current.story === sent) live.current.onClean();
      },
    });
    saver.current = s;
    setState("saved"); setError("");
    return () => { s.dispose(); if (saver.current === s) saver.current = null; };
  }, [bot, name, version]);
  // Every change of the montage made in the editor (it is « dirty » until written).
  useEffect(() => { if (editable && dirty && story) saver.current?.change(); }, [story, dirty, editable]);
  useEffect(() => {
    if (!editable) return;
    const now = () => { if (saver.current?.pending()) void saver.current.flush(); };
    const leave = (event: BeforeUnloadEvent) => {
      if (!saver.current?.pending()) return;
      urgent.current = true;
      void saver.current.flush().finally(() => { urgent.current = false; });
      event.preventDefault();
      event.returnValue = tr("studio.save.leaving");
    };
    const hidden = () => { if (document.visibilityState === "hidden") { urgent.current = true; void Promise.resolve(now()).finally(() => { urgent.current = false; }); } };
    window.addEventListener("blur", now);
    window.addEventListener("beforeunload", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", now);
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [editable]);
  // Connection lost and back: the montage stays in the editor; when the network returns, the failed save is tried again.
  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => { setOffline(false); if (saver.current?.pending()) void saver.current.retry(); };
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => { window.removeEventListener("offline", down); window.removeEventListener("online", up); };
  }, []);
  return {
    state, error, offline,
    retry: () => void saver.current?.retry(),
    keep: (note: string) => saver.current?.keep(note) ?? Promise.resolve(),
    flush: () => saver.current?.flush() ?? Promise.resolve(),
  };
}
