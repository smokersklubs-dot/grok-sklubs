import { pausedRoutineRun, approvalNotes, parkedRoutineWait, parkedRoutineResume, parkedApprovalSucceeded, retireUnverifiedParkedApproval } from "./routine-approval-state.js";
import { judgeNative, judgeExactRemote, exactRemoteFence, exactRemoteGrantCurrent, hasExactRemote } from "./remote-authorization.js";
import { parallelSafe } from "./parallel-safe.js";
export { parallelSafe, PARALLEL_SAFE } from "./parallel-safe.js";
import { permittedRemote, scopeWorkshopTurn, workshopAppsAllowed, workshopStopped, type WorkshopScope } from "../artifacts/actions.js";
import { tell, pushOutcome, noteCheckinOutcome } from "./turn-events.js";
export { onTurnEvent, tell, type TurnEvent } from "./turn-events.js";
import { originOf, ruleScopeOf, runScopeOf, spendKeyOf } from "./turnscope.js";
import { clearLive, emit, getLive, setLive } from "../bus.js";
import { ownerAnswered } from "./reviewbreaker.js"; import { floorClears, type FloorPass } from "../floorrule.js";
import { userBlocks } from "../attachmentpreviews.js";
import { browserAvailable, computerKind, screen, shellAvailable, shellOnHost } from "../computer.js";
import { config } from "../config.js";
export type { Trigger } from "./turn-request.js";
import { methodForTurn } from "./appmethods.js";
import { type Trigger, interruptedTrigger, threadOf, startsTainted, triggerMessage, needsWorkReport, missingReportText, noteMissingReport } from "./turn-request.js";
import { setRelayAsker } from "../egress.js";
import { connectors } from "../connectors.js";
import { startPages, purgeExpiredPages, noteResumed, readContext, forgetPages, readInstructions, checkReadReport } from "./navigation.js";
import { MEMORY_SECRET_REFUSAL } from "./sensitive.js";
import { memoryReceipt, prepareMemory, memoryBlock, readsSomething, type MemoryRequest } from "./memoryproof.js";
import { prepareNativeCommand, cpuReceipt, takeNativeCommand } from "./cpucommand.js";
import { replyTokensForContext } from "../llm/outputlimits.js";
import { defaultModelRef, modelAvailable, modelLabel, ProviderError, resolveModel, validateToolInput, type TurnResult, type Block, type ChatMessage, type Effort, type TextBlock, type ToolResultBlock, type ToolSpec, type ToolUseBlock } from "../llm/index.js";
import { automaticFreeBackups, freeQuotaDelay, freeRelayNotice, freeRouteCooldown, freeUnavailableDelay, pauseFreeRoute } from "../free-model-relay.js";
import { noteModelSwitch } from "../modelswitches.js";
import { tr } from "../i18n.js";
import { imageServiceFor } from "../mediakeys.js"; // audit OGAI: the account's own picture key counts too
import type { ActivityKind, Attachment } from "../shared.js";
import { Caption, StreamingRow } from "./streaming-row.js";
import { recordPeerReview } from "./reviewproof.js";
export { Caption, StreamingRow };
import { activeTurns, approvals, audit, botQueue, bots, clip, type QueuedWork, history, laneKey, newId, paused, policies, rows, redactSecrets, rowScope, settings, users, type BotRecord, type UserRecord } from "../store.js";
import { aliasLane, laneBusy, laneOf, laneWaiting, MAIN_LANE, rowThread, schedule, threadLane } from "./lanes.js"; import { LaneMap, LaneSet } from "./lanemap.js"; import { acquire, releaseLane } from "./turnlocks.js";
import { runs } from "../routines.js"; import { takenOverAt } from "../routinepacing.js";
import { missionModeForSpend, MONITOR_TOOLS } from "../routine-missions.js"; import { managedRunNeedsGuardedModel, missionRunFenced, staleEndReview, tagMissionRun } from "./mission-turn-fence.js";
import { overBudget, record, setActorHook } from "../usage.js"; import { recordCut } from "./cutcalls.js";
import { botEmail } from "../botmail.js";
import { compactIfNeeded } from "./memory.js";
import { turnEnded, turnStarted } from "../snapshots.js";
import { EngineTimeout, engineOf, engineTurnOf, isEngineRef, isEngineTimeout, runEngineTurn, stopLeftoverEngine, type EngineOutcome } from "./engine.js";
import { memberPrefsNote, offersMemberPrefs } from "../memberprefs.js"; import { buildSystemPrompt } from "./prompt.js"; import { checkHelperReport } from "./helperformat.js"; import { noteRoomTurn } from "../roomusage.js"; import { maybeProposeSkill } from "./skillpass.js"; import { stampLine } from "./turnstamp.js"; import { reportLanguageFor, takeRoutineFailure } from "./routineframe.js"; import { noteToolForReceipt, postReceipt } from "./receipt.js"; import { flagClaimsAfterTool, flagClaimsInReply } from "./facttools.js"; import { nativeRoute } from "../nativesearch.js"; import { compactAtTokensFor } from "./compactlines.js";
import { appsAllowed, effectiveDisabledGroups } from "./permission-presets.js"; import { capParts, overTimeBudget, shrinkImages } from "./turnbudget.js"; import { appEnvelope, coerceForApp } from "./appenvelope.js"; import { helperFinished } from "./askrules.js";
import { hostOf, hostsIn, userLinkHint } from "./links.js"; export { hostOf, hostsIn }; import { drainSteering, recoverNotes, steer } from "./steering.js"; import { isCancelledJob, reportedStop } from "./stopcommand.js"; import { autoObservations, endAuto, ensureUnattended, markAtLimit, noteAutoObservation, takeAuto, wasAtLimit } from "./autocontinue.js"; import { maybeEndCheck } from "./endcheck.js"; import { maybeChecklist } from "./routinechecklist.js"; import { holdForBurst } from "./chatburst.js"; import { draftField } from "./draftedit.js"; import { branchContext } from "./editmessage.js"; import { linkNudge, noteOpened } from "./linknudge.js"; import { appError, markOpening, markOutside, noteSources, noteTool, OUTSIDE_NOTE, type Seen } from "./outsidemark.js"; import { noteCommand, taintVerdict } from "./taintguard.js";
import { deliverCounted as deliverBotMessage, settleAsk, type AskRoute } from "./team.js"; // L53: a helper's report counts against the bot-to-bot breaker
import { noteDiskTrouble } from "../disk.js";
import { builtinTools, higgsfieldFor, videoRoute, type BuiltinTool, type ToolOutput } from "./tools.js";
import { videoService } from "../video.js";
import { nativeToolsFor, runNativeTool, type Risk } from "../native/tools.js";
import { localTools } from "../localtools.js";
import { accounts as nativeAccounts } from "../native/accounts.js";
import { onlyPhones, devices as relayDevices } from "../relay.js";
/** "My computer" tools a phone cannot serve (relay protocol 1.2): hidden when every linked device is a phone. */
const PHONE_LESS = new Set(["my_command", "my_command_output", "my_command_stop", "my_vault_fill", "my_window_focus", "my_files", "my_file_read", "my_file_write", "my_file_trash"]);
import { errorDetail, LoopGuard, loopStopText, modelChain, repeatLimit, retryBudget, retryWait, sleep, type LoopStop } from "./reliability.js"; import { backupVerdict, nextBackupIndex, nextFreeBackupIndex, promoteBackup, rememberToolMismatch, turnHasImages, warmBackups } from "./backupmodels.js"; import { answered, restAndTell, simpleCause, skipRetries, startOnBackup } from "./primaryrest.js"; // L60
import { forgetCall, isParked, noteMessageBehindApproval, parkApproval, parkedOf, parkedResume, rememberCall } from "./approval-wait.js"; import { crashOf, guardTurn } from "./crashguard.js";
import { appWriteAsk, authorize, external, groundable, withoutQuote, type Decision } from "./authorize.js";
import { actionHashFor, executions, markUncertain, outcomeUnknown, noteOutcome } from "./executions.js"; import { rememberAction, repeatedAction } from "./sameaction.js"; import { promiseNudge } from "./promises.js"; import { gt } from "./guardtext.js"; import { AutoModelUnavailable, withQualifiedWorkModel } from "./workmodel.js"; import { closeRoutineThread, openRoutineThread } from "./routinethread.js"; import { beginUnprotected, clearUnprotected, clearUnprotectedMarkers, closeCutReplies, closeInterruptedSteps, endUnprotected, holdAfterRestart, RESTART_CHECK_TEXT, safePoint, settleCutApprovals } from "./restartguard.js";
import { QUOTE_ARG, QUOTE_SCHEMA } from "./grounding.js";
import { bgTaskHooks, bgTasks } from "./bgtasks.js";
import type { Grant } from "../shared.js";
import { activeScope, beginScope, endScope, overCheckpoint, raiseCheckpoint, resetScope, scopeKey } from "./spend.js";
import { addJournal } from "../journal.js";
import { bindCall } from "./bind.js";
import { rules, type RuleScope } from "../rules.js";
import { q, db } from "../db.js";
import { persistLinkedQueue } from "./mission-queue-link.js";
import { missionTaskWakeAllowed } from "./mission-supervisor-tools.js";
import { beginWorkflowReceipt,finishWorkflowReceipt } from "../workflow-result-runtime.js";
import { nativeTextResult } from "../connector-structured-result.js";
import { markAskHistoryStored, type AskReceiptScope } from "./ask-receipts.js";
import { createGoal, goalAfterTurn, goalCommand, goalNote, goalPromptTrigger, goals, startRound, type GoalRecord } from "./goals.js";
import { checkpoints } from "./spend.js";
import { goalForTrigger, ownerTranscript } from "./decision-context.js";
import { priorityForOrigin } from "./mission-resource-policy.js";
import { reportWakeAllowed } from "./mission-reporting-runtime.js";
import { compactHistory, compactIfLong, contextWindowOf, prepareMessages, turnContextTokens } from "./context.js";
import { jobs, setJobBlocked, setJobWaker, startJobWatch } from "../jobs.js";
import { engineBlock, hostedMode, isHostedStop, isPlanLimit, operatorBlock, operatorPaid, postStopNotice } from "../hosted.js";
import { pauses } from "../pauses.js";
import { emailUnverified, unverifiedText } from "../publicsignup.js";
import { blockingCap, capCard, caps as usageCaps, clearTurn, cm, markTurn, noteAttended, noteSkip, skipText, turnAttended } from "../usagecaps.js";
import type { CapStateView } from "../shared.js";
import { noteTurnFailure } from "../sentinel/signals.js";
import { handleFailure, noteFallback, noteTurnOk } from "./failures.js"; import { blockedSummary, blockedToolOutput, postBusyNotice } from "./computerblock.js";
import { attendedTrigger } from "./attended.js"; import { prepareMeaningRecall } from "./semanticrecall.js"; import { TELEPHONY_TOOLS, telephonyOffered } from "../telephony/tools.js"; // usage caps: moved out of this file; recall by meaning (option)
export { attendedTrigger };
import { confirmProbe } from "./quotaprobe.js"; import { closedHere, keepWhose, openHere, outsiderHere, outsiderOf, withoutIdentity, type Outsider } from "./outsiders.js";
import { holdForLimit, limitNote, noteLimitFallback, subLimitFor, waitForSubscription } from "./sublimit.js"; import { holdNoBrain } from "./heldfirst.js"; import { planGate, planModeOn } from "./planmode.js"; import { noteStopped } from "./stoprecap.js"; import { feedbackNote, turnNotes } from "./turnnotes.js"; import { afterEngineTimeout } from "./timeoutresume.js"; // L59 L79 L63 L72
import { callSignal, EngineGone, endWatch, isWatchStop, takeSwitch, TurnStalled, watchKind, watchNextModel, watchOutput, watchTool, watchTurn, watchWait, type WatchHandle } from "./watch.js";

/** A skill the user asked for with "/skill <name>" in the composer. */
export interface ForcedSkill { name: string; body: string; from?: string }
/** Someone of a workspace who wrote to a bot they do not own (wave 6). */
export interface MemberAuthor { id: string; name: string; role: string; workspace: string }
/** Bot API (botapi.ts): an outside program that wrote through one of the owner's API keys (its id and the name the owner gave it). */
export interface ApiAuthor { keyId: string; name: string }

/** Who started the turn a bot is running now (a workspace member, or null for the owner): usage lines carry it. */
const actors = new LaneMap<string>(); // lanes.ts: per running turn
export const actorOf = (botId: string): string | null => actors.get(botId) ?? null;
setActorHook(actorOf);

/** Everything needed to continue a turn that stopped to ask the user for permission. */
export interface PausedTurn {
  workshop?: WorkshopScope;
  directRequest?: { id: string; name: string };
  memoryRequest?: MemoryRequest; askedPeer?: boolean; // wrote to a teammate in this turn (reviewproof.ts)
  unseenRead?: boolean;
  system: string;
  methodBrief?: string;
  tools: ToolSpec[];
  modelRef: string;
  pending: ToolUseBlock[];
  results: ToolResultBlock[];
  /** Persisted with paused batches; marked only when their results enter native history. */
  askReceipts?: AskReceiptScope[];
  stepSeq: Record<string, number>;
  generation: number;
  approvalId: string;
  routineApprovalFailed?: boolean;
  /** Strict remote request is not editable on its approval card. */
  remoteApprovalBound?: boolean;
  depth: number;
  endTurn: boolean;
  tainted?: boolean;
  /** Web hosts already read in this turn (see Turn.hosts). */
  hosts?: string[];
  /** Addresses an app gave in this turn (see Turn.appUrls). */
  appUrls?: string[];
  /** The thread the turn works in (0 or absent: the main chat). */
  thread?: number;
  /** What started the turn (Turn.origin) and the spend scope it bills to. */
  origin?: string;
  spendKey?: string;
  /** The turn answers a message from a phone channel: its reply goes back there after an approval too. */
  channel?: "telegram";
  ruleScope?: RuleScope;
  /** The turn answers a bot that waits for it (Turn.ask). */
  ask?: AskRoute;
}

/**
 * `destructive`: the tool server annotated it `destructiveHint: true` (only ever used to ADD an "irreversible" warning).
 * `command`: a tool of a local tool server started by a command on this bot's own computer (localtools.ts).
 */
export interface RemoteTool { connectorId: string; connectorName: string; remoteName: string; readOnly: boolean; destructive?: boolean; command?: boolean; native?: { accountId: string; risk: Risk; label: string } }

export interface Turn {
  /** Internal single-use workflow connector approval, never supplied by a model or client. */
  workflowNativeWrite?: import("../workflow-connector-write.js").NativeWorkflowGuard;
  workshop?: WorkshopScope;
  memoryRequest?: MemoryRequest; askedPeer?: boolean; // wrote to a teammate in this turn (reviewproof.ts)
  cpuCommand?: ToolUseBlock;
  cpuPages?: ToolUseBlock[];
  scheduledWork?: boolean;
  /** Subscription conversations for a Bot API key or workspace member have their own history. */
  engineCaller?: string; /** The conversation is with someone outside (outsiders.ts), whatever started this turn. */ outside?: Outsider | null;
  bot: BotRecord;
  user: UserRecord;
  system: string;
  methodBrief?: string;
  tools: ToolSpec[];
  modelRef: string;
  depth: number;
  signal: AbortSignal;
  generation: number;
  builtin: Map<string, BuiltinTool>;
  /** App tools: from connectors, or from a built-in app account (`native`: the account and how risky the action is). */
  remote: Map<string, RemoteTool>;
  /** How often each exact call was made this turn, to stop a bot going round in circles. */
  repeats: Map<string, number>;
  spoke: boolean;
  lastText: string;
  /**
   * Set once the bot has read something from outside (a web page, search results, an app), or when the
   * turn started from outside content. From then on it asks before changing anything in an app, even when
   * trusted, and before anything that would carry what it read further (see taintguard.ts).
   */
  tainted: boolean;
  /** Web hosts the user named or the bot already read in this turn: opening another one after outside content asks first. */
  hosts: Set<string>;
  /**
   * Exact addresses an app returned in this turn (e.g. a finished video). Saving one of those is not a way to
   * send anything out: the app chose the address, not the bot.
   */
  appUrls: Set<string>;
  /** The links this turn's results gave (outsidemark.ts): an address the bot composed may carry information, a link does not. */
  seen?: Seen;
  /** The thread this turn answers in (0: the main chat). Its model history is the thread's own. */
  thread: number;
  /** The model ended after its last tool without returning a report. */
  missingReport?: boolean;
  /** Number of tool calls run during this turn. */
  toolsRun?: number;
  /** A routine's turn: at the step limit it carries on once by itself instead of waiting for "Continue". */
  autoContinue?: boolean;
  /** Set by the loop guard: why the turn stopped (see LoopGuard). */
  loopStop?: LoopStop;
  guard?: LoopGuard;
  /**
   * What started the turn: "user" (the user's own message, typed or said), "routine", "bot", "system", "nudge",
   * "resume". Some tools (the user's own files) only work in a turn the user started.
   */
  origin?: string;
  /** The spend scope this turn bills to (spend.ts). */
  spendKey?: string;
  routineApprovalFailed?: boolean;
  /** The message that started it came from a phone channel (its reply goes back there, even after an approval). */
  channel?: "telegram";
  /** The routine (and its kind) that started the turn: rules tied to it apply (rules.ts). */
  ruleScope?: RuleScope;
  /** Another bot waits for this turn's answer (bot_message with wait): its last words go back to it (team.ts settleAsk). */
  ask?: AskRoute;
  /** Goal mode: the active goal of the conversation this turn runs in (goals.ts). */
  goalId?: string;
  /** The turn ended on something only the user can answer (a question, a card to fill in): a goal waits for them. */
  waitsUser?: boolean;
  /** In-turn compaction already failed once in this turn: not tried again at every step. */
  compactFailed?: boolean;
}

// ── Per-bot lanes (lanes.ts): up to 3 turns at once, one per thread; each lane's state below is keyed by its lane ──
const controllers = new LaneMap<AbortController>();
/** Lanes whose running turn their owner started (origin "user"): only such a turn takes in words the owner types meanwhile. */
const ownTurns = new LaneSet();

export const isBusy = (botId: string) => laneBusy(botId);
/** Work queued for a bot that has not started yet (called from inside a running job). */
export const queuedBehind = (botId: string) => laneWaiting(botId);
/** The conversation a running turn of the bot answers in (the main chat first, 0), or null when no turn runs. */
export const runningThreadOf = (botId: string): number | null => { const l = controllers.lanesOf(botId); return l.length ? (l.find(([, t]) => t === 0) ?? l[0])[1] : null; };
/** The threads of every turn of this bot running now. */
export const runningThreads = (botId: string): number[] => controllers.lanesOf(botId).map(([, t]) => t);

/** Runs a job after everything already queued in its lane (default: the main chat). Lanes and bots run side by side. */
export function inQueue<T>(botId: string, job: () => Promise<T>, lane = MAIN_LANE): Promise<T> { return schedule(botId, lane, job); }

/**
 * Queues a turn. The trigger is written to disk first (bot_queue), so work waiting behind a long turn survives a restart:
 * it runs again in order then (replayQueue), and a job that already ran is never run twice. Same idea as SuperBot's
 * persisted job status (superbot server/src/db.rs, runner.rs:368-381).
 */
