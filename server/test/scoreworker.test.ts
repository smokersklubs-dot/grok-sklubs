import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "worker-test-"));
const { pairedScore, scoreWorker } = await import("../src/scoreworker.js");

test("pairing is opt-in, owner bound, one-shot, ordered and abortable", async () => {
  const key = randomBytes(32).toString("hex");
  const post = (path: string, body = "", end = "", auth = key) => scoreWorker.request(path, {
    method: "POST", headers: { authorization: "Bearer " + auth, "x-score-end": end }, body,
  });
  const ac = new AbortController();
  const ask = (owner = "owner") => pairedScore(owner, "jazz", 25, ac.signal);
  assert.equal(ask(), undefined);
  assert.equal((await post("/poll")).status, 404);
  writeFileSync(join(process.env.DATA_DIR, "score-worker.json"), JSON.stringify({
    owner: "owner", digest: createHash("sha256").update(key).digest("hex"),
  }));
  assert.equal((await post("/poll", "", "", "0".repeat(64))).status, 404);
  await assert.rejects(ask()!);
  assert.equal((await post("/poll")).status, 204);
  assert.equal(ask("other"), undefined);
  const wav = ask()!;
  const job = await (await post("/poll")).json() as { id: string };
  assert.deepEqual(job, { id: job.id, prompt: "jazz", seconds: 25 });
  assert.equal((await post("/poll")).status, 204);
  const path = "/result/" + job.id + "/";
  assert.equal((await post(path + "1", "x")).status, 409);
  assert.equal((await post(path + "0", "a")).status, 204);
  assert.equal((await post(path + "1", "b", "1")).status, 204);
  assert.equal((await wav).toString(), "ab");
  assert.equal((await post(path + "0", "x")).status, 409);
  const pending = ask()!;
  ac.abort();
  await assert.rejects(pending);
  assert.equal((await post("/poll")).status, 204);
});
