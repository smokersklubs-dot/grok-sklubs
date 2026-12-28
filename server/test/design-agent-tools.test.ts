import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Design Studio in a conversation: the panel tells the owner « demande-lui : propose des améliorations ». The tools
// design_list / design_read / design_propose must therefore be in the tool list a bot really gets (builtinTools, the
// same call as agent/loop.ts and botreach.ts), only reach the bot owner's designs, and only ever create a pending
// proposal the owner accepts or rejects.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-design-agent-"));
process.env.SESSION_SECRET = "design-agent-secret-design-agent-0001";
process.env.NO_SCHEDULER = "1";

const { users, bots } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { designs, proposals } = await import("../src/design-store.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { reachCard } = await import("../src/botreach.js");

const alice = users.create("alice-design-agent@example.test", "Alice", hashPassword("riviere-calme-1"), "fr");
const bob = users.create("bob-design-agent@example.test", "Bob", hashPassword("montagne-haute-11"), "en");
const aliceBot = bots.create(alice.id, { name: "Atlas" } as never);
const bobBot = bots.create(bob.id, { name: "Borée" } as never);
const doc = { v: 1, width: 400, height: 300, pages: [{ id: "p1", name: "Cover", background: "#ffffff", nodes: [
  { id: "title", type: "text", name: "Title", x: 20, y: 20, w: 300, h: 60, text: "Fictive cover", fontSize: 32, fill: "#222222" },
] }] };
const ctx = (bot: typeof aliceBot, userId: string) => ({ bot: bots.byId(bot.id)!, user: users.byId(userId)!, depth: 0, signal: new AbortController().signal }) as never;
const NAMES = ["design_list", "design_read", "design_propose"];

test("the design tools are offered to the bot, in the « pages » family the owner can switch off", () => {
  const tools = builtinTools({ owner: alice.id, bgTasks: false });
  for (const n of NAMES) assert.equal(tools.filter((t) => t.spec.name === n).length, 1, `${n} offered once`);
  assert.ok(tools.filter((t) => NAMES.includes(t.spec.name)).every((t) => t.group === "pages"));
  const off = builtinTools({ owner: alice.id, bgTasks: false, disabled: ["pages"] });
  assert.ok(!off.some((t) => NAMES.includes(t.spec.name)), "switched off with the pages family");
  const reach = reachCard(bots.byId(aliceBot.id)!).families.find((f) => f.group === "pages")!;
  assert.ok(reach.reads.includes("design_list") && reach.reads.includes("design_read"), "read-only tools listed as reads");
  assert.ok([...reach.acts, ...reach.asks].includes("design_propose"));
});

test("a bot reaches only its owner's designs and only proposes", async () => {
  const d = designs.create(alice.id, { title: "Affiche fictive", doc });
  const tool = (n: string) => builtinTools({ owner: alice.id, bgTasks: false }).find((t) => t.spec.name === n)!;

  const listed = await tool("design_list").run({}, ctx(aliceBot, alice.id));
  assert.ok(!listed.isError && listed.content.includes(d.id), listed.content);
  const read = await tool("design_read").run({ id: d.id }, ctx(aliceBot, alice.id));
  assert.ok(!read.isError && read.content.includes("Fictive cover"), read.content);

  // Another account's bot: nothing of Alice's is visible or proposable.
  const bobList = await tool("design_list").run({}, ctx(bobBot, bob.id));
  assert.ok(!bobList.content.includes(d.id) && !bobList.content.includes("Affiche fictive"), bobList.content);
  assert.ok((await tool("design_read").run({ id: d.id }, ctx(bobBot, bob.id))).isError);
  assert.ok((await tool("design_propose").run({ id: d.id, summary: "x", ops: [{ op: "remove", id: "title" }] }, ctx(bobBot, bob.id))).isError);
  // A bot run for an account that does not own it is refused outright.
  const mixed = await tool("design_list").run({}, ctx(aliceBot, bob.id));
  assert.ok(mixed.isError);
  const mixedAlice = await tool("design_read").run({ id: d.id }, { ...(ctx(bobBot, alice.id) as object) } as never);
  assert.ok(mixedAlice.isError, "Bob's bot cannot read Alice's design through her account");
  assert.equal(proposals.list(alice.id, d.id).length, 0, "nothing proposed by the refused calls");

  // The owner's bot proposes: a pending proposal, the design unchanged until the owner accepts.
  const out = await tool("design_propose").run({ id: d.id, summary: "Plus grand titre", ops: [{ op: "update", id: "title", set: { fontSize: 48 } }] }, ctx(aliceBot, alice.id));
  assert.ok(!out.isError, out.content);
  const pending = proposals.list(alice.id, d.id);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].status, "pending");
  assert.equal(designs.get(alice.id, d.id)!.version, d.version, "not applied");
  assert.equal(designs.get(alice.id, d.id)!.doc.pages[0].nodes[0].fontSize, 32);
});