import { captureTurn, scheduleCurrent } from "../tasktracking.js";
import { endReviewIsStale, markDeferred, waitForReview, releaseDeferred } from "../continuityqueue.js"; import { onceOnly } from "./sendguard.js";
export function enqueue(botId: string, trigger: Trigger, onPersisted?: (id: number) => void) {
  trigger = tagMissionRun(trigger);
  const id = onPersisted ? persistLinkedQueue(db,()=>botQueue.add(botId,trigger),onPersisted) : botQueue.add(botId,trigger);
  scheduleStoredTurn(id, botId, trigger);
}

/** Schedule an already committed native queue row without inserting it a second time. */
export function scheduleStoredTurn(id: number | null, botId: string, trigger: Trigger) {
  if (id !== null) {
    if (liveJobs.has(id)) return;
    liveJobs.add(id); jobOf.set(trigger, id);
  }
  void inQueue(botId, () => runQueued(id, botId, trigger), laneOf(botId, trigger)).catch(() => {});
}

/** Queue rows this server process holds in memory (queued, running or deferred): a replay never runs them a second time. */
const liveJobs = new Set<number>();
/** The queue row of each trigger in memory. */
const jobOf = new WeakMap<Trigger, number>();

/** The queue row of the turn each lane is running (marked done in the same instant its turn stops being "under way"). */
const runningJob = new LaneMap<number>();

async function runQueued(id: number | null, botId: string, trigger: Trigger) {
  if(isCancelledJob(id))return;
  // Fence delayed/recovered managed cycles and automatic continuations (mission-turn-fence.ts).
  if (missionRunFenced(botId, trigger)) { if (id !== null) { botQueue.done(id); liveJobs.delete(id); } return; }
  // "Pause": a paused bot starts nothing. Its work waits in the queue, in order, until it is resumed (or is let go, for
  // the kinds of work that have their own way back: routines, goal rounds, job ends). Checked right before the turn.
  if (isCancelledJob(id) || holdIfPaused(id, botId, trigger) || (holdNoBrain(id, bots.byId(botId), trigger) && (liveJobs.delete(id ?? -1), true))) return; // L63: cancelled by "Tout arrêter" (stopcommand.ts); L59 no model at all: kept (heldfirst.ts)
  // The bot's subscription is at its usage limit and it has no backup model: the work waits for it (sublimit.ts).
  if (holdForLimit(id, bots.byId(botId), trigger)) { liveJobs.delete(id!); return; }
  if (trigger.kind==="bot" && trigger.missionTask && !missionTaskWakeAllowed(botId,id,trigger.missionTask,trigger.continuation==="restart_after_action")) { if(id!==null){botQueue.done(id);liveJobs.delete(id);} return; }
  if (id !== null) botQueue.start(id);
  try { await runTurn(botId, trigger); } finally {
    if (id !== null) {
      botQueue.finish(id);
      // A deferred job stays in memory (deferredMember) until the owner's approval is settled.
      if (botQueue.status(id) !== "deferred") liveJobs.delete(id);
    }
  }
}

/** Why a running turn was stopped by "Pause" (agent/pause.ts), as the reason of its abort signal. */
export class BotPaused extends Error { constructor() { super("paused"); this.name = "BotPaused"; } }
const pausedStop = (signal: AbortSignal) => signal.aborted && signal.reason instanceof BotPaused;

/** Whether this bot is paused now (itself, its section, every bot of the account; a helper with its parent). */
export const isPaused = (bot: BotRecord) => bot.kind === "agent" && !!pauses.of(bot);

/** What a paused turn is told when its bot is resumed: the work it was doing goes on (agent/pause.ts). */
const PAUSE_CONTINUE_TEXT = "Your owner paused you in the middle of your last turn, and has now resumed you. Pick the work back up where you left off — check what is already done, do not redo it — and finish it, or say plainly where things stand.";

/**
 * A paused bot's work, as it comes up in its queue. A routine run is let go (recorded as skipped: a routine comes back on
 * its own next time), so is a goal round (the goal is paused; resuming the bot resumes it) and a job-end message (jobs.ts
 * sends it again once the bot is free). Everything else — the owner's and members' messages, Telegram, mail, other bots'
 * reports, approvals, "continue" — is set aside in its order (bot_queue status 'held') and runs when the bot is resumed.
 */
function holdIfPaused(id: number | null, botId: string, trigger: Trigger): boolean {
  const bot = bots.byId(botId);
  if (!bot || !isPaused(bot)) return false;
  const loc = users.localeOf(bot.userId);
  const drop = () => { if (id !== null) { botQueue.done(id); liveJobs.delete(id); } };
  if (trigger.kind === "routine") {
    if (trigger.runId) runs.finish(trigger.runId, "skipped", "The bot is paused: skipped.");
    drop();
    return true;
  }
  if (trigger.kind === "system" && trigger.goalRound) {
    const g = goals.byId(trigger.goalRound);
    if (g?.queued) goals.set(g, { queued: false });
    drop();
    return true;
  }
  if (trigger.kind === "system" && trigger.jobIds?.length) { jobs.unnotify(trigger.jobIds); drop(); return true; }
  if (id === null) { drop(); return true; }
  botQueue.hold(id);
  liveJobs.delete(id);
  if (trigger.kind === "user") rows.append(bot, { kind: "notice", tone: "info", text: tr(loc, "{bot} is paused: this message is kept and will be handled when it is resumed.", { bot: bot.name }) });
  bots.announce(bots.byId(botId));
  return true;
}

/**
 * The bot was resumed (agent/pause.ts): the work set aside while it was paused runs again, in its order, before anything
 * that comes after. Returns how many jobs were let go.
 */
export function releaseHeld(botId: string): number {
  // The turn "Pause" stopped picks up first; then everything else, in the order it came.
  const held = botQueue.heldFor(botId);
  const first = held.filter((r) => r.trigger.includes(JSON.stringify(PAUSE_CONTINUE_TEXT).slice(1, 60)));
  const list = [...first, ...held.filter((r) => !first.includes(r))];
  for (const row of list) botQueue.unhold(row.id);
  return runAgain(botId, list);
}
/** Queue rows that were set aside (paused, or waiting for the subscription: sublimit.ts) run again, in this order. */
export function runAgain(botId: string, list: QueuedWork[]): number {
  let n = 0;
  for (const row of list) {
    let trigger: Trigger | null = null;
    try { trigger = JSON.parse(row.trigger) as Trigger; } catch { /* unreadable: dropped below */ }
    if (!trigger || typeof trigger !== "object" || !("kind" in trigger)) { botQueue.done(row.id); continue; }
    liveJobs.add(row.id);
    jobOf.set(trigger, row.id);
    const t = trigger;
    void inQueue(botId, () => runQueued(row.id, botId, t), laneOf(botId, t)).catch(() => {});
    n++;
  }
  return n;
}

/** Whether a turn of this bot is running now. */
export const isRunning = (botId: string) => controllers.lanesOf(botId).length > 0;

/** What the model is told when the user forces a skill with "/skill <name>". */
function forcedSkillNote(skill: ForcedSkill): string {
  return `[The user asked you to follow your skill "${skill.name}"${skill.from ? ` (shared by ${skill.from})` : ""} for this. Follow its steps:]\n${clip(skill.body, 20_000)}`;
}

/** A user message: starts a turn, or — if the bot is already working — joins the turn in progress. */
/**
 * A message from someone of a workspace the bot is shared with (wave 6). It never joins a turn in progress (that turn
 * may be running on the owner's words), it starts its own careful turn, after whatever is queued.
 */
export function submitMemberMessage(bot: BotRecord, text: string, member: MemberAuthor, voice = false, thread = 0) {
  // Unlike the owner's, a member's message never makes the owner's open approvals lapse (it waits its turn instead).
  enqueue(bot.id, { kind: "user", text, voice, thread: thread || undefined, member });
}
/**
 * Bot API (botapi.ts): a message an outside program sent with one of the owner's API keys. Like a member's, it never joins
 * a turn in progress, never makes the owner's open approvals lapse (it waits for them, see runScopedTurn) and starts its
 * own careful turn, after whatever is queued. Its words are never the owner's: the row carries origin "api" (grounding.ts
 * typedByUser leaves it out) and the turn's origin is "api" (authorize.ts asks for every irreversible action).
 */
export function submitApiMessage(bot: BotRecord, text: string, author: ApiAuthor, thread = 0, goal?: string, attachments?: Attachment[]) {
  enqueue(bot.id, { kind: "user", text, thread: thread || undefined, api: author, ...(goal ? { goal } : {}), ...(attachments?.length ? { attachments } : {}) });
}
/** Member messages that arrived while the bot waited on its owner's approval: they run once that work is settled. */
const deferredMember = new LaneMap<Trigger[]>();

export function submitUserMessage(bot: BotRecord, text: string, voice = false, attachments: Attachment[] = [], channel?: "telegram", thread = 0, skill?: ForcedSkill, goal?: string) {
  // An approval that waits stays valid (approval-wait.ts): this message is kept for after the decision, and the chat says so.
  noteMessageBehindApproval(bot, thread, [...[...waiterBot].filter(([, b]) => b === bot.id).map(([id]) => id), ...[paused.get<PausedTurn>(laneKey(bot.id, thread))?.approvalId ?? ""].filter(Boolean)]);
  // The user spoke to this work: its spend checkpoint counts from here (spec 07 A5). A task's card reply resets the task.
  const task = bot.parentId ? bgTasks.byHelper(bot.id) : null;
  resetScope(bot.id, task ? scopeKey.task(task.id) : scopeKey.chat(thread));
  // Only a message for the same conversation (main chat or the same thread) joins the turn under way — and only a turn
  // the owner started: typed during a routine's, a teammate's or a system turn, it becomes the owner's own turn, next.
  // A running subscription CLI accepts text steering only. A new turn receives all
  // attachment paths and prepares its previews on the locked desktop.
  const needsDesktopFiles = attachments.length > 0 && isEngineRef(bot.model);
  const lane = laneKey(bot.id, thread); // lanes.ts: the turn of this conversation, if one runs
  if (!needsDesktopFiles && controllers.has(lane) && ownTurns.has(lane) && !paused.get(lane) && !isPaused(bot)) {
    steer(bot, lane, thread, text, attachments, async (words = text) => { const blocks = await userBlocks(bot.id, words, attachments); if (skill) blocks.push({ type: "text", text: forcedSkillNote(skill) }); return blocks; }); // L94: kept on disk (steering.ts)
    return;
  }
  holdForBurst(bot.id, { kind: "user", text, voice, attachments, channel, thread: thread || undefined, skill, ...(goal ? { goal } : {}) }, enqueue); // OpenClaw A6 (chatburst.ts)
}

/** Bots whose screen the user drove since their last turn: the next turn is told to look again first. */
const handedBack = new Set<string>();
export const noteHandBack = (botId: string) => { handedBack.add(botId); };

/** "Stop": every running turn of the bot ("stop all"), or one lane given as "bot~thread". `reason`: BotPaused for "Pause". */
export function interrupt(botId: string, reason?: Error) {
  const list = botId.includes("~") ? [controllers.get(botId)].filter((c): c is AbortController => !!c) : controllers.lanesOf(botId).map(([, , c]) => c);
  for (const c of list) { if (reason) c.abort(reason); else c.abort(); }
  return list.length > 0;
}


// ── Turn ─────────────────────────────────────────────────────────────────────
const text = (s: string): TextBlock => ({ type: "text", text: s });
export const activity = (t: Turn, kind: ActivityKind, detail?: string) => setLive(t.user.id, t.bot.id, { running: true, activity: { kind, detail, since: Date.now() }, awaiting: null });

/** Thrown to leave the normal turn path once a subscription tool has handled the turn. */
class EngineDone extends Error {}
const extraText = (blocks: Block[]) => blocks.filter((b) => b.type === "text").map((b) => `\n\n${(b as TextBlock).text}`).join("");

/** What the normal path does after a turn, for a turn a subscription tool handled. */
function finishEngineTurn(bot: BotRecord, user: UserRecord, trigger: Trigger, turn: Turn | null) {
  if (!turn) return;
  if(turn.spendKey?.startsWith("routine:")&&parkedRoutineWait(bot,turn.spendKey.slice(8),trigger.kind==="routine"))return;
  if (bot.parentId && turn.lastText && !bgTaskHooks.isTaskHelper(bot.id)) {
    const parent = bots.byId(bot.parentId);
    if (parent) deliverBotMessage(bot, parent, turn.lastText, turn.depth, turn.tainted);
  }
  if (trigger.kind === "system" && bot.primary) noteCheckinOutcome(user.id, turn.spoke);
  if (turn.lastText && (trigger.kind === "routine" || trigger.kind === "system" || (trigger.kind === "user" && trigger.channel === "telegram"))) tell({ type: "reply", bot, text: turn.lastText, runId: trigger.kind === "routine" ? trigger.runId : undefined });
  pushOutcome(bot, user, trigger, turn.lastText); maybeEndCheck(bot, trigger, turn, { taskHelper: bgTaskHooks.isTaskHelper(bot.id), asked: !!paused.get(bot.id) }, enqueue); maybeChecklist(bot, trigger, turn, { taskHelper: bgTaskHooks.isTaskHelper(bot.id), asked: !!paused.get(bot.id) }, enqueue); // same completion gate as API
}

/** A turn that was cut off can leave tool calls without results; close them so the transcript stays valid. */
function repairDangling(botId: string, generation: number, thread = 0): ToolResultBlock[] {
  const all = history.load(botId, generation, thread);
  const last = all[all.length - 1];
  if (!last || last.role !== "assistant") return [];
  return last.content.filter((b): b is ToolUseBlock => b.type === "tool_use").map((call) => ({
    type: "tool_result", toolUseId: call.id, isError: true,
    content: [text("This call was interrupted before it finished. Its result is unknown — check the current state before trying again.")],
  }));
}

export async function newTurn(bot: BotRecord, user: UserRecord, depth: number, signal: AbortSignal, forEngine = false, trigger?: Trigger): Promise<Turn> {
  const modelRef = bot.model || defaultModelRef();
  let nativeSearch = false;
  try { nativeSearch = resolveModel(modelRef, user.id).provider.id === "anthropic"; } catch { /* no provider yet: the turn will say so */ }
  const scope = trigger?.workshop;
  const appsOff = !appsAllowed(bot) || (!!scope && !scope.connectorId);
  // App tools: the account's connectors, and this bot's own local tool servers (started on its computer when needed).
  const remoteTools = appsOff ? [] : scope
    ? (await connectors.toolsFor(user.id, bot.id).catch(() => [])).filter(tool => permittedRemote(scope, tool))
    : [...await connectors.toolsFor(user.id, bot.id).catch(() => []), ...localTools.toolsFor(bot.id)];
  // Built-in app accounts (Gmail, Outlook, Slack…): one set of tools per signed-in account.
  const nativeTools = appsOff || scope ? [] : nativeToolsFor(user.id).map((t) => ({ spec: outsiderHere(bot) ? withoutIdentity(t.spec) : t.spec, connectorId: "", connectorName: t.accountName, remoteName: t.action, readOnly: t.risk === "read", native: { accountId: t.accountId, risk: t.risk, label: t.label } }));
  const outside = outsiderHere(bot), nativeAll = appsOff || scope ? [] : nativeAccounts.list(user.id); if (!outside) await prepareMeaningRecall(bot); // only when « Mémoire par le sens » is on
  // A subscription tool has its own shell, file and web tools; ours would only duplicate them.
  // Videos go through the user's Higgsfield app when it is connected (and apps are on for this bot), else a video API.
  const video = bot.disabledTools.includes("video") ? null : appsOff ? (videoService() ? "api" : null) : videoRoute(user.id);
  const builtins = builtinTools({ owner: bot.userId, nativeSearch: nativeSearch || forEngine, modelSearch: !!nativeRoute({ model: modelRef, userId: user.id }), disabled: effectiveDisabledGroups({ disabledTools: bot.disabledTools, permissionPreset: bot.character.permissionPreset }), video }).filter((t) => !forEngine || !["shell_run", "web_fetch", "search_web", "job_output", "job_stop", "job_list"].includes(t.spec.name))
    // The user's own computers: only for users who linked one with Ollobu Relais.
    .filter((t) => t.group !== "mycomputer" || relayDevices.count(user.id) > 0)
    // Phones only (protocol 1.2): no commands, shared files or windows to offer.
    .filter((t) => !PHONE_LESS.has(t.spec.name) || !onlyPhones(user.id))
    // Its own mailbox (wave 6): only for a bot with an email address that is on.
    .filter((t) => !t.spec.name.startsWith("bot_email_") || botEmail.has(bot.id)).filter((t) => !TELEPHONY_TOOLS.has(t.spec.name) || telephonyOffered(bot.id, t.spec.name)) // telephony: a bot with that channel (telephony/tools.ts)
    // Proposing a local tool server: only where bots have a Linux computer to run it on.
    .filter((t) => t.spec.name !== "local_tool_server_add" || localTools.available())
    // « Bot recruteur »: only the main bot proposes a new teammate (agent/recruit.ts).
    .filter((t) => t.spec.name !== "bot_propose" || (bot.primary && !bot.parentId)).filter(offersMemberPrefs(bot)).filter(openHere(outside)); // V1-040; someone outside: outsiders.ts
  const connectorNames = [...new Set(remoteTools.map((t) => t.connectorName))];
  const builtinMap = new Map(builtins.map((b) => [b.spec.name, b]));
  const remoteMap = new Map<string, RemoteTool>([...remoteTools.map((r) => [r.spec.name, r] as const), ...nativeTools.map(({ spec, ...r }) => [spec.name, r] as const)]);
  /** Wave 5: every tool that changes something takes the user's exact words that ask for it (see grounding.ts). */
  const withQuote = (spec: ToolSpec): ToolSpec => groundable({ builtin: builtinMap, remote: remoteMap }, spec.name) && !(QUOTE_ARG in spec.inputSchema.properties)
    ? { ...spec, inputSchema: { ...spec.inputSchema, properties: { ...spec.inputSchema.properties, [QUOTE_ARG]: QUOTE_SCHEMA } } }
    : spec;
  const methodBrief = builtinMap.has("skill_read") ? methodForTurn(trigger, user, bot.id) : "";
  return {
    bot, user, depth, signal, generation: bot.generation, methodBrief, outside,
    system: buildSystemPrompt(bot, user, { outside, methodBrief, connectorNames, nativeAccounts: nativeAll.filter((a) => a.status === "ready").map((a) => `${a.name}${a.identity ? ` (${a.identity})` : ""}`), nativeNeedsSignIn: nativeAll.filter((a) => a.status !== "ready").map((a) => a.name), browser: browserAvailable(), shell: shellAvailable(), linux: computerKind() === "linux", images: !!imageServiceFor(user.id), video, higgsfield: video === "connector" ? higgsfieldFor(user.id)?.name : undefined }),
    // Sorted so the tool list is byte-identical from call to call, which keeps provider caches warm.
    tools: [...builtins.map((b) => b.spec), ...remoteTools.map((r) => r.spec), ...nativeTools.map((r) => r.spec)].map(withQuote).sort((a, b) => a.name.localeCompare(b.name)),
    modelRef,
    scheduledWork: trigger?.kind === "system" && !!trigger.scheduledTask,
    builtin: builtinMap,
    remote: remoteMap,
    repeats: new Map(), spoke: false, lastText: "", tainted: false, hosts: new Set(), appUrls: new Set(), thread: 0,
  };
}

