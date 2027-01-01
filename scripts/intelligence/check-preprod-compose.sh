#!/usr/bin/env bash
# Compose render only; never starts services or reads credentials from a deployment.
set -euo pipefail
cd "$(dirname "$0")/../.."
export SKLUBOT_PREPROD_ORCHESTRATOR_IMAGE=ollobu-qualification:synthetic
export SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_TOKEN=fixture-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export SKLUBOT_PREPROD_ENGINE_TOKEN=fixture-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export SKLUBOT_PREPROD_AI_SUBNET=10.123.45.0/28
python3 scripts/intelligence/check-private-subnet.test.py
check_topology() {
docker compose -p ollobuqualification -f docker-compose.preprod.yml -f docker-compose.preprod-ai.yml "$@" config --format json |
python3 -c '
import json,sys,os
d=json.load(sys.stdin)
a=d["services"]["sklubot-preprod"]
o=d["services"]["ollobu-preprod-orchestrator"]
assert set(a["networks"])=={"sklubot_net","preprod_speech","preprod_ai"}
assert set(o["networks"])=={"preprod_ai"}
n=d["networks"]["preprod_ai"]
assert n["internal"] is True and not n.get("external") and n["name"]=="ollobuqualification_preprod_ai"
if sys.argv[1] == "explicit":
    assert n["ipam"]["config"] == [{"subnet": os.environ["SKLUBOT_PREPROD_AI_SUBNET"]}]
assert not o.get("ports") and not o.get("privileged") and o["pull_policy"]=="never"
assert list(o["volumes"])[0]["source"]=="preprod_ai_state"
assert a["environment"]["CONTABO_ORCHESTRATOR_HOST"]=="ollobu-preprod-orchestrator"
assert a["environment"]["CONTABO_ORCHESTRATOR_TOKEN"]==os.environ["SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_TOKEN"]
assert a["environment"]["QWEN_GATEWAY_TOKEN"]=="" and a["environment"]["QWEN_PRIVATE_FOR_CUSTOMERS"]=="0"
e=o["environment"]
assert e["ORCHESTRATOR_CLIENTS"]=="qualification:"+os.environ["SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_TOKEN"]
assert e["GATEWAY_TOKEN"]==os.environ["SKLUBOT_PREPROD_ENGINE_TOKEN"]
assert e["GATEWAY_URL"]=="http://ollobu-preprod-engine:8000"
assert e["GPU_ROUTING"]=="off" and not e["MEMORY_DSN"] and not e["CODE_RUNNER_URL"]
print("Merged Compose network, isolation and dedicated credentials verified (no deployment)")
' "$([ "$#" -gt 0 ] && echo explicit || echo automatic)"
}
check_topology
check_topology -f docker-compose.preprod-ai-ipam.yml
