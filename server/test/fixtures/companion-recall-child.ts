// Real file-backed SKLUBOT lookup after restarting Node. No prior messages or expected answer in this process.
if (!process.env.DB_PATH?.endsWith("eval.db") || !process.env.DATA_DIR?.includes("companion-restart-")) throw new Error("isolated fixture only");
const { searchNotes } = await import("../../src/agent/recall.js");
const [topic, bot, other] = process.argv.slice(2);
const { content, count } = searchNotes(bot, topic);
console.log("RECALL " + JSON.stringify({ content, count, other: searchNotes(other, topic).content }));
export {};
