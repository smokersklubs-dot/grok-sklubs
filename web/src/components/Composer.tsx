import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ComposerMeta } from "./ComposerMeta"; import { archiveKind, longPasteFile, prepareFiles } from "../lib/attachplus";
import { api, errText, SEND_TIMEOUT_MS } from "../api";
import { intlLocale, t, useT } from "../i18n";
import { MAX_MESSAGE_CHARS, messageLength } from "../../../server/src/clientshared/messagelimit"; // the one message limit, same as the server's
import { useStore, type Upload } from "../store";
import type { Bot, Live, Row, SkillRef } from "../types";
import { findSecrets } from "../../../server/src/shared";
import { botTitle, fileSize } from "../lib/format";
import { callPossible, endCall, startCall } from "../lib/call";
import { canRecognize, recognitionLang } from "../lib/speech";
import { canRecord, clearBotVoiceStatus, useDictation } from "../lib/dictation"; import { DictationBar } from "./DictationBar";
import { useDictationPrefs } from "../lib/dictationPrefs"; import { AUDIO_IMPORT_ACCEPT, transcribeAudioFile } from "../lib/audioImport";
import { Icon, Spinner } from "./Icon";
import { ErrorNote, Menu, MenuItem, useEscape } from "./ui";
import { PauseBanner } from "./Pause";
import { useComposerMentions } from "./ComposerMentions"; import { useSlashCommands } from "./ComposerSlash";
import { MeetingRecorder } from "./MeetingRecorder"; import { openChantiers } from "../lib/chantiers"; import { MeetingBotDialog } from "./MeetingBotDialog"; // L177 bot in an online meeting
import { sendKeysFor } from "../../../mobile/shared/sendKey";
import { ScreenAsk } from "./ScreenAsk";
import "./Comfort.css";
import { ownMessages, recallStep, type RecallState } from "../lib/recall";
import { openPollCreator, PollCreatorHost } from "./ChatPlus";
import { clearDraft, loadDraft, restoredUploads, saveDraft } from "../lib/draftkeep"; // a draft survives a reload (this device)
import { enterSends, touchKeyboard, useEnterMode } from "../lib/enterkey"; // Enter / Ctrl+Enter setting
import { lastReplySeq, localCommand, OPEN_MODEL_MENU, type Builtin } from "../lib/slashbuiltins"; // « / » lists built-ins too
import { composerInSimple, useSimpleMode } from "../lib/simplemode"; // « Mode Simple »: advanced « + » entries step aside
import { newUuid } from "../lib/uuid";

const NO_UPLOADS: Upload[] = [];

/** 32 000 in French, 32,000 in English: the counter's numbers in the reader's language. */
let countFmt: { locale: string; fmt: Intl.NumberFormat } | null = null;
const fmtCount = (n: number) => {
  const locale = intlLocale();
  if (!countFmt || countFmt.locale !== locale) countFmt = { locale, fmt: new Intl.NumberFormat(locale) };
  return countFmt.fmt.format(n);
};

function hasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
}

/** One file waiting to go out with the next message. */
function UploadChip({ upload, onRemove }: { upload: Upload; onRemove: () => void }) {
  const t = useT();
  const sub = upload.status === "uploading" ? t("composer.uploading") : upload.status === "error" ? upload.error || t("composer.uploadFailed") : fileSize(upload.size);
  return (
    <li className={`upload is-${upload.status}`} title={upload.status === "error" ? (upload.error ?? undefined) : upload.name}>
      <span className="upload-thumb">
        {upload.preview ? <img src={upload.preview} alt="" /> : <Icon name="file" size={18} />}
        {upload.status === "uploading" && (
          <span className="upload-busy">
            <Spinner size={16} />
          </span>
        )}
      </span>
      <span className="upload-text">
        <span className="upload-name truncate">{upload.name}</span>
        <span className="upload-sub truncate" role={upload.status === "error" ? "alert" : undefined}>{sub}{upload.status === "uploading" && upload.percent !== undefined ? ` · ${upload.percent}%` : ""}</span>
      </span>
      <button type="button" className="upload-x" aria-label={t("composer.removeFile", { name: upload.name })} title={t("composer.removeFile", { name: upload.name })} onClick={onRemove}>
        <Icon name="close" size={13} />
      </button>
    </li>
  );
}

/**
 * "/skill <name>" at the start of a message makes the bot follow that skill. While the draft looks like that command,
 * the skills it can use (its own and those its teammates shared) are offered; picking one fills in the name.
 */
