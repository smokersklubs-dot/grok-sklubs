import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../api";
import type { DesignRequest } from "./designapi";
import { t as tr } from "../../i18n";
import { createDoc, type GraphicDoc } from "./document";

export interface DesignInfo { id: string; title: string; version: number; width: number; height: number; layers: number; pages?: number; thumb?: boolean; kind?: "design" | "template"; updatedAt: number; /** Companions the owner allowed on this design. */ bots?: string[]; /** "owner" or "bot:<id>": who made the last change. */ updatedBy?: string }
interface Full extends DesignInfo { doc: GraphicDoc }
/** local: nothing on the server yet · saving · saved · conflict: someone saved a newer version · offline: the server did not answer */
export type SyncStatus = "loading" | "local" | "saving" | "saved" | "conflict" | "offline";
const DELAY = 1200, POLL = 8000;
/** A reply that is not what the server documents (a proxy error page, an older server) must never break the editor. */
const asList = (v: unknown): DesignInfo[] => (v && typeof v === "object" && Array.isArray((v as { designs?: unknown }).designs) ? (v as { designs: DesignInfo[] }).designs.filter((d) => d && typeof d.id === "string" && typeof d.title === "string") : []);
const asFull = (v: unknown): Full | null => { const d = (v as { design?: Full } | null)?.design; return d && typeof d.id === "string" && typeof d.version === "number" && d.doc && typeof d.doc === "object" && Array.isArray(d.doc.layers) ? d : null; };

/**
 * Keeps the open design in the account's server storage (server/src/graphicdocs.ts). The browser draft (localStorage)
 * stays the fallback, so the editor never loses work when the server is unreachable. A save carries the version it was
 * based on; if the server answers 409 the user chooses — take the server's version, or keep theirs as a copy.
 */
