import assert from "node:assert/strict";
import { test } from "node:test";
import { computerNamespace } from "../src/computer-isolation.js";
import { checkCreate, checkNetworkCreate, checkVolumeCreate, elsewhere, narrowList, policyFromEnv, route } from "../src/dockerproxy.js";

const env = { COMPUTER_NAMESPACE: "ollobu-preprod", PROXY_DATA_VOLUME: "ollobu_preprod_candidate_data", PROXY_NETWORKS: "ollobu-preprod-bots", DESKTOP_IMAGE: "sklubot-desktop" };
const p = policyFromEnv(env);
const q = (name = "ollobu-preprod-bot_a") => new URLSearchParams({ name });
const body = () => ({ Image: "sklubot-desktop", Labels: { sklubot: "desktop", "sklubot.install": "ollobu-preprod" }, HostConfig: { CapDrop: ["ALL"], SecurityOpt: ["no-new-privileges"], NetworkMode: "ollobu-preprod-bots", Memory: 2147483648, MemorySwap: 2147483648, NanoCpus: 2000000000, PidsLimit: 2048, ShmSize: 1073741824, Binds: ["ollobu-preprod-home-bot_a:/root"], Mounts: [{ Type: "volume", Source: "ollobu_preprod_candidate_data", Target: "/root/files", VolumeOptions: { Subpath: "workspaces/bot_a" } }] } });

test("dedicated Ollobu namespace only permits its own container, named home volume and data subfolder", () => {
  assert.equal(checkCreate(body(), q(), p), null);
  assert.notEqual(checkCreate(body(), q("sklubot-bot_a"), p), null);
  assert.notEqual(checkCreate(body(), new URLSearchParams(), p), null);
  const foreign = body(); foreign.HostConfig.Binds = ["sklubot-home-bot_a:/root"];
  assert.notEqual(checkCreate(foreign, q(), p), null);
  const other = body(); other.HostConfig.Binds = ["ollobu-prod-home-bot_a:/root"];
  assert.notEqual(checkCreate(other, q(), p), null);
  const missing = body(); delete (missing.Labels as Partial<typeof missing.Labels>)["sklubot.install"];
  assert.notEqual(checkCreate(missing, q(), p), null);
  assert.equal(checkVolumeCreate({ Name: "ollobu-preprod-home-bot_a" }, p), null);
  assert.notEqual(checkVolumeCreate({ Name: "sklubot-home-bot_a" }, p), null);
});

test("dedicated proxy refuses inspection, removal and creation of foreign home volumes", () => {
  for (const name of ["sklubot-home-bot_a", "sklubot_data", "ollobu-prod-home-bot_a", "ollobu_prod_data"]) {
    assert.equal(route("GET", `/volumes/${name}`, p).kind, "deny");
    assert.equal(route("DELETE", `/volumes/${name}`, p).kind, "deny");
  }
  assert.equal(route("GET", "/volumes/ollobu-preprod-home-bot_a", p).kind, "pass");
  assert.equal(route("DELETE", "/volumes/ollobu-preprod-home-bot_a", p).kind, "pass");
  assert.equal(route("GET", "/volumes/ollobu_preprod_candidate_data", p).kind, "pass");
  assert.equal(route("DELETE", "/volumes/ollobu_preprod_candidate_data", p).kind, "deny");
});

test("no label is foreign in strict mode; stable installation label and exact list filter survive data volume revision", () => {
  assert.equal(elsewhere({ sklubot: "desktop" }, [], p), true);
  assert.equal(elsewhere({ sklubot: "desktop", "sklubot.install": "ollobu-prod" }, [], p), true);
  assert.equal(elsewhere({ sklubot: "desktop", "sklubot.install": "ollobu-preprod" }, [], p), false);
  const filters=JSON.parse(narrowList(new URLSearchParams(),p).get("filters")!);
  assert.equal(filters.label["sklubot.install=ollobu-preprod"], true);
  const rotated=policyFromEnv({...env,PROXY_DATA_VOLUME:"ollobu_preprod_next_data"});
  assert.equal(elsewhere({"sklubot.install":"ollobu-preprod"},[],rotated),false);
});

test("misconfigured dedicated namespace cannot silently revert to shared SKLUBS resources", () => {
  assert.throws(() => policyFromEnv({...env, COMPUTER_NAMESPACE:"sklubot"}), /namespace/i);
  assert.throws(() => computerNamespace("ollobu-preprod-home-other"), /namespace/i);
  assert.throws(() => computerNamespace("ollobu-preprod-"), /namespace/i);
  assert.throws(() => policyFromEnv({...env, PROXY_NETWORKS:"sklubot_bots"}), /network/i);
  assert.throws(() => policyFromEnv({...env, PROXY_DATA_VOLUME:"sklubot_data"}), /volume/i);
  assert.notEqual(checkNetworkCreate({Name:"ollobu-preprod-bots",Driver:"bridge",Options:{"com.docker.network.bridge.enable_icc":"false","com.docker.network.bridge.name":"sklubot-bots"},Labels:{sklubot:"bots","sklubot.install":"ollobu-preprod"}},p),null);
});


test("dedicated runtime refuses unlimited or excessive resource requests", () => {
  for (const [field, value] of [["Memory", 0], ["Memory", 8589934592], ["MemorySwap", -1], ["NanoCpus", 0], ["NanoCpus", 12000000000], ["PidsLimit", 0], ["ShmSize", 8589934592]] as const) {
    const request = body(); (request.HostConfig as Record<string, unknown>)[field] = value;
    assert.notEqual(checkCreate(request, q(), p), null, field);
  }
  assert.equal(checkCreate(body(), q(), p), null);
});
