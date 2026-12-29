import { useEffect, useId, useRef, useState } from "react";
import { api, enc } from "../api";
import type { Bot, Engine } from "../types";
import { useStore } from "../store";
import { sideText, useLocale, useT } from "../i18n";
import { Icon } from "./Icon";
import { ENGINE_BRAND, engineOfRef, prettyModel } from "../lib/engines";
import { CONVERSATION_MODEL_EVENT } from "./ComposerMeta";
import { OPEN_MODEL_MENU } from "../lib/slashbuiltins";
import "./WorkContext.css";

interface Context { label: string; engine: Engine | null; state: string; target: string; shared?: string; limited: boolean; until: number | null }

/** French and English here; other languages in their dictionary file, `side.work` (docs/LANGUES.md). */
const TEXT = {
  fr: {
    checking: "Vérification…", unknown: "Connexion à vérifier", connected: "Abonnement connecté", personal: "Abonnement personnel connecté",
    missing: "Abonnement à connecter", demo: "Mode démo", configured: "API configurée", unavailable: "Modèle indisponible",
    own: "Bureau de {name}", shared: "Bureau partagé", pool: "Bureau temporaire", browser: "Navigateur du bot", none: "Aucun bureau",
    unverified: "Bureau à vérifier", defaultModel: "modèle par défaut", aria: "Contexte de travail", quota: " · quota signalé", models: "Modèles", check: "Vérifier", noModel: "Aucun modèle connecté", connect: "Connecter un modèle",
  },
  en: {
    checking: "Checking…", unknown: "Connection unverified", connected: "Subscription connected", personal: "Personal subscription connected",
    missing: "Sign-in required", demo: "Demo mode", configured: "API configured", unavailable: "Model unavailable",
    own: "{name}'s desktop", shared: "Shared desktop", pool: "Temporary desktop", browser: "Bot browser", none: "No desktop",
    unverified: "Desktop unverified", defaultModel: "default model", aria: "Work context", quota: " · quota reported", models: "Models", check: "Check", noModel: "No model connected", connect: "Connect a model",
  },
};
const STATES = new Set(["checking", "unknown", "connected", "personal", "missing", "demo", "configured", "unavailable"]);
const TARGETS = new Set(["own", "shared", "pool", "browser", "none"]);

export function WorkContext({bot}: {bot: Bot}) {
  const w = sideText("work", TEXT, useLocale());
  const relay = useStore(s => s.relay)?.find(d => d.session?.botId === bot.id && !d.locked && d.status === "online");
  const [data, setData] = useState<Context | null>(null);
  const [state, setState] = useState("checking");
  const [expanded, setExpanded] = useState(false);
  const control = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const [attempt, refresh] = useState(0);
  const tr = useT();
  // The model chosen for this conversation only (ComposerMeta announces it when it loads or changes).
  const [chatModel, setChatModel] = useState("");
  useEffect(() => {
    setChatModel("");
    const on = (e: Event) => { const d = (e as CustomEvent<{ botId: string; ref: string }>).detail; if (d?.botId === bot.id) setChatModel(d.ref || ""); };
    window.addEventListener(CONVERSATION_MODEL_EVENT, on);
    return () => window.removeEventListener(CONVERSATION_MODEL_EVENT, on);
  }, [bot.id, bot.generation]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function check() {
      setState("checking");
      try {
        const ctx = await api<Context>("GET", "/bots/" + enc(bot.id) + "/work-context", undefined, signal);
        if (signal.aborted) return;
        setData(ctx);
        if (!ctx.engine || ctx.state === "unavailable") { setState(ctx.state); return; }
        const auth = await api<{signedIn:boolean | null;personal?:boolean}>("GET", "/connect-subscription/status?bot=" + enc(bot.id) + "&engine=" + ctx.engine + (attempt ? "" : "&passive=1"), undefined, signal);
        if (!signal.aborted) setState(auth.signedIn == null ? "unknown" : auth.signedIn ? (auth.personal ? "personal" : "connected") : "missing");
      } catch { if (!signal.aborted) setState("unknown"); }
    }
    void check();
    return () => controller.abort();
  }, [bot.id, bot.model, bot.computerMode, attempt]);
  const t = data?.target ?? "";
  const target = relay?.name ?? data?.shared ?? (TARGETS.has(t) ? w[t as keyof typeof w].replace("{name}", bot.name) : w.unverified);
  const engine = data ? data.engine : engineOfRef(bot.model);
  const label = data?.label || bot.model;
  // No model set up at all: say so once, instead of a raw model name plus "unavailable" plus two links.
  const noModel = !!data && !data.engine && state === "unavailable";
  const botModel = engine ? ENGINE_BRAND[engine] + (label.endsWith(":default") ? "" : " · " + prettyModel(label.split(":").slice(1).join(":") || label)) : label;
  // A model chosen for this conversation only wins over the bot's default: it is the one that answers.
  const model = chatModel ? `${(chatModel === "auto" ? tr("modes.auto") : prettyModel(chatModel.split(":").slice(1).join(":") || chatModel))} · ${tr("c7.model.thisChat")}` : noModel ? w.noModel : botModel;
  const status = noModel ? "" : (STATES.has(state) ? w[state as keyof typeof w] : w.unknown) + (data?.limited ? w.quota : "");
  const problem = ["missing", "unavailable", "demo"].includes(state);
  const attention = problem || data?.limited || state === "unknown";
  const signedIn = state === "personal" || state === "connected";
  return (
    <div className="work-context" data-attention={attention || undefined} onKeyDown={e => {
      if (e.key === "Escape" && expanded) { e.stopPropagation(); setExpanded(false); control.current?.focus(); }
    }}>
      <div className="work-model-controls">
      <button type="button" className="work-model-select" title={tr("c7.model.title")} aria-label={tr("c7.model.title")} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_MODEL_MENU, { detail: bot.id }))}>
        <span className="work-model">{model}</span><Icon name="chevronDown" size={13} />
      </button>
      <button type="button" ref={control} className="work-summary" aria-expanded={expanded} aria-controls={panel}
        aria-label={[w.aria, model, target, status].filter(Boolean).join(" · ")} onClick={() => setExpanded(v => !v)}>
        <span className="work-device"><Icon name="monitor" size={14} /><span>{target}</span></span>
        <span className="work-state" data-connected={signedIn || undefined} title={status || model}>
          <Icon name={attention ? "alert" : signedIn ? "check" : "refresh"} size={14} />
          {status && <span>{status}</span>}
        </span>
        <Icon name="chevronDown" size={13} />
      </button>
      </div>
      <span className="work-announcement" role="status">{status || model}</span>
      <div id={panel} hidden={!expanded && !attention} className="work-controls">
        {expanded && <span>{model} · {target}</span>}
        {status && <span className="work-detail-status">{status}</span>}
        {problem && <button type="button" className="link" onClick={() => useStore.getState().openAppSettings("models")}>{noModel ? w.connect : w.models}</button>}
        {!noModel && <button type="button" className="link" disabled={state === "checking"} onClick={() => refresh(n => n + 1)}>
          <Icon name="refresh" size={14} /> {w.check}
        </button>}
      </div>
    </div>
  );
}