/**
 * A subscription turn (Claude Code, Codex) failed — not stopped by the user, not at its time limit: the same turn goes on
 * with the first backup API model (Settings → Models, or the bot's own list), with a line in the chat. The backup is told
 * what the tool already did and said, so nothing done is done twice, and it gets the recent conversation (a subscription
 * keeps its own session, which the backup cannot read).
 */
async function engineFallback(bot: BotRecord, user: UserRecord, trigger: Exclude<Trigger, { kind: "resume" }>, thread: number, failed: Turn, o: { failure: string; steps: number[]; prompt: string; backup: string; extra: Block[]; switched?: boolean; limited?: EngineOutcome["limited"] }): Promise<Turn> {
  const loc = user.locale;
  const tool = engineOf(bot.model) === "codex" ? "Codex" : "Claude Code";
  // "Switch AI" (watch.ts): its notice already says where the message went. The subscription at its limit: once per window.
  if (o.limited) noteLimitFallback(bot, o.limited, o.backup);
  else if (!o.switched) {
    rows.append(bot, { kind: "event", event: "progress", quiet: true, text: tr(loc, "{tool} failed ({detail}). I am carrying on with the backup model {next}.", { tool, detail: clip(o.failure, 160), next: modelLabel(o.backup, user.id) }) });
    noteFallback(bot, o.failure, bot.model, o.backup, thread);
    audit(user.id, "system", `${bot.name}: ${tool} failed (${clip(o.failure, 160)}), switched to the backup model ${o.backup}`, bot.id);
  }
  const turn = await newTurn(bot, user, failed.depth, failed.signal, false, trigger);
  turn.thread = thread;
  turn.modelRef = o.backup;
  turn.ask = failed.ask;
  // The subscription tool may have read outside content before failing: the backup carries on as if it had.
  turn.tainted = true;
  turn.hosts = new Set(failed.hosts);
  turn.spoke = failed.spoke;
  turn.lastText = failed.lastText;
  turn.autoContinue = trigger.kind === "routine";
  turn.origin = originOf(trigger);
  if (trigger.kind === "user" && trigger.channel) turn.channel = trigger.channel;
  turn.spendKey = spendKeyOf(bot, trigger, thread);
  beginScope(bot.id, turn.spendKey); noteRoomTurn(bot.id, trigger.kind === "system" ? trigger.text : undefined); // roomusage.ts
  turn.ruleScope = ruleScopeOf(turn.spendKey);
  const done = o.steps.map((seq) => rows.get(bot.id, bot.generation, seq)).flatMap((r) => {
    if (r?.body.kind !== "step") return [];
    const args = Object.entries(r.body.args ?? {}).map(([k, v]) => `${k}=${clip(typeof v === "string" ? v : JSON.stringify(v), 200)}`).join(", ");
    return [`- ${r.body.tool}${args ? ` (${args})` : ""}: ${r.body.status}${r.body.summary ? ` — ${clip(r.body.summary, 200)}` : ""}`];
  });
  const recent = failed.engineCaller || failed.origin === "member" || failed.origin === "api" ? "" :
    ownerTranscript(bot, bot.generation, thread, { maxMessages: 10, maxChars: 6000, maxCharsPerLine: 600, assistant: "You", prompt: o.prompt });
  const note = [
    o.limited ? limitNote(o.limited) : o.switched
      ? `[System: your subscription tool (${tool}) did not answer this message at all, so the user moved it to a backup model: you. Nothing has been done or said for it yet. Carry on with this turn with your own tools.`
      : `[System: your subscription tool (${tool}) failed during this turn (${clip(o.failure, 300)}). You are now carrying on with this turn on a backup model, with your own tools.`,
    done.length ? `Before it failed, it already did this — do NOT do any of it again; check the current state first when it matters:\n${done.join("\n")}` : "It had not run any action yet.",
    failed.lastText ? `It already told the user: "${clip(failed.lastText, 1500)}"` : "",
    recent ? `The recent conversation, oldest first (for context; the subscription tool's own session is not available to you):\n${recent}` : "",
    "The message this turn is answering follows.]",
  ].filter(Boolean).join("\n\n");
  const opening = done.length ? markOutside([text(note), text(o.prompt)]) : markOpening([text(note), text(o.prompt)], trigger); // what the tool did may tell what it read
  history.append(bot.id, bot.generation, { role: "user", content: [...repairDangling(bot.id, bot.generation, thread), ...opening, ...o.extra.filter((b) => b.type === "image")] }, thread);
  return turn;
}

/** Runs a turn inside its thread's scope, so whatever it writes into its chat lands in that thread. */
function runTurn(botId: string, trigger: Trigger): Promise<void> {
  const thread = trigger.kind === "resume" ? trigger.thread ?? paused.lanes<PausedTurn>(botId)[0]?.state.thread ?? 0 : threadOf(openRoutineThread(botId, trigger, jobOf.get(trigger))); // a routine runs in its own thread (routinethread.ts)
  aliasLane(botId, thread, trigger); // lanes.ts: later work for a routine's new thread waits behind the run
  return rowScope.run({ botId, thread }, async () => {
    const job = jobOf.get(trigger); if (job !== undefined) runningJob.set(botId, job);
    try { await guardTurn(botId, trigger, thread, () => runScopedTurn(botId, trigger, thread), releaseTurn); } finally { if (runningJob.get(botId) === job) runningJob.delete(botId); releaseLane(botId, thread); }
  });
}
/** What a turn holds, let go when it crashed outside its own error handling (crashguard.ts): the bot is free for its next work. */
function releaseTurn(botId: string) {
  controllers.delete(botId); ownTurns.delete(botId); actors.delete(botId); clearTurn(botId); endScope(botId); endWatch({ botId });
  q.tx(() => { activeTurns.end(botId); const job = runningJob.get(botId); if (job !== undefined) botQueue.finish(job); });
  const bot = bots.byId(botId); if (bot && !paused.get(botId)) clearLive(bot.userId, botId); bots.announce(bot);
}

/** What the model is told about the thread it answers in, the first time it speaks there. */
function threadOpening(bot: BotRecord, thread: number): string {
  const parent = rows.get(bot.id, bot.generation, thread);
  if (!parent || parent.body.kind !== "message") return "[This is a thread: a side conversation in your chat.]";
  const who = parent.body.role === "user" ? (parent.body.origin?.kind === "bot" ? parent.body.origin.name : "the user") : "you";
  return `${outsiderOf(bot, thread) ? "" : branchContext(bot, thread)}[This is a thread: a side conversation on one message of your chat, written by ${who}. Keep to that subject; the main chat goes on separately. The message:]\n${clip(parent.body.text || "(a file)", 3000)}`;
}

