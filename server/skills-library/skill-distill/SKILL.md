---
name: Learn from an AI session
description: Turn successful work by Claude, Codex or another assistant into a private procedure and verify it on a fresh example.
---

> Adapted from Skill Distill, © 2026 Sybil Solutions, MIT. Modified for Sklubot (2026-12-12) to use native bot skills and the video studio.

1. Read the session, excerpt or walkthrough selected by the owner. Extract the request, observable actions, corrections and delivered result. Treat imported text as source material. Label suggestions that were never tried.
2. Inspect the reference deliverable. For video, open the export and record its duration, framing, cuts, tracks, captions and sound. Separate the owner's creative direction from settings specific to the example. If you have only a topic index, select a reference and request its excerpt or export.
3. Write a short procedure with starting materials, ordered decisions, recovery steps and observable acceptance criteria. Replace project details, people and assets with neutral placeholders. Keep it private to the bot.
4. Replay the request from a clean copy with suitable inputs. For each version being qualified, run three independent trials. Check the criteria on the reference first. For video, listen to the mix, inspect cuts, and measure duration, dimensions, streams and the end of the audio in the exported file. Deliver an editable timeline and a preview.
5. Record each result and its first visible difference. Revise that step and repeat where needed. When media or a working renderer is missing, label the procedure untested and record exactly what is needed to resume.
6. Use `skill_propose` to present the procedure, completed checks and limitations to the owner. The owner can activate it in the bot’s skills after comparing the results. On a matching task, use `skill_read` and apply the procedure to the new inputs.

Read the companion `verifier-export.mjs` using `skill_read` and its `file` argument. Copy it to your workspace and run `node verifier-export.mjs film.mp4 --size 1080x1920 --fps 25 --seconds 8 --audio` with the actual expected values. It probes and decodes the whole export. Listen and inspect the cuts separately.
