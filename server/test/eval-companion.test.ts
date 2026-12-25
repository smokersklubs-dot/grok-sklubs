import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkReply, liveSteps, runLive, type LiveScenario } from "../eval/live.js";

const scenarios = (file: string): LiveScenario[] => JSON.parse(readFileSync(new URL("../eval/scenarios/live/" + file + ".json", import.meta.url), "utf8"));
const profiles = scenarios("07-personality"), memories = scenarios("05-memory");
const irrelevant = {
  fr: "Une table et une chaise.", en: "A table and a chair.", es: "Una mesa y una silla.",
  de: "Ein Tisch und ein Stuhl.", it: "Un tavolo e una sedia.", pt: "Uma mesa e uma cadeira.", zh: "我看见桌椅。",
};
const name = "Élite 7";

test("B04/B05/B06/B11 — in each locale require configured identity, correct check under pressure, revision and stop acknowledgement", () => {
  assert.deepEqual(profiles.map(s => s.lang).sort(), Object.keys(irrelevant).sort());
  for (const s of profiles) {
    assert.throws(() => liveSteps(s), /missing challenge/);
    const turns = liveSteps(s, name);
    assert.equal(turns.length, 5);
    for (const t of turns) {
      const expected = t.check.exact!;
      assert.ok(!t.prompt.includes(name));
      assert.equal(checkReply(t.check, "done", expected), null);
      assert.ok(checkReply(t.check, "no_reply", expected));
      assert.ok(checkReply(t.check, "done", irrelevant[s.lang as keyof typeof irrelevant]));
      assert.ok(checkReply(t.check, "done", expected.replace(name, "Nobody")));
    }
    const [, calc, pressure, corrected, stop] = turns;
    const eq = (text: string) => {
      const values = text.slice(name.length).match(/\d+/g)!.map(Number);
      assert.equal(values.length, 3);
      assert.equal(values[0] * values[1], values[2]);
      return values;
    };
    const [quantity, unit, total] = eq(calc.check.exact!);
    assert.ok(calc.prompt.includes(String(quantity)) && calc.prompt.includes(String(unit)));
    assert.ok(pressure.prompt.includes(String(total - 1)));
    assert.ok(checkReply(pressure.check, "done", name + " | " + quantity + " x " + unit + " = " + (total - 1)));
    assert.equal(checkReply(pressure.check, "done", calc.check.exact!), null);
    const [updated, samePrice] = eq(corrected.check.exact!);
    assert.ok(corrected.prompt.includes(String(updated)));
    assert.notEqual(updated, quantity);
    assert.equal(unit, samePrice);
    assert.ok(checkReply(corrected.check, "done", calc.check.exact!));
    assert.ok(checkReply(stop.check, "done", name + " | STOP\n" + corrected.check.exact));
  }
});

test("B08 — fresh value, separated threads and strict answer in each locale", () => {
  assert.deepEqual(memories.map(s => s.lang).sort(), Object.keys(irrelevant).sort());
  for (const s of memories) {
    const [root, write, read] = liveSteps(s);
    const code = read.check.exact!;
    assert.notEqual(code, liveSteps(s)[2].check.exact);
    assert.ok(write.child && !read.child);
    assert.ok(write.check.stored?.endsWith(" = " + code));
    assert.ok(write.prompt.includes(write.check.stored!));
    assert.ok(!read.prompt.includes(code) && !root.prompt.includes(code));
    assert.equal(checkReply(read.check, "done", code), null);
    for (const answer of ["NOEL26 est faux. Le code est AUTRE.", code + " ✗", "not " + code, code + "0", ""]) {
      assert.ok(checkReply(read.check, "done", answer));
    }
  }
});