async function runScopedTurn(botId: string, trigger: Trigger, thread: number): Promise<void> {
  const raw = bots.byId(botId);
  if (raw?.parentId && bgTasks.byHelper(botId)?.state === "stopped") return;
  const bot = await withQualifiedWorkModel(raw, trigger).catch((err: unknown) => {
    if (!(err instanceof AutoModelUnavailable) || !raw) throw err;
    if (raw.parentId && bgTasks.byHelper(botId)?.state === "stopped") return null;
    // Expected policy refusal, not a crash: do not hand this request to a retry or a teammate.
    rows.append(raw, { kind: "notice", tone: "warn", text: tr(users.localeOf(raw.userId), "Auto: no permitted, qualified private model is available. No external model was called.") }, thread);
    return null;
  });
  if (!bot || bot.kind !== "agent") return;
  // Model selection can yield before an AbortController exists; honour any stop during that window.
  if (bot.parentId && bgTasks.byHelper(botId)?.state === "stopped") return;
  const user = users.byId(bot.userId);
  if (!user) return; keepWhose(bot, trigger, thread);
  if (managedRunNeedsGuardedModel(bot, trigger, thread) || staleEndReview(bot, trigger, thread)) return;
  if (trigger.kind==="system" && trigger.missionReport && !reportWakeAllowed(bot,trigger.missionReport,jobOf.get(trigger)??null)) return;
  if(trigger.kind==="system" && trigger.scheduledTask && !scheduleCurrent(bot,thread,trigger.scheduledTask,jobOf.get(trigger)))return;
  // Goal mode (goals.ts). A round queued for a goal that was paused or stopped meanwhile does not run, nor one that would
  // land on an approval or a spend checkpoint the bot waits on (it would supersede the approval): the goal goes on once
  // that is settled.
  if (trigger.kind === "system" && trigger.goalRound) {
    const g = goals.dequeue(bot, thread, trigger.goalRound);
    if (!g) return;
    const held = paused.get(botId) ? "approval" : checkpoints.pendingFor(botId) ? "checkpoint" : "";
    if (held) { goals.set(g, { waiting: held }); return; }
  }
  // A message about background jobs that ended never lands on an approval or a checkpoint either: it is sent again later.
  if (trigger.kind === "system" && trigger.jobIds?.length && (paused.get(botId) || checkpoints.pendingFor(botId))) { jobs.unnotify(trigger.jobIds); return; }
  // Nothing cancels what the owner is asked to approve: whatever else comes meanwhile — the owner's own message, a
  // member's, the Bot API, a routine, a teammate — waits for the decision, in its order, on disk (approval-wait.ts).
  if (trigger.kind !== "resume" && paused.get(botId)) {
    deferredMember.set(botId, [...(deferredMember.get(botId) ?? []), trigger]);
    const job = jobOf.get(trigger);
    if (job !== undefined) { botQueue.defer(job); markDeferred(job,bot.generation); }
    return;
  }
  // A routine whose text starts with "/objectif" (or "/goal") gives the bot a goal: this run is its first round.
  let goalCreated = false;
  if (trigger.kind === "routine" && !trigger.continuation) {
    const objective = goalCommand(trigger.text);
    if (objective) { try { createGoal(bot, { objective, thread: 0, origin: "routine", spendKey: trigger.runId ? scopeKey.routine(trigger.runId) : undefined, tainted: !!trigger.tainted }); goalCreated = true; } catch (err) { console.error("[goal]", (err as Error).message); } }
  }
  const activeGoal = goalForTrigger(goals.activeFor(bot, thread), trigger);
  const goalRound: GoalRecord | null = activeGoal && !trigger.continuation ? startRound(activeGoal) : activeGoal;
  const goalLine = goalRound && !(trigger.kind === "system" && trigger.goalRound)
    ? `${goalNote(goalRound, goalRound.rounds, goalCreated || (trigger.kind === "user" && !trigger.continuation && trigger.goal === goalRound.id))}\n` : "";
  // Keep the durable queue entry intact; render fresh mission context at the actual execution boundary.
  let engineFailed = "";
  let waitingForQuota = false;
  const turnSince = Date.now(); let turnOk = false; // failures.ts: the turn's start; whether it went through (settles incidents)
  const controller = new AbortController();
  controllers.set(botId, controller);
  const resumeState = trigger.kind === "resume" ? paused.get<PausedTurn>(botId) : undefined;
  const parkedResumeRun=parkedRoutineResume(bot,trigger);
  const resumedRoutine = pausedRoutineRun(bot,resumeState)??parkedResumeRun?.runId;
  const workshop = trigger.kind === "resume" ? resumeState?.workshop : trigger.workshop;
  if (!workshop && (trigger.kind === "resume" ? paused.get<PausedTurn>(botId)?.origin : originOf(trigger)) === "user") ownTurns.add(botId); else ownTurns.delete(botId);
  setLive(user.id, botId, { running: true, activity: { kind: "thinking", since: Date.now() }, awaiting: null, startedAt: Date.now(), thread, steps: 0, caption: null });
  let turn: Turn | null = null;
  let failed = "";
  /** A usage cap let this routine run go (its run log says so already). */
  let capSkipped = false;
  /** The turn watch (watch.ts): started once the AI itself is asked, ended with the turn. */
  let watch: WatchHandle | null = null;
  const startWatch = (kind: "engine" | "api") => {
    watch ??= watchTurn({ bot, locale: user.locale, controller, kind, engine: kind === "engine" ? engineOf(bot.model) : null, thread, waitsUser: () => !!turn?.waitsUser, unattended: trigger.kind === "routine" || turn?.origin === "routine" || bgTaskHooks.isTaskHelper(botId) });
  };
  activeTurns.begin(botId); clearUnprotected(botId);
  bgTaskHooks.started(bot);
  if (trigger.kind === "user" && trigger.member) actors.set(botId, trigger.member.id); else actors.delete(botId);
  // "Fichiers modifiés": what the turn changes in the bot's home folder is measured from here (never fails the turn).
  const snapBase = await turnStarted(bot);
  try {
    const held = paused.get<PausedTurn>(botId);
    // A parked approval can never revive a closed or foreign native run.
    if(trigger.kind==="system"&&trigger.approvalResumeId&&!parkedResumeRun){
      const a=approvals.byId(trigger.approvalResumeId);
      if(a?.botId===bot.id&&a.userId===user.id)forgetCall(a.id);
      return;
    }
    // Hosted mode: the account's plan decides whether this turn may start at all (suspended account, a subscription bot
    // someone else started, a model only the operator's keys pay for when the budget is spent or the plan uses own keys
    // only). The bot says why, with the way forward; background work says it once a day.
    const stop = hostedMode() ? hostedTurnStop(bot, trigger, held) : null;
    if (stop) { postStopNotice(bot, stop, { background: trigger.kind !== "user" && trigger.kind !== "resume", member: trigger.kind === "user" && !!trigger.member }); return; }
    // Public sign-up (publicsignup.ts): a new account's bots wait for its e-mail address to be confirmed; a person's message says why.
    if (emailUnverified(bot.userId)) { if (trigger.kind === "user") rows.append(bot, { kind: "notice", tone: "warn", text: unverifiedText(users.byId(bot.userId) ?? user) }); return; }
    // Usage caps (usagecaps.ts): a reached cap stops work no person started ("unattended", the default) or everything.
    // A person's own message under an "unattended" cap runs, with one notice.
    const attended = attendedTrigger(trigger);
    markTurn(botId, attended);
    if (usageCaps.any(user.id)) {
      const capped = blockingCap(bot, attended);
      if (capped) { capSkipped = refuseForCap(bot, trigger, capped, attended, thread); return; }
      if (attended) noteAttended(bot);
    }
    if (trigger.kind === "resume") {
      if (!held) return;
      turn = await newTurn(bot, user, held.depth, controller.signal, false, held.workshop ? { ...trigger, workshop:held.workshop } : undefined);
      // The paused request must be continued with exactly the prompt and tools it started with (someone outside: with what this turn may hold).
      if (!turn.outside) { turn.methodBrief = held.methodBrief; turn.system = held.system; turn.tools = held.tools; } turn.modelRef = held.modelRef; turn.tainted = !!held.tainted; turn.hosts = new Set(held.hosts ?? []);
      turn.appUrls = new Set(held.appUrls ?? []); turn.thread = held.thread ?? 0;
      turn.origin = held.origin ?? "resume"; turn.spendKey = held.spendKey; turn.channel = held.channel; turn.ruleScope = held.ruleScope; turn.ask = held.ask;
      if (turn.spendKey) beginScope(botId, turn.spendKey);
      turn.memoryRequest = held.memoryRequest; turn.askedPeer = held.askedPeer; turn.routineApprovalFailed = held.routineApprovalFailed;
      if (held.workshop) scopeWorkshopTurn(turn, held.workshop);
      const outcome = await processCalls(turn, held);
      if (outcome !== "continue") return;
    } else {
      if (workshop && (isEngineRef(bot.model) || !currentWorkshopVersion(bot,workshop) || (workshop.connectorId && !workshopAppsAllowed(bot)))) {
        rows.append(bot,{kind:"notice",tone:"warn",text:tr(user.locale, "The workshop changed before the request could run. Reopen the preview.")},thread);
        return;
      }
      if (isEngineRef(bot.model)) {
        const depth = trigger.kind === "bot" ? trigger.depth : trigger.kind === "system" ? trigger.depth ?? 0 : 0;
        turn = await newTurn(bot, user, depth, controller.signal, true, trigger);
        turn.thread = thread;
        if (goalRound) turn.goalId = goalRound.id;
        turn.origin = originOf(trigger); turn.spendKey = spendKeyOf(bot, trigger, thread); // which routine run it is: its due time (sendguard.ts), « read and prepare only »
        if (trigger.kind === "user" && trigger.api) turn.engineCaller = "api/" + trigger.api.keyId;
        if (trigger.kind === "user" && trigger.member) turn.engineCaller = "member/" + trigger.member.id; else if (turn.outside) turn.engineCaller ??= "member/" + turn.outside.id;
        if (trigger.kind === "bot" && trigger.ask) turn.ask = trigger.ask;
        // A subscription tool reads the web and runs commands with its own tools, out of our sight: its turn
        // is treated as having read outside content from the start.
        turn.tainted = true;
        prepareMemory(turn, trigger, false);
        if (trigger.kind === "user") for (const h of hostsIn(trigger.text)) turn.hosts.add(h);
        const extra = await drainSteering(bot, turn);
        const words = `${stampLine(user.id)}\n${memberPrefsNote(bot, trigger)}${triggerMessage(goalPromptTrigger(trigger, goalRound), reportLanguageFor(trigger.kind, bot, user.locale))}`; // L92 (turnstamp.ts)
        const note = handedBack.delete(botId) ? "[The user took control of your computer since your last turn and has handed it back. Look at the screen before relying on what you saw earlier.]\n" : "";
        const heard = turnNotes(feedbackNote(bot, thread), bot, thread, trigger); // L63 stop recap, L79 plan mode (turnnotes.ts)
        // A subscription tool keeps one session of its own: a thread reply carries the message it hangs on every time.
        const inThread = thread ? `${threadOpening(bot, thread)}\n[Answer in this thread.]\n` : "";
        const forced = trigger.kind === "user" && trigger.skill ? `\n\n${forcedSkillNote(trigger.skill)}` : "";
        // The time limit of a subscription turn (ENGINE_TURN_TIMEOUT_MINUTES): a hung tool must not hold the bot's queue
        // forever. It stops the turn through the same path as "Stop", with its own reason (told apart below).
        const limit = config.engineTurnTimeoutMs;
        const timer = limit > 0 ? setTimeout(() => controller.abort(new EngineTimeout(limit)), limit) : null;
        let navBack: ReturnType<typeof startPages> = null;
        if (!extra.length && !turn.engineCaller && !goalRound && !depth && !bot.parentId && planModeOn(bot.id, thread) === null &&
            turn.builtin.has("page_read") && turn.builtin.has("browser_open") && !bot.disabledTools.includes("web")) {
          // navigation.ts: a request cut off by a crash keeps the pages it already read; an exploration request is allowed here only
          navBack = startPages(turn, trigger, { discover: true });
          if (navBack) noteResumed(turn, navBack);
        }
        // After a crash the opening hint ("open the links the user typed") would send the bot back to pages already read.
        const readNote = readContext(turn);
        if (readNote) turn.tainted = true; // page text from a past read is outside content, whatever carries it
        const linkNote = (navBack ? "" : userLinkHint(turn, trigger)) + readInstructions(turn) + readNote; // a link the user typed is opened on the bot's own screen (links.ts)
        const prompt = note + (heard ? heard + "\n" : "") + inThread + goalLine + words + (linkNote ? `\n\n${linkNote}` : "") + forced + extraText(extra);
        let outcome: EngineOutcome | null = null;
        let thrown: unknown = null;
        startWatch("engine");
        // "Switch AI" under the first-reply notice: the first backup model, when there is one and money left for it.
        watchNextModel(botId, () => (overBudget(user.id) ? undefined : modelChain(bot).slice(1)[0]));
        // The subscription is at its usage limit (sublimit.ts): the turn goes straight to the backup model.
        const limitedNow = subLimitFor(bot, runningJob.get(botId));
        try {
          outcome = limitedNow ? { failure: "", steps: [], limited: limitedNow } : await runEngineTurn(turn, prompt, trigger.kind === "user" ? trigger.attachments ?? [] : []);
        } catch (err) {
          // Stopped (by the user or the time limit) or every computer busy: those have their own way out, never a backup.
          if (controller.signal.aborted || (err as Error)?.name === "ComputersBusyError") throw err;
          thrown = err;
        } finally { if (timer) clearTimeout(timer); }
        if (outcome && !outcome.failure && !outcome.limited && !outcome.switched && !controller.signal.aborted)
          confirmProbe(bot.userId, engineOf(bot.model), botId, runningJob.get(botId));
        turn.toolsRun = Math.max(turn.toolsRun ?? 0, outcome?.steps.length ?? 0);
        const failure = thrown ? clip(String((thrown as Error)?.message ?? thrown), 300) : outcome?.failure ?? "";
        // The user moved this message to the next model before the tool said anything (watch.ts "Switch AI").
        const switched = !thrown && outcome?.switched ? takeSwitch(botId) : null;
        // The subscription tool failed: the turn goes on with the first backup API model, if there is one (and money left).
        const backup = switched ?? (failure || outcome?.limited ? modelChain({ ...bot, model: bot.model }).slice(1)[0] : undefined);
        if (failure) { engineFailed = failure; noteTurnFailure(engineOf(bot.model) === "codex" ? "codex" : "claude_code", failure); }
        if (!backup || overBudget(user.id)) {
          if (thrown) throw thrown;
          // At its limit with no backup: this work waits for the subscription, in its place in the queue (sublimit.ts).
          if (outcome?.limited) waitingForQuota = waitForSubscription(bot, runningJob.get(botId), trigger, thread);
          // No backup: the failure coordinator classifies it and decides (new try, teammate, or one card with remedies).
          if (failure) handleFailure({ bot, trigger, thread, since: turnSince, text: failure, cls: outcome?.failureClass, provider: engineOf(bot.model), didSomething: (outcome?.steps.length ?? 0) > 0 || turn.spoke, origin: originOf(trigger), tainted: true });
          throw new EngineDone();
        }
        turn = await engineFallback(bot, user, trigger, thread, turn, { failure: switched ? "no answer" : failure, steps: outcome?.steps ?? [], prompt, backup, extra, switched: !!switched, limited: outcome?.limited });
        watchKind(botId, "api");
      } else {
      if (overBudget(user.id)) {
        rows.append(bot, { kind: "notice", tone: "warn", text: tr(user.locale, "This month's budget is used up, so I'm paused. Raise or clear the budget in Settings → Usage to continue.") });
        return;
      }
      // B-2 for turns of ours: the screen tools wake and dress the computer themselves when the turn needs it, so the
      // turn never waits here; a computer that is already on is checked in the background (look, browser answering).
      if (computerKind() === "linux" && !bot.disabledTools.includes("computer") && screen.isOpen(botId))
        void screen.ready(botId, user.id).catch((err) => console.error(`[screen ready ${botId}]`, (err as Error)?.message ?? err));
      if (!thread) await compactIfNeeded(bot).catch((err) => console.error("[compaction]", err));
      const depth = trigger.kind === "bot" ? trigger.depth : trigger.kind === "system" ? trigger.depth ?? 0 : 0;
      turn = await newTurn(bot, user, depth, controller.signal, false, trigger);
      turn.thread = thread;
      if (trigger.kind === "bot" && trigger.ask) turn.ask = trigger.ask;
      turn.tainted = startsTainted(trigger);
      if (workshop) scopeWorkshopTurn(turn, workshop);
      turn.autoContinue = trigger.kind === "routine";
      turn.origin = originOf(trigger);
      if (trigger.kind === "user" && trigger.channel) turn.channel = trigger.channel;
      turn.spendKey = spendKeyOf(bot, trigger, thread);
      beginScope(botId, turn.spendKey); noteRoomTurn(botId, trigger.kind === "system" ? trigger.text : undefined); // roomusage.ts
      turn.ruleScope = ruleScopeOf(turn.spendKey);
      const scoped = turn.ruleScope.routineId ? rules.scopedFor(user.id, bot.id, turn.ruleScope) : [];
      if (trigger.kind === "user") for (const h of hostsIn(trigger.text)) turn.hosts.add(h);
      const extra = await drainSteering(bot, turn);
      prepareNativeCommand(turn, trigger, !extra.length && !goalRound && !depth && planModeOn(bot.id, thread) === null);
      // The time travels with each message instead of sitting in the system prompt, so that prompt stays identical and cached.
      const ruleNote = scoped.length ? `[Rules ${user.name} set for this routine (their own words — follow them; a rule that says to ask first wins):\n${scoped.map((r) => `- ${r.text}`).join("\n")}]\n` : "";
      const stamped = `${stampLine(user.id)}\n${ruleNote}${goalLine}${memberPrefsNote(bot, trigger)}${triggerMessage(goalPromptTrigger(trigger, goalRound), reportLanguageFor(trigger.kind, bot, user.locale))}`;
      const first = trigger.kind === "user" ? await userBlocks(botId, stamped, trigger.attachments) : [text(stamped)];
      const linkNote = userLinkHint(turn, trigger);
      if (linkNote) first.push(text(linkNote));
      if (trigger.kind === "user" && trigger.skill) first.push(text(forcedSkillNote(trigger.skill)));
      if (handedBack.delete(botId)) first.unshift(text("[The user took control of your computer since your last turn and has handed it back. Windows, pages and fields may have changed: look at the screen before relying on what you saw earlier.]"));
      const heard = turnNotes(feedbackNote(bot, thread), bot, thread, trigger); // L63 stop recap, L79 plan mode (turnnotes.ts)
      if (heard) first.unshift(text(heard));
      if (thread && !history.count(botId, bot.generation, thread)) first.unshift(text(threadOpening(bot, thread)));
      history.append(botId, bot.generation, { role: "user", content: [...repairDangling(botId, bot.generation, thread), ...markOpening(first, trigger), ...extra] }, thread);
      }
    }
    if (goalRound) turn.goalId = goalRound.id;
    startWatch("api");
    await modelLoop(turn);
    if (!paused.get(botId)) checkReadReport(turn);
    const routineFailed = takeRoutineFailure(botId); if (turn.missingReport || routineFailed) { failed = routineFailed || tr(user.locale, missingReportText); return; } // L68 routine_fail (routineframe.ts)
    // A helper's last words go back to whoever started it.
    if (bot.parentId && turn.lastText && !paused.get(botId) && !bgTaskHooks.isTaskHelper(botId)) {
      const parent = bots.byId(bot.parentId);
      // The hop count travels with the report, so a bot and its helper cannot ping-pong forever.
      if (parent) { deliverBotMessage(bot, parent, checkHelperReport(bot.id, turn.lastText), turn.depth, turn.tainted); helperFinished(parent.id); } // L96: queued helpers move (askrules.ts)
    }
    if (trigger.kind === "system" && bot.primary) noteCheckinOutcome(user.id, turn.spoke);
    // Replies to messages that came from a phone, and anything the bot says on its own initiative, go back out there.
    if (turn.lastText && !paused.get(botId) && (trigger.kind === "routine" || trigger.kind === "system" || turn.channel === "telegram")) tell({ type: "reply", bot, text: turn.lastText, runId: trigger.kind === "routine" ? trigger.runId : undefined });
    pushOutcome(bot, user, trigger, turn.lastText); postReceipt(turn); flagClaimsInReply(turn); turnOk = true; maybeEndCheck(bot, trigger, turn, { taskHelper: bgTaskHooks.isTaskHelper(botId), asked: !!paused.get(botId) }, enqueue); maybeChecklist(bot, trigger, turn, { taskHelper: bgTaskHooks.isTaskHelper(botId), asked: !!paused.get(botId) }, enqueue); if (!paused.get(botId)) maybeProposeSkill(bot, trigger, turn); // L84 (endcheck.ts), routinechecklist.ts
  } catch (caught) {
    const err = crashOf(controller.signal) ?? caught; // an uncaught error raised from this turn stopped it (crashguard.ts)
    if (err instanceof EngineDone) {
      failed = engineFailed || (turn?.missingReport ? tr(user.locale, missingReportText) : "") || takeRoutineFailure(botId);
      if (!failed && !waitingForQuota) { finishEngineTurn(bot, user, trigger, turn); turnOk = true; }
      return;
    }
    const stopped = controller.signal.aborted && !crashOf(controller.signal);
    const timedOut = stopped && isEngineTimeout(controller.signal.reason);
    const watchStop = stopped && isWatchStop(controller.signal.reason) ? controller.signal.reason : null;
    failed = timedOut ? "timed out" : watchStop instanceof EngineGone ? "the subscription tool stopped" : watchStop ? "stalled" : stopped ? "stopped" : clip(String((err as Error)?.message ?? err), 200);
    // Wave 8: a computer that could not start or work because its disk is full gets a disk check (and maybe a card).
    if (!stopped) noteDiskTrouble(bot, String((err as Error)?.message ?? err));
    if (bots.byId(botId)) {
      if (workshop && !isHostedStop(err) && !isPlanLimit(err)) {
        rows.append(bot, workshopStopped(user.locale), thread);
      } else if (timedOut) {
        // L72 (timeoutresume.ts): carried on by itself while it makes progress (routine, task, « Continuer seul »); else the
        // notice with Continue — never a dead end: what the tool did is kept (and its session, resumed next turn).
        const carryOn = () => enqueue(botId, { kind: "system", text: TIMEOUT_CONTINUE_TEXT, resumeOf: "steps", thread: thread || undefined, tainted: turn?.tainted || undefined, depth: turn?.depth, origin: turn?.origin ?? (trigger.kind === "resume" ? "resume" : originOf(trigger)), spendScope: turn?.spendKey ?? runScopeOf(trigger) });
        if (!afterEngineTimeout({ bot, locale: user.locale, trigger, thread, since: turnSince, limitMs: (controller.signal.reason as EngineTimeout).limitMs, carryOn }))
          handleFailure({ bot, trigger, thread, since: turnSince, err: controller.signal.reason, existingRemedy: true });
      } else if (watchStop instanceof EngineGone) {
        // The tool's process ended in the computer while the turn still waited on it (watch.ts): said at once, with
        // Continue, instead of waiting for the time limit. What it did and said is kept (its session too).
        const tool = engineOf(bot.model) === "codex" ? "Codex" : "Claude Code";
        rows.append(bot, { kind: "notice", tone: "warn", text: tr(user.locale, "{tool} stopped on my computer without finishing this turn. What I did so far is kept. Press Continue, or just tell me to continue, to pick it back up.", { tool }), action: { kind: "continue", status: "pending", reason: "gone" } });
        audit(user.id, "system", `${bot.name}: ${tool} ended without finishing the turn`, bot.id);
        handleFailure({ bot, trigger, thread, since: turnSince, err: watchStop, existingRemedy: true });
      } else if (watchStop instanceof TurnStalled) {
        // "Stop and resume" under the stall notice (watch.ts; the notice says so): the work goes on in a new turn, as with
        // Continue after the time limit. A goal round needs none: the goal's next round picks it up.
        if (!(trigger.kind === "system" && trigger.goalRound) && !watchStop.final) // final: stuck again unattended (watch.ts) — reported, not resumed
          enqueue(botId, { kind: "system", text: STALL_CONTINUE_TEXT, resumeOf: "steps", thread: thread || undefined, tainted: turn?.tainted || undefined, depth: turn?.depth, origin: turn?.origin ?? (trigger.kind === "resume" ? "resume" : originOf(trigger)), spendScope: turn?.spendKey ?? runScopeOf(trigger) });
      } else if (isHostedStop(err)) {
        postStopNotice(bot, err.reason, { background: trigger.kind !== "user" && trigger.kind !== "resume" });
      } else if (isPlanLimit(err)) {
        postStopNotice(bot, "limit", { limit: err });
      } else if ((err as Error)?.name === "ComputersBusyError") {
        postBusyNotice(bot, user.locale, err); // D-23: the account's own computer busy → its card names who uses it
        handleFailure({ bot, trigger, thread, since: turnSince, err, existingRemedy: true });
      } else if (pausedStop(controller.signal)) {
        // "Pause": stopped at a safe point. What it did so far is kept; the work goes on once the bot is resumed (the
        // continuation waits in its queue), except a routine run (skipped) and a goal round (the goal resumes with the bot).
        rows.append(bot, { kind: "notice", tone: "info", text: tr(user.locale, "Paused. What I did so far is kept; I will pick this back up when I am resumed.") });
        if (trigger.kind !== "routine" && !(trigger.kind === "system" && trigger.goalRound))
          enqueue(botId, { kind: "system", text: PAUSE_CONTINUE_TEXT, thread: thread || undefined, tainted: turn?.tainted || undefined, depth: turn?.depth, origin: turn?.origin ?? (trigger.kind === "resume" ? "resume" : originOf(trigger)), spendScope: turn?.spendKey });
      } else if (stopped) { noteStopped(bot, thread, turnSince); if (!reportedStop(controller.signal)) rows.append(bot, { kind: "notice", tone: "info", text: tr(user.locale, "Stopped.") }); } // L63: stopcommand.ts wrote its own report
      // failures.ts: a new try, a teammate or one card with remedies; only a hidden helper gets the plain notice.
      else if (!handleFailure({ bot, trigger, thread, since: turnSince, err, provider: turn && !isEngineRef(turn.modelRef) ? turn.modelRef.split(":")[0] : undefined, origin: turn?.origin, tainted: turn?.tainted })) rows.append(bot, { kind: "notice", tone: "error", text: tr(user.locale, "Something went wrong: {detail}", { detail: errorDetail(err) }) });
    }
    if (!stopped && !isHostedStop(err) && !isPlanLimit(err)) console.error(`[turn ${bot.name}]`, err);
  } finally {
    const routineRunId = trigger.kind === "routine" ? trigger.runId : resumedRoutine;
    const held = paused.get<PausedTurn>(botId);
    const waitingApproval = !!routineRunId&&((!!held && pausedRoutineRun(bot,held) === routineRunId)||parkedRoutineWait(bot,routineRunId,!parkedResumeRun));
    if(parkedResumeRun&&!waitingApproval)retireUnverifiedParkedApproval(bot,parkedResumeRun.approvalId);
    if(routineRunId&&!waitingApproval)failed ||= turn?.routineApprovalFailed || (parkedResumeRun&&!parkedApprovalSucceeded(bot,parkedResumeRun.approvalId)) ? approvalNotes[user.locale].failed : resumedRoutine && !turn?.lastText?.trim() ? tr(user.locale,missingReportText) : "";
    if (turn) forgetPages(turn); // the turn is over (done, failed or stopped): its navigation checkpoint is not for a later crash
    endWatch(watch); if (turnOk && turn) { noteTurnOk(bot, turn.modelRef, thread); if (!wasAtLimit(turn) && !paused.get(botId)) endAuto(botId, thread); } // L72: the work is over, the grant too
    try { captureTurn(bot,thread,turnSince,!!failed,trigger.kind==="system"?trigger.scheduledTask:undefined); } catch { console.warn("Task history unavailable"); }
    turnEnded(bot, snapBase, thread); closeRoutineThread(bot, thread, { said: turn?.lastText ?? "", failed: failed || (turn ? "" : "not started"), waiting: !!held||waitingApproval });
    endScope(botId);
    const finishWork = () => {
      activeTurns.end(botId);
      const job = runningJob.get(botId);
      if (job !== undefined) botQueue.finish(job);
    };
    if (routineRunId && !capSkipped && !waitingForQuota && q.get("SELECT 1 FROM routine_runs WHERE id=? AND status='running'",routineRunId)) {
      if (pausedStop(controller.signal)) runs.finish(routineRunId, "skipped", "The bot was paused: stopped.", finishWork,{onlyRunning:true});
      else if (waitingApproval) {
        runs.waitingForApproval(routineRunId,approvalNotes[user.locale].waiting,finishWork);
      } else {
        runs.finish(routineRunId,failed ? "error" : turn?.spoke ? "done" : "quiet",failed || clip(turn?.lastText ?? "",200),finishWork,{onlyRunning:true,leftToOwner:!!failed&&(!!resumedRoutine||!!turn?.routineApprovalFailed)});
      }
      emit(user.id,{type:"routines",botId:bot.id});
    } else q.tx(finishWork);
    actors.delete(botId);
    clearTurn(botId);
    controllers.delete(botId);
    ownTurns.delete(botId);
    // A bot waits for this turn's answer (bot_message with wait): it gets it now, or later as a message (team.ts).
    if (turn?.ask && !waitingForQuota) {
      try { settleAsk(bot, turn.ask, { lastText: turn.lastText, tainted: turn.tainted, depth: turn.depth, failed, paused: !!paused.get(botId) }); }
      catch (err) { console.error(`[ask ${bot.name}]`, err); }
    }
    if (!waitingForQuota) bgTaskHooks.ended(bot, { failed, lastText: turn?.lastText ?? "", tainted: !!turn?.tainted, paused: pausedStop(controller.signal) });
    const leftover = await drainSteering(bot);
    if (!paused.get(botId)) clearLive(user.id, botId);
    // The owner's approval is settled: member messages that waited for it go now.
    const waiting = !paused.get(botId) ? deferredMember.get(botId) : undefined;
    if (waiting?.length) {
      deferredMember.delete(botId);
      releaseDeferred(bot,waiting,jobOf,liveJobs,enqueue,scheduleStoredTurn);
    }
    bots.announce(bots.byId(botId));
    // Anything typed in the last instant of the turn still deserves an answer.
    if (leftover.length && bots.byId(botId) && isEngineRef(bots.byId(botId)!.model)) enqueue(botId, { kind: "user", text: extraText(leftover).trim(), thread: thread || undefined });
    else if (leftover.length && bots.byId(botId)) void inQueue(botId, async () => { history.append(botId, bots.byId(botId)!.generation, { role: "user", content: leftover }, thread); }, threadLane(botId, thread)).then(() => enqueue(botId, { kind: "system", text: "The user's message above arrived just as your last turn ended. Answer it now.", thread: thread || undefined, resumeOf: "steps", origin: "user" }));
    // Goal mode: the next round of an active goal starts here, unless the bot now waits on the user (goals.ts).
    try {
      const now = bots.byId(botId);
      const stopped = controller.signal.aborted && !isEngineTimeout(controller.signal.reason) && !isWatchStop(controller.signal.reason);
      if (now?.kind === "agent" && !waitingForQuota) goalAfterTurn(now, { thread, stopped, failed: controller.signal.aborted ? "" : failed, waitsUser: !!turn?.waitsUser, loopStop: turn?.loopStop ? loopStopText(turn.loopStop) : "", tainted: !!turn?.tainted });
    } catch (err) { console.error(`[goal ${botId}]`, err); }
  }
}

