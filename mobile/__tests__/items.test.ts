import type { Row } from "../src/api/types";
import { buildItems, stepSummary, stepHeader } from "../src/state/items";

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
  it("on a shared bot, only the viewer's own messages are theirs", () => {
    const mine = row(1, { kind: "message", role: "user", text: "a", origin: { kind: "member", id: "me", name: "Me" } });
    const owner = row(2, { kind: "message", role: "user", text: "b" });
    const items = buildItems([mine, owner], false, "me").filter((i) => i.t === "msg") as { mine: boolean }[];
    expect(items.map((i) => i.mine)).toEqual([true, false]);
  });
});

describe("quiet technical events",()=>{
  it("does not create new day markers or split adjacent messages",()=>{
    const first=row(10,{kind:"message",role:"assistant",text:"One"});
    const quiet=row(11,{kind:"event",event:"progress",quiet:true,text:"Technical receipt"});
    const second=row(12,{kind:"message",role:"assistant",text:"Two"});
    const overnight=row(13,{kind:"event",event:"routine",quiet:true,text:"Nothing changed"},day+86_400_000);
    const items=buildItems([first,quiet,second,overnight],false);
    expect(items.map(x=>x.key)).toEqual(["d10","m10","m12"]);
    expect(items.find(x=>x.key==="m12")).toMatchObject({t:"msg",first:false});
  });
  it("keeps a trailing active tool group live and retains real warnings",()=>{
    const steps=[step(14,"Search","running"),row(15,{kind:"event",event:"progress",quiet:true,text:"Background receipt"})];
    expect(buildItems(steps,true).at(-1)).toMatchObject({t:"steps",live:true});
    const warning=row(16,{kind:"event",event:"progress",tone:"warn",quiet:true,text:"Needs attention"});
    expect(buildItems([...steps,warning],true).at(-1)).toMatchObject({t:"row",row:warning});
  });
});

it("uses the human summary for a completed group in visual and accessible labels, with errors retained",()=>{
  const words={count:(n:number)=>n+" steps",worked:(n:number)=>"Worked · "+n+" steps",working:"Working",waiting:"Needs approval",failed:"Failed",denied:"Denied"};
  const done=stepHeader([step(20,"internal_tool_name"),step(21,"private detail","error")],false,words);
  expect(done.headline).toBe("Worked · 2 steps");
  expect(done.accessible).toBe("Worked · 2 steps · Failed");
  expect(done.problem).toBe(true);
  expect(done.accessible).not.toContain("private detail");
  const live=stepHeader([step(22,"Searching","running"),step(23,"Old finished label")],true,words);
  expect(live.headline).toBe("Searching");
  const waiting=row(24,{kind:"step",callId:"waiting",tool:"approval",label:"Confirm publishing",status:"waiting",args:{}});
  expect(stepHeader([waiting,step(25,"Previous result")],true,words)).toMatchObject({headline:"Confirm publishing",waiting:true,accessible:"2 steps · Confirm publishing · Needs approval"});
});

it("retains a real group hold/resume warning in the native conversation while quiet receipts disappear",()=>{
  const held=row(40,{kind:"notice",tone:"info",text:"Lea est en attente dans ce groupe : écris « reprends @Lea » pour le relancer."});
  const quiet=row(41,{kind:"event",event:"routine",quiet:true,text:"Nothing changed"});
  const stopped=row(42,{kind:"notice",tone:"warn",text:"Lea a dépassé sa limite de temps dans ce groupe (1 min)"});
  const resumed=row(43,{kind:"notice",tone:"info",text:"Lea est de retour dans le groupe."});
  const noticeRows=buildItems([held,quiet,stopped,resumed],false).filter(x=>x.t==="row");
  expect(noticeRows.map(x=>x.row)).toEqual([held,stopped,resumed]);
});
