/**
 * Dev gallery `cutaways=1` (F9 « Plans de coupe » and F12 « Partir d'une vidéo de référence »): the sample film with two
 * cutaways over speech, one already covered by one of the owner's pictures, one still waiting; the bot's files and
 * the pacing job answered here. Development only.
 */
import type { Story } from "../lib/studioStory";
import { placeCutaway } from "../../../server/src/studiocutaways";

export function cutawayFilm(film: Story, fr: boolean): Story {
  const cutaways = [
    { id: "cw1", at: 0.6, seconds: 2, visual: fr ? "Un téléphone qui filme la mer" : "A phone filming the sea", said: fr ? "On a tout filmé au téléphone." : "We shot everything on a phone." },
    { id: "cw2", at: 3.4, seconds: 2, visual: fr ? "La ville la nuit, vue d’en haut" : "The city at night, from above", said: fr ? "Le montage s’est fait tout seul." : "The edit almost made itself." },
  ];
  const placed = placeCutaway({ ...film, cutaways }, "cw1", { path: "uploads/falaise.jpg", name: "falaise.jpg", still: true }, 14);
  return placed ?? { ...film, cutaways };
}

/** The bot's uploads (pictures for the cutaways, a video for the pacing); null for any other address. */
export function filesFetch(url: string): unknown | null {
  if (!url.includes("/files?path=uploads")) return null;
  return { entries: [["coucher.jpg", 4], ["falaise.jpg", 3], ["ville.jpg", 2], ["reference.mp4", 1]].map(([name, n]) =>
    ({ name, dir: false, size: 1, modifiedAt: 1_760_000_000_000 + Number(n) })) };
}

/** F12 « Partir d'une vidéo de référence »: one library video, read in a (very short) background job. */
export function pacingFetch(url: string, init: RequestInit | undefined): unknown | null {
  const job = { id: "pace-1", kind: "pacing", key: "uploads/reference.mp4", stage: "reading", ahead: 0, input: {}, estimate: 40, elapsed: 1 };
  if (url.includes("/studio-tasks?") && url.includes("kind=pacing")) return { tasks: [] };
  if (url.includes("/studio-pacing") && init?.method === "POST") return { job: { ...job, state: "working" } };
  if (url.includes("/studio-tasks/pace-1") && init?.method === "DELETE") return {};
  if (url.includes("/studio-tasks/pace-1")) return { ...job, state: "ready", result: { pace: {
    seconds: 24, shots: 14, avgShot: 1.71, hookShot: 0.9, bodyShot: 1.6, ctaShot: 3.2, cutsPerMin: 32.5, textPerMin: 15, bpm: 118, onBeat: 0.62, voiceShare: 0.71,
    rhythm: [0.8, 0.9, 1, 1.4, 1.6, 2.2, 1.5, 1.6, 2, 1.2, 1.8, 1.6, 1.2, 3.2],
  } } };
  return null;
}