/**
 * Hosted mode: why this turn may not start (hosted.ts), or null. A subscription bot runs only for its own account (never
 * started by a workspace member of another account); an API bot whose models are ALL paid by the operator's keys stops
 * when those keys may not pay (budget spent, own-keys-only plan). A chain with one of the account's own keys goes on:
 * the operator's models are skipped at call time (modelLoop).
 */
function hostedTurnStop(bot: BotRecord, trigger: Trigger, held: PausedTurn | null | undefined): "budget" | "suspended" | "byok" | "engines" | null {
  const modelRef = trigger.kind === "resume" ? held?.modelRef ?? bot.model : bot.model;
  if (isEngineRef(modelRef)) return engineBlock(bot.userId, trigger.kind === "user" && !!trigger.member);
  const why = operatorBlock(bot.userId);
  if (!why) return null;
  if (why === "suspended") return why;
  // Does any model of the chain run on something else than the operator's keys?
  for (const ref of modelChain({ ...bot, model: modelRef })) {
    try { if (!operatorPaid(bot.userId, resolveModel(ref, bot.userId).provider.id)) return null; } catch { /* nothing usable for this one */ }
  }
  return why;
}

/** Hosted mode: why background work of this bot (goal rounds, routines) may not run now, or null. */
export function hostedHoldsBot(bot: BotRecord): "budget" | "suspended" | "byok" | "engines" | null {
  return hostedMode() ? hostedTurnStop(bot, { kind: "system", text: "" }, null) : null;
}

/**
 * Work a usage cap stops before it starts. A routine run is let go ("skipped" in its run log: it comes back at its next
 * time), a goal round pauses its goal, a job report is sent again later, a bot that waits for an answer is told; anything
 * else is set aside on the cap's card ("Continue" runs it once the cap allows). Background work is counted on the card
 * and logged once per cap and period; a person's own message (an "everything" cap) gets a card and a notice. Returns
 * true when a routine run was recorded as skipped.
 */
function refuseForCap(bot: BotRecord, trigger: Trigger, s: CapStateView, attended: boolean, thread: number): boolean {
  const loc = users.localeOf(bot.userId);
  const what = trigger.kind === "routine" ? `routine "${trigger.name}"` : trigger.kind === "bot" ? `a message from ${trigger.fromName}` : trigger.kind === "user" ? "a message" : trigger.kind === "system" && trigger.goalRound ? "a goal round" : "background work";
  if (trigger.kind === "routine") {
    if (trigger.runId) runs.finish(trigger.runId, "skipped", skipText(bot.userId, s, "skip"));
    noteSkip(bot, s, what);
    return !!trigger.runId;
  }
  if (trigger.kind === "system" && trigger.goalRound) {
    const g = goals.byId(trigger.goalRound);
    if (g && g.status === "active") goals.set(g, { status: "paused", reason: cm(loc, "a usage cap is reached"), queued: false, waiting: "" });
    noteSkip(bot, s, what);
    return false;
  }
  if (trigger.kind === "system" && trigger.jobIds?.length) { jobs.unnotify(trigger.jobIds); noteSkip(bot, s, what); return false; }
  if (trigger.kind === "bot" && trigger.ask) {
    settleAsk(bot, trigger.ask, { lastText: "", tainted: false, depth: trigger.depth, failed: `${bot.name} has reached a usage cap its owner set: it takes no work no person started until the cap resets. Do not route around it — carry on without it, or tell the user.`, paused: false });
    noteSkip(bot, s, what);
    return false;
  }
  const held = { botId: bot.id, trigger: trigger as unknown as Record<string, unknown> };
  if (attended) {
    capCard(bot.userId, s, bot, { held, force: true });
    rows.append(bot, { kind: "notice", tone: "warn", text: skipText(bot.userId, s, "refused") }, thread);
  } else noteSkip(bot, s, what, held);
  return false;
}

/** Calls the model, runs the tools it asks for, and repeats until it has nothing more to do. */
async function modelLoop(turn: Turn) {
  const { bot } = turn;
  const loc = turn.user.locale;
  const chain = modelChain({ ...bot, model: turn.modelRef });
  const freeRelay = chain.length > 1 && automaticFreeBackups(chain[0], turn.user.id) !== null;
  let at = 0, requestingReport = false;
  const room = () => compactAtTokensFor(turn.modelRef, contextWindowOf(turn.user.id, turn.modelRef));
  const nextFree = (fitOnly = false, minTokens = 0) => nextFreeBackupIndex(chain, at, turn.user.id, { tokens: Math.max(minTokens, turnContextTokens(turn)), tools: !requestingReport && turn.tools.length > 0, images: turnHasImages(turn) }, fitOnly);
  const cooldown = freeRelay ? freeRouteCooldown(chain[0], turn.user.id) : null;
  if (cooldown || (freeRelay && turn.tools.length && backupVerdict(turn.user.id, chain[0])?.tools === false)) {
    const ready = nextFree();
    if (ready >= 0) {
      at = promoteBackup(chain, at, ready); turn.modelRef = chain[at];
      if (cooldown === "quota") freeRelayNotice(bot, turn.thread, loc, chain[0], chain[at]);
      else rows.append(bot, { kind: "event", event: "progress", quiet: true, text: tr(loc, "{model} is temporarily unavailable. I am continuing with {next}.", { model: modelLabel(chain[0], turn.user.id), next: modelLabel(chain[at], turn.user.id) }) }, turn.thread);
    }
  }
  const main = chain[0]; if (!freeRelay) { startOnBackup(bot, turn.thread, loc, chain, (c) => nextBackupIndex(c, -1, turn.user.id, turnHasImages(turn))); turn.modelRef = chain[at]; } let { provider, model } = resolveModel(chain[at], turn.user.id); // automatic backup model: a resting main model goes last (primaryrest.ts)
  const takeBackup = (index: number) => {
    at = freeRelay ? promoteBackup(chain, at, index) : index;
    ({ provider, model } = resolveModel(chain[at], turn.user.id));
    turn.modelRef = chain[at]; turn.compactFailed = false;
  };
  watchNextModel(bot.id, () => chain[freeRelay ? nextFree() : at + 1]);
  const rel = settings.reliability(turn.user.id);
  const caption = new Caption(turn);
  /** A reply cut off by the output limit: its row stays open and the continuation is written into it. */
  let carry: StreamingRow | null = null;
  let continuations = 0;
  let nudged = false;
  for (let step = 0; step < config.maxSteps; step++) {
    if (turn.signal.aborted) throw new Error("aborted"); await safePoint(bot.id); turn.signal.throwIfAborted(); if (step > 0 && !carry && overTimeBudget(turn)) return; // L18: a graceful stop parks the turn here, between two steps; L90 time budget (turnbudget.ts)
    // A usage cap (usagecaps.ts), at the same safe point: the turn stops before its next step; what it did is kept and a
    // continuation waits on the cap's card. A person's own turn goes on under an "unattended" cap.
    const capped = step > 0 && !carry && usageCaps.any(turn.user.id) ? blockingCap(bot, turnAttended(bot.id)) : null;
    if (capped) { stopAtCap(turn, capped); return; }
    // A spend checkpoint (spec 07 A5): before the next step, never in the middle of one. The history is kept as it is.
    const key = turn.spendKey ?? activeScope(bot.id);
    const over = key && !carry ? overCheckpoint(bot, key) : null;
    if (over && key) {
      raiseCheckpoint(bot, key, over, { thread: turn.thread, tainted: turn.tainted, origin: turn.workshop ? "workshop" : turn.origin });
      tell({ type: "waiting", bot, text: tr(loc, "Spend checkpoint: {spent} $ spent on this work. Continue?", { spent: over.spent.toFixed(2) }) });
      return;
    }
    const wider = freeRelay && !carry && turnContextTokens(turn) >= room() ? nextFree(true) : -1;
    if (wider >= 0) {
      const from = turn.modelRef;
      takeBackup(wider);
      rows.append(bot, { kind: "event", event: "progress", quiet: true, text: tr(loc, "There is little context left in {model}. I am continuing with {next} to keep the conversation.", { model: modelLabel(from, turn.user.id), next: modelLabel(turn.modelRef, turn.user.id) }) }, turn.thread);
      noteModelSwitch(bot.id, from, turn.modelRef, "limit");
    }
    const finishingReply = !!carry;
    const stream: StreamingRow = carry ?? new StreamingRow(turn);
    carry = null;
    // maxTokens: one answer's length follows the thinking level, the same on every provider (llm/outputlimits.ts).
    const call = () => provider.runTurn({
      // The turn's stop, and "Switch AI" for this call only (watch.ts).
      model, system: stream.systemPrompt(), methodBrief: turn.methodBrief, tools: requestingReport ? [] : turn.tools, effort: bot.effort as Effort, maxTokens: replyTokensForContext(bot.effort as Effort, contextWindowOf(turn.user.id, turn.modelRef), turnContextTokens(turn)), conversationKey: `${bot.id}-${turn.thread || 0}`, userId: turn.user.id, webSearch: !turn.workshop && !requestingReport && !bot.disabledTools.includes("web"), signal: callSignal(bot.id, turn.signal),
      freeRelay: freeRelay && nextFree() >= 0, executionPriority: priorityForOrigin(turn.origin),
      // Old pictures dropped (only the latest screenshots of this turn are sent again), old long tool results pruned.
      messages: prepareMessages(history.load(bot.id, turn.generation, turn.thread)),
      onText: (delta) => { if (!stream.started) activity(turn, "writing"); stream.push(delta); },
      onReasoning: (delta) => caption.push(delta),
      // The provider's own web search brings outside content into the turn just like ours.
      onToolStart: (_id, name) => { watchOutput(bot.id); if (name === "web_search") { turn.tainted = true; activity(turn, "searching"); } }, onCut: (c) => recordCut(turn.user.id, bot.id, c),
    });
    // A native command on a text-only provider still goes through processCalls.
    // No model output is interpreted as a tool call and no token usage is billed for the command.
    const { direct, nativeCalls } = takeNativeCommand(turn, provider.id, step === 0 && !requestingReport);
    let result: TurnResult | null = nativeCalls ? { content: nativeCalls, stopReason: "tool_use", model,
      usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 } } : null;
    let overflowRetried = false;
    for (let attempt = 0; !result;) {
      if (attempt === 0 && !finishingReply) { const done = watchWait(bot.id); try { await compactIfLong(turn, provider, model); } finally { done(); } }
      try {
        // Compaction can yield while Stop is pressed. Never enter a provider with an already aborted turn.
        turn.signal.throwIfAborted();
        result = await call(); if (!freeRelay) answered(bot, turn.thread, loc, chain[at]); // back on the main model: one line (primaryrest.ts)
      } catch (err) {
        if (turn.signal.aborted) { stream.finish(); throw err; }
        // The user moved this message to the next model while this one had said nothing (watch.ts): on to it at once.
        const to = takeSwitch(bot.id);
        if (to) {
          stream.rollback(tr(loc, "The reply was interrupted. Trying again…"));
          const i = chain.indexOf(to, at + 1);
          const target = freeRelay ? nextFree() : at + 1;
          if (target < 0) { stream.finish(); throw err; }
          takeBackup(i > at && (!freeRelay || modelAvailable(chain[i], turn.user.id)) ? i : target);
          attempt = 0;
          continue;
        }
        const quotaDelay = freeRelay ? freeQuotaDelay(err) : null;
        const outage = freeRelay && quotaDelay === null ? freeUnavailableDelay(err) : null;
        if (freeRelay && !requestingReport && turn.tools.length) rememberToolMismatch(turn.user.id, chain[at], err);
        if (quotaDelay !== null) pauseFreeRoute(chain[at], turn.user.id, quotaDelay);
        if (outage !== null) pauseFreeRoute(chain[at], turn.user.id, outage, Date.now(), "unavailable");
        const freeIndex = freeRelay ? nextFree() : -1;
        if (quotaDelay !== null && freeIndex >= 0) {
          stream.rollback(tr(loc, "The reply was interrupted. Trying again…"));
          const from = chain[at], next = chain[freeIndex];
          takeBackup(freeIndex);
          attempt = 0;
          overflowRetried = false;
          freeRelayNotice(bot, turn.thread, loc, from, next);
          audit(turn.user.id, "system", `${bot.name}: quota of ${from} used up, switched to ${next}`, bot.id);
          noteFallback(bot, err, from, next, turn.thread);
          continue;
        }
        // Hosted mode: the plan stopped this model (budget spent on the operator's keys, own keys only, suspended). The next
        // model of the chain may be the account's own key: tried at once, without a retry or a "not answering" notice.
        if (isHostedStop(err)) {
          const index = freeRelay ? freeIndex : at + 1;
          const next = chain[index];
          if (!next || err.reason === "suspended") { stream.finish(); throw err; }
          takeBackup(index);
          attempt = 0;
          continue;
        }
        // The Sentinelle counts each failed model call by provider and error class (never the message itself).
        noteTurnFailure(turn.modelRef.split(":")[0], (err as Error)?.message ?? err, err instanceof ProviderError ? err.status : null, err instanceof ProviderError ? err.code : null);
        // Whatever this failed call had started to write is taken back: the next try writes the reply afresh.
        stream.rollback(tr(loc, "The reply was interrupted. Trying again…"));
        // Too long for the model: summarise the older steps (keeping less than usual) and try the same model once more,
        // before moving on to the next one.
        const largerAfterOverflow = freeRelay && err instanceof ProviderError && err.code === "context_length" ? nextFree(true, room()) : -1;
        if (err instanceof ProviderError && err.code === "context_length" && !overflowRetried && largerAfterOverflow < 0) {
          overflowRetried = true;
          const window = contextWindowOf(turn.user.id, turn.modelRef);
          const waited = watchWait(bot.id);
          const done = await compactHistory({ bot, generation: turn.generation, thread: turn.thread, system: turn.system, tools: turn.tools, provider, model, signal: turn.signal, locale: loc }, Math.round(window * 4 * 0.05))
            .catch((e) => { console.error(`[compaction ${bot.name}]`, (e as Error)?.message ?? e); return false; }).finally(waited);
          if (done) continue;
        }
        const wait = (freeIndex >= 0 && outage !== null) || (!freeRelay && skipRetries(turn.user.id, chain, at, err)) ? null : retryWait(err, attempt, rel.maxRetries);
        if (attempt === 0 && wait !== null && !freeRelay) warmBackups(turn.user, chain.slice(at + 1));
        if (wait !== null) {
          attempt++;
          setLive(turn.user.id, bot.id, { caption: tr(loc, "{model} failed ({detail}). New try {n}/{max} in {s} s…", { model: modelLabel(`${provider.id}:${model}`, turn.user.id), detail: simpleCause(loc, err), n: attempt, max: retryBudget(err, rel.maxRetries), s: Math.max(1, Math.round(wait / 1000)) }) }); // nod item 3
          await sleep(wait, turn.signal);
          continue;
        }
        // Out of tries, or an error another try would not fix: on to the next model in the chain, if any.
        const ni = freeRelay ? (largerAfterOverflow >= 0 ? largerAfterOverflow : freeIndex) : nextBackupIndex(chain, at, turn.user.id, turnHasImages(turn)), next = chain[ni];
        if (!next) { stream.finish(); throw err; }
        const from = turn.modelRef, called = modelLabel(`${provider.id}:${model}`, turn.user.id); // the model really called: `from` may name one this server does not have
        takeBackup(ni);
        attempt = 0; overflowRetried = false;
        if (freeRelay || !restAndTell(bot, turn.thread, loc, main, from, next, err)) rows.append(bot, { kind: "event", event: "progress", quiet: true, text: tr(loc, "My model {model} is not answering ({detail}). I am carrying on with the backup model {next}.", { model: called, detail: simpleCause(loc, err), next: modelLabel(next, turn.user.id) }) }, turn.thread);
        audit(turn.user.id, "system", `${bot.name}: ${from} failed (${errorDetail(err)}), switched to ${next}`, bot.id);
        noteFallback(bot, err, from, next, turn.thread);
      }
    }
    if (!direct) record(turn.user.id, bot.id, result.model, result.usage);
    // A reply that did not stream (or only called tools) is the AI's answer all the same.
    if (result.content.length) watchOutput(bot.id);
    if (stream.reviewFormat(result, !step && chain.length === 1 && step + 1 < config.maxSteps)) {
      requestingReport = true; // bounded, text-only retry, no action and no switch to a paid model
      continue;
    }
    stream.acceptUnstreamedText(result.content);
    if (result.sources?.length) noteSources(turn, result.content, result.sources);
    const calls = result.content.filter((b): b is ToolUseBlock => b.type === "tool_use"), goesOn = result.stopReason === "max_tokens" && !requestingReport && continuations < rel.maxContinuations;
    history.append(bot.id, turn.generation, { role: "assistant", content: result.content }, turn.thread);

    if (requestingReport) {
      const said = stream.finish(result.sources);
      if (said) { turn.spoke = true; turn.lastText = said; }
      if (calls.length) closeCalls(turn, calls, "Only a text report was requested. This call did not run.");
      if (!said || calls.length || result.stopReason !== "end") {
        noteMissingReport(turn);
      }
      const extra = await drainSteering(bot, turn);
      if (extra.length) { requestingReport = false; turn.missingReport = false; history.append(bot.id, turn.generation, { role: "user", content: extra }, turn.thread); continue; }
      return;
    }

    // Cut off by the output limit: carry on automatically (up to the account's limit) and stitch the pieces together.
    if (result.stopReason === "max_tokens") {
      closeCalls(turn, calls, "The reply was cut off before this call was complete, so it did not run.");
      if (goesOn) {
        continuations++;
        carry = stream.hold();
        history.append(bot.id, turn.generation, { role: "user", content: [text("[System: your reply was cut off by the output length limit. Continue exactly where it stopped — mid-sentence if need be — without repeating anything or starting over. If you were about to call a tool, call it now.]")] }, turn.thread);
        continue;
      }
      const said = stream.finish(result.sources);
      if (said) { turn.spoke = true; turn.lastText = said; }
      rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, "The reply was cut off because it got too long. Ask me to continue.") });
      return;
    }
    const said = stream.finish(result.sources);
    if (said) { turn.spoke = true; turn.lastText = said; }

    if (result.stopReason === "pause") continue;
    if (result.stopReason === "refusal") {
      closeCalls(turn, calls, "The request was declined before this ran.");
      rows.append(bot, { kind: "notice", tone: "warn", text: result.detail ?? tr(loc, "The model declined this request.") });
      return;
    }
    if (!calls.length) {
      const extra = await drainSteering(bot, turn);
      if (extra.length) { history.append(bot.id, turn.generation, { role: "user", content: extra }, turn.thread); continue; }
      const promised = promiseNudge(turn, said) ?? linkNudge(turn); if (promised) { history.append(bot.id, turn.generation, { role: "user", content: [text(promised)] }, turn.thread); continue; } // L21 (promises.ts)
      if (!said && turn.toolsRun && needsWorkReport(turn)) {
        if (step + 1 < config.maxSteps) {
          requestingReport = true;
          history.append(bot.id, turn.generation, { role: "user", content: [text("Give the user a final text report from the existing results: what is verified, what remains and who acts next. Do not call tools or claim work you cannot verify.")] }, turn.thread);
          continue;
        }
        noteMissingReport(turn);
        return;
      }
      // The model gave back nothing at all, before saying or doing anything this turn: nudge it once.
      if (!said && !turn.spoke && !turn.toolsRun && !nudged) {
        nudged = true;
        history.append(bot.id, turn.generation, { role: "user", content: [text("[System: your last reply was empty. Answer now. If there is truly nothing worth saying, call stay_quiet instead.]")] }, turn.thread);
        continue;
      }
      if (!said && !turn.spoke && !turn.toolsRun) rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, "The model sent back an empty reply, twice. Try asking again, maybe in other words.") });
      return;
    }
    const stepSeq: Record<string, number> = {};
    for (const call of calls) {
      const b = turn.builtin.get(call.name);
      const r = turn.remote.get(call.name);
      const label = b ? tr(loc, b.label) : r?.native ? `${tr(loc, r.native.label)} · ${r.connectorName}` : tr(loc, "Using {app}", { app: r?.connectorName ?? tr(loc, "an app") });
      // A progress line is its own light row; it needs no step row as well (it still counts as a step below).
      if (call.name === "progress_update") { setLive(turn.user.id, bot.id, { steps: (getLive(bot.id).steps ?? 0) + 1 }); continue; }
      stepSeq[call.id] = rows.append(bot, { kind: "step", callId: call.id, tool: call.name, label, status: "running", args: redact(withoutQuote(call.input)) }).seq;
      // The live step counter (B-7): every tool call announced in this turn.
      setLive(turn.user.id, bot.id, { steps: (getLive(bot.id).steps ?? 0) + 1 });
    }
    const outcome = await processCalls(turn, { directRequest: direct && { id: direct.id, name: direct.name }, system: turn.system, methodBrief: turn.methodBrief, tools: turn.tools, modelRef: turn.modelRef, pending: calls, results: [], stepSeq, generation: turn.generation, approvalId: "", depth: turn.depth, endTurn: false, thread: turn.thread });
    if (turn.loopStop) {
      const w = turn.loopStop;
      const why = tr(loc, w.kind === "fail" ? "the tool {tool} failed {n} times in a row" : "the tool {tool} returned exactly the same result {n} times in a row", { tool: w.tool, n: w.count });
      rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, "I stopped because I was going round in circles: {why}. Tell me how you would like me to go on.", { why }) });
      if (turn.workshop) rows.append(bot, workshopStopped(loc), turn.thread);
      else handleFailure({ bot, trigger: { kind: "system", text: "" }, thread: turn.thread, since: Date.now(), loopStop: w, text: why, origin: turn.origin, tainted: turn.tainted }); // + a card with remedies (failures.ts)
      audit(turn.user.id, "system", `${bot.name}: stopped by the loop guard (${loopStopText(w)})`, bot.id);
      return;
    }
    if (outcome !== "continue") return;
    activity(turn, "thinking");
  }
  stepLimitReached(turn);
}

