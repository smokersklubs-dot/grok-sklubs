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
