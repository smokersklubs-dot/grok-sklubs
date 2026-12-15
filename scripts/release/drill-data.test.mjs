import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const script = fileURLToPath(new URL("./drill-data.mjs", import.meta.url));
const run = (args, env = {}) => spawnSync(process.execPath, [script, ...args], {
  encoding: "utf8", timeout: 15_000, env: { ...process.env, ...env },
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-drill-data-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const data = join(dir, "data"), seed = join(dir, "seed.json");
  mkdirSync(data);
  writeFileSync(seed, JSON.stringify({ accounts: [], files: [], vault: [] }));
  const dbPath = join(data, "sklubot.db");
  const edit = (fn) => { const db = new DatabaseSync(dbPath); try { fn(db); } finally { db.close(); } };
  edit((db) => {
    db.exec("CREATE TABLE entries(id TEXT PRIMARY KEY,payload,bytes BLOB,serial INTEGER)");
    const put = db.prepare("INSERT INTO entries VALUES(?,?,?,?)");
    put.run("a", "fixture-secret-a", Buffer.from([0, 1, 255]), 9007199254740993n);
    put.run("b", "fixture-secret-b", Buffer.from([2, 0, 254]), 2n);
  });
  const snapshot = (name) => {
    const out = join(dir, name + ".json");
    const result = run(["snapshot", "-", seed, out], { DATA_DIR: data, DB_PATH: dbPath, RELQ_TMP: dir });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return out;
  };
  return { dir, data, edit, snapshot };
}

function monitorFixture(t) {
  const f = fixture(t);
  f.edit((db) => db.exec("CREATE TABLE monitor(key TEXT PRIMARY KEY,value TEXT NOT NULL,at INTEGER NOT NULL); INSERT INTO monitor VALUES('probe','write',1000),('scheduler','write',1000)"));
  return f;
}

test("real SQLite snapshots preserve row identity, binary values and large integers without exposing values", (t) => {
  const f = fixture(t), before = f.snapshot("before"), after = f.snapshot("after");
  assert.equal(run(["compare", before, after]).status, 0);
  const saved = readFileSync(before, "utf8");
  assert.ok(!saved.includes("fixture-secret-a"));
  assert.ok(!saved.includes("9007199254740993"));
  assert.equal(JSON.parse(saved).rowFingerprints.entries.rows.length, 2);
});

test("same row count with modified SQL contents fails the actual comparator", (t) => {
  const f = fixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE entries SET payload='changed' WHERE id='a'"));
  const result = run(["compare", before, f.snapshot("after")]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /contenu des lignes différent/);
});

test("swapping values between identities fails even with identical column multisets", (t) => {
  const f = fixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE entries SET payload=CASE id WHEN 'a' THEN 'fixture-secret-b' ELSE 'fixture-secret-a' END"));
  assert.equal(run(["compare", before, f.snapshot("after")]).status, 1);
});

test("changed blob bytes fail without leaking the binary contents", (t) => {
  const f = fixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE entries SET bytes=X'00FF01' WHERE id='a'"));
  assert.equal(run(["compare", before, f.snapshot("after")]).status, 1);
});

test("added migration columns and tables preserve the original row contents", (t) => {
  const f = fixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("ALTER TABLE entries ADD COLUMN operator_hold INTEGER NOT NULL DEFAULT 0; CREATE TABLE extra(id TEXT)"));
  assert.equal(run(["compare", before, f.snapshot("after")]).status, 0);
});

test("physical row order does not create a false data change", (t) => {
  const f = fixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("CREATE TEMP TABLE saved AS SELECT * FROM entries; DELETE FROM entries; INSERT INTO entries SELECT * FROM saved ORDER BY id DESC"));
  assert.equal(run(["compare", before, f.snapshot("after")]).status, 0);
});

test("explicit table allowances do not authorize losing a table or column", (t) => {
  const f = fixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE entries SET payload='expected update' WHERE id='a'"));
  assert.equal(run(["compare", before, f.snapshot("updated"), "--allow", "entries"]).status, 0);
  f.edit((db) => db.exec("ALTER TABLE entries DROP COLUMN payload"));
  assert.equal(run(["compare", before, f.snapshot("missing-column"), "--allow", "entries"]).status, 1);
  f.edit((db) => db.exec("DROP TABLE entries"));
  assert.equal(run(["compare", before, f.snapshot("missing-table"), "--allow", "entries"]).status, 1);
});

test("a counts-only historical report cannot qualify data preservation", (t) => {
  const f = fixture(t), before = f.snapshot("before"), after = f.snapshot("after");
  const old = JSON.parse(readFileSync(before, "utf8"));
  delete old.rowFingerprints;
  writeFileSync(before, JSON.stringify(old));
  const result = run(["compare", before, after]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /empreintes de contenu absentes ou invalides/);
});

test("allowed SQL changes still cannot conceal a changed file or a corrupt baseline", (t) => {
  const f = fixture(t);
  writeFileSync(join(f.data, "fixture.txt"), "original");
  const before = f.snapshot("before");
  writeFileSync(join(f.data, "fixture.txt"), "changed");
  assert.equal(run(["compare", before, f.snapshot("after"), "--allow", "entries"]).status, 1);
  writeFileSync(join(f.data, "fixture.txt"), "original");
  const baseline = JSON.parse(readFileSync(before, "utf8"));
  baseline.integrity = "corrupt";
  writeFileSync(before, JSON.stringify(baseline));
  assert.equal(run(["compare", before, f.snapshot("restored")]).status, 1);
});

