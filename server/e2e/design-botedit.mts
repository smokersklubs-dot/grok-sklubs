// helper for e2e: runs the REAL canvix_edit tool as a companion on the shared DATA_DIR
const { bots, users } = await import("../src/store.js");
const { designStudioBotTools } = await import("../src/agent/design-studio-bot-tools.js");
const [, , botId, id, version, name, cmds] = process.argv; // optional 5th argument: the commands, as JSON
const bot = bots.byId(botId)!, user = users.byId(bot.userId)!;
const tool = designStudioBotTools.find((t) => t.spec.name === "canvix_edit")!;
const r = await tool.run({ id, expectedVersion: Number(version), commands: cmds ? JSON.parse(cmds) : [{ op: "add", layer: { type: "text", name, x: 40, y: 40, width: 400, height: 90, fill: "var(--bot-bleu-nuit)", text: name, fontSize: 48 } }] }, { bot, user, depth: 0, signal: new AbortController().signal } as never);
console.log(JSON.stringify({ isError: !!r.isError, content: r.content.slice(0, 200) }));
