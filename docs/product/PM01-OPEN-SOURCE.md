# PM01.2 — Open source component selection (2026-12-08)

Metadata verified against GitHub. Reference commits are research snapshots, not recommended package versions or installed dependencies.

| Repository | Reference SHA | Declared code license | Last push date | Decision |
|---|---|---|---|---|
| [radix-ui/primitives](https://github.com/radix-ui/primitives) | `0c576f6afb3d712766ef027d0da540105c2d52dc` | MIT | 2026-12-07 | targeted UI primitive |
| [adobe/react-spectrum](https://github.com/adobe/react-spectrum) | `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4` | Apache-2.0 | 2026-12-08 | alternative accessibility primitives |
| [floating-ui/floating-ui](https://github.com/floating-ui/floating-ui) | `c3042f1f37d96dfadff1d8894daa31e120d89ed4` | MIT | 2026-11-12 | positioning only if needed |
| [TanStack/virtual](https://github.com/TanStack/virtual) | `35112b84bb857917925c47486ecc294a43f185aa` | MIT | 2026-12-07 | long list performance experiment |
| [microsoft/playwright](https://github.com/microsoft/playwright) | `b2a889417c83204a9792ca7814ecfee13b2efb64` | Apache-2.0 | 2026-12-08 | reuse existing pinned installation |
| [dequelabs/axe-core](https://github.com/dequelabs/axe-core) | `95892fab99156635b4ba824210feb952a7630f1a` | MPL-2.0 | 2026-12-08 | dev-only accessibility |
| [storybookjs/storybook](https://github.com/storybookjs/storybook) | `9fe3ce579e0e4e271280919f5dee924a42054beb` | MIT | 2026-12-08 | defer unless existing gallery insufficient |
| [testing-library/react-testing-library](https://github.com/testing-library/react-testing-library) | `20ce75f2907ca0e5c5a8ae595c0e9a4e368c7800` | MIT | 2026-08-27 | dev-only targeted interaction tests |
| [GoogleChrome/lighthouse](https://github.com/GoogleChrome/lighthouse) | `467b8f4c49d9b8654e72d2acc3f79cc357842004` | Apache-2.0 | 2026-12-08 | dev-only performance audit |
| [mobile-dev-inc/Maestro](https://github.com/mobile-dev-inc/Maestro) | `7279552f6c8597c300c66f0559700ce8ab66e498` | Apache-2.0 | 2026-12-08 | local Android E2E and MCP |

CMDK: old repository redirects; canonical ownership and revision not resolved. Do not install yet. Existing CommandPalette.tsx is the baseline.

## Claude/Codex handoff
1. Inspect existing Sidebar, CommandPalette, Composer, ChatView, TodayView, Onboarding, SettingsNavigation, GoalsAndJobs, TasksView and mobile equivalents. Reuse existing tokens, companion palette, i18n dictionaries and accessibility contracts.
2. Run current Playwright, check:a11y, check:responsive, check:contrast, check:palette, check:i18n and Android CI. Capture before/after screenshots on synthetic accounts, 390/1440 px, light/dark. Do not replace existing tests.
3. Choose Radix OR React Aria for one demonstrated interaction deficiency, not both wholesale. Review React 19/Vite 8 compatibility and published package integrity; use Floating UI only if needed.
4. Benchmark long chat lists before adopting TanStack Virtual. Preserve scroll anchoring, focus, selection, streaming and screen reader behavior.
5. Check whether axe-core is already installed. Review MPL file-level obligations and third-party notices. Prefer dev-only tools. Lighthouse baseline and mobile Maestro local smoke are candidates, not approved cloud spend. Verify Java/CLI version and emulator app ID, avoid curl-to-shell installers and personal credentials.
6. Reuse existing component gallery before adding Storybook. Add targeted Testing Library only where current test framework lacks coverage.
7. For every new dependency pin a reviewed released version and lockfile, check advisories, transitive licenses and bundle impact. Record independent specifications if clean-room work is required; no unauthorized copying.
8. Preserve PM04 deferral: no new 3D office. Preserve companions. No production changes, paid services or business data.

## Status
Ten upstream references verified; CMDK unresolved. No package installed, no code imported and no new UX runtime or tests executed by this note. Next PM01.3: baseline navigation audit and targeted improvements, with evidence of a real user-path problem before any new dependency.
