import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanMarkers, markersCsv, validMarkers } from "../src/studioclips.js";

// Named timeline markers + CSV review-notes export (studioclips.ts): plain seconds from older projects stay
// valid and normalize to objects; names/colours are checked; the CSV is stable, quoted and timecoded.
test("markers: numbers and named objects valid, junk refused, cleaning normalizes", () => {
  assert.equal(validMarkers(undefined, 10), true);
  assert.equal(validMarkers([1, 5.5], 10), true, "older plain-number markers");
  assert.equal(validMarkers([{ t: 1, name: "Intro", color: "#ff8a3d" }, { t: 5.5 }], 10), true);
  assert.equal(validMarkers([{ t: 1 }, { t: 1 }], 10), false, "not strictly increasing");
  assert.equal(validMarkers([{ t: 11 }], 10), false, "past the end");
  assert.equal(validMarkers([{ t: 1, color: "red" }], 10), false, "colour must be #rrggbb");
  assert.equal(validMarkers([{ t: 1, name: "x".repeat(61) }], 10), false, "name too long");
  assert.deepEqual(cleanMarkers([1, { t: 5.5, name: "  Fin ", color: "#FF8A3D" }]), [
    { t: 1 },
    { t: 5.5, name: "Fin", color: "#FF8A3D" },
  ]);
  assert.equal(cleanMarkers(undefined), undefined);
  assert.equal(cleanMarkers([]), undefined);
});

test("markers CSV: header, timecode, durations to next, quoting", () => {
  const csv = markersCsv([
    { t: 0, name: "Début" },
    { t: 3.25, name: 'Dit "bonjour", fort', color: "#00ff00" },
    { t: 3661.5 },
  ]);
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(lines[0], "time_s,timecode,name,color,duration_s");
  assert.equal(lines[1], "0.000,00:00:00.000,Début,,3.250");
  assert.equal(lines[2], '3.250,00:00:03.250,"Dit ""bonjour"", fort",#00ff00,3658.250');
  assert.equal(lines[3], "3661.500,01:01:01.500,,,");
  assert.equal(markersCsv([]), "time_s,timecode,name,color,duration_s\r\n");
});
