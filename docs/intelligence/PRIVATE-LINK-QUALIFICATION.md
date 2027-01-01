# Dedicated private preproduction AI link

**Optional overlay, not a deployment.** The base preproduction Compose file stays
unchanged. The overlay creates a project-scoped internal network, a dedicated
orchestrator and a dedicated data volume. No port is published or external
network joined by the orchestrator. There is no model download, automatic
model start, production memory, tool runner or GPU route.

Use only a **verified, locally built** Contabo orchestrator image on the VPS.
Set `SKLUBOT_PREPROD_ORCHESTRATOR_IMAGE` to that image. Generate two different
fresh random tokens through the authorized secret manager (64 hex characters
each) for `SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_TOKEN` and
`SKLUBOT_PREPROD_ENGINE_TOKEN`; give the engine only its own token. Never use
the production or the active DISTIL worker credentials. Do not commit the tokens.
The isolated qualification client admits FAST, THINK and DEEP_THINK (no tools),
at most two queued jobs, 4096 tokens per job and 50,000 tokens per day.

Validate locally, without applying changes:

```sh
docker compose -f docker-compose.preprod.yml -f docker-compose.preprod-ai.yml config --quiet
```

### Hosts with exhausted Docker address pools

Docker may reject creation of a new network with `all predefined address pools
have been fully subnetted`. Never prune existing networks or change the Docker
daemon's global address pools to work around that error. For a **new** isolated
qualification network, select an unused RFC1918 IPv4 CIDR (/24 through /28),
check it on the target host immediately before creating the network, and use the
optional IPAM override:

```sh
python3 scripts/intelligence/check-private-subnet.py "$SKLUBOT_PREPROD_AI_SUBNET"
docker compose -f docker-compose.preprod.yml -f docker-compose.preprod-ai.yml \
  -f docker-compose.preprod-ai-ipam.yml config --quiet
```

The check reads all Docker network subnets and local IPv4 routes, fails closed
on incomplete inventory or any overlap, and changes no host settings. Verify
the chosen subnet also fits any remote network not represented by the local
routing table. Never apply the override to an existing network: Docker will
reject an overlap or try to recreate a network. The override keeps the AI
network internal and project-scoped; no published ports or external networks
are added. A successful Compose render alone does not qualify the live link.

Only apply to the authorized *Compose-managed preproduction* after confirming
the image, project name, existing volumes and adequate resource headroom. A
manually launched release-candidate container is not automatically migrated by
this overlay; never run it against the production project or an existing
manual instance. The dedicated engine must have its own authorized lifecycle
and join only this internal network under alias `ollobu-preprod-engine`, with
HTTP port 8000, authenticated model inventory and the distinct engine token.
The overlay does not create that engine. No re-use of an occupied or shared
worker is allowed. GPU routing stays disabled until the separate physical
tunnel and authorization/quality guards have passed.

Run the read-only preflight **inside the isolated application network** with the
dedicated environment (the script sends only GET requests):

```sh
node scripts/intelligence/check-private-link.mjs
```

Exit 0 = authenticated, known live alias and idle engine (ready to run the real
benchmark, not yet benchmark-qualified); exit 1 = invalid configuration or
private connection/authentication failure; exit 2 = authenticated link but no
known reachable/idle engine. The report never outputs credentials. After exit
0, and only when a dedicated engine is authorized, run the existing
`qualify-auto.mjs --execute <exact-alias> --record` from the authorized
qualification environment. A real benchmark is needed before Auto can select
that alias; do not enter synthetic results.

The new configuration is reversible by removing the overlay from the approved
preproduction deployment configuration. Preserve the dedicated volume if
qualification results need retention; do not remove production volumes.

## Real topology smoke test

A temporary internal Docker network on the authorized VPS was tested using
the already-installed 0.9.11 orchestrator image, a freshly generated test
client key and a deliberately absent engine. The actual HTTP health and
authenticated capability requests returned 200; an unauthenticated capability
request returned 401; no port was published; the inventory was empty and
`engine_reachable` false. This proves the isolated DNS/HTTP/auth design, not
that the current application is connected to a real engine. No model job was
sent and no existing service or campaign was changed.

On a later qualification, automatic allocation failed because every predefined
Docker address pool was exhausted. A read-only subnet/route inventory identified
a non-overlapping private /28. Creation of an internal network with that explicit
CIDR and a real isolated PostgreSQL 17 integration campaign succeeded (four
tests, no exposed ports); the test resources were removed. This validates the
network-allocation workaround on the target VPS. The inference link still needs
a dedicated model and a real end-to-end generation. No active model, production
network, or host Docker configuration was modified.


## Scope decision — 2026-12-31

The personal RTX 4060 and its Windows tunnel are removed from acceptance scope. Do not reconnect or test that PC, restart its tunnel, or send SKLUBS/MEKO private data to it. This is an out-of-scope item, not a passed hardware test. Generic GPU support and its existing safety controls remain optional; the overlay's default GPU routing stays off.

The historical network and HTTP smoke tests above remain valid only for the properties they actually exercised (isolated network creation, authentication, health and HTTP fixture behavior). They do not prove a live model, real inference, GPU availability, active-generation cancellation, or production application connectivity. The earlier recommendation to qualify a personal GPU is superseded.

No new VPS campaign, benchmark, inference, container change, deployment, purchase or production modification is authorized by this clarification. Continue only read-only CI checks and off-VPS code/documentation work until the owner separately authorizes additional infrastructure activity.
