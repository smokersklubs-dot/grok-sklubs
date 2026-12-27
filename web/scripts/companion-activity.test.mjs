// The live companion follows a real turn. Its chat shortcut opens only its own activity.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
import { turnOutcome } from "../src/lib/characterState.ts";

test("only a final reply after the run started in the same lane counts", () => {
  const reply = { seq: 10, body: { kind: "message", role: "assistant", text: "Fini" } };
  const error = { seq: 11, body: { kind: "notice", tone: "error", text: "Échec" } };
  assert.equal(turnOutcome([reply], 0, 9), "reply");
  assert.equal(turnOutcome([reply], 0, 10), null);
  assert.equal(turnOutcome([reply, error]), "error");
  assert.equal(turnOutcome([reply, { ...error, thread: 2 }]), "reply");
  assert.equal(turnOutcome([reply, { ...error, thread: 2 }], 2), "error");
  for (const change of [{ streaming: true }, { deleted: true }, { role: "user" }, { text: " " }]) {
    assert.equal(turnOutcome([{ ...reply, body: { ...reply.body, ...change } }]), null);
  }
  assert.equal(turnOutcome([{ seq: 11, body: { kind: "event", event: "progress" } }]), null);
});

let browser, server, base, skip = false;
try {
  const { chromium } = await import("playwright");
  browser = await chromium.launch();
} catch (e) { skip = mustRun("SKLUBOT_REQUIRE_BROWSER", String(e.message).split("\n")[0]); }
before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "error", server: { port: 0, hmr: false } });
  await server.listen();
  base = server.resolvedUrls.local[0] + "?dev=gallery&embed=1&lang=fr&theme=dark&test=1&section=";
});
after(async () => { await browser?.close(); await server?.close(); });

test("the avatar opens this agent's activity on mobile, the name keeps the chat menu", { skip }, async () => {
  const page = await browser.newPage({ locale: "fr-FR", viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await page.goto(base + "app&view=conversations", { waitUntil: "networkidle", timeout: 90000 });
    const chat = page.locator(".main.chat");
    const id = await chat.getAttribute("data-chat-bot");
    await chat.locator(".chat-actions").tap();
    await chat.locator(".chat-head-center [role=menu]").waitFor();
    await page.keyboard.press("Escape");
    const shortcut = chat.locator(".chat-activity");
    const box = await shortcut.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);
    await shortcut.tap();
    await page.locator("#agent-activity-h:focus").waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.locator(".agent-profile").getAttribute("data-agent"), id);
    assert.equal(new URL(page.url()).searchParams.get("agent"), id);
    assert.equal(await page.locator("#agent-activity > h3").count(), 3);
    assert.ok(await page.locator("#agent-activity-h").evaluate(el => {
      const area = el.closest(".agent-sections").getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return area.top <= rect.top && rect.bottom <= area.bottom;
    }), "activity heading stays on screen as the profile loads");
    await page.goBack();
    await chat.locator(".chat-activity").waitFor();
    assert.equal(await chat.getAttribute("data-chat-bot"), id);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("approval, failure and a genuine new reply have different visible and accessible signals", { skip }, async () => {
  const page = await browser.newPage({ locale: "fr-FR", viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(base + "chat&empty=1", { waitUntil: "networkidle", timeout: 90000 });
    await page.locator(".chat-activity").waitFor();
    const update = (running, awaiting, body, reset = false, tasks = []) => page.evaluate(({ running, awaiting, body, reset, tasks }) => {
      window.__galleryStore.setState(s => {
        const id = s.selectedId, thread = s.threads[id], generation = thread.generation + Number(reset);
        const row = { seq: thread.rows.at(-1).seq + 1, botId: id, rev: 1, createdAt: Date.now(), generation, body };
        return {
          threads: { [id]: { ...thread, generation, rows: body ? [...thread.rows, row] : thread.rows } },
          live: { [id]: { ...s.live[id], running, awaiting: awaiting ? { reason: "approval", since: Date.now() } : null, tasks } },
        };
      });
    }, { running, awaiting, body, reset, tasks });
    const avatar = page.locator(".chat-activity .avatar");
    const marker = () => avatar.evaluate(el => getComputedStyle(el, "::before").content);
    // The main conversation is quiet, but another lane actually works.
    const lane = { thread: 7, running: true, activity: { kind: "searching", since: 1 }, awaiting: null, startedAt: 1 };
    await update(false, false, null, false, [lane]);
    await page.locator(".chat-activity .st-working").waitFor();
    assert.equal(await avatar.getAttribute("aria-label"), "au travail");
    // A different lane then needs the owner: a busy main chat cannot hide it.
    await update(true, false, null, false, [{ ...lane, awaiting: { reason: "approval", since: 2 } }]);
    await page.locator(".chat-activity .st-waiting").waitFor();
    assert.equal(await marker(), '"?"');
    assert.equal(await avatar.getAttribute("aria-label"), "t’attend");
    await update(false, false);
    await page.locator(".chat-activity .st-idle").waitFor();
    await update(true, true);
    await page.locator(".chat-activity .st-waiting").waitFor();
    assert.equal(await marker(), '"?"');
    assert.equal(await avatar.getAttribute("aria-label"), "t’attend");
    await update(false, false, { kind: "notice", tone: "error", text: "Échec" });
    await page.locator(".chat-activity .is-blocked").waitFor();
    assert.equal(await marker(), '"!"');
    assert.equal(await avatar.getAttribute("aria-label"), "En erreur");
    assert.equal(await page.locator(".chat-head-state").textContent(), "En erreur");
    const message = { kind: "message", role: "assistant", text: "Fini" };
    await update(true, false);
    await update(false, false, message, true);
    assert.equal(await page.locator(".chat-activity .st-happy").count(), 0, "conversation reset");
    await update(true, false);
    await update(false, false, message);
    await page.locator(".chat-activity .st-happy").waitFor({ timeout: 3000 });
    await update(true, false);
    await update(false, false);
    assert.equal(await page.locator(".chat-activity .st-happy").count(), 0, "silent stop");
  } finally { await page.close(); }
});
