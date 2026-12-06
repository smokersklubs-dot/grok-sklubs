import { readFileSync } from "node:fs";
import { computerKind, workspaceOf } from "./computer.js";
import { linuxExec } from "./linux.js";
import type { BuiltinTool } from "./agent/tools.js";
import { animationSources, describeAnimationSource, readAnimationGuide } from "./animationreferences.js";

export const videoWorkflows = [
  { id: "moneyprinter", repo: "harry0703/MoneyPrinterTurbo", rev: "92e0f9a55b91e353565015aab74b7c50cc28f148", entry: "README-en.md", use: "Shorts from a subject or keywords. Use the saved Studio timeline and video_studio_render for a local MP4 with captions and optional voice. Full upstream pipeline and CLI available for advanced jobs." },
  { id: "vox", repo: "CK42BB/vox-explainer-skill", rev: "7003225dc3ed1dee9e2ef8b91b05b82c04691aa9", entry: "SKILL.md", use: "Editorial collage explainer. The original pipeline uses paid Atlas Cloud services." },
  { id: "paint-mv", repo: "lintsinghua/paint-mv-skills", rev: "ca8f5f75f186d590e687542b106aa73ceff9133c", entry: "skills/paint-mv/SKILL.md", use: "Watercolour music video from a song and timed lyrics, with browser animation and ffmpeg." },
  { id: "hand-drawn", repo: "hi-nikola/hand-drawn-explainer-video-nikola", rev: "3ee5d1c01fe8d34f5162c4aace418753f85bd0d9", entry: "SKILL.md", use: "Illustrated whiteboard explainer from narration and subtitles. Check LICENSE-MEDIA.md for example media." },
  { id: "anything2explainer", repo: "Vincentwei1021/anything2explainer", rev: "19c9b147817ac78b9b0a946359a5e3c00aa77170", entry: "SKILL.md", use: "Technical explainer with Remotion. PolyForm Noncommercial. For a commercial project use another workflow unless the user has a commercial licence." },
  { id: "bang-motion", repo: "bangtutorial/bang-motion", rev: "c1aa65e921c970d858705fcb4a53a8294d1a4131", entry: "SKILL.md", use: "Brand motion graphics, kinetic typography and browser-based promos. Standalone HTML, optional MP4 export." },
  { id: "remotion", repo: "haidrrrry/claude-remotion-skill", rev: "1dcbe5e3fc6cf970bd10d3cc05f0a8a5d19d0383", entry: "remotion-motion-graphics/SKILL.md", use: "Refine motion design with a render, frame inspection and correction loop." },
  { id: "shotcraft", repo: "Vincentwei1021/video-shotcraft", rev: "55eb60d155d703b0267a46a0507f6e268a053ad1", entry: "SKILL.md", use: "Animate real product screenshots into a demo with storyboard, local assets and Remotion." },
] as const;

const studioSourceCatalog = [
  { id: "openjutsu", repo: "D3voz/openjutsu", rev: "7fe118bb5a61fcfac0148e1bfea3dd29884dbf26", entry: "README.md", mode: "source", use: "ComfyUI reference for masked character, object, background and lighting changes. The workflow needs compatible model weights, custom nodes and an NVIDIA GPU. Use the existing consent check for identity changes." },
  { id: "handy", repo: "cjpais/Handy", rev: "81acb85ccc0a08e920e00264edb0c32a08213066", entry: "README.md", mode: "source", use: "Offline desktop dictation reference, including its model selection, Silero VAD and personal dictionary. The Sklubot Studio transcribes rushes through its existing Whisper service." },
  { id: "opencode", repo: "anomalyco/opencode", rev: "4069bf12d957e3eeb0ae8fe2709ea451faedf2c2", entry: "README.md", mode: "reference", use: "Optional code agent and SDK for software projects. A separate development workflow from the Studio's video renderer." },
  { id: "rough-cut", repo: "matt-j-penny/rough-cut", rev: "ade6f091b7907847dc26ae2e56f58833c8fa886c", entry: "SKILL.md", mode: "reference", use: "Transcript-first rough cuts, false starts and silence removal. License file absent at the pinned revision. Review the public guide for a native implementation without bundling its code." },
  { id: "free-b-roll", repo: "matt-j-penny/free-b-roll", rev: "ad0a142dd4cd3d86d3ff8635a9743d7331121dae", entry: "SKILL.md", mode: "reference", use: "Plan licensed stock cutaways over the original audio, with attribution. License file absent at the pinned revision. Stock APIs require keys for Pixabay, Pexels or Unsplash." },
  { id: "motion-graphics", repo: "matt-j-penny/motion-graphics", rev: "5586b389f74ac3655a9d8baa735b9331a02a448b", entry: "SKILL.md", mode: "reference", use: "Read the routing guide for choosing an animation workflow. License file absent at the pinned revision. Prefer Sklubot's approved pinned engines for production." },
  { id: "storyboard", repo: "matt-j-penny/storyboard", rev: "a37bbabef6f7d417f1ea05ab2083e0d7b94e16f4", entry: "SKILL.md", mode: "reference", use: "Review-card workflow for storyboards. License file absent at the pinned revision. The original implementation expects Deepgram and Claude Code." },
  { id: "hyperframes", repo: "heygen-com/hyperframes", rev: "35eee87eb55ce46983201612ce8ee9e079a5bc3e", entry: "README.md", mode: "native", use: "HyperFrames CLI 0.10.15 is installed on Linux bot desktops. Request an editable animated timeline through video_studio_from_rush or video_studio_update, or add one in the Studio and export MP4." },
  { id: "openscreen", repo: "getopenscreen/openscreen", rev: "7949d409335c207508ea3abea48cd03183f4a9b3", entry: "README.md", mode: "source", use: "Screen and webcam capture, cursor zoom, chapters and demos. Needs a desktop capture backend. Import the original screen recording as a rush in the Studio." },
  { id: "gaze-correction", repo: "WangWilly/gaze-correction-cam", rev: "a94ec5979b634a7bc812a879a2ebe15ca7d4f6c1", entry: "README.md", mode: "reference", use: "Real-time virtual camera for macOS 14 and later. Runs on the capture machine, before the rush is uploaded." },
  { id: "video-matting", repo: "PeterL1n/RobustVideoMatting", rev: "53d74c6826735f01f4406b5ca9075eee27bec094", entry: "README.md", mode: "source", use: "Standalone GPL-3.0 human video matting source. Verify the separate runner, checkpoints and their terms before applying a background replacement." },
  { id: "mmaudio", repo: "hkchengrex/MMAudio", rev: "974010a026c731054592d8f777218bd9d85a6c24", entry: "README.md", mode: "reference", use: "Video-synchronised sound effects. MIT code and official CC BY-NC 4.0 checkpoints. The standard weights are for noncommercial evaluation." },
  { id: "remotion-engine", repo: "remotion-dev/remotion", rev: "e23559c407c47c3bd79fc147e2ff16d621fad9fb", entry: "LICENSE.md", mode: "reference", use: "Official React composition engine. Use with an eligible Remotion licence. The Studio includes HyperFrames for animating its supported timeline graphics." },
  { id: "explainer-boards", repo: "sirioberati/YouTube-AI-Motion-Graphics", rev: "52b5b94e063439adf083c2a935dc6f727dd7adc7", entry: "README.md", mode: "source", use: "MIT collection of 74 explainer boards, motion references, three skills and a Chrome/FFmpeg exporter. Use reviewed templates as references when choosing a Studio graphic." },
] as const;

