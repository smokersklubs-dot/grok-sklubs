# DeepSeek Harness — SKLUBOT coding toolkit and CS04/CS05 research register
Verified GitHub repository metadata on 2026-12-09; not installed, not vendored, not benchmarked. One primary harness; other agents are references or explicitly selected alternatives, not duplicate orchestrators. No paid API without permission. A model's capabilities alone do not guarantee Claude Code/Codex parity.

## P0: primary harness and native tools
| Repository | Role | License metadata |
| --- | --- | --- |
| [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | official plugin-based harness; pin reviewed release (developer preview) | MIT |
| [deepseek-ai/awesome-deepseek-agent](https://github.com/deepseek-ai/awesome-deepseek-agent) | official configuration guides | verify |
| [openai/codex](https://github.com/openai/codex) | reference CLI, patch/terminal/session architecture; alternate DeepSeek provider via official API docs | Apache-2.0 |
| [anthropics/claude-code](https://github.com/anthropics/claude-code) | public documentation/workflow reference only; no proprietary implementation copying | verify terms |
| [anomalyco/opencode](https://github.com/anomalyco/opencode) | alternate multi-provider CLI | MIT |
| [Aider-AI/aider](https://github.com/Aider-AI/aider) | repository map, diff/edit workflow | Apache-2.0 |
| [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) | isolated execution, agent coordination reference | MIT (review subprojects) |
| [cline/cline](https://github.com/cline/cline) | plan/act, approvals, IDE workflows | Apache-2.0 |
| [SWE-agent/SWE-agent](https://github.com/SWE-agent/SWE-agent) | regression tasks and software-engineering evaluation | MIT |
| [github/github-mcp-server](https://github.com/github/github-mcp-server) | GitHub read/write with minimal repo-scoped credentials | MIT |
| [modelcontextprotocol/servers](https://github.com/modelcontextprotocol/servers) | tool protocol reference, not production-ready automatically | per component |
| [agentclientprotocol/agent-client-protocol](https://github.com/agentclientprotocol/agent-client-protocol) | interoperable agent clients | Apache-2.0 |
| [microsoft/playwright](https://github.com/microsoft/playwright) | browser and E2E checks | Apache-2.0 |
| [tree-sitter/tree-sitter](https://github.com/tree-sitter/tree-sitter) | syntax-aware navigation | MIT |
| [BurntSushi/ripgrep](https://github.com/BurntSushi/ripgrep) | fast local search | Unlicense metadata; verify dual terms |
| [ast-grep/ast-grep](https://github.com/ast-grep/ast-grep) | structural search and refactoring | MIT |
| [promptfoo/promptfoo](https://github.com/promptfoo/promptfoo) | reproducible evaluation | MIT |

Official integration docs: https://api-docs.deepseek.com/quick_start/agent_integrations/codex/ ; https://deepseek-harness.github.io/deepseek-harness/ . DSH is preview: review AGENTS.md, security and profile docs before installing; pin version, use local isolated workspace. Do not pipe unreviewed install scripts into shell. DSH optional Codex/Claude Code subagents require independent authentication and explicit authorization; they are not free model replacements.

## CS04 references
- [pixijs/filters](https://github.com/pixijs/filters) MIT: filter controls and shader reference.
- [tsparticles/tsparticles](https://github.com/tsparticles/tsparticles) MIT: particle simulation ideas, not a second renderer.
- [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) Zlib: GPU postprocessing reference.
Use existing studioeffects.ts and studioEffects.ts, deterministic CPU path first, qualify GPU parity.

## CS05 references
- [lovell/sharp](https://github.com/lovell/sharp) Apache-2.0: existing dependency, local image measurements.
- [tesseract-ocr/tesseract](https://github.com/tesseract-ocr/tesseract) Apache-2.0: existing local OCR.
- [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) MIT: candidate inference runtime.
- [huggingface/transformers.js](https://github.com/huggingface/transformers.js) Apache-2.0: candidate local vision inference.
- [PaddlePaddle/PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) Apache-2.0: optional OCR comparison.
- [danielgatis/rembg](https://github.com/danielgatis/rembg) MIT: candidate background removal.
- [facebookresearch/sam2](https://github.com/facebookresearch/sam2) Apache-2.0: candidate segmentation/tracking.
- [opencv/opencv](https://github.com/opencv/opencv) Apache-2.0: image and motion analysis.
Code license is not weight, dataset or asset license. No weights downloaded or installed; pin and verify hashes, licenses, RAM/CPU budget, offline operation, benchmark and Guardian approval first. No remote inference fallback, no shared memory or indexing of private SKLUBS data.

## Operating contract for DeepSeek
Read issue #146 and PR #144 before work. Fetch current remote refs, inspect branch/CI and existing code before patch. Use isolated git worktree per mission; least-privilege repo token; no secrets in logs; no autonomous main merge/deploy. Use existing tools (search/read/edit/terminal/test/browser/GitHub) before adding plugins. Run typecheck, unit tests, real Chromium/FFmpeg and appropriate device/host checks. Record SHA, test output, artifacts, known gaps and next task. Benchmark agent on real fix/feature/recovery tasks, not claims of equivalence. Continue from docs/research/CREATIVE-STUDIO-AI-HANDOFF.md and current CS04/05 PR.