export function useDesignSync(doc: GraphicDoc, onLoad: (d: GraphicDoc) => void, api: DesignRequest, getThumb?: () => string | undefined, initialId?: string) {
  const [list, setList] = useState<DesignInfo[]>([]);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [title, setTitleState] = useState("");
  const cur = useRef<{ id: string; version: number } | null>(null);
  const [initialReady,setInitialReady]=useState(!initialId);
  const requestId=useRef(0);
  const [version, setVersion] = useState(0), [templates, setTemplates] = useState<DesignInfo[]>([]);
  const thumbRef = useRef(getThumb); thumbRef.current = getThumb;
  const baseline = useRef<GraphicDoc | null>(null); // the document last loaded or saved: nothing to send while it is the one shown
  const titleSent = useRef("");
  const chain = useRef<Promise<void>>(Promise.resolve());
  const accountChanged = useRef(false);
  const alive = useRef(true), docRef = useRef(doc), titleRef = useRef(title);
  docRef.current = doc; // read by the poll below
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(async () => { try { setList(asList(await api("GET", "/designs"))); } catch { /* shown by status */ } }, [api]);
  const adopt = useCallback((d: Full) => {
    cur.current = { id: d.id, version: d.version }; setVersion(d.version); baseline.current = d.doc; titleSent.current = d.title; setTitleState(d.title);
    onLoad(d.doc); setInitialReady(true); setStatus("saved");
  }, [onLoad]);

  const open = useCallback(async (id: string) => {
    if(initialId && cur.current && cur.current.id!==id && (baseline.current!==docRef.current || titleRef.current!==titleSent.current) && !window.confirm(tr("design.leave.confirm")))return;
    const request=++requestId.current; setStatus("loading");
    try { const d = asFull(await api("GET", `/designs/${encodeURIComponent(id)}`)); if(!alive.current||request!==requestId.current)return; if (d?.id===id) adopt(d); else setStatus("offline"); } catch { if(alive.current&&request===requestId.current)setStatus("offline"); }
  }, [api, adopt,initialId]);

  // First load: the most recent design, if any. Otherwise the local draft stays and is uploaded at the first change.
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const raw = await api("GET", "/designs");
        if (off) return;
        if (!Array.isArray((raw as { designs?: unknown } | null)?.designs)) { setStatus("offline"); return; }
        const designs = asList(raw); setList(designs);
        if(initialId) await open(initialId); else if (designs[0]) await open(designs[0].id); else setStatus("local");
      } catch { if (!off) setStatus("offline"); }
    })();
    return () => { off = true; };
  }, [api, open, initialId]);

  // A companion (or another tab) may change the design while it is open here. If nothing is waiting to be saved from this
  // screen, quietly follow the server's newer version; if there is, leave it: the next save will show the conflict choice.
  titleRef.current = title;
  useEffect(() => {
    const ms = Number((window as unknown as { __DS_POLL_MS?: number }).__DS_POLL_MS) || POLL;
    const id = setInterval(async () => {
      const c = cur.current;
      if (!c || document.hidden || status !== "saved" || baseline.current !== docRef.current || titleRef.current !== titleSent.current) return;
      try {
        const now = asList(await api("GET", "/designs")).find((d) => d.id === c.id);
        if (!alive.current || !now || now.version <= c.version || !cur.current || cur.current.id !== c.id || baseline.current !== docRef.current) return;
        const full = asFull(await api("GET", `/designs/${encodeURIComponent(c.id)}`));
        if (full && alive.current && cur.current?.id === c.id && baseline.current === docRef.current) { adopt(full); void refresh(); }
      } catch { /* the next tick tries again */ }
    }, ms);
    return () => clearInterval(id);
  }, [api, status, adopt, refresh]);

  const save = useCallback((d: GraphicDoc, t: string) => {
    const generation=requestId.current;
    chain.current = chain.current.then(async () => {
      if (!alive.current || requestId.current!==generation || baseline.current === d && t === titleSent.current) return;
      setStatus("saving");
      try {
        const name = t.trim() || tr("cvx.untitled");
        const res = cur.current
          ? await api<{ design: Full }>("PUT", `/designs/${encodeURIComponent(cur.current.id)}`, { doc: d, title: name, baseVersion: cur.current.version, thumb: thumbRef.current?.() })
          : await api<{ design: Full }>("POST", "/designs", { doc: d, title: name, thumb: thumbRef.current?.() });
        const saved = asFull(res); if (!saved) throw new Error("Unexpected reply");
        if(!alive.current||requestId.current!==generation)return;
        cur.current = { id: saved.id, version: saved.version }; setVersion(saved.version); baseline.current = d; titleSent.current = saved.title;
        if (alive.current) {
          // A blank or trimmed title comes back normalized. Do not write it forever or overwrite later typing.
          setTitleState((current) => current === t ? saved.title : current);
          setStatus("saved"); void refresh();
        }
      } catch (e) {
        if (!alive.current||requestId.current!==generation) return;
        // A session change is not a version conflict. Stop autosaving until the studio is remounted.
        accountChanged.current = e instanceof ApiError && e.code === "account_changed";
        setStatus(e instanceof ApiError && e.status === 409 && !accountChanged.current ? "conflict" : "offline");
      }
    });
  }, [api, refresh]);

  // Autosave: only once the design has content (an untouched blank page is not stored), and not while in conflict.
  useEffect(() => {
    if (!initialReady || accountChanged.current || status === "loading" || status === "saving" || status === "conflict") return;
    if (!cur.current && doc.layers.length === 0) return;
    if (baseline.current === doc && title === titleSent.current) return;
    const t = setTimeout(() => save(doc, title), DELAY);
    return () => clearTimeout(t);
  }, [doc, title, status, save, initialReady]);

  /** Per-project grant: which of the owner's companions may read and edit the open design. */
  const share = useCallback(async (ids: string[]) => {
    if (!cur.current) return;
    try { await api("PUT", `/designs/${encodeURIComponent(cur.current.id)}/bots`, { bots: ids }); await refresh(); } catch { setStatus("offline"); }
  }, [api, refresh]);
  /** A new, unsaved design: blank, or from a starting document (a template). It is stored at its first change. */
  const fresh = useCallback((start?: GraphicDoc, name = "") => { requestId.current++;cur.current = null; baseline.current = null; titleSent.current = ""; setTitleState(name); setVersion(0); const d = start ?? createDoc(1080, 1080, "var(--bot-blanc-perle)"); onLoad(d); setStatus("local"); }, [onLoad]);
  const refreshTemplates = useCallback(async () => { try { setTemplates(asList(await api("GET", "/designs?kind=template"))); } catch { /* the built-in templates still work */ } }, [api]);
  /** Library actions: copy a design (or keep it as a template of the account), open the result. */
  const copy = useCallback(async (id: string, kind: "design" | "template", name?: string): Promise<string> => {
    try { const r = asFull(await api("POST", `/designs/${encodeURIComponent(id)}/copy`, { kind, title: name })); await refresh(); await refreshTemplates(); return r?.id ?? ""; } catch { setStatus("offline"); return ""; }
  }, [api, refresh, refreshTemplates]);
  const removeById = useCallback(async (id: string) => {
    try { await api("DELETE", `/designs/${encodeURIComponent(id)}`); await refresh(); await refreshTemplates(); if (cur.current?.id === id) fresh(); } catch { setStatus("offline"); }
  }, [api, fresh, refresh, refreshTemplates]);
  useEffect(() => { void refreshTemplates(); }, [refreshTemplates]);
  const reload = useCallback(() => { if (cur.current) void open(cur.current.id); }, [open]);
  /** Conflict, second choice: keep what is on screen as a new design and leave the other version as it is. */
  const keepAsCopy = useCallback(async () => {
    requestId.current++;cur.current = null; baseline.current = null; titleSent.current = "";
    setTitleState((t) => (t.trim() || tr("cvx.untitled")) + " " + tr("cvx.copySuffix")); setStatus("local");
  }, []);
  const remove = useCallback(async () => {
    if (!cur.current) return fresh();
    try { await api("DELETE", `/designs/${encodeURIComponent(cur.current.id)}`); await refresh(); fresh(); } catch { setStatus("offline"); }
  }, [api, fresh, refresh]);

  const dirty=initialReady && (baseline.current!==doc || title!==titleSent.current);
  return { initialReady, dirty, share, list, templates, status, title, setTitle: setTitleState, open, fresh, reload, keepAsCopy, remove, copy, removeById, refreshTemplates, version, currentId: cur.current?.id ?? "" };
}
