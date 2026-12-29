import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { terminalRetention } from "../src/competitor/terminal-retention.js";

test("one bounded reservation per computer; repeated inventory and explicit stop are safe", () => {
  const holds=terminalRetention(); let acquired=0, released=0;
  const acquire=()=>{acquired++;return ()=>{released++;};};
  const until=Date.now()+60000;
  holds.sync("bot-a",until,acquire);
  holds.sync("bot-a",until,acquire);
  holds.sync("bot-a",until+500,acquire);
  holds.sync("bot-b",until,acquire);
  assert.equal(acquired,2);
  holds.release("bot-a");holds.release("bot-a");
  assert.equal(released,1);
  holds.sync("bot-b",0,acquire);
  assert.equal(released,2);
  holds.sync("invalid",Infinity,acquire);
  assert.equal(acquired,2);
});
test("reservation ends at deadline even without another viewer or input", async () => {
  const holds=terminalRetention();let released=0;
  holds.sync("bot",Date.now()+15,()=>()=>{released++;});
  await delay(80);
  assert.equal(released,1);
  holds.release("bot");
  assert.equal(released,1);
});
