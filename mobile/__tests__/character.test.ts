import { BLOBS, blinkPlan, companionUri, familyOf, intensityOf, motionFor, stateOf } from "../src/components/character/model";

describe("the same bot on a phone", () => {
  it("keeps an explicitly selected family and defaults older bots to mascot", () => {
    expect(familyOf({ type: "dots" })).toBe("dots");
    expect(familyOf({ type: "muse" })).toBe("muse");
    expect(familyOf({})).toBe("mascot");
    expect(familyOf({ type: "companion", companion: "lune-rose" })).toBe("companion");
  });

  it("loads a companion's picture from the bot's own server, sized for the face", () => {
    expect(companionUri("https://bots.example.test/", "lune-rose", 30, 3)).toBe("https://bots.example.test/companions/96/lune-rose.webp");
    expect(companionUri("https://bots.example.test", "etoile-jaune", 88, 2)).toBe("https://bots.example.test/companions/256/etoile-jaune.webp");
    expect(companionUri("https://bots.example.test", "../../secret", 30)).toBe("https://bots.example.test/companions/96/boule-violet.webp");
    expect(companionUri(null, "lune-rose", 30)).toBeNull();
  });

  it("shows an intervention before speech, speech before work, and real thinking activity", () => {
    const speaking = { status: "live", speaking: true, muted: false };
    const busy = { running: true, awaiting: null, activity: { kind: "searching" as const, since: 1 } };
    expect(stateOf({ ...busy, awaiting: { reason: "Approve", since: 2 } }, speaking)).toBe("waiting");
    expect(stateOf(busy, speaking)).toBe("speaking");
    expect(stateOf(busy, { ...speaking, outputAudible: true })).toBe("speaking");
    expect(stateOf(busy, { ...speaking, outputAudible: false })).toBe("listening");
    expect(stateOf(busy, { ...speaking, outputAudible: false, muted: true })).toBe("idle");
    expect(stateOf(busy)).toBe("working");
    expect(stateOf({ ...busy, activity: { kind: "thinking", since: 1 } })).toBe("thinking");
    expect(stateOf({ ...busy, activity: null })).toBe("thinking");
  });

  it("listens only in a live, unmuted call and never invents success when work stops", () => {
    expect(stateOf(undefined, { status: "live", speaking: false, muted: false })).toBe("listening");
    expect(stateOf(undefined, { status: "live", speaking: false, muted: true })).toBe("idle");
    expect(stateOf(undefined, { status: "reconnecting", speaking: true, muted: false })).toBe("idle");
    expect(stateOf({ running: false, awaiting: null })).toBe("idle");
  });

  it("respects motion reduction for every state, including active speech", () => {
    for (const state of ["idle", "thinking", "working", "waiting", "speaking", "listening", "sleeping", "happy", "euphoric"] as const) {
      expect(motionFor(state, { intensity: 1 }, 88, false)).toEqual({ duration: 0, y: 0, angle: 0, stretch: 0 });
    }
  });

  it("keeps the web semantics of still-at-rest and barely-moving intensity zero", () => {
    expect(motionFor("idle", { idle: "still" }, 88, true).duration).toBe(0);
    expect(motionFor("working", { idle: "still" }, 88, true).duration).toBeGreaterThan(0);
    expect(motionFor("idle", { idle: "sway" }, 88, true).angle).not.toBe(0);
    expect(motionFor("idle", { idle: "float" }, 88, true).y).toBeLessThan(0);
    expect(Math.abs(motionFor("working", { intensity: 0.2 }, 88, true).y)).toBeLessThan(Math.abs(motionFor("working", { intensity: 1 }, 88, true).y));
    expect(intensityOf({ intensity: 0 })).toBe(0.08);
    expect(intensityOf({ intensity: Number.NaN })).toBe(0.6);
    expect(motionFor("working", {}, 18, true).duration).toBe(0);
  });

  it("keeps breathing and listening subtle instead of an artificial speech metronome", () => {
    const speech = motionFor("speaking", { intensity: 1 }, 88, true);
    const listen = motionFor("listening", { idle: "bounce", intensity: 1 }, 88, true);
    expect(speech.duration).toBeGreaterThan(1000);
    expect(speech.stretch).toBe(0);
    expect(listen.duration).toBeGreaterThan(1000);
    expect(listen.stretch).toBeLessThan(0.01);
  });

  it("keeps compatible contour command sequences for native SVG string interpolation", () => {
    const commands = BLOBS.map((d) => d.replace(/-?\d+(?:\.\d+)?/g, "n"));
    expect(new Set(commands).size).toBe(1);
    expect(new Set(BLOBS).size).toBe(3);
    expect(BLOBS.every((d) => !/NaN|Infinity/.test(d))).toBe(true);
  });

  it("blinks like a person: irregular intervals, sometimes twice, never a metronome", () => {
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const plans = Array.from({ length: 2000 }, () => blinkPlan(rand));
    const delays = plans.map((p) => p.delay);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(1200);
    expect(Math.max(...delays)).toBeLessThanOrEqual(9000);
    const mean = delays.reduce((a, b) => a + b, 0) / delays.length;
    expect(mean).toBeGreaterThan(3000);
    expect(mean).toBeLessThan(4800);
    const doubles = plans.filter((p) => p.double).length / plans.length;
    expect(doubles).toBeGreaterThan(0.08);
    expect(doubles).toBeLessThan(0.25);
  });
});

