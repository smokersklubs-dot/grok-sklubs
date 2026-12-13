/**
 * The Sklubot command line, for driving ONE bot from outside (terminal, scripts, another agent on your PC):
 *   SKLUBOT_URL=https://bots.example.test SKLUBOT_API_KEY=sk_bot_… npm exec -w server -- tsx src/sklubot-cli.ts <command>
 *   (from a built server: node server/dist/sklubot-cli.js <command>)
 *
 * Commands (a bot API key, botapi.ts — scopes still apply: read / write / tasks):
 *   bots                                        the bot this key reaches, its state, the key's scopes
 *   send <text…> [--wait <seconds>]             send a message (as an outside program, never as the owner);
 *                                               --wait then prints the reply JSON once it is done (or the wait ends)
 *   wait <seq> [--timeout <seconds>]            wait for the reply to a sent message (default 30 s)
 *   read [--after <seq>] [--limit <n>]          read the conversation (words only)
 *   task <objective…> [--max-rounds <n>]        give the bot a goal (goal mode)
 *   board <title…> [--priority 1-5] [--description <text>]   add a board task and launch it
 *   tasks                                       list this bot's board tasks
 *   missions                                    list this bot's missions (status, progress)
 *   pause | resume                              pause/resume this bot alone
 *   mcp                                         stdio MCP bridge: forwards tools/list + tools/call to
 *                                               /api/v1/mcp (or /api/v1/team/mcp when SKLUBOT_TEAM_KEY is set),
 *                                               for MCP clients that spawn a local server (Claude Code, Codex…)
 *
 * Output is JSON on stdout (one object), errors as « error (code): … » on stderr with exit 1; a missing
 * URL/key is exit 2 with the setup lines. Nothing here can approve, delete, change settings or read secrets:
 * it only ever calls the Bot API, which itself refuses all of that (botapi.ts, botmcp.ts).
 */
import { pathToFileURL } from "node:url";
import path from "node:path";

export interface CliConfig { base: string; key: string; teamKey: string }

export function usage(): string {
  return [
    "sklubot — drive one Sklubot bot from outside (docs/API-BOT.md)",
    "Setup: SKLUBOT_URL=<server base, e.g. https://bots.example.test> and SKLUBOT_API_KEY=<a bot key from the bot's settings → API access>",
    "Commands: bots | send <text…> [--wait <s>] | wait <seq> [--timeout <s>] | read [--after <seq>] [--limit <n>] | task <objective…> [--max-rounds <n>] | board <title…> [--priority 1-5] [--description <text>] | tasks | missions | pause | resume | mcp",
  ].join("\n");
}

/** Splits argv into positionals and `--flag value` / `--flag=value` options (last flag value wins). */
export function parseArgs(argv: string[]): { command: string; rest: string[]; opts: Map<string, string> } {
  const [command = "", ...tail] = argv;
  const rest: string[] = [];
  const opts = new Map<string, string>();
  for (let i = 0; i < tail.length; i++) {
    const a = tail[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 2) { opts.set(a.slice(2, eq), a.slice(eq + 1)); continue; }
      const next = tail[i + 1];
      if (next !== undefined && !next.startsWith("--")) { opts.set(a.slice(2), next); i++; }
      else opts.set(a.slice(2), "true");
    } else rest.push(a);
  }
  return { command, rest, opts };
}

function configOf(opts: Map<string, string>, env: Record<string, string | undefined>): CliConfig | string {
  const base = (opts.get("url") ?? env.SKLUBOT_URL ?? "").trim().replace(/\/+$/, "");
  const key = (opts.get("key") ?? env.SKLUBOT_API_KEY ?? "").trim();
  const teamKey = (opts.get("team-key") ?? env.SKLUBOT_TEAM_KEY ?? "").trim();
  if (!base) return "SKLUBOT_URL is not set (the server address, e.g. https://bots.example.test).";
  try { new URL(base); } catch { return `SKLUBOT_URL is not an address: ${base}`; }
  if (!key && !teamKey) return "SKLUBOT_API_KEY is not set (create a key in the bot's settings → « API access »).";
  return { base, key, teamKey };
}