function useSkillCommand(botId: string, draft: string, enabled: boolean) {
  const [skills, setSkills] = useState<SkillRef[] | null>(null);
  const [active, setActive] = useState(0);
  const m = /^\/(s|sk|ski|skil|skill)(?:\s+(.*))?$/i.exec(draft);
  const open = enabled && !!m && !draft.includes("\n");
  useEffect(() => { setSkills(null); }, [botId]);
  useEffect(() => {
    if (!open || skills) return;
    let dead = false;
    api<{ skills: SkillRef[] }>("GET", `/bots/${botId}/skills/available`).then((r) => !dead && setSkills(r.skills), () => !dead && setSkills([]));
    return () => { dead = true; };
  }, [open, skills, botId]);
  const typed = (m?.[2] ?? "").toLowerCase();
  const matches = open && skills ? skills.filter((k) => !typed || k.name.toLowerCase().includes(typed) || typed.startsWith(k.name.toLowerCase())).slice(0, 8) : [];
  // Once the full name is typed (and more after it), the list steps aside.
  const done = matches.some((k) => typed.startsWith(k.name.toLowerCase() + " "));
  useEffect(() => { setActive(0); }, [typed]);
  return { open: open && !done, loading: open && !skills, matches, active, setActive };
}

interface PillGoal { id: string; objective: string; status: string; rounds: number; maxRounds: number; summary: string; reason: string }

/**
 * Goal pill (idée Rune « goal pill », code natif): the conversation's open goal stays visible above the composer —
 * its objective, its state (active/paused/proposed/limit/blocked) and round count — with the same actions as the
 * goal card in the chat. Refreshed on mount/thread change and every 20 s; actions go through the existing
 * POST /bots/:id/goals/:goalId route (agent/goals.ts), never a parallel path.
 */
function GoalPill({ bot, thread }: { bot: Bot; thread: number }) {
  const t = useT();
  const own = useStore((s) => !s.bots[bot.id]?.access);
  const [goal, setGoal] = useState<PillGoal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    const load = () => api<{ goal: PillGoal | null }>("GET", `/bots/${bot.id}/goals?thread=${thread}&open=1`)
      .then((r) => { if (!dead) { setGoal(r.goal); setError(null); } }, () => undefined);
    load();
    const timer = setInterval(load, 20_000);
    return () => { dead = true; clearInterval(timer); };
  }, [bot.id, thread]);
  if (!goal) return null;
  const act = async (action: "pause" | "resume" | "stop" | "accept" | "decline") => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ goal: PillGoal }>("POST", `/bots/${bot.id}/goals/${goal.id}`, { action });
      setGoal(["proposed", "active", "paused", "limit", "blocked"].includes(r.goal.status) ? r.goal : null);
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  const resumable = goal.status === "paused" || goal.status === "limit" || goal.status === "blocked";
  return (
    <div className={`goal-chip goal-pill is-${goal.status}`} role="status">
      <Icon name="target" size={15} />
      <span>
        <strong>{goal.objective}</strong>{" "}
        <span className="muted">· {t(`goal.status.${goal.status}` as never)} · {t("goal.rounds", { n: goal.rounds, max: goal.maxRounds })}</span>
        {goal.reason && goal.status !== "active" && <span className="muted"> · {goal.reason}</span>}
      </span>
      {own && goal.status === "proposed" && (
        <>
          <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void act("decline")}>{t("goal.decline")}</button>
          <button type="button" className="btn btn-small btn-accent" disabled={busy} onClick={() => void act("accept")}><Icon name="play" size={12} /> {t("goal.accept")}</button>
        </>
      )}
      {own && (goal.status === "active" || resumable) && (
        <>
          <button type="button" className="btn btn-small btn-ghost-danger" disabled={busy} onClick={() => void act("stop")}><Icon name="stop" size={12} /> {t("goal.stop")}</button>
          {goal.status === "active" && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act("pause")}><Icon name="pause" size={12} /> {t("goal.pause")}</button>}
          {resumable && <button type="button" className="btn btn-small btn-accent" disabled={busy} onClick={() => void act("resume")}><Icon name="play" size={12} /> {t(goal.status === "limit" ? "goal.resumeMore" : "goal.resume")}</button>}
        </>
      )}
      {error && <span className="card-error" role="alert">{error}</span>}
    </div>
  );
}