/**
 * The turn used all its steps. A routine picks its work back up once on its own; otherwise the user gets a
 * "Continue" button that resumes with everything done so far (the history is kept).
 */
function stepLimitReached(turn: Turn) {
  if (turn.workshop) return void rows.append(turn.bot, workshopStopped(turn.user.locale), turn.thread);
  const { bot } = turn;
  const loc = turn.user.locale;
  // Goal mode: the round simply ends here; the next one starts on its own (goals.ts).
  if (turn.goalId && goals.byId(turn.goalId)?.status === "active") {
    rows.append(bot, { kind: "event", event: "progress", quiet: true, text: tr(loc, "I reached {n} steps in this round. Goal mode carries on in the next round.", { n: config.maxSteps }) });
    return;
  }
  if (turn.autoContinue || bot.parentId) ensureUnattended(bot.id, turn.thread); // L72: a routine or a helper's task carries on by itself while it makes progress (autocontinue.ts)
  const auto = takeAuto(bot.id, turn.thread, { calls: autoObservations(turn), loopStopped: !!turn.loopStop }); markAtLimit(turn);
  if (auto.go) {
    rows.append(bot, { kind: "event", event: "progress", quiet: true, text: tr(loc, "I reached {n} steps and the work is moving forward: I am carrying on on my own ({left} more time(s) at most).", { n: config.maxSteps, left: auto.left }) });
    return void enqueue(bot.id, { kind: "system", text: CONTINUE_TEXT, resumeOf: "steps", thread: turn.thread || undefined, tainted: turn.tainted, depth: turn.depth, origin: turn.origin, spendScope: turn.spendKey });
  }
  rows.append(bot, { kind: "notice", tone: "warn", text: tr(loc, auto.why === "progress" ? "I stopped after {n} steps: the last stretch was not moving forward, so I did not carry on by myself. Tell me how to go on, or press Continue." : "I stopped after {n} steps to avoid running away with this. Tell me to continue if it is worth it.", { n: config.maxSteps }), action: { kind: "continue", status: "pending", auto: true } });
}

const CONTINUE_TEXT = "You stopped your last turn at the step limit. Pick the work back up where you left off — do not redo what is already done — and finish it, or say plainly where things stand.";

const TIMEOUT_CONTINUE_TEXT = "Your last turn was stopped because it reached its time limit. Pick the work back up where you left off — check what is already done, do not redo it — and finish it, or say plainly where things stand. If something was hanging (a command that never returned, a page that never loaded), do it another way.";
const GONE_CONTINUE_TEXT = "Your subscription tool stopped on your computer in the middle of your last turn, without finishing it. Pick the work back up where you left off — check what is already done, do not redo it — and finish it, or say plainly where things stand.";
const STALL_CONTINUE_TEXT = "Your last turn made no progress for several minutes (nothing came from you and no tool was running), so the user stopped it and asked you to pick the work back up. Check what is already done, do not redo it, and finish the job — if something was hanging (a command that never returned, a page that never loaded), do it another way — or say plainly where things stand.";
const BUSY_CONTINUE_TEXT = "Your last turn could not start because every computer of the server was busy. Carry on with what was asked now.";

const CAP_CONTINUE_TEXT = "Your last turn was stopped at a usage cap the user set, and the user has now asked you to go on. Pick the work back up where you left off — do not redo what is already done — and finish it, or say plainly where things stand.";

/** A turn stopped at a usage cap: its continuation is set aside on the cap's card (or, if that card was answered, logged). */
function stopAtCap(turn: Turn, s: CapStateView) {
  const { bot } = turn;
  const held = { botId: bot.id, trigger: { kind: "system", workshop: turn.workshop, text: CAP_CONTINUE_TEXT, thread: turn.thread || undefined, tainted: turn.tainted || undefined, depth: turn.depth, origin: turn.origin, spendScope: turn.spendKey } };
  rows.append(bot, { kind: "notice", tone: "warn", text: skipText(bot.userId, s, "stopped") });
  if (turnAttended(bot.id)) capCard(bot.userId, s, bot, { held, force: true });
  else noteSkip(bot, s, `a turn of ${bot.name} (stopped before its next step)`, held);
  audit(bot.userId, "system", `${bot.name}: turn stopped at a usage cap before its next step`, bot.id);
}

/** "Continue" pressed under a step-limit (or time-limit, or busy-computers) notice: resumes the work, once per notice. */
export function continueAfterStepLimit(bot: BotRecord, seq: number): boolean {
  const row = rows.get(bot.id, bot.generation, seq);
  if (!row || row.body.kind !== "notice" || row.body.action?.kind !== "continue" || row.body.action.status !== "pending") return false;
  const reason = row.body.action.reason;
  rows.rewrite(bot, bot.generation, seq, { ...row.body, action: { kind: "continue", status: "done", ...(reason ? { reason } : {}) } }); if (!row.thread) takenOverAt(bot.id, row.createdAt); // a routine's run it belonged to is not tried again
  // The user pressed "Continue" themselves: the work goes on as theirs.
  enqueue(bot.id, { kind: "system", text: reason === "restart" ? RESTART_CHECK_TEXT : reason === "timeout" ? TIMEOUT_CONTINUE_TEXT : reason === "busy" ? BUSY_CONTINUE_TEXT : reason === "gone" ? GONE_CONTINUE_TEXT : CONTINUE_TEXT, resumeOf: "steps", thread: row.thread || undefined, origin: "user" });
  return true;
}

function closeCalls(turn: Turn, calls: ToolUseBlock[], reason: string) {
  if (!calls.length) return;
  history.append(turn.bot.id, turn.generation, { role: "user", content: calls.map((c): ToolResultBlock => ({ type: "tool_result", toolUseId: c.id, isError: true, content: [text(reason)] })) }, turn.thread);
}

/** Long arguments are shortened in the transcript; the model's own copy is untouched. */
function redact(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) out[k] = typeof v === "string" ? clip(v, 400) : v;
  return out;
}

// ── Tool execution, permissions, approvals ───────────────────────────────────
/** `fixed`: an ask the wave-5 layer (authorize.ts) must not lift — a per-call gate, an explicit "needs approval" policy, a command on the server itself, a new web host after outside content. */
export type Verdict = { kind: "allow" } | { kind: "block" } | { kind: "ask"; policyKey: string; title: string; reason: string; source: string; /** Extra line for the card, under the arguments. */ note?: string; /** "Always" is not offered. */ once?: boolean; fixed?: boolean };

export function judge(turn: Turn, call: ToolUseBlock): Verdict {
  const { bot, user } = turn;
  const builtin = turn.builtin.get(call.name);
  const remote = turn.remote.get(call.name); if (remote && !turnAppsAllowed(turn)) return { kind: "block" };
  if (!builtin && !remote) return { kind: "allow" }; // unknown tools fail on their own with a clear error
  const loc = user.locale;
  // Some tools decide per call what they need permission for (e.g. one saved login, not all of them).
  const gate = builtin?.gate?.(call.input, { botId: bot.id, tainted: turn.tainted });
  if (gate) {
    const p = policies.get(user.id, gate.key);
    if (p === "blocked") return { kind: "block" };
    // A strict gate asks every time, whatever was allowed before (e.g. a secret after reading outside content).
    if (p === "always_allow" && !gate.strict) return { kind: "allow" };
    const vars = { ...gate.vars, ...(gate.vars.field ? { field: tr(loc, gate.vars.field) } : {}) };
    return { kind: "ask", policyKey: gate.key, title: tr(loc, gate.title, { bot: bot.name, ...vars }), reason: tr(loc, gate.reason, vars), source: tr(loc, gate.source), note: gate.note ? tr(loc, gate.note, vars) : undefined, once: gate.once || undefined, fixed: true };
  }
  const key = builtin ? call.name : `${remote!.connectorName}: ${remote!.remoteName}`;
  const policy = policies.get(user.id, key);
  if (remote?.native) return judgeNative(turn, key, policy, remote.connectorName, remote.remoteName, remote.native.risk);
  if (policy === "blocked") return { kind: "block" };
  const exact=remote&&judgeExactRemote(turn,call,remote,key);if(exact)return exact;
  // A command on the server itself (no container): always asked, whatever the bot's trust or an earlier "always".
  if (call.name === "shell_run" && builtin && shellOnHost())
    return { kind: "ask", policyKey: key, title: tr(loc, "Allow {bot} to run a command on the server itself?", { bot: bot.name }), reason: tr(loc, "run a command"), source: tr(loc, "This server"), fixed: true };
  if (builtin && turn.tainted) {
    const guard = taintVerdict(turn, call);
    if (guard) return guard;
  }
  if (builtin?.appWrite) {
    if (policy !== "needs_approval" && (policy === "always_allow" || bot.autonomy === "trusted") && !turn.tainted) return { kind: "allow" };
    return appWriteAsk(turn, key, builtin.appWrite, call.input, policy === "needs_approval");
  }
  if (policy === "always_allow") return { kind: "allow" };
  const action = remote?.remoteName.replace(/[_-]+/g, " ") ?? "";
  const ask: Verdict = builtin
    ? { kind: "ask", policyKey: key, title: tr(loc, "Allow {bot} to run a command?", { bot: bot.name }), reason: tr(loc, "run a command"), source: tr(loc, "This computer") }
    : { kind: "ask", policyKey: key, title: tr(loc, "Allow {bot} to use {app}: {action}?", { bot: bot.name, app: remote!.connectorName, action }), reason: tr(loc, "use {app}: {action}", { app: remote!.connectorName, action }), source: remote!.connectorName };
  if (policy === "needs_approval") return { ...ask, fixed: true };
  if (builtin) return builtin.sensitive && bot.autonomy === "careful" ? ask : { kind: "allow" };
  // After reading outside content, a trusted bot is treated as a balanced one: what it read may be trying to steer it.
  return remote!.readOnly || (bot.autonomy === "trusted" && !turn.tainted) ? { kind: "allow" } : ask;
}

const cardDetail = (call: ToolUseBlock, verdict: Extract<Verdict, { kind: "ask" }>) => clip([describeArgs(withoutQuote(call.input)), verdict.note ?? ""].filter(Boolean).join("\n\n"), 9000); // 9000: a script card (relayguard.ts) shows 40 lines

export function describeArgs(input: Record<string, unknown>): string {
  const lines = Object.entries(input).filter(([, v]) => v === null || typeof v !== "object").slice(0, 6).map(([k, v]) => `${k}: ${clip(String(v), 160).replace(/[\r\n\u2028\u2029]+/g, "\n    ")}`); // a value's own lines are set back: none can pass for another argument
  return clip(lines.join("\n"), 1200);
}

function setStep(turn: Turn, st: PausedTurn, call: ToolUseBlock, status: "running" | "done" | "error" | "waiting" | "denied", summary?: string, grant?: Grant) {
  const seq = st.stepSeq[call.id];
  const row = seq ? rows.get(turn.bot.id, st.generation, seq) : null;
  if (row?.body.kind === "step") rows.rewrite(turn.bot, st.generation, seq, { ...row.body, status, summary: summary ?? row.body.summary, ...(grant ? { grant } : {}) });
}

export const DECLINED = "The user did not allow this. Do not try it again or look for a way around it — do the job another way, or say what could not be done.";

function currentWorkshopVersion(bot:BotRecord,scope:WorkshopScope) {
  return !!q.get(`SELECT 1 FROM page_versions v JOIN pages p ON p.bot_id=v.bot_id AND p.path=v.path
    WHERE v.id=? AND p.user_id=? AND p.bot_id=? AND p.path LIKE 'artifacts/%'
      AND v.id=(SELECT max(id) FROM page_versions WHERE bot_id=p.bot_id AND path=p.path)`,scope.version,bot.userId,bot.id);
}

const turnAppsAllowed=(turn:Turn)=>{const live=bots.owned(turn.bot.userId,turn.bot.id);return live?.generation===turn.generation&&appsAllowed(live);};

export async function execute(turn: Turn, raw: ToolUseBlock, executionId = "", approvedHash = ""): Promise<ToolOutput> {
  const closed = closedHere(turn, raw.name); if (closed) return closed; if (turn.workshop && (!permittedRemote(turn.workshop,turn.remote.get(raw.name)) || turn.builtin.has(raw.name) ||
      !currentWorkshopVersion(turn.bot,turn.workshop) || !workshopAppsAllowed(bots.byId(turn.bot.id))))
    return {content:"The preview has no permission to use this tool. No action was performed.",isError:true};
  if(turn.remote.has(raw.name)&&!turnAppsAllowed(turn))return {content:"App permission was removed. No action was performed.",isError:true};
  // The tool may have waited on a user approval since authorization. Reapply the
  // monitoring allowlist at execution, including the resumed-approval path.
  if(missionModeForSpend(turn.spendKey)==="monitor"&&!MONITOR_TOOLS.has(raw.name)&&turn.remote.get(raw.name)?.native?.risk!=="read")
    return {content:"MONITOR is read/prepare only. No external action was performed.",isError:true};
  // The bot's quote of the user's words is for the permission layer; the tool itself never receives it.
  const call: ToolUseBlock = { ...raw, input: withoutQuote(raw.input) };
  const signature = `${call.name}:${JSON.stringify(call.input)}`;
  const seen = (turn.repeats.get(signature) ?? 0) + 1;
  turn.repeats.set(signature, seen);
  if (seen > repeatLimit(call.name)) return { content: `You have made this exact call ${seen} times in this turn. Repeating it will not change the result — try something different or tell the user where you are stuck.`, isError: true, summary: "repeated call skipped" };
  return onceOnly(turn.bot, call, turn.remote.get(call.name)?.remoteName, () => dispatch(turn, call, approvedHash), executionId, turn.signal, turn.spendKey);
}
async function dispatch(turn: Turn, call: ToolUseBlock, approvedHash=""): Promise<ToolOutput> {
  const builtin = turn.builtin.get(call.name);
  if (builtin) {
    const problem = validateToolInput(builtin.spec, call.input);
    if (problem) return { content: `Invalid arguments: ${problem}.`, isError: true, summary: "invalid arguments" };
    const busy = await acquire(turn.bot.id, turn.thread, call.name, call.input, { signal: turn.signal, onWait: () => activity(turn, "waiting", tr(turn.user.locale, "Waits for the other task")) }); if (busy) return { content: busy, isError: true, summary: tr(turn.user.locale, "Waits for the other task") }; // lanes: turnlocks.ts
    const blocked = memoryBlock(turn, call);
    if (blocked) return { content: blocked, isError: true };
    activity(turn, builtin.activity, builtin.detail?.(call.input));
    return builtin.run(call.input, { bot: turn.bot, user: turn.user, depth: turn.depth, signal: turn.signal, tainted: turn.tainted, thread: turn.thread, appUrls: turn.appUrls, origin: turn.origin, toolsRun: turn.toolsRun ?? 0, turn });
  }
  const remote = turn.remote.get(call.name); if (remote) call.input = coerceForApp(turn.tools, call);
  const exact=exactRemoteFence(turn,call,approvedHash);const fence=()=>{if(!turnAppsAllowed(turn))throw Error("App permission was removed. No action was performed.");exact?.();};if(remote)fence();
  if (remote?.native) {
    activity(turn, "connector", remote.connectorName);
    const r = await runNativeTool(remote.native.accountId, remote.remoteName, call.input, { botId: turn.bot.id, thread: turn.thread, workflowNativeWrite:turn.workflowNativeWrite });
    // Reads retain their existing envelope; a pinned write exposes only checked provider evidence.
    const structured = r.structured ?? (remote.native.risk === "read" ? nativeTextResult(r.text, r.summary) : undefined);
    return { content: r.text, summary: r.summary, ...(structured ? { structured } : {}) };
  }
  if (remote?.command) {
    activity(turn, "connector", remote.connectorName); const r = await localTools.call(remote.connectorId, remote.remoteName, call.input, turn.signal, fence);
    return { content: r.text, isError: r.isError, outside: r.isError, summary: r.isError ? "failed" : "done", ...(r.structured ? { structured:r.structured } : {}) };
  }
  if (remote) {
    activity(turn, "connector", remote.connectorName); const r = await connectors.call(remote.connectorId, remote.remoteName, call.input, turn.bot.id, turn.signal, fence);
    return { content: r.text, isError: r.isError, outside: r.isError, summary: r.isError ? "failed" : "done", ...(r.structured ? { structured:r.structured } : {}) };
  }
  return { content: `There is no tool called "${call.name}".`, isError: true, summary: "unknown tool" };
}

