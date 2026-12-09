---
name: montage-video-mesure
description: Edit private rushes with measured timing, non-destructive revisions and frame/audio inspection.
license: MIT — see LICENSE.txt
---

> Adapted from browser-use/video-use (© 2026 Browser Use, MIT). Modified for Sklubot (2026-12-09): original condensed guidance using the existing private Studio and agents.

# Measured video editing

Inspect the private source footage and its duration, frame rate, aspect, audio and transcript. Use video_studio_from_rush or the existing Studio's rush workflow. Use actual word and cut timestamps rather than guessed timing. Propose trims for false starts, filler, redundant phrases and unwanted pauses; preserve intentional silence and meaning. Keep original media unchanged and the editable timeline as the source of truth.

Read the saved Studio project before changing it. Apply focused edits with the existing video_studio_edit or update tools. Keep accepted shots and media references. For short clips, control the audio at every cut; use available fades, level controls and caption tools. If beat synchronization is requested, use video_studio_audio_rhythm and the measured source-time beats. Use native motion graphics for titles and explanations. The pinned video-use-source is available for source review through video_workflow; a source checkout does not install its dependencies or authorize paid services.

Render the saved version through video_studio_render. Inspect the start, every changed cut, middle and end, confirm caption readability, audio continuity and the requested aspect. Use ffprobe for actual duration, stream dimensions and frame rate. Record retained media, the changed time ranges, any missing check and the final private files. Re-render revisions from the existing sources; external generation requires explicit per-operation approval.
