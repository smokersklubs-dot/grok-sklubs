import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOULE_GLB_RIG, EXPRESSIONS, NEUTRAL, REST_DEFORM, armWeight, blendExpression, blinkCurve, createBlinker,
  createHop, createSpring, deform, expressionFor, expressionState, eyelids, mouthFromAmplitude,
} from '../src/components/plush3d/boule-motion.mjs';

test('live states map onto expression families, unknown states stay idle', () => {
  const cases = {
    idle: 'idle', listening: 'listening', thinking: 'thinking', working: 'thinking', searching: 'thinking', reading: 'thinking',
    browsing: 'thinking', shell: 'thinking', coding: 'thinking', speaking: 'speaking', happy: 'happy', success: 'happy',
    euphoric: 'happy', error: 'sad', interrupted: 'surprised', waiting: 'waiting', sleeping: 'sleeping',
  };
  for (const [state, family] of Object.entries(cases)) assert.equal(expressionState(state), family, state);
  for (const state of ['', 'nope', '__proto__', 'constructor', undefined, null, 3]) assert.equal(expressionState(state), 'idle');
  for (const expression of Object.values(EXPRESSIONS)) assert.deepEqual(Object.keys(expression).sort(), Object.keys(NEUTRAL).sort());
  assert.ok(expressionFor('listening').eyeOpen > 1, 'listening: wide eyes');
  assert.ok(expressionFor('thinking').lookY > 0.5, 'thinking: looks up');
  assert.equal(expressionFor('success').squint, 1, 'done: squinting eyes');
  assert.ok(expressionFor('error').mouthCurve < 0, 'error: light sadness');
  assert.equal(expressionFor('sleeping').eyeOpen, 0);
});

test('expressions blend smoothly and independently of the frame rate', () => {
  const from = { ...NEUTRAL }, target = EXPRESSIONS.happy;
  const once = blendExpression(from, target, 0.1, 6);
  let twice = blendExpression(from, target, 0.05, 6); twice = blendExpression(twice, target, 0.05, 6);
  for (const key of Object.keys(NEUTRAL)) assert.ok(Math.abs(once[key] - twice[key]) < 1e-9, key);
  assert.ok(once.squint > 0 && once.squint < 1);
  assert.deepEqual(blendExpression(from, target, 0, 6), { ...NEUTRAL });
  const far = blendExpression(from, target, 10, 6);
  assert.ok(Math.abs(far.squint - 1) < 1e-6);
});

test('blinks close fast, reopen slower and come at natural random intervals', () => {
  assert.equal(blinkCurve(-0.01), 0); assert.equal(blinkCurve(0.2), 0); assert.equal(blinkCurve(NaN), 0);
  assert.ok(Math.abs(blinkCurve(0.17 * 0.4) - 1) < 1e-9, 'fully closed at 40 %');
  assert.ok(blinkCurve(0.068 + 0.02) > blinkCurve(0.068 - 0.02), 'opening is slower than closing');
  const blinker = createBlinker({ seed: 11 }), starts = [];
  let previous = 0;
  for (let i = 0; i < 30 * 60; i++) { const value = blinker.step(1 / 30); if (value > 0 && previous === 0) starts.push(i / 30); previous = value; }
  assert.ok(starts.length >= 10 && starts.length <= 34, `blinks per minute: ${starts.length}`);
  const gaps = starts.slice(1).map((t, i) => t - starts[i]);
  assert.ok(gaps.every(gap => gap >= 0.05 && gap <= 6.2), gaps.join(','));
  assert.ok(new Set(gaps.map(gap => gap.toFixed(1))).size > 3, 'intervals vary');
  const same = createBlinker({ seed: 11 }), again = [];
  previous = 0;
  for (let i = 0; i < 30 * 60; i++) { const value = same.step(1 / 30); if (value > 0 && previous === 0) again.push(i / 30); previous = value; }
  assert.deepEqual(again, starts, 'deterministic for a seed');
  const off = createBlinker(); for (let i = 0; i < 400; i++) assert.equal(off.step(1 / 30, false), 0);
});

test('voice amplitude drives the mouth: gated, monotonic, bounded', () => {
  assert.equal(mouthFromAmplitude(0).open, 0);
  assert.equal(mouthFromAmplitude(0.03).open, 0, 'noise gate');
  assert.equal(mouthFromAmplitude(NaN).open, 0);
  assert.equal(mouthFromAmplitude(5).open, 1);
  let last = -1;
  for (let level = 0; level <= 1.0001; level += 0.05) { const { open } = mouthFromAmplitude(level); assert.ok(open >= last); last = open; }
  const loud = mouthFromAmplitude(1), quiet = mouthFromAmplitude(0.2);
  assert.ok(loud.width < quiet.width, 'narrows as it opens'); assert.ok(loud.round > quiet.round);
  assert.ok(mouthFromAmplitude(0, EXPRESSIONS.surprised).round > 0.9, 'surprised: round mouth at rest');
  assert.ok(mouthFromAmplitude(0, EXPRESSIONS.sad).curve < 0, 'sad: corners down');
});

