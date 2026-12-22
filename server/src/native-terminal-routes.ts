import type { Context, Hono } from "hono";
import { body, fail } from "./routeinput.js";
import { nativeTerminal, terminalSshProfiles } from "./native-terminal.js";
import { terminalLauncher } from "./competitor/terminal-protocol.js";
import type { BotRecord } from "./store.js";

type E = { Variables: { user: import("./store.js").UserRecord } };

/** Mount only after the native API's session, origin and email gates.
 * The existing ownAgent guard deliberately excludes shared/workspace guests.
 * All responses are private and non-cacheable; the session registry is the sole authority.
 */
export function registerNativeTerminalRoutes(api: Hono<E>, ownAgent: (c: Context<E>) => BotRecord) {
  const base = "/bots/:id/terminals";
  const owner = (c: Context<E>) => {
    c.header("Cache-Control", "private, no-store");
    return ownAgent(c);
  };
  api.get(base, async c => c.json(await nativeTerminal(owner(c), "list")));
  api.post(base, async c => c.json(await nativeTerminal(owner(c), "create")));
  api.post(base + "/launch", async c => {
    const bot = owner(c);
    const value = await body(c);
    if (!terminalLauncher(value)) return fail(400, "Select Claude Code, Codex or OpenCode.");
    return c.json(await nativeTerminal(bot, "create", "", value));
  });
  api.get("/bots/:id/terminal-ssh-profiles", c => c.json({ profiles: terminalSshProfiles(owner(c)) }));
  api.post(base + "/ssh", async c => {
    const bot = owner(c);
    const value = await body(c);
    if (typeof value.profile !== "string" || !value.profile) return fail(400, "Select an authorized SSH profile.");
    return c.json(await nativeTerminal(bot, "create", "", value.profile));
  });
  api.get(base + "/:terminalId", async c => c.json(await nativeTerminal(owner(c), "capture", c.req.param("terminalId"))));
  api.post(base + "/:terminalId/input", async c => {
    const bot = owner(c);
    return c.json(await nativeTerminal(bot, "input", c.req.param("terminalId"), await body(c)));
  });
  api.delete(base + "/:terminalId", async c => c.json(await nativeTerminal(owner(c), "close", c.req.param("terminalId"))));
}