async function callApi(cfg: CliConfig, method: string, pathName: string, body?: unknown): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${cfg.base}/api/v1${pathName}`, {
      method,
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json", connection: "close" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(`could not reach ${cfg.base} (${(err as Error).message})`);
  }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) {
    const msg = typeof json?.error === "string" ? json.error : `HTTP ${res.status}`;
    const code = typeof json?.code === "string" ? ` (${json.code})` : "";
    throw new Error(`${msg}${code}`);
  }
  return json;
}

/** The stdio MCP bridge: a local server for the spawning client, forwarding to the HTTP control server. */
async function runMcpBridge(cfg: CliConfig): Promise<number> {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const { Server } = await import("@modelcontextprotocol/sdk/server/index.js");
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { CallToolRequestSchema, ListToolsRequestSchema } = await import("@modelcontextprotocol/sdk/types.js");
  const key = cfg.teamKey || cfg.key;
  const endpoint = cfg.teamKey ? "/api/v1/team/mcp" : "/api/v1/mcp";
  const client = new Client({ name: "sklubot-cli", version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(`${cfg.base}${endpoint}`), {
    requestInit: { headers: { authorization: `Bearer ${key}` } },
  });
  await client.connect(transport);
  const server = new Server({ name: "sklubot-cli", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => client.listTools() as any);
  server.setRequestHandler(CallToolRequestSchema, async (req: any) =>
    client.callTool({ name: req.params.name, arguments: req.params.arguments ?? {} }) as any);
  await server.connect(new StdioServerTransport());
  return 0; // the stdio transport keeps the process alive until the client closes it
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  const { command, rest, opts } = parseArgs(argv);
  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(usage());
    return command ? 0 : 2;
  }
  const cfg = configOf(opts, env);
  if (typeof cfg === "string") {
    console.error(cfg);
    console.error(usage());
    return 2;
  }
  const text = rest.join(" ").trim();
  try {
    switch (command) {
      case "bots":
        console.log(JSON.stringify(await callApi(cfg, "GET", "/bot"), null, 2));
        return 0;
      case "send": {
        if (!text) { console.error("send needs a text: sklubot send <text…>"); return 2; }
        const sent = await callApi(cfg, "POST", "/bot/messages", { text });
        const waitS = opts.get("wait");
        if (waitS === undefined) { console.log(JSON.stringify(sent, null, 2)); return 0; }
        const replied = await callApi(cfg, "GET", `/bot/messages/${sent.seq}/wait?timeout=${encodeURIComponent(waitS === "true" ? "30" : waitS)}`);
        console.log(JSON.stringify({ ...sent, reply: replied }, null, 2));
        return 0;
      }
      case "wait": {
        const seq = rest[0];
        if (!seq || !/^\d+$/.test(seq)) { console.error("wait needs a message number: sklubot wait <seq>"); return 2; }
        const qs = opts.get("timeout") ? `?timeout=${encodeURIComponent(opts.get("timeout")!)}` : "";
        console.log(JSON.stringify(await callApi(cfg, "GET", `/bot/messages/${seq}/wait${qs}`), null, 2));
        return 0;
      }
      case "read": {
        const qs = new URLSearchParams();
        if (opts.get("after")) qs.set("after", opts.get("after")!);
        if (opts.get("limit")) qs.set("limit", opts.get("limit")!);
        const s = qs.toString();
        console.log(JSON.stringify(await callApi(cfg, "GET", `/bot/messages${s ? `?${s}` : ""}`), null, 2));
        return 0;
      }
      case "task": {
        if (!text) { console.error("task needs an objective: sklubot task <objective…>"); return 2; }
        const body: Record<string, unknown> = { objective: text };
        if (opts.get("max-rounds")) body.maxRounds = Number(opts.get("max-rounds"));
        console.log(JSON.stringify(await callApi(cfg, "POST", "/bot/tasks", body), null, 2));
        return 0;
      }
      case "board": {
        if (!text) { console.error("board needs a title: sklubot board <title…>"); return 2; }
        const body: Record<string, unknown> = { title: text };
        if (opts.get("description")) body.description = opts.get("description");
        if (opts.get("priority")) body.priority = Number(opts.get("priority"));
        console.log(JSON.stringify(await callApi(cfg, "POST", "/bot/board-tasks", body), null, 2));
        return 0;
      }
      case "tasks":
        console.log(JSON.stringify(await callApi(cfg, "GET", "/bot/board-tasks"), null, 2));
        return 0;
      case "missions":
        console.log(JSON.stringify(await callApi(cfg, "GET", "/bot/missions"), null, 2));
        return 0;
      case "pause":
        console.log(JSON.stringify(await callApi(cfg, "POST", "/bot/pause", {}), null, 2));
        return 0;
      case "resume":
        console.log(JSON.stringify(await callApi(cfg, "POST", "/bot/resume", {}), null, 2));
        return 0;
      case "mcp":
        return await runMcpBridge(cfg);
      default:
        console.error(`Unknown command: ${command}\n${usage()}`);
        return 2;
    }
  } catch (err) {
    console.error(`error: ${(err as Error).message}`);
    return 1;
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const code = await main(process.argv.slice(2));
  process.exitCode = code;
  // Let the HTTP sockets drain (an immediate process.exit races their close on Windows/libuv);
  // the unref'd timer only fires while something else keeps the loop alive.
  setTimeout(() => process.exit(code), 2000).unref();
}