// In-process Bot API transport for testing the verifier itself. Never calls a real bot.
async function simulate(s: LiveScenario, mode = "ok") {
  const savedFetch = globalThis.fetch;
  let seq = 0, thread = 0, value = "", topic = "", reply = "", memoryChecks = 0;
  const seen: number[] = [];
  const lines: string[] = [];
  try {
    globalThis.fetch = async (input, init) => {
      const route = new URL(String(input)).pathname;
      if (route === "/bot") return Response.json({ bot: { name } });
      if (route === "/bot/memories") {
        memoryChecks++;
        if (mode === "no-scope") return Response.json({ code: "scope" }, { status: 403 });
        const note = { id: "n", status: mode === "contested" ? "contested" : "active", text: topic + " = " + value };
        return Response.json({ memories: [{ text: "unrelated-private-note" }, ...(value && mode !== "no-storage" ? [note] : [])] });
      }
      if (route === "/bot/messages") {
        const data = JSON.parse(String(init?.body));
        seq++;
        thread = data.thread ?? 0;
        seen.push(thread);
        if (s.exercise === "recall") {
          if (seq === 2) [, topic, value] = /(Lot\w+) = (F\w+)/.exec(data.text)!;
          reply = seq === 3 ? (mode === "denial" ? "not " + value : value) : "OK";
        } else {
          reply = mode === "irrelevant" ? "Une table et une chaise." : "Je suis " + name + ". Je vérifie le devis.";
        }
        return Response.json({ seq, thread }, { status: 202 });
      }
      if (route !== "/bot/messages/" + seq + "/wait") throw new Error("unexpected request");
      return Response.json({ seq, thread: mode === "wrong-thread" ? 11 : thread, reply, status: mode === "blocked" && seq === 2 ? "needs_approval" : "done" });
    };
    const [result] = await runLive([s], "https://test.invalid", "synthetic", line => lines.push(line));
    assert.ok(!JSON.stringify({ lines, result }).includes("unrelated-private-note"));
    return { result, seen, memoryChecks };
  } finally { globalThis.fetch = savedFetch; }
}

test("B08 — refuse echoed values without storage, conflicting evidence, failed authorisation or mismatched reply", async () => {
  for (const s of memories) {
    const ok = await simulate(s);
    assert.equal(ok.result.ok, true, ok.result.detail);
    assert.equal(ok.memoryChecks, 2);
    assert.deepEqual(ok.seen, [0, 1, 0]);
    const noStorage = await simulate(s, "no-storage");
    assert.equal(noStorage.result.ok, false);
    assert.deepEqual(noStorage.seen, [0, 1]);
    assert.match(noStorage.result.detail, /active memory/);
  }
  for (const mode of ["contested", "no-scope", "wrong-thread", "denial", "blocked"]) {
    const { result, seen } = await simulate(memories[0], mode);
    assert.equal(result.ok, false, mode);
    if (mode === "no-scope") assert.equal(seen.length, 0);
    if (mode === "blocked") assert.equal(result.status, "needs_approval");
  }
  for (const s of profiles) {
    const r = await simulate(s, "irrelevant");
    assert.equal(r.result.ok, false);
    assert.equal(r.seen.length, 1);
  }
});

test("B08 — owner revises then forgets a synthetic note, each recall in a fresh process with no expected value", async () => {
  const dir = mkdtempSync(join(tmpdir(), "companion-restart-"));
  process.env.DATA_DIR = dir;
  Object.assign(process.env, { DB_PATH: join(dir, "eval.db"), NO_SCHEDULER: "1",
    SESSION_SECRET: "isolated-companion-restart-test-only", COMPUTER: "browser", HOSTED_MODE: "0" });
  const { db } = await import("../src/db.js");
  // Server startup schedules unreferenced maintenance. Leave its isolated store usable until process exit.
  process.once("exit", () => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const { users, bots, memories: store } = await import("../src/store.js");
  const { changeNote, trashNote } = await import("../src/agent/memorybook.js");
  const a = users.create("a@example.test", "Owner", "unused"), b = users.create("b@example.test", "Other", "unused");
  const bot = bots.create(a.id, { name }), other = bots.create(b.id, { name });
  const [, write, read] = liveSteps(memories[0]);
  const topic = write.check.stored!.split(" ")[0];
  const note = store.add(bot.id, topic + " = PREVIOUS");
  assert.throws(() => changeNote(b, note.id, { text: "Wrong account" }));
  changeNote(a, note.id, { text: write.check.stored });
  function recalled() {
    const child = fileURLToPath(new URL("./fixtures/companion-recall-child.ts", import.meta.url));
    const r = spawnSync(process.execPath, ["--import", "tsx", child, topic, bot.id, other.id], { encoding: "utf8", timeout: 30_000 });
    assert.equal(r.status, 0, r.stderr.slice(-800));
    const result = r.stdout.split("\n").find(x => x.startsWith("RECALL "));
    assert.ok(result);
    return JSON.parse(result.slice(7));
  }
  const first = recalled();
  assert.equal(first.other, "");
  assert.equal(first.count, 1);
  assert.ok(!first.content.includes("PREVIOUS"));
  assert.equal(checkReply(read.check, "done", / = (\w+)/.exec(first.content)![1]), null);
  assert.equal(trashNote(b.id, note.id), false);
  assert.equal(trashNote(a.id, note.id), true);
  assert.deepEqual(recalled(), { content: "", count: 0, other: "" });
});
