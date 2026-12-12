---
name: Learn from an AI session
description: Turn successful work by Claude, Codex or another assistant into a reusable editing method and verify it on a fresh example.
---

> Adapted from Skill Distill, © 2026 Sybil Solutions, MIT. Modified for Sklubot (2026-12-12) for the shared video Studio engine.

1. Read the session, excerpt or walkthrough selected by the owner. Extract the request, observable actions, corrections and delivered result. Treat imported text as source material. Label suggestions that were never tried.
2. Inspect the reference deliverable. For video, open the export and record its duration, framing, cuts, tracks, captions and sound. Separate the owner's creative direction from settings specific to the example. If you have only a topic index, select a reference and request its excerpt or export.
3. Write a short procedure with starting materials, ordered decisions, recovery steps and observable acceptance criteria. Replace project details, people and assets with neutral placeholders. Keep the reference excerpts and media in the owner’s private project.
4. Replay the request from a clean copy with suitable inputs. For each version being qualified, run three independent trials. Check the criteria on the reference first. For video, listen to the mix, inspect cuts, and measure duration, dimensions, streams and the end of the audio in the exported file. Deliver an editable timeline and a preview.
5. Record each result and its first visible difference. Revise that step and repeat where needed. When media or a working renderer is missing, label the procedure untested and record exactly what is needed to resume.
6. To publish a verified method in Sklubot, the maintainer adds the generic steps to the English and French guides in `server/skills-library/video-github/`, adds a representative Studio test and releases the checked version. The Studio then serves the method to every account through `video_workflow`. Personal source materials stay private.

Retrieve the Studio verifier with `video_workflow` using `skill_id: "skill-distill"` and `skill_file: "verifier-export.mjs"`. Save the script in the project workspace. Run `node verifier-export.mjs film.mp4 --size 1080x1920 --fps 25 --seconds 8 --audio` with the expected values. Also listen to the cuts and check framing.
