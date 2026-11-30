import { createOfflineStore, isOfflineError, OUTBOX_MAX_AGE } from "../src/lib/offlineDrafts";

// Platform item 10 (CLI05): on the phone, a draft survives without network (and an app restart), and a message written
// offline goes out by itself when the network is back — with its send key, so the server never makes two of it.
function memory() { let v: string | null = null; return { read: async () => v, write: async (s: string) => { v = s; }, peek: () => v }; }
const offline = Object.assign(new Error("unreachable"), { status: 0 });

describe("drafts", () => {
  it("keeps one draft per bot, survives a new store on the same storage, clears when emptied", async () => {
    const disk = memory();
    const a = createOfflineStore(disk);
    await a.setDraft("bot1", "Bonjour, il faut");
    await a.setDraft("bot2", "autre");
    const b = createOfflineStore(disk);
    expect(await b.draft("bot1")).toBe("Bonjour, il faut");
    await b.setDraft("bot1", "   ");
    expect(await b.draft("bot1")).toBe("");
    expect(await b.draft("bot2")).toBe("autre");
  });
  it("forgets drafts older than 30 days and keeps at most 30", async () => {
    const disk = memory();
    let now = 1_000_000_000_000;
    const s = createOfflineStore(disk, () => now);
    for (let i = 0; i < 35; i++) { await s.setDraft(`b${i}`, `t${i}`); now += 1000; }
    expect(await s.draft("b0")).toBe("");
    expect(await s.draft("b34")).toBe("t34");
    now += 31 * 86_400_000;
    expect(await s.draft("b34")).toBe("");
  });
  it("an unreadable storage is an empty one, never a crash", async () => {
    const s = createOfflineStore({ read: async () => "{oops", write: async () => undefined });
    expect(await s.draft("x")).toBe("");
  });
});

describe("outbox", () => {
  it("a send that fails for lack of network is kept with its key and sent once back online, in order, never twice", async () => {
    const disk = memory();
    const s = createOfflineStore(disk);
    await s.queue({ botId: "bot1", text: "un", key: "key-aaaaaaaa1" });
    await s.queue({ botId: "bot1", text: "deux", key: "key-aaaaaaaa2" });
    await s.queue({ botId: "bot1", text: "un", key: "key-aaaaaaaa1" }); // the same message again: one entry
    expect((await s.pending("bot1")).map((m) => m.text)).toEqual(["un", "deux"]);
    const sent: string[] = [];
    let net = false;
    const send = async (m: { text: string; key: string }) => { if (!net) throw offline; sent.push(`${m.text}:${m.key}`); };
    expect(await s.flush("bot1", send)).toEqual({ sent: 0, left: 2, failed: [] });
    net = true;
    expect(await s.flush("bot1", send)).toEqual({ sent: 2, left: 0, failed: [] });
    expect(sent).toEqual(["un:key-aaaaaaaa1", "deux:key-aaaaaaaa2"]);
    expect(await s.flush("bot1", send)).toEqual({ sent: 0, left: 0, failed: [] });
    expect(sent.length).toBe(2);
  });
  it("a refusal from the server (not the network) stops retrying that one and gives its text back", async () => {
    const s = createOfflineStore(memory());
    await s.queue({ botId: "b", text: "trop long", key: "key-bbbbbbbb1" });
    const r = await s.flush("b", async () => { throw Object.assign(new Error("That message is too long."), { status: 413 }); });
    expect(r.failed).toEqual([{ text: "trop long", error: "That message is too long." }]);
    expect(await s.pending("b")).toEqual([]);
  });
  it("a message older than the server's send-key window is not sent on its own: it comes back as the draft", async () => {
    let now = 2_000_000_000_000;
    const s = createOfflineStore(memory(), () => now);
    await s.queue({ botId: "b", text: "vieux", key: "key-cccccccc1" });
    now += OUTBOX_MAX_AGE + 1;
    const send = jest.fn();
    const r = await s.flush("b", send);
    expect(send).not.toHaveBeenCalled();
    expect(r.failed).toEqual([]);
    expect(await s.draft("b")).toBe("vieux");
  });
  it("tells a network failure from a refusal", () => {
    expect(isOfflineError(offline)).toBe(true);
    expect(isOfflineError(new TypeError("Network request failed"))).toBe(true);
    expect(isOfflineError(Object.assign(new Error("x"), { status: 500 }))).toBe(false);
    expect(isOfflineError(Object.assign(new Error("x"), { status: 401 }))).toBe(false);
  });
});
