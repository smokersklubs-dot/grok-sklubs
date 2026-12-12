---
name: Factory visit editing
description: Cut industrial footage into short films with layered titles, beat sync and quality checks.
---

# Edit an industrial visit

Before scoring, read composition.md with video_workflow, skill_id montage-usine, skill_file composition.md. Only when explicitly requested, compose an instrumental in the video tools with compose_music or attach an approved track. In series use finish produced and listen to the actual MP4. An assembly without backing music is a rough cut unless direct sound is intentional.

1. Work on copies in a new output directory. Use ffprobe -v error -show_streams -show_format -of json on each clip to check orientation, duration, frame rate, resolution and transfer. Separate trips and duplicates. Exclude private documents, conversations, minors and shipping labels. Keep exports private.
2. Review numbered contact sheets and sample the start, middle and end of shortlisted clips. Group by location, machine and visible operation. Keep showroom and factory footage distinct. Never infer certifications or production claims from footage.
3. Pick one question per film. Open on an intriguing detail, establish the room, match a movement to a hand gesture, reveal the result. List source, in, out, beat count and caption. Vary rhythm, scale and palette across episodes.
4. For vertical social cuts start at 1080 × 1920, 30 fps. Rotate before cropping and check the edges. Convert HLG or PQ to linear light, BT.709 primaries, Hable tone mapping and BT.709 transfer and matrix. Compare paper whites and skin to the original. Skip tone mapping on SDR.
5. Compose or clear the score. Confirm the downbeat after librosa.beat.beat_track. At fixed tempo round cumulative beats × 60 × fps / BPM at every edit. See grille.mjs for verification if available. Hold a precise action for 4 to 6 beats, then use short inserts. Match techno to rotation, trap to colour, strings to texture. Place impacts on edits and short sweeps before them. Duck music under meaningful speech.
6. Estimate depth on a short hold with Depth Anything V2 Small. Resize to frame, threshold within the title region and feather the edge. Layer background, title, foreground, then a readable caption. Reveal the entire title. Track masks or end the effect before motion resumes. Check CJK glyphs and mobile safe areas. Reserve split screens, motion blur and RGB offsets for accents.
7. Deliver H.264 yuv420p Rec.709 with 48 kHz stereo AAC and faststart. Fully decode each file, check timing within one frame, integrated loudness around −14 LUFS and peaks below −1 dBTP. Review each contact sheet and listen to transitions. Save cuts and stems separately.
8. Test transfer on a fresh set three times. Compare to the reference, document the first divergence, refine the instructions, repeat and let the owner decide.

For portable editing and scoring templates request video_workflow with skill_id montage-usine and skill_file workflow.md. Confirm local capabilities before use.

## Series and vlogs
Use video_studio_series when available. Start with catalog, review sources, choose ranges and check preview before create. Variants keep the same length, so plan separate selections for highlights. Review every private chapter and join exported chapters in order with the same preset using media.py.txt from video_workflow. See workflow.md for the commands.