const checkout = readFileSync(new URL("../templates/video-workflow.py", import.meta.url), "utf8");
export const videoWorkflowTool: BuiltinTool = {
  spec: {
    name: "video_workflow",
    description: "List native Studio animation techniques, specialist workflows, and requirements for user-supplied video tools. A technique id returns its Studio usage. A source workflow can prepare pinned sources on the bot's Linux desktop. A reference documents external, platform-specific or separately licensed tools.",
    inputSchema: { type: "object", properties: {
      id: { type: "string", enum: [...animationSources.map(s => s.id), ...videoWorkflows.map(w => w.id), ...studioSourceCatalog.map(w => w.id)] },
      source_page: { type: "integer", minimum: 1, description: "Page of a native technique's upstream guide. Omit to show the summary." },
    } },
  },
  activity: "filming", label: "Video workflows", group: "computer", outside: true,
  run: async (a, c) => {
    if (a.source_page !== undefined) {
      try {
        return { content: await readAnimationGuide(a.id, a.source_page) };
      } catch (error) {
        return { content: error instanceof Error ? error.message : "Could not read this guide.", isError: true };
      }
    }
    if (!a.id) return {
      content: [
        "Studio animation techniques · apply per scene in the video Studio",
        ...animationSources.map(s => `${s.id}: ${s.use}`),
        "",
        "Specialist workflows · prepare upstream sources on the bot's Linux desktop",
        ...videoWorkflows.map(w => `${w.id}: ${w.use} https://github.com/${w.repo}`),
        "",
        "Studio source catalog · native tool, sources available on request, or upstream reference",
        ...studioSourceCatalog.map(w => `${w.id} [${w.mode}]: ${w.use} https://github.com/${w.repo}`),
      ].join("\n"),
    };
    const source = animationSources.find(s => s.id === a.id);
    if (source) return { content: describeAnimationSource(source) };
    const catalog = studioSourceCatalog.find(w => w.id === a.id);
    if (catalog && catalog.mode !== "source") {
      return { content: `${catalog.use}\nUpstream: https://github.com/${catalog.repo}/blob/${catalog.rev}/${catalog.entry}` };
    }
    const w = catalog ?? videoWorkflows.find(w => w.id === a.id);
    if (!w || computerKind() !== "linux") return { content: "Choose a listed video workflow on a Linux bot desktop.", isError: true };
    const r = await linuxExec(c.bot.id, c.user.id, workspaceOf(c.bot.id), ["python3", "-c", checkout, c.bot.id, w.repo, w.rev, w.entry], 180, { signal: c.signal, maxBytes: 4096 });
    if (r.code !== 0) return { content: `Could not prepare ${w.repo}. ${r.stderr.slice(-800)}`, isError: true };
    return { content: `${w.use}\nRead ${r.stdout.trim()}. Upstream source: https://github.com/${w.repo}/tree/${w.rev}. The checkout contains the source tree. Runtime dependencies are separate. Preserve the source and its notices. Check tool prerequisites and ask before using a paid service.` };
  },
};
