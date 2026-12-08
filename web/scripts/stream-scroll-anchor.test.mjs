import { test } from "node:test";
import assert from "node:assert/strict";
import { captureAnchor, restoreAnchor, ANCHOR_HOLD_MS } from "../src/lib/scrollanchor.ts";

function fixture() {
  let top = 120;
  const row = { getBoundingClientRect: () => ({ top, bottom: top + 50 }), getAttribute: () => "42" };
  const scroller = { scrollTop: 300, scrollHeight: 1000, getBoundingClientRect: () => ({ top: 100, bottom: 600 }), querySelectorAll: () => [row], querySelector: () => row, getAttribute: () => null };
  return { scroller, move: n => { top = n; } };
}
test("capture retains message identity and viewport offset", () => {
  const {scroller} = fixture();
  assert.deepEqual(captureAnchor(scroller), {seq:42,offset:20,fromBottom:700,until:0});
});
test("active anchor restores reading position after prepending rows", () => {
  const {scroller,move} = fixture();
  const a = captureAnchor(scroller);
  move(220);
  assert.equal(restoreAnchor(scroller,a,true,1000),true);
  assert.equal(scroller.scrollTop,400);
  assert.equal(a.until,1000+ANCHOR_HOLD_MS);
});
test("expired anchor never changes viewport", () => {
  const {scroller,move} = fixture();
  const a = captureAnchor(scroller);
  restoreAnchor(scroller,a,true,1000);
  move(420);
  assert.equal(restoreAnchor(scroller,a,false,1000+ANCHOR_HOLD_MS),false);
  assert.equal(scroller.scrollTop,300);
});
test("expired missing anchor does not force fallback scroll", () => {
  const {scroller} = fixture();
  const a = captureAnchor(scroller);
  restoreAnchor(scroller,a,true,1000);
  scroller.querySelector = () => null;
  scroller.scrollHeight = 2000;
  assert.equal(restoreAnchor(scroller,a,false,1000+ANCHOR_HOLD_MS+1),false);
  assert.equal(scroller.scrollTop,300);
});
