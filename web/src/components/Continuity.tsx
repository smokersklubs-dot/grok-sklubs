import { useState, useEffect } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { useT, intlLocale } from "../i18n";
import "../styles/continuity.css";

type Item = {
  id: string;
  bot: string;
  thread: number;
  title: string;
  note: string;
  updated: number;
  rev: number;
  state: string;
  next: string;
  reason: string;
  proof: string;
  due: number | null;
  draft: string | null;
  resume: number | null;
  checked: number | null;
  queue: string | null;
  stale: boolean;
};
type Waiting = {
  bot: string;
  thread: number;
  seq: number;
  at: number;
  count: number;
  entries: { id: number; kind: string; at: number; text: string; held: boolean; canRun: boolean }[];
};
type Feed = { items: Item[]; queues: Waiting[]; scheduler: boolean };
type Log = {
  decisions: { thread: number; seq: number; at: number }[];
  entries: { state: string; note: string; seq: number | null; at: number }[];
  files: { seq: number; paths: string[]; missing: string[]; empty: string[] }[];
};
const stamp = (ms: number) =>
  new Date(ms).toLocaleString(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const inputDate = (ms: number | null) =>
  ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
const parseDate = (v: string, original: number | null) =>
  v === inputDate(original) ? original : v ? new Date(v).getTime() : null;
function go(bot: string, thread: number, seq = 0) {
  const s = useStore.getState();
  if (thread) {
    s.jumpTo(bot, thread);
    s.openThreadPanel(bot, thread);
  } else if (seq) s.jumpTo(bot, seq);
  else s.selectBot(bot);
}
export function useContinuity() {
  const account = useStore((s) => s.user?.id);
  const tasks = useStore((s) => s.tasks);
  const [snapshot, setSnapshot] = useState<{ account: string; data: Feed }>();
  const [tick, reload] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!account) return;
    const c = new AbortController();
    let version = 0;
    async function read() {
      const n = ++version;
      try {
        const data = await api<Feed>("GET", "/continuity", undefined, c.signal, account);
        if (!c.signal.aborted && n === version && account) {
          setSnapshot({ data, account });
          setError("");
        }
      } catch (e) {
        if (!c.signal.aborted && n === version) setError(errText(e));
      }
    }
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, 30000);
    return () => {
      clearInterval(timer);
      c.abort();
    };
  }, [account, tasks, tick]);
  const data = snapshot?.account === account ? snapshot?.data : undefined;
  async function save(path: string, b: object) {
    if (!account || useStore.getState().user?.id !== account) throw Error("Session changed");
    try {
      await api("POST", "/continuity/" + path, b, undefined, account);
    } finally {
      if (useStore.getState().user?.id === account) {
        reload((v) => v + 1);
        void useStore.getState().loadTasks();
      }
    }
  }
  return { data, save, account, error, retry: () => reload((v) => v + 1) };
}
type Context = ReturnType<typeof useContinuity>;
export function useTaskLabel() {
  const l = useT();
  return (v: Item) => {
    if (v.checked) return l("follow.Verified");
    if (v.state === "done") return l("follow.CheckResult");
    if (v.reason) return l("follow.Blocked");
    if (v.state === "needs_input") return l("follow.NeedsYourInput");
    if (v.resume) return v.resume > Date.now() ? l("follow.Scheduled") : l("follow.CheckSchedule");
    if (v.queue === "running") return l("follow.Running");
    if (v.queue === "pending") return l("follow.Queued");
    if (v.stale || v.queue) return l("follow.CheckProgress");
    return l("follow.Open");
  };
}
function Queue({ q, ctx }: { q: Waiting; ctx: Context }) {
  const l = useT();
  const name = useStore((s) => s.bots[q.bot]?.name);
  const [chosen, setChosen] = useState<{ id: number; action: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function apply() {
    if (!chosen || busy) return;
    setBusy(true);
    setError("");
    try {
      await ctx.save("queue/" + chosen.id, { action: chosen.action });
      setChosen(undefined);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="follow-queue">
      <summary>
        {name} · {q.count} {l("follow.Waiting")} · {stamp(q.at)}
      </summary>
      <p>{q.seq ? l("follow.ADecisionIsPendingPrivateRequestsO") : l("follow.ReviewEachRequestBeforeContinuing")}</p>
      <button className="btn" onClick={() => go(q.bot, q.thread, q.seq)}>
        {q.seq ? l("follow.ViewDecision") : l("follow.ViewChat")}
      </button>
      {error && <p role="alert">{error}</p>}
      <ol>
        {q.entries.map((e) => (
          <li key={e.id}>
            <small>
              {e.kind === "bot" ? l("follow.BotRelay") : l("follow.YourRequest")} · {stamp(e.at)}
            </small>
            <p>{e.text || l("follow.EarlierConversation")}</p>
            {chosen?.id === e.id ? (
              <div className="follow-actions">
                <b>{chosen.action === "resume" ? l("follow.ResumeJustThisRequest") : l("follow.DismissWithoutRunning")}</b>
                <button disabled={busy} className="btn" onClick={apply}>
                  {l("follow.Confirm")}
                </button>
                <button disabled={busy} className="btn" onClick={() => setChosen(undefined)}>
                  {l("follow.Cancel")}
                </button>
              </div>
            ) : (
              <div className="follow-actions">
                {e.canRun && (
                  <button className="btn" disabled={busy} onClick={() => setChosen({ id: e.id, action: "resume" })}>
                    {l("follow.Resume")}
                  </button>
                )}
                <button className="btn" disabled={busy} onClick={() => setChosen({ id: e.id, action: "dismiss" })}>
                  {l("follow.RemoveFromQueue")}
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
export function TodayFollow() {
  const ctx = useContinuity();
  return <Follow ctx={ctx} today />;
}
export function Follow({ ctx, today = false }: { ctx: Context; today?: boolean }) {
  const l = useT(),
    data = ctx.data;
  const attention =
    data?.items.filter(
      (t) =>
        !t.checked &&
        (t.state !== "working" || t.reason || (t.stale && !t.resume) || (t.due && t.due < Date.now() + 86400000)),
    ) ?? [];
  const scheduled = data?.items.filter((t) => t.resume).sort((a, b) => a.resume! - b.resume!)[0];
  const urgent = attention.filter((t) => t.due && t.state !== "done").sort((a, b) => a.due! - b.due!)[0];
  if (ctx.error)
    return (
      <div className="follow" role="alert">
        {ctx.error}{" "}
        <button className="btn" onClick={ctx.retry}>
          {l("follow.Retry")}
        </button>
      </div>
    );
  if (!data || (!attention.length && !data.queues.length && !scheduled)) return null;
  return (
    <section className="follow">
      <div className="follow-actions">
        <strong>{l("follow.TaskFollowUp")}</strong>
        {today && (
          <button className="btn" onClick={() => useStore.getState().setView("tasks")}>
            {l("follow.ViewTasks")}
          </button>
        )}
      </div>
      {!!attention.length && (
        <p>
          {attention.length} {l("follow.ToReview")} · {attention.filter((t) => t.stale && !t.resume).length}{" "}
          {l("follow.UnchangedForH")}
        </p>
      )}
      {urgent && (
        <p>
          {l("follow.Due")} · {stamp(urgent.due!)} · {urgent.title}
        </p>
      )}
      {scheduled && (
        <p>
          {l("follow.Scheduled")} · {stamp(scheduled.resume!)} · {scheduled.title}
        </p>
      )}
      {data.queues.map((q) => (
        <Queue key={q.bot + "-" + q.thread} q={q} ctx={ctx} />
      ))}
    </section>
  );
}

export function TaskFollow({ v, ctx }: { v: Item; ctx: Context }) {
  const l = useT();
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(v.rev);
  return (
    <details
      className="follow-detail"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) setRev(v.rev);
      }}
    >
      <summary>
        {v.resume
          ? l("follow.ResumeOn") + stamp(v.resume)
          : v.checked
            ? l("follow.VerifiedResult")
            : v.reason || v.next || (v.due && l("follow.DueDate") + stamp(v.due)) || l("follow.NextStepsAndActivity")}
      </summary>
      {open && <TaskPlan key={rev} v={v} ctx={ctx} reopen={setRev} />}
    </details>
  );
}
function TaskPlan({ v, ctx, reopen }: { v: Item; ctx: Context; reopen: (n: number) => void }) {
  const l = useT();
  const [base] = useState(v);
  const [next, setNext] = useState(v.next),
    [due, setDue] = useState(inputDate(v.due)),
    [resume, setResume] = useState(inputDate(v.resume));
  const [proof, setProof] = useState(""),
    [note, setNote] = useState(""),
    [kind, setKind] = useState("decision");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [log, setLog] = useState<Log>();
  const project = useStore((s) => s.sections.find((p) => p.id === s.bots[v.bot]?.sectionId));
  const changed = v.rev !== base.rev || v.updated !== base.updated;
  useEffect(() => {
    const c = new AbortController();
    api<Log>("GET", "/continuity/tasks/" + v.id, undefined, c.signal, ctx.account).then(
      (x) => {
        if (!c.signal.aborted) setLog(x);
      },
      (e) => {
        if (!c.signal.aborted) setError(errText(e));
      },
    );
    return () => c.abort();
  }, [v.id, v.rev, ctx.account]);
  async function save(action: string) {
    if (busy || changed) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (action === "project") {
        await ctx.save("project/" + v.bot, { kind, text: note, project: project?.id });
        setNote("");
      } else {
        await ctx.save("tasks/" + v.id, {
          action,
          rev: v.rev,
          updated: v.updated,
          ...(action === "verify" ? { proof } : { next, due: parseDate(due, v.due), resume: parseDate(resume, v.resume) }),
        });
        reopen(v.rev + 1);
      }
      setMessage(l("follow.Saved"));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  const stages: Record<string, string> = {
    plan: l("follow.Plan"),
    scheduled: l("follow.Scheduled"),
    working: l("follow.Progress"),
    needs_input: l("follow.NeedsInput"),
    done: l("follow.ResultReported"),
    verified: l("follow.VerifiedByYou"),
    draft: l("follow.Brief"),
    step: l("follow.Action"),
    blocked: l("follow.BlockedDate"),
    queued: l("follow.Queued"),
    interrupted: l("follow.Interrupted"),
  };
  return (
    <div className="follow-grid">
      {!v.checked && v.state !== "done" && !!log?.decisions?.length && (
        <details className="follow-queue">
          <summary>{l("follow.BeforeResume")} · {log.decisions.length}</summary>
          <div className="follow-actions">
            {log.decisions.map((d) => (
              <button type="button" className="btn" key={d.seq} onClick={() => go(v.bot,d.thread,d.seq)}>
                {l("follow.ViewDecision")} · {stamp(d.at)}
              </button>
            ))}
          </div>
        </details>
      )}
      {v.reason && <p role="status">{v.reason}</p>}
      {v.proof && (
        <p>
          {v.checked ? l("follow.VerifiedByYou") : l("follow.BotReportedResult")} · {v.proof}
        </p>
      )}
      {v.draft && (
        <details>
          <summary>{l("follow.PreparationBrief")}</summary>
          <p>{v.draft}</p>
        </details>
      )}
      <div className="follow-actions">
        <button className="btn" onClick={() => go(v.bot, v.thread)}>
          {l("follow.ViewChat")}
        </button>
        {log?.files.map((f) => (
          <button key={f.seq} className="btn" onClick={() => go(v.bot, v.thread, f.seq)}>
            {l("follow.ConversationFiles")} · {f.paths.join(", ")}
          </button>
        ))}
      </div>
      {log?.files.map((f) =>
        f.missing.length || f.empty.length ? (
          <p key={f.seq} role="alert">
            {l("follow.CheckFiles")} · {[...f.missing, ...f.empty].join(", ")}
          </p>
        ) : null,
      )}
      {!v.checked && v.state !== "done" && (
        <>
          <label>
            {l("follow.NextStep")}
            <textarea rows={2} maxLength={500} value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          <div className="follow-times">
            <label>
              {l("follow.DueDateDate")}
              <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <label>
              {l("follow.ResumeOnce")}
              <input
                type="datetime-local"
                disabled={!ctx.data?.scheduler || v.state !== "working"}
                value={resume}
                onChange={(e) => setResume(e.target.value)}
              />
            </label>
          </div>
          <small>{l("follow.LocalTimeResumingStartsOneBotTurnA")}</small>
          <div className="follow-actions">
            <button className="btn" disabled={busy || changed || (!!resume && !next.trim())} onClick={() => save("plan")}>
              {resume ? l("follow.ScheduleResume") : v.resume ? l("follow.CancelResume") : l("follow.Save")}
            </button>
            {resume && (
              <button className="btn" onClick={() => setResume("")}>
                {l("follow.ClearTime")}
              </button>
            )}
          </div>
        </>
      )}
      {!v.checked && (
        <details>
          <summary>{l("follow.ConfirmTheResult")}</summary>
          <label>
            {l("follow.WhichDeliverableDidYouVerify")}
            <input value={proof} maxLength={500} onChange={(e) => setProof(e.target.value)} />
          </label>
          <button className="btn" disabled={!proof.trim() || busy || changed} onClick={() => save("verify")}>
            {l("follow.ConfirmAndComplete")}
          </button>
        </details>
      )}
      {project && (
        <details>
          <summary>
            {l("follow.ProjectMemory")} · {project.name}
          </summary>
          <label>
            {l("follow.ForTheBotsInThisProject")}
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="decision">{l("follow.DecisionAndReason")}</option>
              <option value="preference">{l("follow.Preference")}</option>
              <option value="expertise">{l("follow.Expertise")}</option>
            </select>
          </label>
          <textarea
            aria-label={l("follow.ProjectNote")}
            maxLength={700}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button className="btn" disabled={!note.trim() || busy || changed} onClick={() => save("project")}>
            {l("follow.ShareWith")} {project.name}
          </button>
        </details>
      )}
      {!!log?.entries.length && (
        <details>
          <summary>
            {l("follow.History")} · {log.entries.length}
          </summary>
          {log.entries.map((e, i) => (
            <p key={i}>
              <small>
                {stamp(e.at)} · {stages[e.state] ?? e.state}
              </small>{" "}
              {e.note}
            </p>
          ))}
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {changed && (
        <p>
          {l("follow.TaskHasChanged")}{" "}
          <button className="btn" onClick={() => reopen(v.rev)}>
            {l("follow.Reload")}
          </button>
        </p>
      )}
    </div>
  );
}
