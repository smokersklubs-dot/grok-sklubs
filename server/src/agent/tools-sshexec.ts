import { ConvError } from "../convs.js";
import { listSshTargets, runSsh, sshTargetFor } from "../sshcomputers.js";
import { clip } from "../store.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./tools.js";

/**
 * `ssh_exec` (sshcomputers.ts): run a command on one of this bot's SSH computers (the owner's own machine,
 * key sealed server-side, closed argv `ssh` call). action "list" names the targets; action "exec" runs one
 * bounded command (output clipped, timeout clamped) — the same posture as the shell tool, on a machine the
 * owner chose to attach. The private key itself is never exposed to the bot or the chat.
 */
export const sshTools: BuiltinTool[] = [{
  spec: {
    name: "ssh_exec",
    description: "Use one of your SSH computers (a machine your owner attached). action \"list\": show them (id, label, host, user, last successful connection). action \"exec\": run ONE command there (target = the id or exact label from list, command = the command line the remote shell will run, timeout = seconds, 5–120). Output is clipped. The SSH key stays on the server and is never shown. When no target is listed, say so — do not invent a machine.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "exec"], description: "\"list\" to show the SSH computers, \"exec\" to run a command" },
        target: { type: "string", description: "For exec: the target id or exact label (from list)" },
        command: { type: "string", description: "For exec: the command line to run on that machine" },
        timeout: { type: "number", description: "For exec: seconds (default 60, clamped 5–120)" },
      },
      required: ["action"],
    },
  },
  activity: "shell", label: "SSH computer", sensitive: true, audited: true,
  detail: (a) => (typeof a.target === "string" ? clip(a.target, 60) : typeof a.command === "string" ? clip(a.command, 60) : undefined),
  async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
    try {
      if (a.action === "list") {
        const targets = listSshTargets(c.bot);
        if (!targets.length) return { content: "No SSH computer is attached to this bot.", summary: "0 SSH computer" };
        const lines = targets.map((t) => `- ${t.label} (${t.id}): ${t.user}@${t.host}:${t.port}${t.lastOkAt ? `, last OK ${new Date(t.lastOkAt).toISOString().slice(0, 16).replace("T", " ")} UTC` : ", never connected"}`);
        return { content: `SSH computers of this bot:\n${lines.join("\n")}`, summary: `${targets.length} SSH computer(s)` };
      }
      if (a.action !== "exec") return { content: 'action must be "list" or "exec".', isError: true, summary: "nothing run" };
      const command = String(typeof a.command === "string" ? a.command : "").trim();
      if (!command) return { content: "Give the command to run.", isError: true, summary: "nothing run" };
      if (command.length > 4000) return { content: "That command is too long (4000 characters at most).", isError: true, summary: "nothing run" };
      const row = sshTargetFor(c.bot, a.target);
      const r = await runSsh(row, command, typeof a.timeout === "number" ? a.timeout : 60);
      const out = [r.stdout.trim(), r.stderr.trim() ? `(stderr) ${r.stderr.trim()}` : ""].filter(Boolean).join("\n");
      return {
        content: r.ok ? (out || "(no output)") : `Command failed (exit ${r.code ?? "?"}).${out ? `\n${out}` : ""}`,
        ...(r.ok ? {} : { isError: true }),
        summary: `${row.label}: ${r.ok ? "ok" : "failed"} in ${r.ms} ms`,
      };
    } catch (e) {
      if (e instanceof ConvError) return { content: `${e.message} Nothing was run.`, isError: true, summary: "not run" };
      throw e;
    }
  },
}];