export function Composer({ bot, live }: { bot: Bot; live: Live }) {
  const userId = useStore((s) => s.user?.id);
  const draft = useStore((s) => s.drafts[bot.id] ?? "");
  const uploads = useStore((s) => s.uploads[bot.id]) ?? NO_UPLOADS;
  const focusTick = useStore((s) => s.focusTick);
  const callBotId = useStore((s) => s.call?.botId ?? null);
  const anyModal = useStore((s) => !!(s.modal || s.botSettings || s.appSettings || s.viewerBotId));
  const { setDraft, addRows, openModal, resetConversation, showToast, attachFiles, removeUpload, clearUploads, openAppSettings } = useStore.getState();
  const t = useT();
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [screenAsk, setScreenAsk] = useState(false);
  const [meetingBot, setMeetingBot] = useState<string | null>(null); const [meetingOnline, setMeetingOnline] = useState<string | null>(null);
  useEffect(() => { setMeetingBot(null); setMeetingOnline(null); }, [bot.id]);
  // Screen-ask shortcut (Alt+Q): capture your screen, select an area, ask the bot about it.
  useEffect(() => {
    if (bot.kind !== "agent") return;
    const h = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "q" || e.key === "Q")) { e.preventDefault(); setScreenAsk(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [bot.kind]);
  const [confirmNew, setConfirmNew] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Goal mode ("Objectif"): the next message becomes an objective the bot keeps working on until it is done.
  const [goalMode, setGoalMode] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  // Safari can pan the visual viewport over a keyboard while the layout viewport
  // stays full height. Android resize mode already shrinks the latter. Never
  // fight pinch zoom, the remote desktop viewer, or a modal's own keyboard.
  useEffect(() => {
    const field = area.current;
    const shell = field?.closest<HTMLElement>(".shell");
    const viewport = window.visualViewport;
    if (!field || !shell || !viewport) return;
    function reset() {
      shell?.style.removeProperty("--chat-visible-height");
      shell?.style.removeProperty("--chat-visible-top");
    }
    const resize = () => {
      if (document.activeElement !== field || Math.abs(viewport.scale - 1) > 0.02 ||
        window.innerHeight - viewport.height < 80) { reset(); return; }
      shell.style.setProperty("--chat-visible-height", viewport.height + "px");
      shell.style.setProperty("--chat-visible-top", Math.max(0, viewport.offsetTop) + "px");
    };
    field.addEventListener("focus", resize);
    field.addEventListener("blur", reset);
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    resize();
    return () => {
      field.removeEventListener("focus", resize);
      field.removeEventListener("blur", reset);
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      reset();
    };
  }, [bot.id]);
  const picker = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const recall = useRef<RecallState | null>(null); // L136: ↑ / ↓ bring back your earlier messages (lib/recall.ts)
  useEffect(() => { recall.current = null; }, [bot.id]);

  const insertAtCaret = useCallback(
    (text: string) => {
      const el = area.current;
      const current = useStore.getState().drafts[bot.id] ?? "";
      const start = el ? el.selectionStart : current.length;
      const end = el ? el.selectionEnd : current.length;
      const before = current.slice(0, start);
      const after = current.slice(end);
      const lead = before && !/\s$/.test(before) ? " " : "";
      const trail = after && !/^\s/.test(after) ? " " : "";
      const next = before + lead + text + trail + after;
      setDraft(bot.id, next);
      const caret = (before + lead + text).length;
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(caret, caret);
      });
    },
    [bot.id, setDraft],
  );

  // Neither the browser's recognition nor the server's works here: say so, with the way to Settings → Voice.
  const [micUnavailable, setMicUnavailable] = useState(false);
  const [ollobuConsentAsk, setOllobuConsentAsk] = useState(false);
  const [liveDictation, setLiveDictation] = useState("");
  // Mode dictée: the words go into the box while the user talks. A running guess (partial) keeps its place in the box
  // and is replaced by the next guess, then by the final words; final words are inserted where the caret is.
  const livePhrase = useRef<{ start: number; len: number } | null>(null);
  /** The draft before the dictation started (✕ puts it back) and whether the words still belong to that dictation. */
  const beforeDictation = useRef<{ draft: string; live: boolean } | null>(null);
  const dictated = useCallback((text: string, partial = false) => {
    setLiveDictation((cur) => (partial ? text : `${cur} ${text}`.trim()).slice(-200));
    if (beforeDictation.current && !beforeDictation.current.live) return;
    const lp = livePhrase.current;
    if (!lp) {
      if (!partial) { insertAtCaret(text); return; }
      const el = area.current;
      const cur = useStore.getState().drafts[bot.id] ?? "";
      const pos = el ? el.selectionEnd : cur.length;
      const lead = cur.slice(0, pos) && !/\s$/.test(cur.slice(0, pos)) ? " " : "";
      setDraft(bot.id, cur.slice(0, pos) + lead + cur.slice(pos));
      livePhrase.current = { start: pos + lead.length, len: 0 };
    }
    const at = livePhrase.current!;
    const cur = useStore.getState().drafts[bot.id] ?? "";
    setDraft(bot.id, cur.slice(0, at.start) + text + cur.slice(at.start + at.len));
    const caret = at.start + text.length;
    if (partial) at.len = text.length; else livePhrase.current = null;
    requestAnimationFrame(() => area.current?.setSelectionRange(caret, caret));
  }, [bot.id, insertAtCaret, setDraft]);
  const autoSend = useDictationPrefs((s) => s.autoSend);
  const [autoSendAsk, setAutoSendAsk] = useState(0);
  const dictation = useDictation(bot.id, recognitionLang(bot.voice), dictated, (m) => { setMicUnavailable(false); setError(m); }, () => { setError(null); setMicUnavailable(true); },
    (heard) => { livePhrase.current = null; setLiveDictation(""); if (heard && autoSend) setAutoSendAsk((n) => n + 1); },
    () => setOllobuConsentAsk(true));
  // « Importer un fichier audio »: its words land in the box (never sent by themselves).
  const audioPicker = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const importAudio = async (file: File) => {
    setError(null);
    setImporting(t("dictation.import.progress", { done: 0, total: 1 }));
    try {
      const text = await transcribeAudioFile(bot.id, recognitionLang(bot.voice), file, (done, total) => setImporting(t("dictation.import.progress", { done, total })));
      if (text) insertAtCaret(text); else setError(t("dictation.import.empty"));
    } catch (e) {
      setError(errText(e));
    } finally {
      setImporting(null);
    }
  };
  const skillCmd = useSkillCommand(bot.id, draft, bot.kind === "agent");
  const mentions = useComposerMentions(bot, draft, area, anyModal || menu || skillCmd.open); const slash = useSlashCommands(bot, draft, (text) => { setDraft(bot.id, text); requestAnimationFrame(() => { const el = area.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }); }, anyModal || menu || skillCmd.open || mentions.open, (b: Builtin) => void runLocal(b.action === "model" ? "model" : b.action === "learn" ? "learn" : "retry")); // L152
  const enterMode = useEnterMode((s) => s.mode);
  const simple = useSimpleMode((s) => s.simple); const shown = (entry: string) => composerInSimple(entry, simple);
  // The two « / » commands the web app runs itself (lib/slashbuiltins.ts): the model menu, and « write the last reply again ».
  const runLocal = async (cmd: "model" | "retry" | "learn") => {
    setDraft(bot.id, "");
    if (cmd === "model") { window.dispatchEvent(new CustomEvent(OPEN_MODEL_MENU, { detail: bot.id })); return; }
    if (cmd === "learn") { try { const r = await api<{ proposed: boolean }>("POST", `/bots/${bot.id}/skills/learn-now`); useStore.getState().showToast(t(r.proposed ? "slashb.learnProposed" : "slashb.learnNothing")); } catch (e) { setError(errText(e)); } return; }
    const seq = lastReplySeq(useStore.getState().threads[bot.id]?.rows ?? []);
    if (seq === null) { setError(t("slashb.noReply")); return; }
    try { await api("POST", `/bots/${bot.id}/rows/${seq}/regenerate`); } catch (e) { setError(errText(e)); }
  };
  // A draft survives a reload: brought back when this chat opens with an empty box, kept while typing (lib/draftkeep.ts).
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    setRestored(false);
    const st = useStore.getState();
    if ((st.drafts[bot.id] ?? "").trim() || (st.uploads[bot.id]?.length ?? 0) > 0) return;
    const kept = loadDraft(userId, bot.id, bot.generation);
    if (!kept) return;
    setDraft(bot.id, kept.text);
    if (kept.files.length) useStore.setState((x) => ({ uploads: { ...x.uploads, [bot.id]: [...(x.uploads[bot.id] ?? []), ...restoredUploads(kept.files, x.uploads[bot.id] ?? [], 10 - (x.uploads[bot.id]?.length ?? 0))] } }));
    setRestored(true);
  }, [userId, bot.id, bot.generation]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const files = uploads.filter((u) => u.status === "ready" && u.attachment).map((u) => u.attachment!);
    const timer = setTimeout(() => {
      if (useStore.getState().user?.id === userId) saveDraft(userId, bot.id, bot.generation, draft, files);
    }, 250);
    return () => clearTimeout(timer);
  }, [userId, draft, uploads, bot.id, bot.generation]);
  const pickSkill = (name: string) => {
    setDraft(bot.id, `/skill ${name} `);
    requestAnimationFrame(() => { const el = area.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  };
  useEscape(dictation.cancel, dictation.state === "recording");

  // Auto-grow up to a limit, then scroll.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draft, bot.id]);

  useEffect(() => {
    if (!anyModal) area.current?.focus({ preventScroll: true });
    setError(null);
    setMenu(false);
    setDragging(false);
    setGoalMode(false);
    setMicUnavailable(false);
    dragDepth.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id, focusTick]);

  useEffect(() => {
    if (!menu) setConfirmNew(false);
  }, [menu]);

  const text = draft.trim();
  const ready = uploads.filter((u) => u.status === "ready" && u.attachment);
  const uploading = uploads.some((u) => u.status === "uploading");
  const inCall = callBotId === bot.id;
  // Push-to-talk (Handy-style): hold Right Ctrl to dictate into the composer, release to stop. Only this
  // composer's dictation, only when no modal/call is in the way, and never hijacks typing in other fields.
  const pttActive = useRef(false);
  useEffect(() => {
    if (anyModal || inCall) return;
    const editable = () => { const el = document.activeElement; return !el || el === area.current || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); };
    const down = (e: KeyboardEvent) => {
      if (e.code !== "ControlRight" || e.repeat || pttActive.current || !editable()) return;
      e.preventDefault(); pttActive.current = true; dictation.start();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "ControlRight" || !pttActive.current) return;
      pttActive.current = false; dictation.stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [anyModal, inCall, dictation.start, dictation.stop]);
  const isRoom = bot.kind === "room";
  const voiceOk = callPossible() && !isRoom;
  // The message limit (clientshared/messagelimit.ts): counted trimmed, like the server; attachments never count.
  // Over it, sending is blocked here with a clear line under the box — never a silent truncation, never a 413 surprise.
  const length = messageLength(draft);
  const canSend = (text.length > 0 || ready.length > 0) && !uploading && !sending && !length.over;

  const [attachNote, setAttachNote] = useState<string | null>(null); // platform item 6 (lib/attachplus.ts)
  const addFiles = (files: File[], note?: string) => {
    if (files.length === 0) return;
    void prepareFiles(files).then((p) => {
      if (useStore.getState().user?.id !== userId) return;
      const problem = attachFiles(bot.id, p.files);
      setError(problem);
      const arch = p.files.map(archiveKind).find(Boolean);
      setAttachNote(note ?? (p.converted ? t("attach.heicConverted") : p.kept ? t("attach.heicKept") : arch ? t(arch === "rar" ? "attach.rar" : "attach.7z") : null));
      area.current?.focus();
    });
  };

  // Lot 4 / L58 (UI part): sent while the bot works → a short « Noté » under the box, so you know it was taken.
  const [noted, setNoted] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoSendAsk) void send(); }, [autoSendAsk]);
  const send = async () => {
    if (!canSend || sendingNow.current) return;
    sendingNow.current = true;
    const local = !ready.length ? localCommand(text) : null;
    if (local) { try { await runLocal(local); } finally { sendingNow.current = false; } return; }
    const sent = ready;
    const busy = live.running;
    setSending(true);
    setError(null);
    try {
      const paths = sent.map((u) => u.attachment?.path).filter((p): p is string => !!p);
      // One key per message, the same again if this send is retried after a lost reply: never two messages (sendKey.ts).
      const keys = sendKeysFor(bot.id);
      const r = await api<{ row: Row }>("POST", `/bots/${bot.id}/messages`, { text, ...(paths.length ? { attachments: paths } : {}), ...(goalMode ? { goal: true } : {}), clientKey: keys.keyFor(JSON.stringify([text, paths, goalMode])) }, AbortSignal.timeout(SEND_TIMEOUT_MS), userId); // a dead connection ends in « Réessayer », never a stuck button (same clientKey: no duplicate)
      keys.done();
      const current = useStore.getState();
      if (current.user?.id !== userId || current.bots[bot.id]?.generation !== bot.generation ||
          (current.threads[bot.id] && current.threads[bot.id].generation !== bot.generation)) return;
      setGoalMode(false);
      addRows(bot.id, [r.row]);
      clearUploads(bot.id, sent.map((u) => u.id));
      if ((useStore.getState().drafts[bot.id] ?? "").trim() === text) { setDraft(bot.id, ""); clearDraft(userId, bot.id, bot.generation); }
      setRestored(false);
      if (busy) { setNoted(true); setTimeout(() => setNoted(false), 5000); }
    } catch (e) {
      setError(errText(e));
    } finally {
      sendingNow.current = false;
      setSending(false);
      area.current?.focus();
    }
  };

  const stop = async () => {
    setStopping(true);
    try {
      await api("POST", `/bots/${bot.id}/stop`, live.tasks?.length ? { thread: live.thread ?? 0 } : undefined); // lanes: the task shown here; the others go on
    } catch (e) {
      setError(errText(e));
    } finally {
      setStopping(false);
    }
  };

  const newConversation = async () => {
    if (!confirmNew) {
      setConfirmNew(true);
      return;
    }
    setMenu(false);
    try {
      await resetConversation(bot.id);
      showToast(t("chat.started"));
    } catch (e) {
      setError(errText(e));
    }
  };

  const startDictation = () => {
    beforeDictation.current = { draft: useStore.getState().drafts[bot.id] ?? "", live: true };
    livePhrase.current = null;
    setLiveDictation("");
    dictation.start();
  };
  const cancelDictation = () => {
    const was = beforeDictation.current;
    dictation.cancel();
    livePhrase.current = null;
    setLiveDictation("");
    if (was) { was.live = false; setDraft(bot.id, was.draft); }
  };
  const micToggle = () => {
    if (dictation.state === "idle") startDictation();
    else if (dictation.state === "recording") dictation.stop();
  };
  const silenceMs = useDictationPrefs((s) => s.silenceMs);

  const micLabel = !canRecognize() && !canRecord()
    ? t("composer.micUnsupported")
    : dictation.state === "recording"
      ? t("composer.micStop")
      : dictation.state === "transcribing"
        ? t("composer.micTranscribing")
        : t("composer.micStart");

  let action: { label: string; icon: "arrowUp" | "phoneOff" | "stop" | "wave"; run: () => void; disabled: boolean; cls: string };
  if (text || uploads.length > 0) action = { label: length.over ? t("composer.tooLongSend") : uploading ? t("composer.waitUploads") : t("composer.send"), icon: "arrowUp", run: () => void send(), disabled: !canSend, cls: "is-send" };
  else if (inCall) action = { label: t("composer.endCall"), icon: "phoneOff", run: endCall, disabled: false, cls: "is-end" };
  else if (live.running) action = { label: t("composer.stop"), icon: "stop", run: () => void stop(), disabled: stopping, cls: "is-stop" };
  else if (isRoom) action = { label: t("composer.send"), icon: "arrowUp", run: () => undefined, disabled: true, cls: "is-send" };
  else
    action = {
      label: voiceOk ? t("composer.startCall") : t("composer.voiceUnsupported"),
      icon: "wave",
      run: () => startCall(bot.id),
      disabled: !voiceOk,
      cls: "is-voice",
    };

  const goalTyped = /^\/(objectif|goal)\b/i.test(text);
  const goalOn = (goalMode || goalTyped) && bot.kind === "agent";
  const placeholder = bot.pause ? t("pause.composerPlaceholder") : goalMode ? t("composer.goalPlaceholder", { name: botTitle(bot) }) : t("composer.placeholder", { name: botTitle(bot) });
  // Something that looks like a key or a password: the server will mask it before the bot sees it (pastedsecrets.ts).
  const looksSecret = text.length >= 8 && findSecrets(text).length > 0;

  return (
    <div
      className={`composer-wrap ${dragging ? "is-dragging" : ""}`}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {micUnavailable && (
        <div className="error-note mic-unavailable" role="alert">
          <Icon name="mic" size={16} />
          <span>{t("mic.unavailable")}</span>
          <button type="button" className="btn btn-small" onClick={() => { setMicUnavailable(false); openAppSettings("voice"); }}>{t("mic.openVoiceSettings")}</button>
          <button type="button" className="error-note-x" aria-label={t("common.dismiss")} onClick={() => setMicUnavailable(false)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {ollobuConsentAsk && (
        <div className="error-note mic-unavailable" role="alert">
          <Icon name="mic" size={16} />
          <span>Ton accord est nécessaire avant d'envoyer ta voix à ton serveur Ollobu (voix native gratuite, aucun prix). Tu pourras le retirer à tout moment dans Réglages → Voix.</span>
          <button type="button" className="btn btn-small btn-primary" onClick={() => { setOllobuConsentAsk(false); void api("POST", "/voice/ollobu/consentement", { accord: true }).then(() => { clearBotVoiceStatus(bot.id); startDictation(); }, (e) => setError(errText(e))); }}>J'accepte, dicter</button>
          <button type="button" className="btn btn-small" onClick={() => setOllobuConsentAsk(false)}>Non merci</button>
        </div>
      )}
      {bot.pause && !live.running && <PauseBanner bot={bot} />}
      {noted && live.running && <div className="composer-noted" role="status"><Icon name="check" size={14} /> {t("composer.noted", { name: bot.name })}</div>}
      {looksSecret && (
        <div className="secret-warn" role="status">
          <Icon name="lock" size={15} />
          <span>{t("composer.secretWarn")} <span className="muted">{t("composer.secretWarnHint")}</span></span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => openAppSettings("vault")}>{t("composer.secretVault")}</button>
        </div>
      )}
      {!goalOn && bot.kind === "agent" && <GoalPill bot={bot} thread={live.thread ?? 0} />}
      {goalOn && (
        <div className="goal-chip" role="status">
          <Icon name="target" size={15} />
          <span><strong>{t("composer.goalOn")}</strong> <span className="muted">{t("composer.goalHint")}</span></span>
          {goalMode && <button type="button" className="icon-btn goal-chip-x" aria-label={t("composer.goalOff")} title={t("composer.goalOff")} onClick={() => setGoalMode(false)}><Icon name="close" size={13} /></button>}
        </div>
      )}
      {restored && (draft.trim() || uploads.length > 0) && (
        <div className="draft-kept" role="status">
          <Icon name="history" size={14} /> <span>{t("draft.restored")}</span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => { setDraft(bot.id, ""); clearUploads(bot.id, uploads.map((u) => u.id)); clearDraft(userId, bot.id, bot.generation); setRestored(false); }}>{t("draft.discard")}</button>
        </div>
      )}
      {attachNote && uploads.length > 0 && <p className="muted small attach-note" role="status">{attachNote}</p>}
      <input ref={audioPicker} type="file" accept={AUDIO_IMPORT_ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importAudio(f); }} />
      {importing && <p className="muted small attach-note" role="status">{importing}</p>}
      {uploads.length > 0 && (
        <ul className="uploads" aria-label={t("composer.attachments")}>
          {uploads.map((u) => (
            <UploadChip key={u.id} upload={u} onRemove={() => removeUpload(bot.id, u.id)} />
          ))}
        </ul>
      )}
      {mentions.view}{slash.view}
      {skillCmd.open && (
        <div className="skill-picker" role="listbox" aria-label={t("composer.skills")}>
          <div className="skill-picker-head"><Icon name="book" size={13} /> {t("composer.skillsHint")}</div>
          {skillCmd.loading && <div className="skill-picker-empty">{t("common.loading")}</div>}
          {!skillCmd.loading && skillCmd.matches.length === 0 && <div className="skill-picker-empty">{t("composer.noSkills")}</div>}
          {skillCmd.matches.map((k, i) => (
            <button key={k.id} type="button" role="option" aria-selected={i === skillCmd.active} className={`skill-picker-item ${i === skillCmd.active ? "is-active" : ""}`}
              onMouseMove={(e) => { if (e.movementX || e.movementY) skillCmd.setActive(i); }} onMouseDown={(e) => e.preventDefault()} onClick={() => pickSkill(k.name)}>
              <span className="skill-picker-name">{k.name}</span>
              {!k.own && <span className="pill is-shared">{t("skill.sharedBy", { name: k.botName })}</span>}
              {k.description && <span className="skill-picker-desc">{k.description}</span>}
            </button>
          ))}
        </div>
      )}
      {bot.kind === "agent" && !bot.access && <ComposerMeta key={`${bot.id}:${bot.generation}`} bot={bot} live={live} />}{/* L150 model per conversation, L138 context gauge */}
      <div className={`composer${dictation.state !== "idle" ? " is-dictating" : ""}`}>
        <div className="menu-wrap">
          <button type="button" className="icon-btn composer-plus" aria-label={t("composer.more")} title={t("composer.more")} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
            <Icon name="plus" size={20} />
          </button>
          <Menu open={menu} onClose={() => setMenu(false)} side="top" label={t("composer.more")}>
            {bot.kind === "agent" && !bot.access && <MenuItem icon="record" onClick={() => { setMenu(false); setMeetingBot(bot.id); }}>{t("composer.meeting")}</MenuItem>}{bot.kind === "agent" && !bot.access && shown("meetingBot") && <MenuItem icon="users" onClick={() => { setMenu(false); setMeetingOnline(bot.id); }}>{t("meetingbot.menu")}</MenuItem>}
            <MenuItem
              icon="clip"
              onClick={() => {
                setMenu(false);
                picker.current?.click();
              }}
            >
              {t("composer.attach")}
            </MenuItem>
            <MenuItem icon="mic" onClick={() => { setMenu(false); audioPicker.current?.click(); }}>{t("dictation.import.menu")}</MenuItem>
            {bot.kind === "agent" && <MenuItem icon="monitor" onClick={() => { setMenu(false); setScreenAsk(true); }}>{t("screenask.open")}</MenuItem>}
            {bot.kind === "agent" && shown("artifact") && <MenuItem icon="globe" onClick={() => {
              setMenu(false);
              setDraft(bot.id, t("artifact.createPrompt") + " " + draft);
              requestAnimationFrame(() => area.current?.focus());
            }}>{t("artifact.create")}</MenuItem>}
            {bot.kind === "agent" && !bot.access && shown("web") && <MenuItem icon="globe" onClick={()=>{setMenu(false);useStore.getState().showArtifact({kind:"web",token:newUuid(),botId:bot.id,title:t("workspace.web")});}}>{t("workspace.web")}</MenuItem>}
            {bot.kind === "agent" && !bot.access && !bot.disabledTools.includes("web") && shown("research") && <MenuItem icon="search" onClick={()=>{
              setMenu(false);
              const state = useStore.getState();
              state.showArtifact({kind:"research",token:"research-"+bot.id,botId:bot.id,title:t("research.deepResearch")});
            }}>{t("research.deepResearch")}</MenuItem>}
            {bot.kind === "agent" && !bot.access && shown("studio") && <MenuItem icon="play" onClick={()=>{setMenu(false);openModal({kind:"videoStudio"});}}>{t("studio.create")}</MenuItem>}
            {!bot.access && <MenuItem icon="chart" onClick={() => { setMenu(false); openPollCreator(bot.id); }}>{t("poll.new")}</MenuItem>}{/* L184 polls (ChatPlus.tsx) */}
            {bot.kind === "agent" && (
              <MenuItem icon="target" onClick={() => { setMenu(false); setGoalMode((v) => !v); area.current?.focus(); }}>
                {t(goalMode ? "composer.goalOff" : "composer.goal")}
              </MenuItem>
            )}
            {bot.kind === "agent" && !bot.access && shown("chantier") && <MenuItem icon="tasks" onClick={() => { setMenu(false); openChantiers({ kind: "new", botId: bot.id, brief: draft }); }}>{t("chantier.new.button")}</MenuItem>}
            {!bot.access && <MenuItem icon="edit" danger={confirmNew} onClick={() => void newConversation()}>
              {t(confirmNew ? "chat.confirmNew" : "chat.newConversation")}
            </MenuItem>}
            <MenuItem
              icon="plug"
              onClick={() => {
                setMenu(false);
                openModal({ kind: "connectors" });
              }}
            >
              {t("sidebar.connectApps")}
            </MenuItem>
          </Menu>
          <PollCreatorHost botId={bot.id} thread={live.thread ?? 0} />
          {screenAsk && <ScreenAsk botId={bot.id} onClose={() => setScreenAsk(false)} />}
          {meetingBot === bot.id && <MeetingRecorder key={bot.id} botId={bot.id} close={() => setMeetingBot(null)} />}{meetingOnline === bot.id && <MeetingBotDialog key={`online ${bot.id}`} botId={bot.id} close={() => setMeetingOnline(null)} />}
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </div>
        <textarea
          ref={area}
          className="composer-input"
          rows={1}
          value={draft}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-invalid={length.over || undefined}
          aria-describedby={length.showCounter ? `composer-count-${bot.id}` : undefined}
          onChange={(e) => { setDraft(bot.id, e.target.value); mentions.sync(e.target, true); }}
          onSelect={e => mentions.sync(e.currentTarget)}
          onPaste={(e) => {
            // Pasted images (screenshots, copied pictures) become attachments; pasted text stays text.
            const files = Array.from(e.clipboardData.files);
            const long = files.length === 0 ? longPasteFile(e.clipboardData.getData("text/plain")) : null; // a very long paste: a .txt attachment
            if (long) { e.preventDefault(); addFiles([long], t("attach.pastedAsFile", { name: long.name })); return; }
            if (files.length === 0 || e.clipboardData.getData("text/plain")) return;
            e.preventDefault();
            addFiles(files);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || mentions.keyDown(e) || slash.keyDown(e)) return;
            if (skillCmd.open && skillCmd.matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const n = skillCmd.matches.length;
                skillCmd.setActive((skillCmd.active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
                return;
              }
              if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                e.preventDefault();
                pickSkill(skillCmd.matches[skillCmd.active]?.name ?? skillCmd.matches[0].name);
                return;
              }
            }
            if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
              const el = e.currentTarget;
              const edge = e.key === "ArrowUp" ? !el.value.slice(0, el.selectionStart).includes("\n") : !el.value.slice(el.selectionEnd).includes("\n");
              const step = edge ? recallStep(ownMessages(useStore.getState().threads[bot.id]?.rows ?? []), recall.current, draft, e.key === "ArrowUp" ? "up" : "down") : null;
              if (step) { e.preventDefault(); recall.current = step.state; setDraft(bot.id, step.text); return; }
            }
            if (enterSends(e, enterMode, touchKeyboard()) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              recall.current = null;
              void send();
            }
          }}
          aria-autocomplete="list"
          aria-controls={mentions.open ? mentions.listId : undefined}
          aria-activedescendant={mentions.activeId}
        />
        <button
          type="button"
          className={`icon-btn composer-mic is-${dictation.state}`}
          aria-label={micLabel}
          title={micLabel}
          aria-pressed={dictation.state === "recording"}
          disabled={dictation.state === "transcribing" || inCall}
          onClick={() => {
            // One tap starts, one tap (or ✓ in the bar below the text) ends: no holding the finger down.
            if (dictation.state === "idle") { try { navigator.vibrate?.(10); } catch { /* no vibration API */ } }
            micToggle();
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {dictation.state === "transcribing" ? <Spinner size={18} /> : <Icon name="mic" size={19} />}
        </button>
        <button type="button" className={`composer-action ${action.cls}`} aria-label={action.label} title={action.label} onClick={action.run} disabled={action.disabled}>
          <Icon name={action.icon} size={19} />
        </button>
        {dictation.state !== "idle" && <DictationBar state={dictation.state} level={dictation.level} silenceMs={silenceMs} liveText={liveDictation} onCancel={cancelDictation} onDone={dictation.stop} />}
      </div>
      {length.showCounter && (
        <p id={`composer-count-${bot.id}`} className={`composer-count${length.over ? " is-over" : ""}`}>
          {length.over
            ? t("composer.tooLong", { n: fmtCount(length.chars), max: fmtCount(MAX_MESSAGE_CHARS) })
            : t("composer.charCount", { n: fmtCount(length.chars), max: fmtCount(MAX_MESSAGE_CHARS) })}
        </p>
      )}
      {dragging && (
        <div className="composer-drop" aria-hidden="true">
          <Icon name="clip" size={18} /> {t("composer.drop")}
        </div>
      )}
    </div>
  );
}
