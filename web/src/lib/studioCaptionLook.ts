import { validWords, wordsFromCaptions, type StudioWordStyle, type StudioWordLook } from "../../../server/src/studiowords.ts";
import { duration, validStory, type Story } from "./studioStory.ts";

export const DEFAULT_WORD_STYLE: StudioWordStyle = { look: "highlight", perLine: 3, place: "bottom", ink: "#ffffff", accent: "#ffd23f" };

/** A non-destructive style selection; prefer real timings and only estimate words from existing cue text. */
export function applyAnimatedCaptionLook(story: Story, look: StudioWordLook): Story | null {
  const words = story.words?.length ? story.words : wordsFromCaptions(story.captions ?? []);
  if (!words.length || !validWords(words, duration(story))) return null;
  // Do not silently drop long words or truncated cues when estimating timing.
  const source = (story.captions ?? []).flatMap(c => c.text.trim().split(/\s+/).filter(Boolean));
  if (!story.words?.length && (source.length !== words.length || source.some((word, i) => words[i].text !== word))) return null;
  const next = { ...story, words, wordStyle: { ...(story.wordStyle ?? DEFAULT_WORD_STYLE), look } };
  return validStory(next) ? next : null;
}

/** Classic captions are rendered instead of the animated layer, while original word timings remain available. */
export function applyClassicCaptionLook(story: Story, captionStyle: NonNullable<Story["captionStyle"]>): Story {
  const { wordStyle: _animated, ...rest } = story;
  return { ...rest, captionStyle };
}
