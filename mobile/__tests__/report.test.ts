// L31 and store rules: « Signaler » and « Bloquer » on the phone (lib/report.ts, components/ReportSheet.tsx). Every finished
// bot reply can be reported (Google Play AI-Generated Content), and in a shared chat another person's message too, with its
// author blockable (Apple 1.2); never your own words. The requests match the server (server/src/reports.ts, moderation.ts).
import { blockRequest, canReport, isBlockedRow, isOtherPerson, reportRequest, REPORT_REASONS } from "../src/lib/report";
import { buildItems } from "../src/state/items";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import type { Row } from "../src/api/types";

describe("report and block", () => {
  it("is offered on every finished bot reply, and on another person's message in a shared chat, never on your own", () => {
    expect(canReport({ access: null } as never, { role: "assistant", text: "Bonjour", streaming: false })).toBe(true);
    expect(canReport({ access: null } as never, { role: "assistant", text: "Bon", streaming: true })).toBe(false);
    expect(canReport({ access: null } as never, { role: "user", text: "Moi", streaming: false })).toBe(false);
    expect(canReport({ access: { role: "viewer" } } as never, { role: "assistant", text: "Bonjour", streaming: false })).toBe(true);
    const member = { role: "user" as const, text: "Salut", streaming: false, origin: { kind: "member" as const, id: "u2", name: "Léa" } };
    expect(canReport({ access: { role: "member" } } as never, member, "u1")).toBe(true);
    expect(canReport({ access: { role: "member" } } as never, member, "u2")).toBe(false);
    expect(isOtherPerson(member, "u1")).toBe(true);
    expect(isOtherPerson({ role: "user", origin: { kind: "bot", id: "b", name: "Bot" } }, "u1")).toBe(false);
    expect(blockRequest(member.origin)).toEqual({ path: "/blocks", body: { userId: "u2", name: "Léa" } });
  });
  it("posts the reason and a trimmed note to the row's report route", () => {
    expect(reportRequest({ botId: "bot a", seq: 12 }, "wrong", "  faux  ")).toEqual({ path: "/bots/bot%20a/rows/12/report", body: { reason: "wrong", note: "faux" } });
    expect(reportRequest({ botId: "b", seq: 1 }, "other", "x".repeat(900)).body.note).toHaveLength(500);
  });
  it("hides a blocked person's messages, also those arriving live", () => {
    const at = Date.now();
    const row = (seq: number, origin?: { kind: "member" | "bot"; id: string; name: string }): Row =>
      ({ botId: "b", seq, createdAt: at + seq, body: { kind: "message", role: origin?.kind === "bot" ? "assistant" : "user", text: `m${seq}`, origin } }) as never;
    const rows = [row(1, { kind: "member", id: "u2", name: "Léa" }), row(2, { kind: "member", id: "u3", name: "Max" }), row(3)];
    const hidden = new Set(["u2"]);
    expect(isBlockedRow(rows[0], hidden)).toBe(true);
    expect(isBlockedRow(rows[1], hidden)).toBe(false);
    const shown = buildItems(rows, false, "u1", hidden).filter((i) => i.t === "msg").map((i) => (i as { row: Row }).row.seq);
    expect(shown).toEqual([2, 3]);
    expect(buildItems(rows, false, "u1").filter((i) => i.t === "msg")).toHaveLength(3);
  });
  it("has a label for every reason and the block texts in both reference languages", () => {
    for (const r of REPORT_REASONS) {
      expect((fr as Record<string, string>)[`report.reason.${r}`]).toBeTruthy();
      expect((en as Record<string, string>)[`report.reason.${r}`]).toBeTruthy();
    }
    for (const k of ["block.action", "block.list", "block.unblock", "account.deleteEmail"]) {
      expect((fr as Record<string, string>)[k]).toBeTruthy();
      expect((en as Record<string, string>)[k]).toBeTruthy();
    }
  });
});
