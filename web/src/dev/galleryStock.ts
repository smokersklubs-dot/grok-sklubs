/**
 * Dev gallery `stock=1` (F9 « Images d'illustration »): the sample film with two cutaways over speech, one already
 * covered by a stock clip (with its credit), one still waiting for footage; the stock routes answered here. With
 * `stockkey=1` the owner has a Pexels key, otherwise none (the card that explains how to add one). Development only.
 */
import type { Story } from "../lib/studioStory";
import { placeCutaway, type StudioCredit } from "../../../server/src/studiocutaways";

const credit: StudioCredit = {
  path: "uploads/stock-pexels-1001.jpg", provider: "pexels", author: "Ana Lima", authorUrl: "https://www.pexels.com/@example",
  page: "https://www.pexels.com/video/1001/", licence: "Licence Pexels", licenceUrl: "https://www.pexels.com/license/", downloadedAt: 1_760_000_000_000,
};

export function stockFilm(film: Story, fr: boolean): Story {
  const cutaways = [
    { id: "cw1", at: 0.6, seconds: 2, visual: fr ? "Un téléphone qui filme la mer" : "A phone filming the sea", said: fr ? "On a tout filmé au téléphone." : "We shot everything on a phone." },
    { id: "cw2", at: 3.4, seconds: 2, visual: fr ? "Mains sur un ordinateur, montage vidéo" : "Hands on a laptop, video editing", said: fr ? "Le montage s’est fait tout seul." : "The edit almost made itself." },
  ];
  const placed = placeCutaway({ ...film, cutaways }, "cw1", { path: credit.path, name: "stock-pexels-1001.jpg", seconds: 2, still: true }, 14, credit);
  return placed ?? { ...film, cutaways };
}

/** Answers the stock routes like the server; null for any other address. */
export function stockFetch(url: string, init: RequestInit | undefined, withKey: boolean, thumbs: string[]): unknown | null {
  if (url.includes("/api/studio-stock/keys")) return { keys: [
    { provider: "pexels", own: withKey, server: false, label: "Pexels", signup: "https://www.pexels.com/api/", licence: "Licence Pexels", licenceUrl: "https://www.pexels.com/license/" },
    { provider: "pixabay", own: false, server: false, label: "Pixabay", signup: "https://pixabay.com/api/docs/", licence: "Licence Pixabay", licenceUrl: "https://pixabay.com/service/license-summary/" },
  ] };
  if (url.includes("/studio-stock/search") && init?.method === "POST") return {
    library: [{ path: "uploads/ville.jpg", name: "ville.jpg", kind: "image" }],
    stock: withKey ? thumbs.map((thumb, i) => ({ provider: "pexels", id: String(2001 + i), thumb, seconds: 6 + i * 3, author: ["Marc Dupuis", "Lea Ono", "Sam Reyes"][i % 3], page: `https://www.pexels.com/video/${2001 + i}/` })) : [],
    skipped: withKey ? ["pixabay"] : ["pexels", "pixabay"], failed: [],
  };
  if (url.includes("/studio-stock/pick") && init?.method === "POST") {
    const id = JSON.parse(String(init.body)).id as string;
    const path = `uploads/stock-pexels-${id}.jpg`;
    return { path, name: `stock-pexels-${id}.jpg`, seconds: 6, credit: { ...credit, path, author: "Marc Dupuis", page: `https://www.pexels.com/video/${id}/`, downloadedAt: Date.now() } };
  }
  return null;
}

/** F12 « Partir d'une vidéo de référence »: one library video, read in a (very short) background job. */
export function pacingFetch(url: string, init: RequestInit | undefined): unknown | null {
  if (url.includes("/files?path=uploads")) return { entries: [{ name: "reference.mp4", dir: false, size: 1, modifiedAt: 1_760_000_000_000 }] };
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
