# Harbor / Terminal-Bench — IM-B03
Harbor source: harbor-framework/harbor at a05affba3e7ac7720a5b7244f73f3989a39b27b0 (0.28.0).
Terminal-Bench reference: see ../registry.json. Its upstream dataset and task licenses have not been reviewed or imported.

## First vertical smoke
The original synthetic file-repair task uses Harbor's task layout, an isolated Python container, a scripted external BaseAgent and an independent verifier. It is not a real SKLUBOT agent and cannot establish reasoning performance. A passing reward only demonstrates task/agent/verifier plumbing. The environment is configured without network access; verify enforcement in CI before relying on it. No model credentials.

From this directory, with a reviewed Harbor installation and Docker:
```sh
PYTHONPATH="$PWD" harbor run -t tasks/file-repair -a sklubot_harbor_fixture:FixtureAgent --n-concurrent 1
```
Run the oracle separately to check the reference solution; check that the original broken implementation fails. Inspect actual reward files and exceptions, not just process exit.

## Real adapter acceptance (next)
Reuse the native SKLUBOT agent runner and its tool authorization. Create a per-trial disposable workspace; route terminal actions through Harbor's task environment, never host shell or production bot containers. No account data, credentials, Docker socket or verifier answer exposure. Only use approved model endpoints from an isolated controller; enforce time/call/token limits and separately record known versus unknown cost. Keep task grading independent. Start with one reviewed task, then a small licensed Terminal-Bench subset. Compare actual SKLUBOT and baseline agents under the same conditions, never relabel a scripted or direct model run as SKLUBOT.
