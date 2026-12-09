// Real push on the phone (src/notify/pushRules.ts; server/src/mobilepush.ts builds the messages) and the store purchase
// rule (src/lib/storeRules.ts) — docs/STORES.md.
import { ACTION, actionRequest, categorySpecs, CATEGORY, CHANNELS, DEFAULT_ACTION, intentOf, parseCallUrl, pollingNeeded, PUSH_FRESH_MS, pushData } from "../src/notify/pushRules";
import { purchaseUiAllowed, webUrl } from "../src/lib/storeRules";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";

const t = (k: string) => k;

describe("notification categories", () => {
  it("on iOS, approval buttons need the phone unlocked and every button opens the app", () => {
    const [approval, message, call] = categorySpecs("ios", t);
    expect(approval.id).toBe(CATEGORY.approval);
    for (const a of approval.actions) expect(a.options).toMatchObject({ isAuthenticationRequired: true, opensAppToForeground: true });
    expect(approval.actions.map((a) => a.identifier)).toEqual([ACTION.allow, ACTION.deny]);
    expect(message.actions[0].textInput).toBeTruthy();
    expect(message.actions[0].options.opensAppToForeground).toBe(true);
    expect(call.actions.find((a) => a.identifier === ACTION.answer)?.options.opensAppToForeground).toBe(true);
  });
  it("on Android, approve / deny / reply run in the background (the channel hides them on the lock screen)", () => {
    const [approval, message] = categorySpecs("android", t);
    for (const a of approval.actions) expect(a.options.opensAppToForeground).toBe(false);
    expect(message.actions[0].options.opensAppToForeground).toBe(false);
  });
  it("uses the channel ids the server sends", () => {
    expect([...CHANNELS]).toEqual(["bots", "approvals", "calls", "summary"]);
  });
});

describe("what a notification asks for", () => {
  const approval = { kind: "needs", botId: "b1", approvalId: "apr1", action: "signed.token" };
  it("approve and deny send the signed action with the session, never anything else", () => {
    const i = intentOf(ACTION.allow, approval);
    expect(i).toEqual({ type: "approve", action: "signed.token", botId: "b1" });
    expect(actionRequest(i as never)).toEqual({ path: "/push/action", body: { action: "signed.token", decision: "allow" } });
    expect(actionRequest(intentOf(ACTION.deny, approval) as never).body.decision).toBe("deny");
  });
  it("an approval without a signed action just opens the chat", () => {
    expect(intentOf(ACTION.allow, { kind: "needs", botId: "b1" })).toEqual({ type: "open", botId: "b1" });
  });
  it("a typed reply goes to the bot; an empty one opens the chat", () => {
    expect(intentOf(ACTION.reply, { botId: "b1" }, "  oui, vas-y ")).toEqual({ type: "reply", botId: "b1", text: "oui, vas-y" });
    expect(intentOf(ACTION.reply, { botId: "b1" }, "  ")).toEqual({ type: "open", botId: "b1" });
  });
  it("a call is answered with a tap or « Répondre », dismissed with « Refuser »", () => {
    expect(intentOf(DEFAULT_ACTION, { botId: "b1", call: true })).toEqual({ type: "answer", botId: "b1" });
    expect(intentOf(ACTION.answer, { botId: "b1" })).toEqual({ type: "answer", botId: "b1" });
    expect(intentOf(ACTION.decline, { botId: "b1", call: true })).toEqual({ type: "decline" });
    expect(intentOf(DEFAULT_ACTION, {})).toEqual({ type: "none" });
  });
  it("reads the data in every form it arrives (Android headless messages carry a JSON string)", () => {
    expect(pushData({ dataString: JSON.stringify({ kind: "call", botId: "b9", call: true, title: "Léa t'appelle" }) })).toMatchObject({ kind: "call", botId: "b9", call: true, title: "Léa t'appelle" });
    expect(pushData({ kind: "reply", botId: "b2" })).toMatchObject({ kind: "reply", botId: "b2", call: false });
    expect(pushData(null)).toEqual({});
  });
  it("parses the incoming-call deep link", () => {
    expect(parseCallUrl("sklubot://call/bot_123")).toBe("bot_123");
    expect(parseCallUrl("sklubot://call/../x")).toBeNull();
    expect(parseCallUrl("https://example.com/call/x")).toBeNull();
  });
  it("keeps the periodic check only as a fallback", () => {
    expect(pollingNeeded(null)).toBe(true);
    expect(pollingNeeded(Date.now() - 1000)).toBe(false);
    expect(pollingNeeded(Date.now() - PUSH_FRESH_MS - 1)).toBe(true);
  });
  it("has every button and kind text in French and English", () => {
    for (const k of ["push.allow", "push.deny", "push.reply", "push.answer", "push.decline", "push.kind.call", "block.action", "account.deleteEmail"]) {
      expect((fr as Record<string, string>)[k]).toBeTruthy();
      expect((en as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

describe("no purchase in the store builds (Apple 3.1.1, Google Play Payments)", () => {
  it("is off on iOS and in the store variant, on in the complet APK", () => {
    expect(purchaseUiAllowed({ variant: "store" }, "android")).toBe(false);
    expect(purchaseUiAllowed({ variant: "complet" }, "android")).toBe(true);
    expect(purchaseUiAllowed({ variant: "complet" }, "ios")).toBe(false);
    expect(purchaseUiAllowed({ variant: "complet", purchaseUi: true }, "ios")).toBe(false);
    expect(purchaseUiAllowed({ variant: "store", purchaseUi: false }, "android")).toBe(false);
  });
  it("marks the website as opened from a store app", () => {
    expect(webUrl("https://s.example/", "/", false)).toBe("https://s.example/?app=store");
    expect(webUrl("https://s.example", "/privacy?x=1", false)).toBe("https://s.example/privacy?x=1&app=store");
    expect(webUrl("https://s.example", "/", true)).toBe("https://s.example/");
  });
});