test('arm weights: the arms rotate, the body and face stay', () => {
  assert.ok(armWeight(-0.46, 0.3, 0.05) > 0.95, 'waving arm');
  assert.ok(armWeight(0.46, 0.3, 0.05, 1) > 0.95, 'other arm (mirrored)');
  assert.equal(armWeight(0.46, 0.3, 0.05, -1), 0, 'waving weight is zero on the other side');
  for (const p of [[0, 0.45, 0.35], [0, 0.85, 0], [-0.2, 0.3, 0.3], [-0.3, 0.05, 0], [-0.126, 0.578, 0.3]]) assert.equal(armWeight(...p), 0, p.join(','));
  const across = [-0.36, -0.37, -0.38, -0.39, -0.4, -0.42].map(x => armWeight(x, 0.3, 0.05));
  for (let i = 1; i < across.length; i++) assert.ok(across[i] >= across[i - 1], 'weights grow across the crease');
});

test('deformation: rest is identity, squash keeps the feet and roughly the volume, arm rotation keeps its length', () => {
  const p = [0.1, 0.5, 0.2];
  assert.deepEqual(deform(p), p);
  const squashed = deform([0.3, 0, 0.1], { ...REST_DEFORM, squash: 0.8 });
  assert.equal(squashed[1], 0, 'feet stay on the floor');
  const s = deform([0.2, 0.6, 0.2], { ...REST_DEFORM, squash: 0.8 }), sx = s[0] / 0.2, sy = s[1] / 0.6;
  assert.ok(Math.abs(sx * sx * sy - 1) < 1e-9, 'volume preserved');
  const pivot = BOULE_GLB_RIG.arm.pivot, tip = [-0.47, 0.2, 0.05];
  const raised = deform(tip, { ...REST_DEFORM, arm: -1.75 }, 1, 0);
  const len = q => Math.hypot(q[0] - pivot[0], q[1] - pivot[1]);
  assert.ok(Math.abs(len(raised) - len(tip)) < 1e-9, 'rotation keeps the arm length');
  assert.ok(raised[1] > pivot[1], 'a negative angle raises the -x arm');
  const leaned = deform([0, BOULE_GLB_RIG.height, 0], { ...REST_DEFORM, leanZ: 0.05 });
  assert.ok(leaned[2] > 0 && deform([0, 0, 0], { ...REST_DEFORM, leanZ: 0.05 })[2] === 0, 'lean bends from the feet');
});

test('eyelids: open, closed, happy arch and sadness', () => {
  const open = eyelids({}), closed = eyelids({ blink: 1 }), happy = eyelids({ squint: 1 }), sad = eyelids({ sad: 1 });
  assert.ok(open.upper > 0.81 && open.lower < -0.81, 'open lids are outside the visible cap');
  assert.ok(closed.upper < -0.81, 'a blink closes the upper lid over the whole cap');
  const at = (lids, x) => [lids.upper - lids.upperArch * x * x, lids.lower + lids.lowerArch * (1 - x * x)];
  for (const x of [0, 0.3, 0.6]) { const [up, lo] = at(happy, x); assert.ok(up - lo < 0.02, `happy lids meet at x=${x}`); }
  assert.ok(at(happy, 0)[0] > at(happy, 0.6)[0], 'the happy line is an arch');
  assert.ok(sad.sadTilt > 0 && open.sadTilt === 0);
});

test('springs settle, hops land and report the impact', () => {
  const spring = createSpring({ stiffness: 160, damping: 9, rest: 1 });
  spring.impulse(-2);
  let min = 1; for (let i = 0; i < 300; i++) min = Math.min(min, spring.step(1 / 30));
  assert.ok(min < 0.95, 'the impulse squashes'); assert.ok(Math.abs(spring.value - 1) < 1e-3, 'and settles');
  const hop = createHop();
  assert.equal(hop.start(0.07), true); assert.equal(hop.start(0.07), false, 'no double jump');
  let peak = 0, landed = 0;
  for (let i = 0; i < 120 && !landed; i++) { const frame = hop.step(1 / 60); peak = Math.max(peak, frame.height); landed = frame.landed; }
  assert.ok(Math.abs(peak - 0.07) < 0.01, `peak ${peak}`); assert.ok(landed > 0.8);
});
