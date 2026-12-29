# Dedicated Ollobu computer isolation (opt-in)

The default (unset `COMPUTER_NAMESPACE`) preserves legacy installations. New dedicated deployments should use separate namespaces such as `ollobu-preprod` and `ollobu-prod`. A namespace is `ollobu-` followed by 1–24 lowercase alphanumeric characters; nested namespaces are not accepted.

Example for an isolated test installation (not a production deployment command):

| Application | Private Docker proxy |
| --- | --- |
| `COMPUTER_NAMESPACE=ollobu-preprod` | `COMPUTER_NAMESPACE=ollobu-preprod` |
| `DATA_VOLUME=ollobu_preprod_candidate_data` | `PROXY_DATA_VOLUME=ollobu_preprod_candidate_data` |
| `BOTS_NETWORK=ollobu-preprod-bots` | `PROXY_NETWORKS=ollobu-preprod-bots` |
| `BOT_LINK=socket` | |

The installation label is stable even when the data volume is replaced by a newer revision. Existing unlabeled containers are never adopted in dedicated mode; the code does not move or remove legacy home volumes. Use a distinct Docker volume for application data and validate the desktop image and limits. Defaults: 4 GiB, four CPUs, 2048 PIDs, 1 GiB shared memory per desktop, no additional swap. The proxy also checks the named home volume, network, requested mounts, and owner label before forwarding requests.

**Deployment prerequisites:** only the private proxy may access the Docker daemon. Do not mount the daemon socket into the Ollobu application or expose the proxy to the internet or the computers. Verify that the dedicated bridge's address range does not overlap another installation, and install/test scoped host firewall rules for the new hashed bridge before allowing workloads (including host gateway, metadata, other business services, and cross-computer access). The legacy bridge rules do not automatically apply to it. A namespace and disabled inter-container communication alone are not complete host/network isolation. Establish aggregate quotas and disk monitoring; the proxy's per-computer caps alone are not aggregate quotas.

First test with an independent, isolated namespace and a disposable workload, including foreign resource denial and a restart preserving only that namespace's home. Verify network boundaries and rollback before enabling any real account. Never delete or rename existing containers, volumes or networks to enable this feature.
