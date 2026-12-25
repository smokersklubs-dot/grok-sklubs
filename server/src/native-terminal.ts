import { config } from "./config.js";
import { computerKind, workspaceOf } from "./computer.js";
import { hostedMode } from "./hosted.js";
import { withPersonalTerminalComputer, docker, machineOf, holdMachine, onComputerStopping, allMachines } from "./linux.js";
import { audit, bots, type BotRecord } from "./store.js";
import { fail } from "./routeinput.js";
import { terminalArgs, terminalId, terminalInput, terminalSessions, validTerminalId, bufferArgs, terminalPolicy, terminalLauncher, launcherProbe } from "./competitor/terminal-protocol.js";

export const nativeTerminalEnabled = (bot: BotRecord) => nativeTerminalOff(bot) === null;
/**
 * Why the terminal is off for this bot, or null when it is on. The panel shows the reason and what to do instead of a
 * bare « Indisponible » (audit 16/12). The hosted service comes first: its customers have no server setting to change.
 */
export type NativeTerminalOff = "setting" | "hosted" | "shell" | "computer" | "bot";
export function nativeTerminalOff(bot: BotRecord): NativeTerminalOff | null {
  if (hostedMode()) return "hosted";
  if (process.env.SKLUBOT_NATIVE_TERMINAL !== "1") return "setting";
  if (!config.shellEnabled) return "shell";
  if (computerKind() !== "linux") return "computer";
  if (bot.kind !== "agent" || machineOf(bot.id) !== bot.id) return "bot";
  return null;
}
import { terminalDisplay } from "./competitor/terminal-display.js";
import { sshProfiles, sshLaunchBinding, terminalLaunchAllowed } from "./competitor/ssh-profile.js";
import { db } from "./db.js";
import { terminalRegistry, type SessionMetadata } from "./competitor/terminal-registry.js";
import { terminalRetention } from "./competitor/terminal-retention.js";
import { confirmTerminalMutation } from "./competitor/terminal-confirmation.js";
import { collectTerminalInventory, TERMINAL_INVENTORY_BYTES } from "./competitor/terminal-inventory.js";
const registry = terminalRegistry(db);
const retention = terminalRetention();
onComputerStopping(id => retention.release(id));
/** A confirmed, authorized session can occupy its existing bounded computer even
 * with no browser connected. Never hold an unbound/unauthorized terminal. */
