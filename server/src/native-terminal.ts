import { config } from "./config.js";
import { computerKind, workspaceOf } from "./computer.js";
import { hostedMode } from "./hosted.js";
import { withPersonalTerminalComputer, docker, machineOf } from "./linux.js";
import { audit, type BotRecord } from "./store.js";
import { fail } from "./routeinput.js";
import { terminalArgs, terminalId, terminalInput, terminalSessions, validTerminalId, bufferArgs, terminalPolicy } from "./competitor/terminal-protocol.js";

export const nativeTerminalEnabled = (bot: BotRecord) => process.env.SKLUBOT_NATIVE_TERMINAL === "1" &&
  !hostedMode() && config.shellEnabled && computerKind() === "linux" && bot.kind === "agent" && machineOf(bot.id) === bot.id;
import { terminalDisplay } from "./competitor/terminal-display.js";
import { sshProfiles } from "./competitor/ssh-profile.js";
const busy = new Set<string>();
export const terminalSshProfiles = (bot:BotRecord) => nativeTerminalEnabled(bot) ? sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id).map(p=>({id:p.id,host:p.host,port:p.port,username:p.username})) : [];
type Command = (args: string[], input?: string) => ReturnType<typeof docker>;
const checked = async (run: Command, args: string[], input?: string) => {
  const result = await run(args, input);
  if (result.code !== 0 || result.timedOut) fail(409, "Terminal operation failed; check the session or desktop image. No command was replayed.");
  return result.stdout.toString("utf8");
};
async function list(run: Command) {
  const result = await run(terminalArgs("list"));
  if (result.code === 0 && !result.timedOut) return terminalSessions(result.stdout.toString("utf8"));
  if (result.code === 1 && !result.timedOut && /no server running|no sessions|error connecting.*No such file or directory/i.test(result.stderr)) return [];
  return fail(409, "Terminal engine unavailable; the desktop image must include tmux.");
}
export async function nativeTerminal(bot: BotRecord, action: "list" | "create" | "capture" | "input" | "close", id = "", value?: unknown) {
  if (!nativeTerminalEnabled(bot)) {
    if (action === "list") return { enabled: false, online: false, sessions: [] as string[] };
    return fail(404, "Native terminal is not enabled for this computer.");
  }
  if (action !== "list" && action !== "create" && !validTerminalId(id)) return fail(404, "Terminal does not exist.");
  const profile = action === "create" && value !== undefined ? sshProfiles(process.env.SKLUBOT_SSH_PROFILES,bot.userId,bot.id).find(p=>p.id===value) : undefined;
  if(action==="create" && value!==undefined && !profile) return fail(404,"SSH profile does not exist.");
  const input = action === "input" ? terminalInput(value) : null;
  if (action === "input" && !input) return fail(400, "Send one supported key or up to 4096 bytes of plain text.");
  if (busy.has(bot.id)) return fail(409, "A terminal operation is already in progress.");
  busy.add(bot.id);
  try {
    const result = await withPersonalTerminalComputer(bot.id, bot.userId, workspaceOf(bot.id), action === "create", async name => {
      const run: Command = (argv, stdin) => docker(["exec", ...(stdin === undefined ? [] : ["-i"]), name, ...argv], { timeoutMs: 12_000, maxBytes: 96_000, input: stdin });
      const sessions = await list(run).catch(err => { if (action === "list") return null; throw err; });
      if (!sessions) return { enabled: true, online: true, sessions: [] as string[], unavailable: true };
      if (action === "list") return { enabled: true, online: true, sessions };
      if (action === "create") {
        const policy = terminalPolicy();
        if (sessions.length >= policy.limit) return fail(409, `At most ${policy.limit} terminals per computer.`);
        const created = terminalId();
        await checked(run, terminalArgs("create", created, "", profile, policy.lifetimeSeconds));
        audit(bot.userId, "computer", profile ? "Owner opened authorized SSH terminal: "+profile.id : "Owner opened a native terminal", bot.id);
        return { enabled: true, online: true, sessions: [...sessions, created], id: created };
      }
      if (!sessions.includes(id)) return fail(404, "Terminal does not exist.");
      if (action === "capture") {
        const display = terminalDisplay(await checked(run, terminalArgs("capture", id)));
        return { enabled: true, online: true, sessions, output: display.plain, styledOutput: display.styled };
      }
      if (action === "close") {
        await checked(run, terminalArgs("close", id));
        audit(bot.userId, "computer", "Owner closed a native terminal", bot.id);
        return { enabled: true, online: true, sessions: sessions.filter(s => s !== id) };
      }
      if (input && "key" in input) await checked(run, terminalArgs("key", id, input.key));
      else if (input && "text" in input) {
        const buffer = "buf-" + terminalId().slice(4);
        try {
          await checked(run, bufferArgs("load", id, buffer), input.text);
          await checked(run, bufferArgs("paste", id, buffer));
        } finally { await run(bufferArgs("delete", id, buffer)).catch(() => {}); }
      }
      return { enabled: true, online: true, sessions };
    });
    if (result) return result;
    if (action === "list") return { enabled: true, online: false, sessions: [] as string[] };
    return fail(409, "Computer is asleep or unavailable; terminal state was not replayed.");
  } finally { busy.delete(bot.id); }
}
