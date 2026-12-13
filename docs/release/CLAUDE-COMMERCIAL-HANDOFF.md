# Claude Code / Codex — Commercial Foundation
Read COMMERCIAL-V1-GATES.md and COMMERCIAL-V1-INTEGRATION.md first. PR #94 is the coordination point, not a production approval.

Before editing, fetch current main, check open PRs and active work, and use a separate worktree/branch. Do not overwrite another agent's uncommitted changes. Recompute the integration queue from current GitHub state; old SHAs are historical evidence only. Preserve existing functionality and tests.

Work in small independently reviewable PRs. Start with reproducible candidate build and existing failing tests, then reconcile functional changes against current main. For stacked branches retain dependency order. Do not merge drafts or force-push shared branches. Use test results on the exact candidate SHA; distinguish real providers from demo fixtures. Report status, changed files, commands, results, blockers and next action on PR #94. Never post credentials or sensitive security findings publicly.

Owner tasks: repository access controls, provider terms, production authorization. No production deployment, billing change or public signup activation without owner decision. No customer data in qualification fixtures. A green CI is not production certification.
