# PM01.4 — Home Experience Master

2026-12-08. Code audit: TodayView.tsx, Onboarding.tsx, BotWelcome.tsx, ModelHealth.tsx, starters.ts. Existing daily report, first-run flow, role-specific starters, character previews and model connection controls must be reused.

## GitHub First
- https://github.com/gilbarbara/react-joyride @ 1fe55f1aedcf6d1fe0bceaf1418c0d5ad9a65bbb — MIT declared; last push 2026-07-09; candidate only, verify released package React 19 compatibility, focus, reduced motion and dependency licenses before any install.
- https://github.com/shipshapecode/shepherd @ 076366451dbbd01ea9fd388a39ebb911bc4ef693 — NOASSERTION, last push 2026-11-23; no import pending explicit commercial license review.
- https://github.com/reactjs/react-transition-group @ 2989b5b87b4b4d1001f21c8efa503049ffb4fe8d — NOASSERTION in metadata, last push 2026-03-05; no import pending license verification and demonstrated need.
- Reuse the PM01 open-source shortlist, existing modal, character and i18n system. No new dependency necessary for quick actions.

## Implemented
Commit ad1ec9e2c5197bcf4fbb0270850957e54d467155: current-day quick actions in TodayView using existing store destinations and translation keys. Primary companion or create bot, search, tasks, catalogue, connectors. No model call from this block. Yesterday retains historical view.

## Claude handoff / acceptance
1. Run typecheck, responsive, contrast, palette, accessibility and existing Playwright suites. Inspect actual Today CSS, layout at 390/1440 px, keyboard, light/dark, seven languages and mobile equivalent. Ensure the action list doesn't crowd critical approvals or duplicate primary navigation. Verify no bot case and restricted account access. Test every destination and back navigation.
2. Complete PM01.3 regression tests (accented and multiword search, empty list, async shrinking results, IME). No claim that these tests have passed.
3. Onboarding: test skipped/reopened flow, interrupted creation, provider unavailable, notifications denied and draft-first mission. Review existing ModelHealthLine automatic check and BotWelcome immediate-send buttons for explicit cost transparency before changing behavior. Do not trigger paid tests without authorization. Use mocks.
4. Only if current onboarding proves insufficient, prototype opt-in Joyride tour in isolated dev fixture, compare to existing modal with no runtime dependency. Preserve reduced motion, accessibility, original companion identity; no proprietary assets. No 3D office.
5. Qualification must distinguish source inspection, synthetic tests and real browser evidence. Capture synthetic screenshots, no SKLUBS business data. No production or main merge.

Status: quick actions committed; no new dependencies installed; no browser test executed by this intervention. PM01.5 next: conversation audit, GitHub-first component selection, streaming and draft behavior.