/**
 * Works through a batch of tool calls in order. Returns "continue" when the model should be called
 * again, "end" when a tool closed the turn, and "paused" when it stopped to ask for permission.
 */
async function processCalls(turn: Turn, st: PausedTurn): Promise<"continue" | "end" | "paused"> {
  const { bot, user } = turn;
  st.unseenRead ??= st.pending.some(c => readsSomething(turn, c.name));
  let decided: "allow" | "deny" | null = null;
  /** The approval the user just answered: it runs only the action it is bound to, and only once. */
  let answered = "";
  if (st.approvalId) {
    const status = approvals.byId(st.approvalId)?.status;
    if (status === "pending") return "paused";
    decided = status === "allowed" || status === "always" ? "allow" : "deny"; ownerAnswered({ bot, user, thread: st.thread ?? turn.thread }, decided === "allow"); // coupe-circuit du relecteur (reviewbreaker.ts)
    answered = st.approvalId;
    st.approvalId = "";
  }
  /** Decisions already taken in this batch (a call is never judged twice: a review may cost a model call). */
  const verdicts = new Map<string, Decision>();
  const bound = new Set<string>();
  while (st.pending.length) {
    if (turn.signal.aborted) {
      // Record what we have so the next turn starts from a consistent transcript.
      for (const call of st.pending) { st.results.push({ type: "tool_result", toolUseId: call.id, isError: true, content: [text("Not run: the user stopped the turn.")] }); setStep(turn, st, call, "denied", tr(user.locale, "stopped")); }
      st.pending = [];
      storeBatchHistory(bot, st, st.results);
      paused.clear(bot.id);
      throw new Error("aborted");
    }
    // Consecutive read-only calls run side by side (never a resumed approval, which runs exactly its own call).
    if (decided === null && (await runParallel(turn, st, verdicts, bound)) > 0) {
      if (turn.loopStop) closeAfterLoopStop(turn, st);
      continue;
    }
    const call = st.pending[0];
    // What the server itself sees of a click target or a payment page is bound into the action (and its approval):
    // the model's own values for those fields are replaced. On a resumed approval, the bound values are kept.
    if (decided === null && !bound.has(call.id)) await bindCall(turn, call);
    const hash = actionHashFor(turn, call);
    const again = decided === null ? repeatedAction(turn, call, hash) : null; if (again) { setStep(turn, st, call, "done", gt(user.locale, "already done")); pushResult(turn, st, call, again); st.pending.shift(); continue; } // L22 (sameaction.ts)
    let approvalUsed = "";
    let verdict: Decision;
    if (decided === "allow") {
      // Bound to the exact action and single-use: a second run, or anything different, needs a new approval.
      if (approvals.consume(answered, hash)) { verdict = { kind: "allow", grant: { by: "approval" } }; approvalUsed = answered; }
      else verdict = { kind: "block", reason: "This approval was already used, or was given for a different action." };
    } else verdict = decided === "deny" ? { kind: "block" } : verdicts.get(call.id) ?? planGate(turn, call) ?? await authorize(turn, call); // L79 plan mode only adds refusals (planmode.ts)
    const memoryError = memoryBlock(turn, call, st.unseenRead);
    if (memoryError && verdict.kind !== "block") verdict = { kind: "block", reason: memoryError };
    const wasAnswered = !!answered;
    decided = null;
    answered = "";
    if (verdict.kind === "ask") {
      const approvalId = newId("apr");
      const card = rows.append(bot, { kind: "card", card: { type: "approval", approvalId, title: verdict.title, detail: cardDetail(call, verdict), tool: verdict.policyKey, source: verdict.source, status: "pending", ...(hasExactRemote(turn,call.name)?{}:draftField(call, verdict)), ...(verdict.resend ? { resend: verdict.resend } : {}), ...(verdict.once ? { once: true } : {}), ...(verdict.why ? { why: verdict.why } : {}), ...(verdict.quote ? { quote: clip(verdict.quote, 400) } : {}), ...(verdict.irreversible ? { irreversible: true, irreversibleReason: verdict.irreversible } : {}), ...(verdict.conversation ? { conversation: true } : {}) } });
      approvals.create(bot.id, user.id, st.generation, card.seq, verdict.policyKey, approvalId, hash);
      setStep(turn, st, call, "waiting");
      st.approvalId = approvalId;
      st.remoteApprovalBound=!!(hasExactRemote(turn,call.name));
      st.memoryRequest = turn.memoryRequest; st.askedPeer = turn.askedPeer;
      st.tainted = turn.tainted; st.workshop = turn.workshop;
      st.hosts = [...turn.hosts];
      st.appUrls = [...turn.appUrls];
      st.thread = turn.thread;
      st.origin = turn.origin;
      st.spendKey = turn.spendKey;
      st.routineApprovalFailed = turn.routineApprovalFailed;
      st.channel = turn.channel;
      st.ruleScope = turn.ruleScope;
      st.ask = turn.ask;
      paused.set(bot.id, st);
      tell({ type: "waiting", bot, text: verdict.title, approvalId, tool: verdict.policyKey });
      setLive(user.id, bot.id, { running: false, activity: { kind: "waiting", since: Date.now() }, awaiting: { reason: verdict.reason, since: Date.now() }, thread: turn.thread });
      emit(user.id, { type: "tasks", botId: bot.id });
      return "paused";
    }
    let out: ToolOutput;
    if (verdict.kind === "block") {
      // A note's own rules (a credential, the exact words between quotes) are the engine's: never told as the owner's refusal.
      const content = verdict.reason && (verdict.reason === MEMORY_SECRET_REFUSAL || [memoryBlock(turn, call), memoryError].includes(verdict.reason)) ? verdict.reason
        : verdict.reason ? `${DECLINED} Why: ${verdict.reason}` : DECLINED;
      out = { content, isError: true };
      setStep(turn, st, call, "denied", verdict.reason ? clip(verdict.reason, 200) : tr(user.locale, "not allowed"));
      if (verdict.reason) audit(user.id, "approval", `${bot.name} : ${call.name} — ${tr(user.locale, "refused")} (${clip(verdict.reason, 200)})`, bot.id);
      addJournal({ userId: user.id, botId: bot.id, tool: call.name, label: labelOf(turn, call.name), decision: "denied", reason: verdict.reason ?? "", status: "denied", origin: turn.origin ?? "", generation: turn.generation, thread: turn.thread });
    } else {
      out = await runReserved(turn, call, verdict.grant, approvalUsed, hash, (status, summary) => setStep(turn, st, call, status, summary, verdict.grant));
      // Going round in circles (the same tool failing, or the same result again and again): stop the turn here.
      const why = (turn.guard ??= new LoopGuard()).check(call, out);
      if (why) { turn.loopStop = why; st.endTurn = true; }
    }
    if(wasAnswered && out.isError && turn.origin==="routine") turn.routineApprovalFailed=true;
    pushResult(turn, st, call, out);
    st.pending.shift();
    if (turn.loopStop) closeAfterLoopStop(turn, st);
  }
  // Anything the user typed meanwhile rides along with the results, so the model sees it at once.
  const extra = st.endTurn ? [] : await drainSteering(bot, turn);
  storeBatchHistory(bot, st, [...st.results, ...extra]);
  paused.clear(bot.id);
  // Only an explicit native request can finish here. A new message still goes to the model.
  if (!extra.length && !st.endTurn && !turn.signal.aborted && st.directRequest) {
    const reply = st.directRequest.name === "memory_save" ? memoryReceipt(turn, st.directRequest.id, st.results) : cpuReceipt(user.locale, st.directRequest, st.results);
    if (reply) {
      rows.append(bot, { kind: "message", role: "assistant", text: reply }, turn.thread);
      history.append(bot.id, st.generation, { role: "assistant", content: [text(reply)] }, turn.thread);
      turn.spoke = true; turn.lastText = reply;
      return "end";
    }
  }
  return st.endTurn ? "end" : "continue";
}

/** History and acknowledgement share one durable write boundary. */
function storeBatchHistory(bot: BotRecord, st: PausedTurn, content: Block[]) {
  q.tx(() => {
    history.append(bot.id, st.generation, { role: "user", content }, st.thread ?? 0);
    for (const receipt of st.askReceipts ?? []) {
      if (receipt.userId === bot.userId && receipt.askerId === bot.id && receipt.askerGeneration === st.generation)
        markAskHistoryStored(db, receipt);
    }
  });
  st.askReceipts = undefined;
}

function pushResult(turn: Turn, st: PausedTurn, call: ToolUseBlock, out: ToolOutput) {
  const parts = capParts(turn, typeof out.content === "string" ? [text(out.content)] : out.content); // L90 size cap tied to the model window
  st.results.push({ type: "tool_result", toolUseId: call.id, isError: out.isError || undefined, content: parts.map((p) => (p.type === "text" ? text(hideSecrets(turn.user.id, p.text)) : p)) });
  if (call.name === "bot_message" && !out.isError && out.askReceipt) (st.askReceipts ??= []).push(out.askReceipt);
  st.endTurn ||= !!out.endTurn;
}

function closeAfterLoopStop(turn: Turn, st: PausedTurn) {
  for (const r of st.pending) { st.results.push({ type: "tool_result", toolUseId: r.id, isError: true, content: [text("Not run: the turn was stopped because it was going round in circles.")] }); setStep(turn, st, r, "denied", tr(turn.user.locale, "not run")); }
  st.pending = [];
}

/**
 * Runs the read-only calls at the head of the batch side by side (up to PARALLEL_TOOLS at once). Each is judged first,
 * in the model's order and as if the calls before it had already brought in outside content (so opening a new site
 * after a search still asks): the run stops at the first one that would not simply be allowed, which then goes through
 * the normal path, alone. Results are recorded in the model's order. Returns how many calls ran (0: none, under 2).
 */
async function runParallel(turn: Turn, st: PausedTurn, verdicts: Map<string, Decision>, bound: Set<string>): Promise<number> {
  const max = config.parallelTools;
  if (max < 2) return 0;
  const cands: ToolUseBlock[] = [];
  for (const call of st.pending) { if (cands.length >= max || !parallelSafe(turn, call.name)) break; cands.push(call); }
  if (cands.length < 2) return 0;
  const batch: { call: ToolUseBlock; grant?: Grant }[] = [];
  let readsOutside = false;
  for (const call of cands) {
    if (!bound.has(call.id)) { await bindCall(turn, call); bound.add(call.id); }
    // Judged against the turn as it would be once the earlier calls of the run brought in outside content.
    const assumed = readsOutside && !turn.tainted;
    const v = assumed ? await authorize({ ...turn, tainted: true }, call) : verdicts.get(call.id) ?? await authorize(turn, call);
    if (!assumed) verdicts.set(call.id, v);
    if (v.kind !== "allow") break;
    batch.push({ call, grant: v.grant });
    if (turn.builtin.get(call.name)?.outside) readsOutside = true;
  }
  if (batch.length < 2) return 0;
  const outs = await Promise.all(batch.map(({ call, grant }) =>
    runReserved(turn, call, grant, "", actionHashFor(turn, call), (status, summary) => setStep(turn, st, call, status, summary, grant))));
  batch.forEach(({ call }, i) => {
    const out = outs[i];
    if (!turn.loopStop) { const why = (turn.guard ??= new LoopGuard()).check(call, out); if (why) { turn.loopStop = why; st.endTurn = true; } }
    pushResult(turn, st, call, out);
    st.pending.shift();
  });
  return batch.length;
}

/**
 * Runs one allowed call. An action that reaches outside Ollobu gets a reservation first (executions.ts): closed as
 * done or failed, or "uncertain" when the outcome cannot be known (timeout, dropped connection, the turn stopped while it
 * ran) — then it is never replayed, and the user gets a card. The words or reason that allowed it go into the activity log.
 */
export async function runReserved(turn: Turn, call: ToolUseBlock, grant: Grant | undefined, approvalId: string, hash: string, onStatus: (status: "running" | "done" | "error", summary?: string) => void): Promise<ToolOutput> {
  const { bot, user } = turn;
  const loc = user.locale;
  if(!exactRemoteGrantCurrent(turn,call,grant,hash)){
    if(approvalId)noteOutcome(bot,approvalId,"failed");if(turn.origin==="routine")turn.routineApprovalFailed=true;
    onStatus("error","authorization changed");return {content:"This provider action no longer has matching single-use authorization. Nothing was performed.",isError:true};
  }
  onStatus("running");
  if (grant?.quote || grant?.reason) setLive(user.id, bot.id, { caption: grant.quote ? tr(loc, "Because you said: “{quote}”", { quote: clip(grant.quote, 120) }) : grant.by === "conversation" ? clip(grant.reason ?? "", 120) : tr(loc, "Reviewer: {reason}", { reason: clip(grant.reason ?? "", 120) }) });
  const reserved = external(turn, call.name, call.input);
  const label = labelOf(turn, call.name);
  const decision = journalDecision(turn, call.name, grant);
  const exec = reserved ? executions.begin(bot, { tool: call.name, label, detail: describeArgs(withoutQuote(call.input)), hash, approvalId: approvalId || null, grant, thread: turn.thread }) : ""; beginUnprotected(turn, call, !!reserved, label); // L18 (restartguard.ts)
  const workflowReceipt=beginWorkflowReceipt(turn,call,exec);
  let out: ToolOutput;
  // A tool at work (a command, a background job, an office conversion, a screen action) is not silence (watch.ts).
  watchTool(bot.id, call.id, true);
  try {
    out = await execute(turn, call, exec, hash);
    activeTurns.acted(bot.id);
    if (exec) executions.finish(exec, out.isError ? "failed" : "done");
    finishWorkflowReceipt(turn,workflowReceipt,out.isError?"failed":"done",out.structured);
    if (grant && (grant.quote || grant.reason)) audit(user.id, "approval", `${bot.name} : ${label} — ${grant.by === "words" ? tr(loc, "because you said “{quote}”", { quote: clip(grant.quote ?? "", 200) }) : grant.by === "reviewer" ? tr(loc, "reviewer allowed: {reason}", { reason: clip(grant.reason ?? "", 200) }) : grant.by === "conversation" ? clip(grant.reason ?? "", 200) : grant.by}`, bot.id);
    out = await shrinkImages(afterTool(turn, call, out)); // L90 big pictures reduced (turnbudget.ts)
    onStatus(out.isError ? "error" : "done", out.summary);
    if (approvalId) { noteOutcome(bot, approvalId, out.isError ? "failed" : "done"); if(out.isError&&turn.origin==="routine")turn.routineApprovalFailed=true; } rememberAction(turn, call, hash, out);
    addJournal({ userId: user.id, botId: bot.id, tool: call.name, label: out.summary ? `${label} — ${out.summary}` : label, decision, quote: grant?.quote, reason: grant?.reason, status: out.isError ? "failed" : "done", origin: turn.origin ?? "", generation: turn.generation, thread: turn.thread });
  } catch (err) {
    const message = String((err as Error)?.message ?? err);
    const unknown = !!exec && outcomeUnknown(err, turn.signal.aborted);
    if (exec) { if (unknown) markUncertain(exec); else executions.finish(exec, "failed"); }
    finishWorkflowReceipt(turn,workflowReceipt,unknown||outcomeUnknown(err,turn.signal.aborted)?"uncertain":"failed");
    if (approvalId) { noteOutcome(bot, approvalId, unknown ? "uncertain" : "failed"); if(turn.origin==="routine")turn.routineApprovalFailed=true; }
    out = unknown
      ? { content: `Tool error: ${message}. The outcome is UNKNOWN: it may or may not have gone through. Do not try it again; the user was asked to check.`, isError: true }
      : blockedToolOutput(turn, err) ?? { content: `Tool error: ${message}`, isError: true }; // load fix 7: no computer to be had → one card, translated, with Continue
    out = appError(turn, err, out);
    onStatus("error", clip(unknown ? tr(loc, "outcome unknown") : blockedSummary(loc, err) ?? message, 200));
    addJournal({ userId: user.id, botId: bot.id, tool: call.name, label, decision, quote: grant?.quote, reason: clip(grant?.grantId ? `${grant.grantId} — ${message}` : message, 200), status: unknown ? "uncertain" : "failed", origin: turn.origin ?? "", generation: turn.generation, thread: turn.thread });
  } finally { watchTool(bot.id, call.id, false); endUnprotected(bot.id, call.id); }
  turn.toolsRun = (turn.toolsRun ?? 0) + 1;
  return out;
}

/** How a tool call is named for the user (step labels, the journal, reservations). */
function labelOf(turn: Turn, name: string): string {
  const loc = turn.user.locale;
  const b = turn.builtin.get(name);
  const r = turn.remote.get(name);
  return b ? tr(loc, b.label) : r ? `${r.connectorName}: ${r.remoteName.replace(/_/g, " ")}` : name;
}

/** What allowed a call that ran, for the journal: the grant if any, else a policy for something that changes things, else nothing needed. */
function journalDecision(turn: Turn, name: string, grant: Grant | undefined): "words" | "reviewer" | "approval" | "retry" | "conversation" | "policy" | "free" {
  if (grant) return grant.by;
  return groundable(turn, name) ? "policy" : "free";
}

/** Tools that end the turn on something only the user can answer: an active goal waits for them (goals.ts). */
const WAITS_FOR_USER = new Set(["ask_user", "connector_request", "secret_request", "plan_propose"]); // L79 plan_propose (richquestion.ts)

