# CS02.3 — Native clip audio fades

Adds optional fadeIn/fadeOut (0–5 seconds, timeline time, audio-only) to the existing saved clip schema, editor and agent editing operations. The preview envelope and FFmpeg filter use proportional shortening when fades overlap after speed/trim changes. Splitting retains outer fade settings and clears the new internal boundaries; it is not exact envelope preservation when splitting inside an active fade. Existing projects without these fields retain no fade. New single/multi-rush assembly uses 30 ms per boundary by default, configurable 0–250 ms, zero disables it.

The preview updates gains on the existing playback clock; a 30 ms envelope may be coarser there than sample-based FFmpeg. The final renderer uses afade after tempo adjustment, before timeline delay, combined with existing volume, master mix and ducking. No new runtime or dependency. Existing platform loudness normalization remains unchanged.

Local evidence: 2/2 Python tests passed on extracted unchanged FFmpeg helper functions (filter mathematics and actual stereo WAV signal with measured lower RMS at each end). The test file hash 87478d505ecc16e33a9a60d5f7fa5490bd5b120d matches GitHub. Four new TypeScript tests authored; full renderer import, server typecheck, browser audio, editing/persistence and end-to-end MP4 remain to be qualified by CI. The earlier 19 CS02.2 local tests are evidence for their tested revision, not a fresh run of this branch.

Still open: semantic highlight ranking, graphical acceptance of the additional silence proposals, integrated LUFS/true-peak diagnostics for arbitrary sources, full correction loop, CS03–CS10, and local AI model qualification. No merge into main, deployment, paid API or external media transfer.
