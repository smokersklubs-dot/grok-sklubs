import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { mustRun } from "./require-env.js";
import { fileURLToPath } from "node:url";

// A temporary data folder before any server code is loaded (testdataguard.ts): never the owner's own database.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-fit-"));
process.env.NO_SCHEDULER = "1";
const { fitScreen, parseFit, resetScreen } = await import("../src/screenfit.js");
const { controlSocket, controlStreams } = await import("../src/takeover.js");

// « Prendre la main » from a phone: the bot's screen takes the phone's size (screenfit.ts, docker/desktop/screen-size.sh).
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "../../docker/desktop/screen-size.sh");

test("a phone size is whole, even CSS pixels within the screen's limits", () => {
  assert.deepEqual(parseFit({ width: 390, height: 844 }), { width: 390, height: 844 });
  assert.deepEqual(parseFit({ width: 393.7, height: 851.4 }), { width: 392, height: 850 }, "rounded down to even numbers");
  assert.equal(parseFit({ width: 200, height: 844 }), null, "narrower than 320");
  assert.equal(parseFit({ width: 390, height: 5000 }), null, "taller than 1600");
  assert.equal(parseFit({ width: "390; rm -rf /", height: 844 }), null, "only numbers reach the computer");
  assert.equal(parseFit({}), null);
});

test("the screen is only resized while a live screen is open in control mode; a computer never fitted needs no reset", async () => {
  const bot = "bot_fit_test";
  assert.equal(controlStreams(bot), 0);
  assert.deepEqual(await fitScreen(bot, { width: 390, height: 844 }), { ok: false, reason: "not_driving" }, "watching, or nobody: never");
  assert.deepEqual(await fitScreen(bot, { width: 10, height: 10 }), { ok: false, reason: "invalid" });
  assert.deepEqual(await resetScreen(bot), { ok: true, reset: true }, "nothing to put back");
  controlSocket(bot, true);
  assert.equal(controlStreams(bot), 1);
  controlSocket(bot, false);
  assert.equal(controlStreams(bot), 0);
});

test("the desktop image ships the script, Xvnc and x11vnc's size following", () => {
  const dir = join(dirname(SCRIPT));
  const dockerfile = readFileSync(join(dir, "Dockerfile"), "utf8");
  assert.match(dockerfile, /tigervnc-standalone-server/);
  assert.match(dockerfile, /screen-size\.sh/);
  assert.match(readFileSync(join(dir, "start-desktop.sh"), "utf8"), /Xvnc :1 .*-rfbport -1 -localhost/);
  assert.match(readFileSync(join(dir, "screen-relay.sh"), "utf8"), /-xrandr newfbsize/);
});

// The script itself on a real resizable screen (TigerVNC's Xvnc), when this machine has one.
const have = (cmd: string) => { try { execFileSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }); return true; } catch { return false; } };
const why = !have("Xvnc") ? "Xvnc (tigervnc-standalone-server) is not installed" : !have("xrandr") || !have("wmctrl") || !have("xdpyinfo") || !have("openbox") || !have("xterm") || !have("xprop") ? "X11 resizing tools or window manager missing" : "";

test("screen-size.sh on a real Xvnc: phone size, windows fill it, back to the computer size with the windows as they were", { skip: mustRun("tools", why), timeout: 60_000 }, async () => {
  const display = ":91";
  const env = { ...process.env, DISPLAY: display, SCREEN_RES: "1280x800x24", CONTROL_PORT: "5991" };
  const procs: ChildProcess[] = [];
  const run = (...args: string[]) => execFileSync(SCRIPT, args, { env, encoding: "utf8" });
  const size = () => /dimensions:\s+(\d+x\d+)/.exec(execFileSync("xdpyinfo", { env, encoding: "utf8" }))![1];
  const geometry = () => execFileSync("wmctrl", ["-l", "-G"], { env, encoding: "utf8" }).trim().split("\n").map((l) => l.split(/\s+/).slice(2, 6).map(Number));
  try {
    // A screen left over by an earlier run would answer before this one is up: its lock and socket go first.
    for (const f of [`/tmp/.X${display.slice(1)}-lock`, `/tmp/.X11-unix/X${display.slice(1)}`]) if (existsSync(f)) rmSync(f, { force: true });
    procs.push(spawn("Xvnc", [display, "-geometry", "1280x800", "-depth", "24", "-rfbport", "-1", "-localhost", "-SecurityTypes", "None", "-nolisten", "tcp"], { stdio: "ignore" }));
    const up = () => { try { execFileSync("xdpyinfo", { env, stdio: "ignore" }); return true; } catch { return false; } };
    for (let i = 0; i < 50 && !up(); i++) await new Promise((r) => setTimeout(r, 100));
    procs.push(spawn("openbox", [], { env, stdio: "ignore" }));
    await new Promise((r) => setTimeout(r, 800));
    if (have("xterm")) { procs.push(spawn("xterm", ["-geometry", "60x15+40+40"], { env, stdio: "ignore" })); await new Promise((r) => setTimeout(r, 800)); }
    assert.equal(size(), "1280x800");
    const before = have("xterm") ? geometry() : [];
    run("390", "844");
    assert.equal(size(), "390x844", "the phone's size");
    if (before.length) for (const [, , w] of geometry()) assert.equal(w, 390, "each window as wide as the phone");
    run("844", "390");
    assert.equal(size(), "844x390", "turned to landscape");
    run("reset");
    assert.equal(size(), "1280x800", "the computer size again");
    if (before.length) assert.deepEqual(geometry().map(([, , w]) => w), before.map(([, , w]) => w), "the windows as they were");
    assert.throws(() => run("100", "100"), "a size out of range is refused");
    // Nobody drives (no control stream on CONTROL_PORT): the watchdog puts the computer size back by itself.
    run("390", "844");
    let back = false;
    for (let i = 0; i < 25 && !back; i++) { await new Promise((r) => setTimeout(r, 1000)); back = size() === "1280x800"; }
    assert.ok(back, "reset by the watchdog within ~15 s");
  } finally {
    try { run("reset"); } catch { /* the screen is gone */ }
    for (const p of procs.reverse()) p.kill("SIGKILL");
  }
});
