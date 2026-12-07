import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useT } from "../i18n";
import { Modal } from "./ui";

/**
 * Audit 8: the app's own question box, in place of the browser's `window.confirm` / `window.prompt` (grey, in the
 * browser's language, no « Annuler » that reads like the app's, blocked in some installed apps). `askConfirm` and
 * `askText` return a promise; <AskDialogHost /> (mounted once in App.tsx) shows the question in the app's Modal: focus
 * kept inside, Échap and a click outside answer « Annuler ».
 */
type Ask =
  | { kind: "confirm"; message: string; confirm?: string; danger?: boolean; resolve: (ok: boolean) => void }
  | { kind: "text"; message: string; initial: string; resolve: (text: string | null) => void };

let current: Ask | null = null;
const listeners = new Set<() => void>();
const set = (next: Ask | null) => { current = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Asks a yes/no question; resolves true on « confirm ». A new question answers the previous one « no ». */
export function askConfirm(message: string, opts: { confirm?: string; danger?: boolean } = {}): Promise<boolean> {
  answerOpen();
  return new Promise((resolve) => set({ kind: "confirm", message, ...opts, resolve }));
}

/** Asks for a short text; resolves the text (trimmed, maybe empty) or null when cancelled. */
export function askText(message: string, initial = ""): Promise<string | null> {
  answerOpen();
  return new Promise((resolve) => set({ kind: "text", message, initial, resolve }));
}

function answerOpen() {
  const open = current;
  if (!open) return;
  set(null);
  if (open.kind === "confirm") open.resolve(false); else open.resolve(null);
}

export function AskDialogHost() {
  const ask = useSyncExternalStore(subscribe, () => current);
  if (!ask) return null;
  return <AskDialog key={ask.message + ask.kind} ask={ask} />;
}

function AskDialog({ ask }: { ask: Ask }) {
  const t = useT();
  const [text, setText] = useState(ask.kind === "text" ? ask.initial : "");
  const cancel = () => answerOpen();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    set(null);
    if (ask.kind === "confirm") ask.resolve(true); else ask.resolve(text.trim());
  };
  return (
    <Modal title={ask.message} onClose={cancel} size="sm" hideTitle className="ask-dialog">
      <form className="modal-body" onSubmit={submit}>
        {ask.kind === "text"
          ? <label className="field"><span className="field-label">{ask.message}</span>
              <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} data-autofocus />
            </label>
          : <p>{ask.message}</p>}
        <div className="modal-foot">
          <button type="button" className="btn" onClick={cancel}>{t("common.cancel")}</button>
          <button type="submit" className={`btn ${ask.kind === "confirm" && ask.danger ? "btn-danger" : "btn-primary"}`} data-autofocus={ask.kind === "confirm" ? true : undefined}>
            {ask.kind === "confirm" ? ask.confirm ?? t("common.confirm") : t("common.save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
