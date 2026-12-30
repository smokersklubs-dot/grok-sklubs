# Ollobu — laboratoire GPU privé (30 décembre 2026)

Draft, disabled by default. No cloud instance, paid API, quota purchase, public endpoint or production deployment is created by this change.

## Native integration
- Existing model selector: owner-only `ollobu-gpu:minicpm5-15b`, `ollobu-gpu:gpt-oss-120b`, optionally `ollobu-gpu:mistral-5-nano`. One explicitly configured model at a time; the authenticated private worker must report its exact alias in GET /v1/models.
- Existing native WanGP route: `wan2gp:z-image-turbo`, `wan2gp:ltx-video` (current upstream LTX-2.3 definition); optional `wan2gp:flux3-klein-base` after separate license review. No new media engine.
- Explicit GPU provider resolution and backup chain fail closed. Explicit WanGP model requests force the existing free GPU route, even if a paid engine was requested. No automatic substitute for an invalid explicit model.
- **Scope:** this does not certify every agent side call, auto routing mode, tool, or usage of existing paid connectors. Do not select as production default. For lab tests, use a dedicated agent, balanced/manual selection, no external auxiliary models or paid tools, and inspect requests/usage. A missing GPU is not a reason to provision a paid instance.

## Prepare the private worker
Prerequisites: an already authorized Linux NVIDIA machine, compatible NVIDIA drivers/CUDA and upstream llama.cpp llama-server installed in PATH (must support --api-key-file and model architecture). A free Colab or ZeroGPU session is transient and may not permit a persistent private service; use it for allowed notebook inference only. Do not bypass quotas or expose a public tunnel.

Use verified GGUF weights from their original repositories; operator must verify license, SHA-256, compatibility and enough local disk space:
- MiniCPM5-15B-A2.5B Q4_K_M: https://huggingface.co/prithivMLmods/MiniCPM5-15B-A2.5B-GGUF (third-party quantization, verify checksum).
- GPT-OSS-120B MXFP4: https://huggingface.co/ggml-org/gpt-oss-120b-GGUF (verify exact filename/checksum; the launcher pins the tested file hash).
- NemoChonk Nano 95B A7B Preview MXFP4: https://huggingface.co/ggml-org/NemoChonk-Nano-95B-A7B-Preview-GGUF (separate lab license gate; no commercial permission inferred).

The launcher deliberately does not install drivers or acquire weights, allocate GPUs or download automatically. Conservative starting **free** VRAM thresholds (not measured hardware guarantees): 12 GiB MiniCPM, 70 GiB GPT-OSS, 60 GiB Mistral. A 96 GB GPU is a candidate, not an available or guaranteed free resource. An 8 GB RTX 4060 cannot run these configurations fully on GPU.

```bash
python3 scripts/intelligence/ollobu-gpu-launch.py plan --model minicpm5-15b
# Set the same secret in the private worker and test Ollobu server environment,
# e.g. via your existing secret manager. Never commit or print it.
# OLLOBU_GPU_TOKEN: 32–128 URL-safe characters
# OLLOBU_GPU_PORT: 18081
python3 scripts/intelligence/ollobu-gpu-launch.py serve --model minicpm5-15b --weights-dir /path/to/verified/weights --sha256 VERIFIED_SHA256
# From the worker's private namespace, in another shell:
python3 scripts/intelligence/ollobu-gpu-launch.py probe --model minicpm5-15b
```

In isolated Ollobu preproduction, configure the existing server secret environment, restart the test instance and choose the exact native model. `127.0.0.1` is the server/container's loopback, not the user's browser/PC. Worker must run in that network namespace or a separately authorized private tunnel must terminate on that loopback. Do not expose llama-server on the internet. Keep token in a secret manager.

```
OLLOBU_GPU_ENABLED=1
OLLOBU_GPU_MODEL=minicpm5-15b
OLLOBU_GPU_PORT=18081
OLLOBU_GPU_TOKEN=<secret>
```

For WanGP on a compatible existing private worker, use Ollobu's existing relay/MCP configuration in Settings → Keys → Creation, not a second paid API. Verify the installed WanGP version exposes the exact model definitions before enabling. Example explicit tool parameters:
- image_generate: engine=free_gpu, wan2gp_model=wan2gp:z-image-turbo
- video_generate: engine=free_gpu, wan2gp_model=wan2gp:ltx-video, text-to-video
- FLUX: disabled unless OLLOBU_GPU_FLUX_LAB_LICENSE=1 after review; owner-only execution. Review license for LTX weights before production as well.

## Validation and release gate
```bash
node --test scripts/intelligence/ollobu-gpu-policy.test.mjs
python3 -m py_compile scripts/intelligence/ollobu-gpu-launch.py
```
Run full server typecheck and suite, then actual authorized preproduction tests: owner/non-owner, model listing, direct prompt, tool calling, exact media generation, worker shutdown, no paid requests, French response, latency, throughput, VRAM and image/video artifacts. Verify auto/side routes before enabling any production use.

Local checks: 14/14 policy tests passed; all 7 changed TS sources parsed after type stripping; Python launcher compiled. The launcher refused the current environment because nvidia-smi was absent. No actual model execution, GPU installation or media generation has been proved by this integration run. No merge or deployment.
