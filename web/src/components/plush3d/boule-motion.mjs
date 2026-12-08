// Boule 01 GLB animation logic, without Three.js: expressions per live state, natural blinking, gaze, springs,
// voice amplitude -> mouth, raised-arm weights and the body deformation (the same formula as the vertex shader in
// boule-glb-model.mjs, so the eyes can follow the deformed surface). Pure and deterministic: unit tested in
// web/scripts/boule-motion.test.mjs. Distances are in the GLB's model space (metres, feet on y = 0, face toward +z).

export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = t => { const x = clamp(t); return x * x * (3 - 2 * x); };

/** Measured on the optimised GLB (arms-down Tripo variant, docs/TRIPO-PRODUCTION.md): height, painted-eye apexes
 * and normals (the eyes are sculpted domes of radius ≈ 0.075), the mouth and the two arms. */
export const BOULE_GLB_RIG = Object.freeze({
  height: 0.9095,
  eyes: Object.freeze([
    Object.freeze({ name: 'left-eye', apex: [-0.1262, 0.578, 0.3005], normal: [-0.04, 0.151, 0.988] }),
    Object.freeze({ name: 'right-eye', apex: [0.1239, 0.5759, 0.3048], normal: [0.07, 0.143, 0.987] }),
  ]),
  eyeRadius: 0.075,
  mouth: Object.freeze({ center: [-0.003, 0.4858], halfWidth: 0.062, minZ: 0.2 }),
  // Arms hang on both sides (x < -0.38 and x > 0.38). Each rotates around its shoulder about the z axis; the
  // weight is an ellipsoid around the arm, gated across the arm/body crease. The -x arm waves.
  arm: Object.freeze({ pivot: [-0.39, 0.43, 0.05], center: [-0.445, 0.3, 0.05], radii: [0.08, 0.17, 0.11], crease: 0.372 }),
});

/** Base expression: every key the model understands, with its neutral value. */
export const NEUTRAL = Object.freeze({
  lean: 0, tilt: 0, lookX: 0, lookY: 0, eyeOpen: 1, squint: 0, sad: 0, iris: 1,
  mouthCurve: 1, mouthWidth: 1, mouthOpen: 0, mouthRound: 0, sway: 0, bounce: 0, breath: 1, wave: 0,
});
const expr = values => Object.freeze({ ...NEUTRAL, ...values });
export const EXPRESSIONS = Object.freeze({
  idle: expr({}),
  listening: expr({ lean: 0.06, tilt: 0.05, eyeOpen: 1.12, iris: 0.9, mouthCurve: 0.65, mouthOpen: 0.06 }),
  thinking: expr({ lookX: 0.35, lookY: 0.75, sway: 1, squint: 0.18, mouthCurve: 0.2, mouthWidth: 0.72 }),
  speaking: expr({ mouthCurve: 0.85, breath: 1.15 }),
  happy: expr({ squint: 1, mouthCurve: 1.35, mouthOpen: 0.3, mouthWidth: 1.08, bounce: 1, wave: 1 }),
  surprised: expr({ eyeOpen: 1.24, iris: 0.78, mouthRound: 1, mouthOpen: 0.5, mouthWidth: 0.72, mouthCurve: 0, lean: -0.03 }),
  sad: expr({ sad: 1, eyeOpen: 0.86, lookY: -0.35, lean: -0.035, mouthCurve: -0.65, mouthWidth: 0.82, breath: 0.8 }),
  waiting: expr({ eyeOpen: 1.1, tilt: -0.05, mouthCurve: 0.7, lookY: 0.1 }),
  sleeping: expr({ eyeOpen: 0, breath: 1.7, mouthCurve: 0.35, mouthWidth: 0.8, lean: 0.02 }),
});
const ALIASES = Object.freeze({
  success: 'happy', euphoric: 'happy', done: 'happy',
  working: 'thinking', searching: 'thinking', reading: 'thinking', browsing: 'thinking', shell: 'thinking', coding: 'thinking',
  error: 'sad', interrupted: 'surprised',
});

/** The expression family of a live state (live-state.mjs and characterState.ts names); unknown states are idle. */
export function expressionState(state) {
  if (typeof state !== 'string') return 'idle';
  if (Object.hasOwn(EXPRESSIONS, state)) return state;
  return Object.hasOwn(ALIASES, state) ? ALIASES[state] : 'idle';
}
export const expressionFor = state => EXPRESSIONS[expressionState(state)];