function retainConfirmed(bot:BotRecord, metadata:SessionMetadata[], lifetimeSeconds:number) {
  if(process.env.SKLUBOT_TERMINAL_KEEP_AWAKE==="0" || !nativeTerminalEnabled(bot)){
    retention.release(bot.id);return;
  }
  const profiles=sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id);
  const until=metadata.reduce((deadline,s)=>s.state==="live"&&terminalLaunchAllowed(registry.launchBinding(bot,s.session_id),s.profile_id,profiles)
    ? Math.max(deadline,s.created_at+lifetimeSeconds*1000) : deadline,0);
  retention.sync(bot.id,until,()=>holdMachine(bot.id));
}
export const terminalSshProfiles = (bot:BotRecord) => nativeTerminalEnabled(bot) ? sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id).map(p=>({id:p.id,host:p.host,port:p.port,username:p.username})) : [];
type Command = (args: string[], input?: string, complete?: boolean) => ReturnType<typeof docker>;
const checked = async (run: Command, args: string[], input?: string) => {
  const result = await run(args, input);
  if (result.code !== 0 || result.timedOut) fail(409, "Terminal operation failed; check the session or desktop image. No command was replayed.");
  return result.stdout.toString("utf8");
};
async function list(run: Command) {
  const result = await run(terminalArgs("list"), undefined, true).catch(() => fail(409, "Terminal engine unavailable; the desktop image must include tmux."));
  if (result.code === 0 && !result.timedOut) return terminalSessions(result.stdout.toString("utf8"));
  if (result.code === 1 && !result.timedOut && /no server running|no sessions|error connecting.*No such file or directory/i.test(result.stderr)) return [];
  return fail(409, "Terminal engine unavailable; the desktop image must include tmux.");
}
export async function nativeTerminal(bot: BotRecord, action: "list" | "create" | "capture" | "input" | "close", id = "", value?: unknown) {
  if (!nativeTerminalEnabled(bot)) {
    retention.release(bot.id);
    if (action === "list") return { enabled: false, online: false, sessions: [] as string[], off: nativeTerminalOff(bot) };
    return fail(404, "Native terminal is not enabled for this computer.");
  }
  if (action !== "list" && action !== "create" && !validTerminalId(id)) return fail(404, "Terminal does not exist.");
  const launcher = action === "create" ? terminalLauncher(value) : null;
  const profile = action === "create" && typeof value === "string" ? sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id).find(p=>p.id===value) : undefined;
  if(action==="create" && value!==undefined && !profile && !launcher) return fail(404,"Terminal launcher or SSH profile does not exist.");
  const input = action === "input" ? terminalInput(value) : null;
  if (action === "input" && !input) return fail(400, "Send one supported key or up to 4096 bytes of plain text.");
  const policy = terminalPolicy();
  const token = registry.acquire(bot, action);
  if (!token) {
    if (action === "list") return { policy, enabled: true, online: false, sessions: [] as string[], operationBlocked: true, sessionMetadata: registry.snapshot(bot), metadataStale: true };
    return fail(409, "A terminal operation is active or awaiting operator recovery.");
  }
  let uncertain = false;
  try {
    const result = await withPersonalTerminalComputer(bot.id, bot.userId, workspaceOf(bot.id), action === "create", async name => {
      const run: Command = (argv, stdin, complete = false) => {
        const args = ["exec", ...(stdin === undefined ? [] : ["-i"]), name, ...argv];
        const options = { timeoutMs: 12_000, maxBytes: TERMINAL_INVENTORY_BYTES, input: stdin };
        return complete ? collectTerminalInventory(sink => docker(args, { ...options, output: sink })) : docker(args, options);
      };
      const mutate = async (args: string[], stdin?: string) => {
        registry.assertHeld(bot, token);
        uncertain = true;
        const output = await checked(run, args, stdin);
        uncertain = false;
        return output;
      };
      const sessions = await list(run).catch(err => { if (action === "list") return null; throw err; });
      if (!sessions) return { policy, enabled: true, online: true, sessions: [] as string[], unavailable: true, sessionMetadata: registry.snapshot(bot), metadataStale: true };
      const sessionMetadata = registry.observe(bot, token, sessions);
      retainConfirmed(bot,sessionMetadata,policy.lifetimeSeconds);
      if (action === "list") return { policy, enabled: true, online: true, sessions, sessionMetadata };
      if (action === "create") {
        if (sessions.length >= policy.limit) return fail(409, `At most ${policy.limit} terminals per computer.`);
        if (launcher) {
          const installed = await run(launcherProbe(launcher));
          if (installed.code !== 0 || installed.timedOut) return fail(409, "Coding CLI is not installed or available in this computer. Install the official CLI in your sandbox first.");
        }
        const created = terminalId();
        // Record provenance BEFORE a command that might outlive this server or lose its response.
        if (profile && !sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id).some(p=>sshLaunchBinding(p)===sshLaunchBinding(profile)))
          return fail(403,"SSH profile changed before launch.");
        registry.prepareLaunch(bot,token,created,profile?.id ?? null,profile ? sshLaunchBinding(profile) : "local-v1");
        await mutate(terminalArgs("create", created, "", profile, policy.lifetimeSeconds, launcher ?? undefined));
        uncertain = true;
        const observed = await confirmTerminalMutation(created, true, () => list(run)).catch(() => fail(409, "Terminal launch not confirmed; operator review required. No command was replayed."));
        retainConfirmed(bot,registry.observe(bot, token, observed, {id:created,profileId:profile?.id ?? null}),policy.lifetimeSeconds);
        uncertain = false;
        audit(bot.userId, "computer", profile ? "Owner opened authorized SSH terminal: "+profile.id : launcher ? "Owner opened coding CLI: "+launcher : "Owner opened a native terminal", bot.id);
        return { policy, enabled: true, online: true, sessions: observed, id: created };
      }
      if (!sessions.includes(id)) return fail(404, "Terminal does not exist.");
      // Revalidate launch provenance and current SSH endpoint. Close remains allowed.
      const currentProfile = sessionMetadata.find(s=>s.session_id===id)?.profile_id;
      const assertProfileAllowed = () => {
        if (!terminalLaunchAllowed(registry.launchBinding(bot,id),currentProfile ?? null,sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id)))
          fail(403, "Terminal launch authorization cannot be verified. Close and recreate the session.");
      };
      if (action === "capture") {
        assertProfileAllowed();
        const display = terminalDisplay(await checked(run, terminalArgs("capture", id)));
        return { policy, enabled: true, online: true, sessions, output: display.plain, styledOutput: display.styled };
      }
      if (action === "close") {
        await mutate(terminalArgs("close", id));
        uncertain = true;
        const observed = await confirmTerminalMutation(id, false, () => list(run)).catch(() => fail(409, "Terminal closure not confirmed; operator review required. No command was replayed."));
        retainConfirmed(bot,registry.observe(bot, token, observed, undefined, id),policy.lifetimeSeconds);
        uncertain = false;
        audit(bot.userId, "computer", "Owner closed a native terminal", bot.id);
        return { policy, enabled: true, online: true, sessions: observed };
      }
      assertProfileAllowed();
      if (input && "key" in input) await mutate(terminalArgs("key", id, input.key));
      else if (input && "text" in input) {
        const buffer = "buf-" + terminalId().slice(4);
        try {
          await mutate(bufferArgs("load", id, buffer), input.text);
          assertProfileAllowed();
          await mutate(bufferArgs("paste", id, buffer));
        } finally {
          registry.assertHeld(bot, token);
          await run(bufferArgs("delete", id, buffer)).catch(() => {});
        }
      }
      return { policy, enabled: true, online: true, sessions };
    });
    if (result) return result;
    retention.release(bot.id);
    if (action === "list") return { policy, enabled: true, online: false, sessions: [] as string[], sessionMetadata: registry.snapshot(bot), metadataStale: true };
    return fail(409, "Computer is asleep or unavailable; terminal state was not replayed.");
  } finally { if (!uncertain) registry.release(bot, token); }
}

