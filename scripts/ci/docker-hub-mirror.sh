#!/usr/bin/env bash
# CI only (GitHub-hosted Ubuntu runners): Docker Hub pulls go through Google's public Docker Hub mirror first.
# Docker Hub refused the runners' token requests on 2026-12-16 (401, then 429 "too many failed login attempts"),
# which broke every job that builds or pulls an image before any test ran. With a registry mirror the daemon, and the
# BuildKit builder inside it, fetch docker.io/library/* from mirror.gcr.io and fall back to Docker Hub on their own.
# The images, tags and digests are the same; nothing changes outside CI.
set -euo pipefail
conf=/etc/docker/daemon.json
current='{}'
if [ -s "$conf" ]; then current=$(sudo cat "$conf"); fi
echo "$current" | jq '.["registry-mirrors"] = ((.["registry-mirrors"] // []) + ["https://mirror.gcr.io"] | unique)' | sudo tee "$conf.new" >/dev/null
sudo mv "$conf.new" "$conf"
sudo systemctl restart docker
for i in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
docker info --format '{{json .RegistryConfig.Mirrors}}'
