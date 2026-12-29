import type { Row } from "../src/api/types";
import { buildItems, stepSummary } from "../src/state/items";

const day = new Date(2026, 10, 16, 10).getTime();
const row = (seq: number, body: Row["body"], at = day + seq, thread?: number): Row => ({ botId: "b", generation: 1, seq, rev: 1, createdAt: at, body, ...(thread ? { thread } : {}) });
const step = (seq: number, label: string, status: "done" | "running" | "error" = "done") => row(seq, { kind: "step", callId: `c${seq}`, tool: "t", label, status, args: {} });

describe("buildItems", () => {
  it("groups steps, separates days and marks the user's messages", () => {
    const rows = [
      row(1, { kind: "message", role: "user", text: "hello" }),
      step(2, "Search"), step(3, "Read", "error"),
      row(4, { kind: "message", role: "assistant", text: "Hi" }),
      row(5, { kind: "message", role: "assistant", text: "" }),
      row(6, { kind: "message", role: "assistant", text: "thread" }, day + 6, 1),
      row(7, { kind: "notice", tone: "info", text: "n" }, day + 86_400_000),
    ];
    const items = buildItems(rows, false);
    expect(items.map((i) => i.t)).toEqual(["day", "msg", "steps", "msg", "day", "row"]);
    const m = items[1] as Extract<(typeof items)[number], { t: "msg" }>;
    expect(m.mine).toBe(true);
    const s = items[2] as Extract<(typeof items)[number], { t: "steps" }>;
    expect(s.rows).toHaveLength(2);
    expect(s.live).toBe(false);
    expect(stepSummary(s.rows)).toEqual({ label: "Read", count: 2, problem: true });
  });
  it("marks the last step group live while the bot works", () => {
    const items = buildItems([row(1, { kind: "message", role: "user", text: "go" }), step(2, "Working", "running")], true);
    expect(items[items.length - 1]).toMatchObject({ t: "steps", live: true });
  });
  it("alertes épurées : a repeated alert and a started/ended call each show once", () => {
    const credit = (seq: number, left: string) => row(seq, { kind: "notice", tone: "warn", alert: "openrouter-credit", text: `Crédit OpenRouter : il reste ${left} $.`, action: { kind: "settings", section: "models" } });
    const rows = [
      credit(1, "-0.40"),
      row(2, { kind: "message", role: "user", text: "et alors ?" }),
      credit(3, "-0.55"),
      row(4, { kind: "event", event: "call", text: "Appel vocal commencé", call: { id: "c1", phase: "started" } }),
      row(5, { kind: "event", event: "call", text: "Appel vocal terminé", call: { id: "c1", phase: "ended", durationMs: 34000 } }),
    ];
    const seqs = buildItems(rows, false).filter((i) => i.t === "row").map((i) => (i as { row: Row }).row.seq);
    expect(seqs).toEqual([3, 5]);
  });
  it("statut du bot épuré : silence, bascule et blocage d'un tour = une ligne, historique au tap", () => {
    const rows = [
      row(1, { kind: "message", role: "user", text: "récupère les données de mon pc" }),
      row(2, { kind: "notice", tone: "info", text: "jiren ne répondait pas.", action: { kind: "watch", watch: "silent", status: "over" } }),
      row(3, { kind: "notice", tone: "info", botStatus: "switch", text: "jiren continue sur NVIDIA Build : Qwen ne répond pas pour l'instant. Retour automatique dès que possible." }),
      row(4, { kind: "notice", tone: "info", text: "jiren semblait bloqué depuis 5 min, puis a repris.", action: { kind: "watch", watch: "stalled", status: "settled", minutes: 5 } }),
      row(5, { kind: "message", role: "assistant", text: "Voici." }),
      row(6, { kind: "message", role: "user", text: "et ensuite ?" }),
      row(7, { kind: "notice", tone: "info", text: "jiren a commencé à répondre.", action: { kind: "watch", watch: "silent", status: "settled" } }),
      row(8, { kind: "message", role: "assistant", text: "Voilà." }),
    ];
    const items = buildItems(rows, false).filter((i) => i.t === "row") as { row: Row; statusHistory?: { seq: number }[] }[];
    expect(items.map((i) => i.row.seq)).toEqual([4]);
    expect(items[0].statusHistory?.map((h) => h.seq)).toEqual([2, 3]);
  });
  it("on a shared bot, only the viewer's own messages are theirs", () => {
    const mine = row(1, { kind: "message", role: "user", text: "a", origin: { kind: "member", id: "me", name: "Me" } });
    const owner = row(2, { kind: "message", role: "user", text: "b" });
    const items = buildItems([mine, owner], false, "me").filter((i) => i.t === "msg") as { mine: boolean }[];
    expect(items.map((i) => i.mine)).toEqual([true, false]);
  });
});