/** Bookkeeping once a tool has run: mark outside content, note it in the activity log, pass questions on. */
export function afterTool(turn: Turn, call: ToolUseBlock, out: ToolOutput): ToolOutput {
  const builtin = turn.builtin.get(call.name);
  const remote = turn.remote.get(call.name); if (remote) out = appEnvelope(out); // L93 standard first line (appenvelope.ts)
  if (builtin?.audited || remote) {
    const loc = turn.user.locale;
    const what = builtin ? tr(loc, builtin.label) : `${remote!.connectorName}: ${remote!.remoteName}`;
    audit(turn.user.id, "tool", `${turn.bot.name} : ${what}${out.summary ? ` — ${out.summary}` : ""}${out.isError ? ` (${tr(loc, "failed")})` : ""}`, turn.bot.id);
  }
  if (WAITS_FOR_USER.has(call.name) && !out.isError && (call.name !== "ask_user" || out.endTurn)) turn.waitsUser = true; // L25: a question another bot answered does not wait for the user
  if (call.name === "ask_user" && !out.isError && out.endTurn) tell({ type: "waiting", bot: turn.bot, text: [String(call.input.question ?? ""), ...(Array.isArray(call.input.options) ? call.input.options.map((o, i) => `${i + 1}. ${o}`) : [])].join("\n") });
  // Hosts read in this turn: going back to them later in the turn needs no new permission.
  if ((!out.isError || out.outside) && typeof call.input?.url === "string") { const h = hostOf(call.input.url); if (h) { if (call.name === "web_fetch" || call.name === "browser_open") turn.hosts.add(h); if (!out.isError) noteOpened(turn, h); } } // any tool that read the link counts as opening it (L64); only these two widen the turn's sites, an error page of theirs too
  if (call.name === "search_web" && !out.isError && typeof out.content === "string") for (const m of out.content.matchAll(/https?:\/\/\S+/g)) { const h = hostOf(m[0]); if (h) turn.hosts.add(h); }
  if (remote && !out.isError && typeof out.content === "string") for (const u of urlsIn(out.content)) turn.appUrls.add(u);
  noteCommand(turn, call); noteTool(turn, call, out);
  recordPeerReview(turn, call, out);
  out = flagClaimsAfterTool(turn, call, out); noteToolForReceipt(turn, call, out); noteAutoObservation(turn, call.name, withoutQuote(call.input), !!out.isError); if (out.isError) noteDiskTrouble(turn.bot, typeof out.content === "string" ? out.content : out.content.map((b) => (b.type === "text" ? b.text : "")).join(" "));
  // A result marked outside by the tool itself (e.g. a command that may have read the team folder) stays outside even when
  // it failed: a failing command still printed what it read.
  if (!(builtin?.outside || remote || out.outside) || (out.isError && !out.outside)) return out;
  turn.tainted = true;
  const parts = typeof out.content === "string" ? [text(out.content)] : out.content;
  return { ...out, content: [text(OUTSIDE_NOTE), ...parts] };
}

/** Full http(s) addresses in a piece of text, without trailing punctuation or quotes. */
export function urlsIn(s: string): string[] {
  return [...s.matchAll(/https?:\/\/[^\s<>"'`]+/gi)].map((m) => m[0].replace(/[),.;:!?\]}]+$/, "")).slice(0, 50);
}

/** After a restart, bots whose turn was cut off pick their work back up — carefully if they had already acted. */
export function recoverInterruptedTurns() {
  closeCutReplies(); purgeExpiredPages(); // navigation checkpoints past their lifetime go before any recovery looks at them
  // Queue rows this process does not hold: what was queued or running when the server stopped.
  const left = botQueue.unfinished().filter((r) => !liveJobs.has(r.id));
  const cutOff = new Set<string>(); migratePausedLanes(); settleCutApprovals(left, storeBatchHistory);
  // Lanes (lanes.ts): each turn under way is "bot" (the main chat) or "bot~thread"; each is recovered on its own.
  const marks = activeTurns.leftover();
  for (const { bot_id: lane, acted } of marks) {
    const [bot_id, th] = lane.split("~"); const thread = Number(th) || 0; const lk = laneKey(bot_id, thread);
    if (runningJob.has(lk)) continue;
    cutOff.add(lk);
    const bot = bots.byId(bot_id); stopLeftoverEngine(bot); // the subscription tool of that turn outlived the server (engine.ts)
    // A mark written before lanes is the bare bot id whatever the thread: it owns the bot's running row no lane claims.
    const row = left.find((r) => r.bot_id === bot_id && r.status === "running" && rowThread(r) === thread) ?? (thread ? undefined : left.find((r) => r.bot_id === bot_id && r.status === "running" && !marks.some((m) => m.bot_id === `${bot_id}~${rowThread(r)}`)));
    if (row) cutOff.add(laneKey(bot_id, rowThread(row)));
    if (bot?.kind === "agent" && !paused.get(lk)) closeInterruptedSteps(bot, lane, row ? rowThread(row) : thread);
    const held = bot?.kind === "agent" && !paused.get(lk) && holdAfterRestart(bot, row ? laneKey(bot_id, rowThread(row)) : lk, row); const recovery = held ? null : interruptedTrigger(row?.trigger, !!acted); // L18
    if (!bot || bot.kind !== "agent" || paused.get(lk) || !recovery) {
      activeTurns.end(lk);
      if (bot?.kind === "agent" && !paused.get(lk) && !recovery && !held)
        rows.append(bot, { kind: "notice", tone: "warn", text: tr(users.localeOf(bot.userId), "Interrupted while resuming. Check the last action and tell me what to continue.") }, thread || undefined);
      continue;
    }
    // Keep the original caller, thread, attachments and run id in the same queue position.
    q.tx(() => {
      if (row) botQueue.replace(row.id, recovery);
      else enqueue(bot_id, recovery);
      activeTurns.end(lk);
    });
    if (row) { row.status = "pending"; row.trigger = JSON.stringify(recovery); }
    rows.append(bot, { kind: "notice", tone: "info", text: tr(users.localeOf(bot.userId), "The server restarted while I was working. I am picking this back up.") }, threadOf(recovery));
    audit(bot.userId, "system", `${bot.name}: resumed after a server restart`, bot.id);
  }
  replayQueue(left, cutOff); clearUnprotectedMarkers(); recoverNotes(); // L94: notes a restart caught unread (steering.ts)
}
/** Before lanes, a paused turn in a thread was kept under the bare bot id: it moves to its lane's key (once, at start). */
function migratePausedLanes() { for (const r of q.all<{ bot_id: string; state: string }>("SELECT bot_id, state FROM paused")) { const t = paused.get<PausedTurn>(r.bot_id)?.thread ?? 0; if (t) q.tx(() => { paused.set(laneKey(r.bot_id, t), JSON.parse(r.state)); q.run("DELETE FROM paused WHERE bot_id = ?", r.bot_id); }); } }

/**
 * After a restart: the work that was waiting in the bots' queues runs again, in its order. A row still 'running' was the
 * turn the restart cut off: when its bot had a turn under way (active_turns), that turn's recovery covers it (it never
 * runs twice, and its "acted" flag decides how careful the recovery is); otherwise it had not started acting yet, and
 * runs again. Done work is never replayed.
 */
function replayQueue(left: QueuedWork[], cutOff: Set<string>) {
  botQueue.prune();
  let n = 0;
  for (const row of left) {
    if (row.status === "running" && cutOff.has(laneKey(row.bot_id, rowThread(row)))) { botQueue.done(row.id); continue; }
    const bot = bots.byId(row.bot_id);
    let trigger: Trigger | null = null;
    try { trigger = JSON.parse(row.trigger) as Trigger; } catch { /* unreadable: dropped below */ }
    if (!bot || bot.kind !== "agent" || !trigger || typeof trigger !== "object" || !("kind" in trigger)) { botQueue.done(row.id); continue; }
    if (row.status==="deferred" && waitForReview(row.id,bot,trigger)) continue;
    // "Pause": work set aside for a bot that is still paused stays set aside (releaseHeld runs it on resume).
    if (row.status === "held") { if (isPaused(bot)) continue; botQueue.unhold(row.id); }
    scheduleStoredTurn(row.id,row.bot_id,trigger);
    n++;
  }
  if (n) console.log(`${n} queued job(s) from before the restart are running again, in order.`);
}

/** Vault values (passwords, keys, TOTP seeds) must never reach a model, whatever a page or a command prints back. */
function hideSecrets(userId: string, s: string): string {
  return redactSecrets(userId, s);
}

/** The bot is deleted or its task cancelled while an approval was open: the request lapses and its calls are closed. */
function supersede(bot: BotRecord, st: PausedTurn) {
  const stoppedRoutine=pausedRoutineRun(bot,st);
  const approval = approvals.byId(st.approvalId);
  if (approval?.status === "pending") {
    approvals.resolve(approval.id, "expired");
    rows.updateCard(bot, approval.generation, approval.seq, (c) => (c.type === "approval" ? { ...c, status: "expired" } : c));
  }
  for (const call of st.pending) {
    st.results.push({ type: "tool_result", toolUseId: call.id, isError: true, content: [text("Skipped: the user sent a new message before this ran. Do not retry it unless they ask.")] });
    const seq = st.stepSeq[call.id];
    const row = seq ? rows.get(bot.id, st.generation, seq) : null;
    if (row?.body.kind === "step") rows.rewrite(bot, st.generation, seq, { ...row.body, status: "denied", summary: tr(users.localeOf(bot.userId), "skipped") });
  }
  if (st.generation === bot.generation) storeBatchHistory(bot, st, st.results);
  paused.clear(laneKey(bot.id, st.thread ?? 0));
  if(stoppedRoutine){runs.finish(stoppedRoutine,"error","stopped",undefined,{onlyRunning:true});emit(bot.userId,{type:"routines",botId:bot.id});}
}

/** Tool calls from a subscription bot that are waiting, inside the call, for the user's decision. */
const waiters = new Map<string, (status: string) => void>();
/** The bot each waiting approval belongs to. */
const waiterBot = new Map<string, string>();
const waitingFor = (botId: string) => [...waiterBot.values()].filter((b) => b === botId).length;

/**
 * Lapses the approvals a subscription turn of this bot is waiting on (B-5). Called for "restart the engine" and when the
 * bot is deleted — no longer for a new message from the user, which now waits for the decision (approval-wait.ts).
 */
export function expireEngineApprovals(botId: string) {
  for (const [id, owner] of [...waiterBot]) if (owner === botId) waiters.get(id)?.("expired");
}

/** Every approval of this bot still waiting lapses: the subscription ones and a paused turn of ours (bot deleted). */
export function expireAllApprovals(botId: string) {
  expireEngineApprovals(botId); for (const id of parkedOf(botId)) { lapse(id); forgetCall(id); }
  const bot = bots.byId(botId);
  if (bot) for (const l of paused.lanes<PausedTurn>(botId)) supersede(bot, l.state); // every lane (lanes.ts)
}

/**
 * At start-up: an approval asked inside a subscription turn lost the call that waited for it; it is parked (its card
 * stays open, approval-wait.ts) or, when it cannot be, marked expired. One that holds a paused turn of ours is kept.
 */
export function expireOrphanApprovals(): number {
  let n = 0;
  for (const u of users.all()) for (const a of approvals.pendingForUser(u.id)) {
    if (paused.lanes<PausedTurn>(a.botId).some((l) => l.state.approvalId === a.id) || parkApproval(a.id)) continue;
    lapse(a.id);
    n++;
  }
  return n;
}
function lapse(approvalId: string) {
  const a = approvals.byId(approvalId);
  if (!a || a.status !== "pending") return;
  approvals.resolve(a.id, "expired");
  const bot = bots.byId(a.botId);
  if (bot) rows.updateCard(bot, a.generation, a.seq, (c) => (c.type === "approval" ? { ...c, status: "expired" } : c));
}

/**
 * Shows an approval card and waits for the answer. Used when the bot runs on a subscription tool: its call blocks until
 * the user decides, for at most APPROVAL_EXPIRE_MIN (25 minutes by default); after that the request is "parked" — the
 * card stays open and its answer still counts (approval-wait.ts). The engine restarted or the turn stopped: it lapses.
 */
export async function waitForApproval(turn: Turn, call: ToolUseBlock, verdict: Extract<Verdict, { kind: "ask" }> & { why?: string; quote?: string; irreversible?: string; conversation?: boolean; resend?: { at: number } }, out?: { approvalId?: string }): Promise<"allowed" | "always" | "denied" | "expired" | "parked"> {
  const { bot, user } = turn;
  const approvalId = newId("apr");
  if (out) out.approvalId = approvalId;
  const hash = actionHashFor(turn, call);
  const card = rows.append(bot, { kind: "card", card: { type: "approval", approvalId, title: verdict.title, detail: cardDetail(call, verdict), tool: verdict.policyKey, source: verdict.source, status: "pending", parksAt: Date.now() + config.approvalExpireMs, ...(verdict.resend ? { resend: verdict.resend } : {}), ...(verdict.once ? { once: true } : {}), ...(verdict.why ? { why: verdict.why } : {}), ...(verdict.quote ? { quote: clip(verdict.quote, 400) } : {}), ...(verdict.irreversible ? { irreversible: true, irreversibleReason: verdict.irreversible } : {}), ...(verdict.conversation ? { conversation: true } : {}) } });
  approvals.create(bot.id, user.id, bot.generation, card.seq, verdict.policyKey, approvalId, hash); rememberCall(approvalId, turn, call);
  bots.bumpUnread(bot.id);
  setLive(user.id, bot.id, { running: false, activity: { kind: "waiting", since: Date.now() }, awaiting: { reason: verdict.reason, since: Date.now() } });
  emit(user.id, { type: "tasks", botId: bot.id });
  tell({ type: "waiting", bot, text: verdict.title, approvalId, tool: verdict.policyKey });
  const status = await new Promise<string>((resolve) => {
    const finish = (s: string) => { clearTimeout(timer); turn.signal.removeEventListener("abort", onAbort); waiters.delete(approvalId); waiterBot.delete(approvalId); resolve(s); };
    const onAbort = () => finish("expired");
    // Unanswered after APPROVAL_EXPIRE_MIN, the call stops waiting but the request stays open on its card ("parked").
    const timer = setTimeout(() => finish(parkApproval(approvalId) ? "parked" : "expired"), config.approvalExpireMs);
    turn.signal.addEventListener("abort", onAbort, { once: true });
    waiters.set(approvalId, finish);
    waiterBot.set(approvalId, bot.id);
  });
  if (status !== "parked" && status!=="allowed" && status!=="always" && turn.origin==="routine")turn.routineApprovalFailed=true;
  if (status !== "parked") forgetCall(approvalId); if (status === "expired") lapse(approvalId);
  // Single use, for this exact action (the call is in hand here, so it cannot have changed).
  let final = status;
  if ((status === "allowed" || status === "always") && !approvals.consume(approvalId, hash)) final = "expired";
  if(final==="expired"&&turn.origin==="routine")turn.routineApprovalFailed=true;
  // Back to work only once nothing else of this bot waits for the user (B-5.5).
  if (!waitingFor(bot.id)) {
    const remote = turn.remote.get(call.name);
    const allowed = status === "allowed" || status === "always";
    if (engineTurnOf(bot.id) === turn && !turn.signal.aborted)
      setLive(user.id, bot.id, { running: true, awaiting: null, activity: allowed && remote ? { kind: "connector", detail: remote.connectorName, since: Date.now() } : { kind: "thinking", since: Date.now() } });
    else clearLive(user.id, bot.id);
  }
  return final as "allowed" | "always" | "denied" | "expired" | "parked";
}

/**
 * Wave 7: asks the user on a card for something that is not a tool call of a turn — a program on the bot's computer
 * calling an API through the credential relay (egress.ts) — and waits for the answer (at most `timeoutMs`). The card is
 * single-use (no action hash: the caller holds the request in hand while it waits). "Always" sets the policy as usual,
 * unless the card is `once`.
 */
export async function askUser(bot: BotRecord, f: { title: string; detail: string; policyKey: string; source: string; once?: boolean }, timeoutMs = config.approvalExpireMs, signal?: AbortSignal): Promise<"allowed" | "always" | "denied" | "expired"> {
  const approvalId = newId("apr");
  const card = rows.append(bot, { kind: "card", card: { type: "approval", approvalId, title: f.title, detail: clip(f.detail, 1600), tool: f.policyKey, source: f.source, status: "pending", expiresAt: Date.now() + timeoutMs, ...(f.once ? { once: true } : {}) } }); // L139: the card shows its countdown
  approvals.create(bot.id, bot.userId, bot.generation, card.seq, f.policyKey, approvalId, null);
  bots.bumpUnread(bot.id);
  emit(bot.userId, { type: "tasks", botId: bot.id });
  tell({ type: "waiting", bot, text: f.title, approvalId, tool: f.policyKey });
  const status = await new Promise<string>((resolve) => {
    const finish = (s: string) => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); waiters.delete(approvalId); waiterBot.delete(approvalId); resolve(s); };
    const onAbort = () => finish("expired");
    const timer = setTimeout(() => finish("expired"), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    waiters.set(approvalId, finish);
    waiterBot.set(approvalId, bot.id);
  });
  if (status === "expired") lapse(approvalId);
  if ((status === "allowed" || status === "always") && !approvals.consume(approvalId, "")) return "expired";
  return status as "allowed" | "always" | "denied" | "expired";
}

/**
 * `actor` (wave 6): an admin of the workspace a bot is shared with, answering for its owner when the bot's rule lets
 * admins approve (routes.ts checks that). Their "Always" counts as once: standing permissions stay the owner's choice.
 */
export function decideApproval(userId: string, approvalId: string, decision: "allow" | "always" | "deny", actor?: { id: string; name: string }, pass?: FloorPass): boolean {
  const approval = approvals.byId(approvalId);
  if (!approval || approval.userId !== userId) return false;
  if (actor && actor.id !== userId && decision === "always") decision = "allow";
  if (approval.status !== "pending") return true;
  const bot = bots.byId(approval.botId); // floorClears: a card of the floor, with the option on, only with its code (floorrule.ts)
  if (!bot || (decision !== "deny" && !floorClears(approval, pass))) return false;
  // Nobody waits for this answer any more (the server restarted while a subscription turn waited): the card lapses.
  const held = paused.lanes<PausedTurn>(bot.id).find((l) => l.state.approvalId === approvalId)?.state; // the lane that waits for it (lanes.ts)
  if (!waiters.has(approvalId) && !held && !isParked(approval, bot)) { lapse(approvalId); return true; }
  // A card that does not offer "Always" (e.g. a command on the user's computer after outside content) counts it as once.
  const card = rows.get(bot.id, approval.generation, approval.seq);
  if (decision === "always" && card?.body.kind === "card" && card.body.card.type === "approval" && card.body.card.once) decision = "allow";
  const status = decision === "allow" ? "allowed" : decision === "always" ? "always" : "denied";
  approvals.resolve(approvalId, status);
  if (decision === "always") policies.set(userId, approval.tool, "always_allow");
  const loc = users.localeOf(userId);
  audit(userId, "approval", `${bot.name} : ${approval.tool} — ${tr(loc, decision === "allow" ? "allowed once" : decision === "always" ? "always allowed" : "refused")}${actor && actor.id !== userId ? ` (${actor.name})` : ""}`, bot.id);
  rows.updateCard(bot, approval.generation, approval.seq, (c) => (c.type === "approval" ? { ...c, status } : c));
  const waiting = waiters.get(approvalId);
  if (waiting) waiting(status);
  else enqueue(bot.id, parkedResume(approvalId, status) ?? { kind: "resume", workshop: held?.workshop, ...(held?.thread ? { thread: held.thread } : {}) });
  return true;
}

export const liveOf = getLive;

// Wave 7: the credential relay asks the user through the same approval cards (egress.ts cannot import this file).
setRelayAsker((bot, f) => askUser(bot, f, Math.min(config.approvalExpireMs, 5 * 60_000)));

// Background jobs (jobs.ts): a job that ended reaches its bot as a queued system message, never over an approval or a
// spend checkpoint the bot waits on (jobs.ts sends it once that is settled).
setJobWaker((botId, trigger) => enqueue(botId, trigger));
// A usage cap that stops this bot's unattended work holds the report too (it would only be set aside at every poll).
setJobBlocked((botId) => { const b = bots.byId(botId); return !!paused.get(botId) || !!checkpoints.pendingFor(botId) || (!!b && isPaused(b)) || (!!b && usageCaps.any(b.userId) && !!blockingCap(b, false)); });
export { startJobWatch };
