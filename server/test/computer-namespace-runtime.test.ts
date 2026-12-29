import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
Object.assign(process.env, { DATA_DIR: mkdtempSync(join(tmpdir(), "ollobu-isolation-")), COMPUTER_NAMESPACE: "ollobu-preprod", DATA_VOLUME: "ollobu_preprod_candidate_data", BOTS_NETWORK: "ollobu-preprod-bots", BOT_LINK: "socket", NO_SCHEDULER: "1", SESSION_SECRET: "namespace-fixture" });
const { config } = await import("../src/config.js");
const { containerOfKey, volumeOf, checkName, computerRunArgs, diskBoxArgs } = await import("../src/linux.js") as any;
const { installId, ownerOf } = await import("../src/installowner.js");

test("dedicated runtime names and installation identity remain stable across data volume revisions", () => {
  assert.equal(containerOfKey("bot_a"), "ollobu-preprod-bot_a");
  assert.equal(volumeOf("bot_a"), "ollobu-preprod-home-bot_a");
  assert.equal(checkName("bot_a"), "ollobu-preprod-check-bot_a");
  assert.equal(installId(), "ollobu-preprod");
  assert.equal(ownerOf("", ""), "elsewhere");
  assert.equal(ownerOf("ollobu-preprod", ""), "here");
  assert.equal(ownerOf("ollobu-prod", ""), "elsewhere");
  assert.equal(config.botsNetwork, "ollobu-preprod-bots");
});
test("dedicated computer and disk check commands have scoped home, explicit names and installation labels", () => {
  const args=computerRunArgs("bot_a", {libraries: [],team:null,quota:[]});
  assert.ok(args.includes("ollobu-preprod-bot_a"));
  assert.ok(args.includes("ollobu-preprod-home-bot_a:/root"));
  assert.ok(args.includes("sklubot.install=ollobu-preprod"));
  const box=diskBoxArgs(["-v", "ollobu-preprod-home-bot_a:/root:ro"],"du",["-s","/root"]);
  assert.ok(box.includes("--name"));
  assert.match(box[box.indexOf("--name")+1],/^ollobu-preprod-check-/);
  assert.ok(box.includes("sklubot.install=ollobu-preprod"));
  assert.ok(box.includes("--memory-swap")&&box.includes("--cpus"));
  const named=diskBoxArgs(["--name",checkName("bot_a"),"-v","ollobu-preprod-home-bot_a:/m/home:ro"],"du",["-s","/m/home"]);
  assert.equal(named.filter((x:string)=>x==="--name").length,1);
});
