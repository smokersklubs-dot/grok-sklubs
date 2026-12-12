# SKLUBOT Creative Studio — qualification artifacts

These are the ten exact generated files from the December 9, 2026 creative-studio session. They are synthetic technical fixtures, not production artwork. Every original Git blob ID has been matched against the local file. No user-uploaded reference or confidential company asset was archived.

## Open the examples
- [CM05 interactive 3D viewer](CM05/SKLUBOT_CM05_visionneuse.html): download and open locally. [Scene definition](CM05/SKLUBOT_CM05_scene.json) and [animated GLB](CM05/SKLUBOT_CM05_qualification.glb).
- CM05.2: [textured plane](CM05.2/SKLUBOT_CM052_plane.glb), [depth relief](CM05.2/SKLUBOT_CM052_relief.glb), [synthetic texture](CM05.2/SKLUBOT_CM052_test_texture.png), [depth map](CM05.2/SKLUBOT_CM052_test_depth.png). Relief is not full object reconstruction.
- [Crystal Vault](CM06/SKLUBOT_CM06_Crystal_Vault.html): download and open locally, two playable levels. [Editable level source](CM06/SKLUBOT_CM06_levels.json).

## NeDO
The original [install script](../../server/scripts/install-nedo.sh) pins upstream https://github.com/zhojyu/nedo at `5f9e94f583e08d7ce4c195ea3aca3c5883dafaa4`. Run only on an authorized Linux x86_64 NVIDIA PC with Conda, Git, and a compatible driver; review the dependencies and licenses first.

From the repository root:
```bash
bash server/scripts/install-nedo.sh
# Optional MP4 render; installs PyVista and imageio-ffmpeg in isolated environment
bash server/scripts/install-nedo.sh --render
```

The installer creates an isolated workspace and performs a reduced 60-step simulation using the provided pretrained checkpoint, without training. It has been syntax checked only; actual GPU installation and inference remain unverified. It does not configure Coolify, deploy SKLUBOT, or implement a runtime NeDO bridge.

## Exact artifact inventory
| Repository path | Bytes | Git blob SHA-1 |
|---|---:|---|
| `server/scripts/install-nedo.sh` | 3126 | `311faab56257f1eb47eaa2e87d4248fe4afe2194` |
| `examples/creative-studio/CM05/SKLUBOT_CM05_visionneuse.html` | 78613 | `3e176ecb7921454cbdbe604c27f25b22027c1c1e` |
| `examples/creative-studio/CM05/SKLUBOT_CM05_scene.json` | 1589 | `28eedcc49a5efdf7c3aa46e2e9b652f0a44209d3` |
| `examples/creative-studio/CM05/SKLUBOT_CM05_qualification.glb` | 27240 | `0699d4b81b395dedda1fd9d1c47dbe8a3d61c286` |
| `examples/creative-studio/CM05.2/SKLUBOT_CM052_plane.glb` | 4560 | `fdee0e6545a5a191798b6d03787d09040b57097d` |
| `examples/creative-studio/CM05.2/SKLUBOT_CM052_relief.glb` | 131208 | `423d92a93cdb303863d81336b3728bb1a18ea45e` |
| `examples/creative-studio/CM05.2/SKLUBOT_CM052_test_texture.png` | 3148 | `3ede2b5528a66bd0cf17c725f54b95b226c5c3ce` |
| `examples/creative-studio/CM05.2/SKLUBOT_CM052_test_depth.png` | 3797 | `cbb1d6869bacb32322f9cffd794e35ae8a0b4f18` |
| `examples/creative-studio/CM06/SKLUBOT_CM06_Crystal_Vault.html` | 6058 | `2e29a8e10ac83464692aeaaa67d999946691444e` |
| `examples/creative-studio/CM06/SKLUBOT_CM06_levels.json` | 434 | `0030284693618df48cfe79d75a56b4fcd67a46d1` |

Compare with `git hash-object PATH`. The binaries are stored directly as GLB/PNG, not pointers or placeholders.

Full implementation and qualification handoff: [CREATIVE-MCP-STUDIO.md](../../docs/CREATIVE-MCP-STUDIO.md). Existing source code and release gates are unchanged. Keep new generated deliverables in this directory (or operator scripts under server/scripts), with version and proof of actual tests. Do not copy private source assets or credentials into the repository.