test("health probe time is strict by default and allowed only by an explicit post-start option", (t) => {
  const f = monitorFixture(t), before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE monitor SET at=2000 WHERE key='probe'"));
  const after = f.snapshot("after");
  assert.equal(run(["compare", before, after]).status, 1, "cold comparison must reject a changed probe timestamp");
  const warm = run(["compare", before, after, "--allow-health-probe-time"]);
  assert.equal(warm.status, 0, warm.stdout + warm.stderr);
  assert.match(warm.stdout, /seule la cellule monitor\[key=probe,value=write\]\.at peut varier/);
});

for (const [scenario, mutation] of [
  ["changed probe value", "UPDATE monitor SET value='changed' WHERE key='probe'"],
  ["changed probe key", "UPDATE monitor SET key='renamed' WHERE key='probe'"],
  ["another row's timestamp", "UPDATE monitor SET at=2000 WHERE key='scheduler'"],
  ["another row's value", "UPDATE monitor SET value='changed' WHERE key='scheduler'"],
  ["lost probe row", "DELETE FROM monitor WHERE key='probe'"],
  ["lost other row", "DELETE FROM monitor WHERE key='scheduler'"],
  ["lost timestamp column", "ALTER TABLE monitor DROP COLUMN at"],
  ["lost monitor table", "DROP TABLE monitor"],
]) {
  test(`health probe allowance still rejects ${scenario}`, (t) => {
    const f = monitorFixture(t), before = f.snapshot("before");
    f.edit((db) => { db.exec("UPDATE monitor SET at=2000 WHERE key='probe'"); db.exec(mutation); });
    const result = run(["compare", before, f.snapshot("after"), "--allow-health-probe-time"]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /ÉCART : table monitor/);
  });
}

test("health probe allowance preserves every other original column of the probe row", (t) => {
  const f = monitorFixture(t);
  f.edit((db) => db.exec("ALTER TABLE monitor ADD COLUMN detail TEXT NOT NULL DEFAULT 'original'"));
  const before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE monitor SET at=2000,detail='changed' WHERE key='probe'"));
  assert.equal(run(["compare", before, f.snapshot("after"), "--allow-health-probe-time"]).status, 1);
});

test("health probe allowance requires the native write value in both snapshots", (t) => {
  const f = monitorFixture(t);
  f.edit((db) => db.exec("UPDATE monitor SET value='unexpected' WHERE key='probe'"));
  const before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE monitor SET at=2000 WHERE key='probe'"));
  assert.equal(run(["compare", before, f.snapshot("after"), "--allow-health-probe-time"]).status, 1);
});

test("health probe allowance never applies to an identically shaped row in another table", (t) => {
  const f = monitorFixture(t);
  f.edit((db) => db.exec("CREATE TABLE monitor_history AS SELECT * FROM monitor"));
  const before = f.snapshot("before");
  f.edit((db) => db.exec("UPDATE monitor_history SET at=2000 WHERE key='probe'"));
  const result = run(["compare", before, f.snapshot("after"), "--allow-health-probe-time"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /ÉCART : table monitor_history/);
});

for (const scenario of ["success", "memory-failure", "live-http-failure", "live-malformed", "rows-http-failure"]) {
test(`seed requires successful writes and a verified idle state: ${scenario}`, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-drill-seed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let botReads = 0;
  const server = createServer((req, res) => {
    req.resume();
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/auth/signup") res.setHeader("set-cookie", "sklubot_session=fixture; Path=/");
    if (req.url.endsWith("/memories") && scenario === "memory-failure") { res.statusCode = 500; res.end(JSON.stringify({ error: "fixture-memory-rejected" })); return; }
    if (req.url === "/api/bots" && req.method === "GET") {
      botReads++;
      if (botReads > 1 && scenario === "live-http-failure") { res.statusCode = 500; res.end("{}"); return; }
      const live = botReads > 1 && scenario === "live-malformed" ? {} : { "bot-fixture": { running: false, queued: 0, awaiting: null } };
      res.end(JSON.stringify({ bots: [{ id: "bot-fixture", name: "Fixture" }], live })); return;
    }
    if (req.url.includes("/rows?")) {
      if (scenario === "rows-http-failure") res.statusCode = 500;
      res.end(JSON.stringify({ rows: [{ body: { role: "assistant" } }] })); return;
    }
    res.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const out = join(dir, "seed.json");
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, "seed", `http://127.0.0.1:${server.address().port}`, out, "--accounts", "1", "--light"], { timeout: 15_000 });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", (value) => { stdout += value; }); child.stderr.on("data", (value) => { stderr += value; });
    child.on("error", reject); child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
  assert.equal(result.status, scenario === "success" ? 0 : 1, result.stdout + result.stderr);
  if (scenario === "success") assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).warnings, []);
  else if (scenario === "memory-failure") {
    assert.match(result.stdout, /fixture-memory-rejected/);
    assert.ok(JSON.parse(readFileSync(out, "utf8")).warnings.length > 0);
  } else assert.match(result.stderr, /État de fin du bot bot-fixture non vérifiable/);
});
}