/** Observe existing, previously bound sessions only. Never wake, create, type or unlock an uncertain operation.
 * Reacquire one reservation after server restart; observe voluntary exits even with no browser connected. */
export async function reconcileNativeTerminals() {
  if (process.env.SKLUBOT_NATIVE_TERMINAL!=="1" || process.env.SKLUBOT_TERMINAL_KEEP_AWAKE==="0") return;
  const {lifetimeSeconds}=terminalPolicy();
  for (const m of allMachines()) {
    if (m.power!=="running") {retention.release(m.key);continue;}
    const bot=bots.byId(m.key);
    if(!bot || bot.userId!==m.userId || !nativeTerminalEnabled(bot)){retention.release(m.key);continue;}
    const profiles=sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id);
    const candidates=registry.snapshot(bot).filter(s=>s.state==="live" && s.created_at+lifetimeSeconds*1000>Date.now() && terminalLaunchAllowed(registry.launchBinding(bot,s.session_id),s.profile_id,profiles));
    if(!candidates.length){retention.release(m.key);continue;}
    try { await nativeTerminal(bot,"list"); } catch { /* Retry observations only; never clear an uncertain mutation. */ }
  }
}
let watching=false;
let watchTimer:ReturnType<typeof setInterval>|undefined;
export function startNativeTerminalWatch() {
  if (watchTimer || config.schedulerOff || process.env.SKLUBOT_NATIVE_TERMINAL!=="1") return;
  const tick=async()=>{
    if(watching)return;
    watching=true;
    try{await reconcileNativeTerminals();}catch(e){console.error("[terminal watch]",e);}
    finally{watching=false;}
  };
  void tick();
  watchTimer=setInterval(()=>void tick(),45000);
  watchTimer.unref();
}
