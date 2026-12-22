/**
 * The stdio MCP bridge (2026-12-13): for MCP clients that spawn a local server command instead of speaking
 * Streamable HTTP, this process presents the Bot API's MCP tools on stdio and forwards every call to
 * /api/v1/mcp (botmcp.ts) — or to /api/v1/team/mcp when SKLUBOT_TEAM_KEY is set (teammcp.ts, multi-bot).
 *
 *   SKLUBOT_URL=https://bots.example.test SKLUBOT_API_KEY=sk_bot_… npm exec -w server -- tsx src/mcpbridge.ts
 *   (from a built server: node server/dist/mcpbridge.js)
 *
 * The plain REST command line is scripts/sklubot.mjs (ask/send/wait/task/board/missions/pause…); this file
 * only bridges MCP. Stdout is the MCP protocol: diagnostics go to stderr, never stdout. No key, no bridge:
 * without SKLUBOT_URL and a key it prints the setup lines on stderr and exits 2. It can only ever call the
 * control servers above, which refuse approvals, deletion, settings, secrets and (per-bot key) other bots.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";

const USAGE = [
  "sklubot MCP bridge (stdio → /api/v1/mcp)",
  "Setup: SKLUBOT_URL=<server base, e.g. https://bots.example.test> and SKLUBOT_API_KEY=<a bot key> (or SKLUBOT_TEAM_KEY=<a team key> for /api/v1/team/mcp).",
  "Run it as the command of an MCP client (Claude Code, Codex…); it speaks MCP on stdin/stdout until the client closes it.",
].join("\n");

export interface BridgeConfig { base: string; key: string; teamKey: string }

export function bridgeConfigOf(env: Record<string, string | undefined>): BridgeConfig | string {
  const base = (env.SKLUBOT_URL ?? "").trim().replace(/(?<!\/)\/+$/, "");
  const key = (env.SKLUBOT_API_KEY ?? "").trim();
  const teamKey = (env.SKLUBOT_TEAM_KEY ?? "").trim();
  if (!base) return "SKLUBOT_URL is not set (the server address, e.g. https://bots.example.test).";
  try { new URL(base); } catch { return `SKLUBOT_URL is not an address: ${base}`; }
  if (!key && !teamKey) return "SKLUBOT_API_KEY is not set (create a key in the bot's settings → « API access »).";
  return { base, key, teamKey };
}

export async function runBridge(cfg: BridgeConfig): Promise<number> {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const { Server } = await import("@modelcontextprotocol/sdk/server/index.js");
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { CallToolRequestSchema, ListToolsRequestSchema } = await import("@modelcontextprotocol/sdk/types.js");
  const key = cfg.teamKey || cfg.key;
  const endpoint = cfg.teamKey ? "/api/v1/team/mcp" : "/api/v1/mcp";
  const client = new Client({ name: "sklubot-bridge", version: "1.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(`${cfg.base}${endpoint}`), {
    requestInit: { headers: { authorization: `Bearer ${key}`, connection: "close" } },
  });
  await client.connect(transport);
  const server = new Server({ name: "sklubot-bridge", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => client.listTools() as any);
  server.setRequestHandler(CallToolRequestSchema, async (req: any) =>
    client.callTool({ name: req.params.name, arguments: req.params.arguments ?? {} }) as any);
  await server.connect(new StdioServerTransport());
  return 0; // the stdio transport keeps the process alive until the client closes it
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h") || argv.includes("help")) {
    console.error(USAGE);
    return 0;
  }
  const cfg = bridgeConfigOf(env);
  if (typeof cfg === "string") {
    console.error(cfg);
    console.error(USAGE);
    return 2;
  }
  try {
    return await runBridge(cfg);
  } catch (err) {
    console.error(`sklubot bridge: ${(err as Error).message}`);
    return 1;
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const code = await main(process.argv.slice(2));
  process.exitCode = code;
  setTimeout(() => process.exit(code), 2000).unref();
}
