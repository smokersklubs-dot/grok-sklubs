import test from "node:test";
import assert from "node:assert/strict";
import { heardWake } from "../src/lib/wakeword.ts";

test("the advertised « Ok ollobu » wakes a bot with a different name", () => {
  assert.equal(heardWake("OK, ollobu !", "Boule menthe"), true);
  assert.equal(heardWake("Salut Boule menthe", "Boule menthe"), true);
  assert.equal(heardWake("Ok Sklubot", "Boule menthe"), true);
  assert.equal(heardWake("Ok ollobulle", "Boule menthe"), false);
  assert.equal(heardWake("Ollobu", "Boule menthe"), false);
});
