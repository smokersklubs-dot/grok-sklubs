# V001 — Product launch video workflow: independent review

Date: 2026-12-09. Base: 4c7efd7c846d13089e9d7aeefcf8090b4f197362.

## Decision
GO for an original bilingual Sklubot skill using the existing private video Studio. Do not create a duplicate renderer, duplicate Higgsfield connector, or mandatory paid service. The user's reference video is https://www.youtube.com/watch?v=8o9PFLXwADg (date not independently established in this review). The procedure is independently written; no screenshots, clips, music or third-party code copied.

## Verified capabilities and boundaries
- Existing docs/STUDIO-VIDEO.md describes scene approval, project versions, media, MP4 render, HyperFrames timeline overlay, local Wan2GP, Whisper, audio rhythm, provider costs and provenance. Documentation is not a fresh production test.
- Existing studio-animation and video-github skills cover techniques and rendering; visite-guidee-video covers walkthroughs. The new skill is specialized in evidence-backed launch claims, shot approvals, paid credit governance, preservation of accepted assets and targeted revisions.
- Claude Motion is code-driven motion, not realistic footage. HyperFrames uses timed HTML compositions, but the existing Studio documentation establishes only its integrated animated timeline overlay, not an arbitrary composition importer.
- Direct external connector calls are outside the scenario payment guard described in docs/STUDIO-VIDEO.md. A textual procedure does not provide a technical budget cap. Until the direct route is qualified, use local assets for the first proof. Do not call a paid generator if quote, permission, and transfer scope cannot be confirmed.
- The V001 example cost of 76.66 credits and production time are reported in the supplied study, not verified here or adopted as defaults.

## Primary references checked
- https://support.claude.com/en/articles/17454997-get-started-with-claude-motion
- https://hyperframes.heygen.com/concepts/compositions
- https://higgsfield.ai/creator-hub/help-center/integrations/how-do-i-connect-higgsfield-to-ai-agent
- https://higgsfield.ai/creator-hub/help-center/credits/how-credits-work

## Acceptance exercise (pending)
Use an original synthetic software product, no customer data and no external media. Provide a five-shot, 20-second storyboard, authentic screenshots of the synthetic demo and editable titles; approve the scenario; render a private 1080p 30 fps MP4 using the existing Studio; verify frame readability and audio with actual inspection and ffprobe. Then shorten the introduction and change one title, retaining all accepted asset references and comparing versions. Test rejection of unknown external costs and any unapproved transfer with a mock connector. No real paid generation required. Record actual media reuse, costs, files and checks. Do not mark the exercise passed until performed.

## Follow-on code gates
V002: controlled live connector quote/approval qualification (use a test double first); investigate a centralized enforcement path for direct paid connector actions rather than relying solely on the skill. V003: investigate a shared scene/timing adapter between the WD02 prototype and the video Studio, preserve the current project format and render path. Neither is included in V001. No model installation, render, production deployment or paid operation in this change.