/** Exponential approach of every key toward the target (frame-rate independent). */
export function blendExpression(current, target, dt, rate = 6) {
  const k = 1 - Math.exp(-Math.max(0, dt) * rate), next = {};
  for (const key of Object.keys(NEUTRAL)) {
    const from = Number.isFinite(current?.[key]) ? current[key] : NEUTRAL[key];
    next[key] = from + (target[key] - from) * k;
  }
  return next;
}

/** Small deterministic PRNG (mulberry32), so blinking and glances are reproducible in tests. */
export function random(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lid closure 0..1 over one blink: a quick close (40 %) then a slower opening. */
export function blinkCurve(t, duration = 0.17) {
  if (!(t >= 0) || t > duration) return 0;
  const close = duration * 0.4;
  return t < close ? smooth(t / close) : 1 - smooth((t - close) / (duration - close));
}

/** Natural blinking: random gaps of 2.2–5.8 s, sometimes a double blink. step(dt) returns the closure 0..1. */
export function createBlinker({ seed = 7, min = 2.2, max = 5.8, duration = 0.17, doubleChance = 0.18 } = {}) {
  const rnd = random(seed);
  let wait = min + rnd() * (max - min), phase = -1, pending = 0;
  return {
    step(dt, enabled = true) {
      if (!enabled) { phase = -1; return 0; }
      if (phase >= 0) {
        phase += dt;
        const value = blinkCurve(phase, duration);
        if (phase > duration) {
          phase = -1;
          if (pending > 0) { pending--; wait = 0.09; } else wait = min + rnd() * (max - min);
        }
        return value;
      }
      wait -= dt;
      if (wait <= 0) { phase = 0; if (rnd() < doubleChance) pending = 1; }
      return 0;
    },
    /** Forces a blink now (state changes, a touch). */
    trigger() { if (phase < 0) { phase = 0; } },
  };
}

/** Idle glances: a new random look target every 1.4–4 s, within a small cone. */
export function createGlancer({ seed = 3 } = {}) {
  const rnd = random(seed); let wait = 1, target = [0, 0];
  return {
    step(dt) {
      wait -= dt;
      if (wait <= 0) {
        wait = 1.4 + rnd() * 2.6;
        target = rnd() < 0.35 ? [0, 0] : [(rnd() * 2 - 1) * 0.55, (rnd() * 2 - 1) * 0.3];
      }
      return target;
    },
  };
}

/** Damped spring toward a rest value; impulse() adds velocity. Semi-implicit Euler with sub-steps (stable at 30 FPS). */
export function createSpring({ stiffness = 90, damping = 7, rest = 0 } = {}) {
  let value = rest, velocity = 0;
  return {
    get value() { return value; }, get velocity() { return velocity; },
    impulse(amount) { velocity += amount; },
    step(dt, target = rest) {
      const steps = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / steps;
      for (let i = 0; i < steps; i++) {
        velocity += (-stiffness * (value - target) - damping * velocity) * h;
        value += velocity * h;
      }
      if (!Number.isFinite(value)) { value = rest; velocity = 0; }
      return value;
    },
    reset() { value = rest; velocity = 0; },
  };
}

/** A hop: crouch, launch, fall with gravity, land (the landing speed feeds the squash spring). */
export function createHop({ gravity = 9.8, crouch = 0.09 } = {}) {
  let y = 0, v = 0, delay = -1, launch = 0;
  return {
    get height() { return y; }, get velocity() { return v; }, get airborne() { return y > 0 || delay >= 0; },
    start(height = 0.07) { if (y > 0 || delay >= 0) return false; launch = Math.sqrt(2 * gravity * height); delay = crouch; return true; },
    /** Returns { height, crouching, landed } where landed is the impact speed of this frame (0 otherwise). */
    step(dt) {
      let landed = 0, crouching = false;
      if (delay >= 0) { delay -= dt; crouching = true; if (delay < 0) { v = launch; y = 1e-6; } }
      else if (y > 0) { v -= gravity * dt; y += v * dt; if (y <= 0) { landed = -v; y = 0; v = 0; } }
      return { height: y, crouching, landed };
    },
  };
}

/** Voice amplitude 0..1 -> mouth shape, on top of the current expression. Below 0.04 the mouth stays closed. */
export function mouthFromAmplitude(level, expression = NEUTRAL) {
  const raw = Number.isFinite(level) ? clamp(level) : 0;
  const gated = raw < 0.04 ? 0 : (raw - 0.04) / 0.96;
  const open = Math.pow(gated, 0.7);
  const base = clamp(expression.mouthOpen ?? 0);
  return {
    open: clamp(base + open * (1 - base)),
    width: (expression.mouthWidth ?? 1) * (1 - 0.18 * open),
    round: clamp((expression.mouthRound ?? 0) + 0.35 * open * open),
    curve: (expression.mouthCurve ?? 1) * (1 - 0.45 * open),
  };
}

/** Weight 0..1 of a rest vertex in an arm (1 = rotates fully, 0 = body). side -1: the waving arm (-x), +1: the other. */
export function armWeight(x, y, z, side = -1, rig = BOULE_GLB_RIG.arm) {
  const sx = x * -side; // mirror the right arm onto the measured left one
  const r = Math.hypot((sx - rig.center[0]) / rig.radii[0], (y - rig.center[1]) / rig.radii[1], (z - rig.center[2]) / rig.radii[2]);
  return (1 - smooth((r - 0.8) / 0.45)) * smooth((-sx - rig.crease) / 0.03);
}

/** Neutral deformation parameters (also the shader uniforms' names without the "u" prefix). */
export const REST_DEFORM = Object.freeze({
  height: BOULE_GLB_RIG.height, squash: 1, breath: 0, leanX: 0, leanZ: 0, arm: 0, armR: 0,
  pokePoint: [0, 0, 0], pokeDir: [0, 0, 0], pokeAmp: 0, pokeRadius: 0.12,
});

/** The vertex shader's deformation, in JS (see DEFORM_GLSL in boule-glb-shaders.mjs). Returns a new [x, y, z]. */
export function deform(point, d = REST_DEFORM, weight = 0, weightR = 0, pivot = BOULE_GLB_RIG.arm.pivot) {
  let [x, y, z] = point;
  const a = d.arm * weight, b = d.armR * weightR;
  if (a) { const dx = x - pivot[0], dy = y - pivot[1], c = Math.cos(a), s = Math.sin(a); x = pivot[0] + c * dx - s * dy; y = pivot[1] + s * dx + c * dy; }
  if (b) { const dx = x + pivot[0], dy = y - pivot[1], c = Math.cos(b), s = Math.sin(b); x = -pivot[0] + c * dx - s * dy; y = pivot[1] + s * dx + c * dy; }
  const h = clamp(y / d.height, 0, 1.2);
  const band = smooth((h - 0.05) / 0.4) * (1 - smooth((h - 0.75) / 0.3));
  const chest = 1 + d.breath * band; x *= chest; z *= chest; y *= 1 + d.breath * 0.35;
  const sq = Math.max(0.5, d.squash), side = 1 / Math.sqrt(sq); y *= sq; x *= side; z *= side;
  const qx = x - d.pokePoint[0], qy = y - d.pokePoint[1], qz = z - d.pokePoint[2], r2 = d.pokeRadius * d.pokeRadius;
  const f = d.pokeAmp ? Math.exp(-(qx * qx + qy * qy + qz * qz) / r2) * d.pokeAmp : 0;
  x += d.pokeDir[0] * f; y += d.pokeDir[1] * f; z += d.pokeDir[2] * f;
  const bend = h * h * d.height; x += d.leanX * bend; z += d.leanZ * bend;
  return [x, y, z];
}

/** Lid lines for the eye shader, in the eye's unit-sphere coordinates (visible cap: |y| < 0.81), from openness
 * (0 closed .. 1.25 wide), blink, happy squint (an arched "^" band) and sadness (inner lid corners drop). */
export function eyelids({ eyeOpen = 1, blink = 0, squint = 0, sad = 0 }) {
  const open = clamp(eyeOpen * (1 - blink), 0, 1.3), s = clamp(squint);
  const normal = -0.92 + 1.92 * Math.min(1, open) + 0.3 * Math.max(0, open - 1);
  // Happy: both lids meet along an arch (a closed, smiling "∩" eye); partial squint leaves an arched slit.
  const upper = normal + (Math.min(normal, 0.25) - normal) * s;
  return { upper, upperArch: 0.12 + 0.43 * s, lower: -1.05 + 0.75 * s, lowerArch: 0.55 * s, sadTilt: 0.3 * sad };
}
