// Boule 01 from the optimised Tripo GLB (web/public/companions/boule-01/, docs/TRIPO-PRODUCTION.md), animated:
// vertex deformation in the PBR material (breathing, squash and stretch, jelly wobble, touch dent, waving arm),
// a procedural mouth drawn on the rest surface, and two real 3D eyes (iris, sclera, lids, glints) that follow the
// deformed body. Same interface as makeBouleModel() (root, anchors, setColor, pose, dispose), so boule-renderer.mjs
// keeps one render loop, one canvas and the same fallbacks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PLUSH_ACCESSORY_SLOTS } from './accessory-contract.mjs';
import {
  BOULE_GLB_RIG, REST_DEFORM, armWeight, blendExpression, createBlinker, createGlancer, createHop, createSpring,
  deform, expressionFor, expressionState, eyelids, mouthFromAmplitude, clamp,
} from './boule-motion.mjs';
import {
  DEFORM_GLSL, DEFORM_MAIN, DEFORM_POSITION, EYE_FRAGMENT, EYE_VERTEX, FRAGMENT_COLOR, FRAGMENT_HEAD, FRAGMENT_ROUGHNESS,
  FRAGMENT_WRAP, SHELL_FRAGMENT, SHELL_VERTEX,
} from './boule-glb-shaders.mjs';

/** Quality tiers. mobile and desktop are versioned in web/public; ultra (8K colour) is produced locally only. */
export const BOULE_GLB_URLS = Object.freeze({
  mobile: '/companions/boule-01/boule-01-mobile.glb',
  desktop: '/companions/boule-01/boule-01-desktop.glb',
  ultra: '/companions/boule-01/boule-01-ultra.glb',
});
const SHELLS = Object.freeze({ mobile: 1, desktop: 2, ultra: 3 });
const FUR_REFERENCE = '#B95EE1'; // median albedo of the cleaned texture's front (arms-down variant)
const SCALE = 2.4, FLOOR = -1.13; // fits the renderer's camera framing of the procedural pilot (≈ 2.2 units tall)
const EYE_PROUD = 0.011, EYE_SIZE = 1.1, EYE_OPEN_ANGLE = 0.93;
const ANCHORS = { head: [0, 0.91, 0], face: [0, 0.62, 0.35], left: [-0.45, 0.32, 0.05], right: [0.45, 0.32, 0.05], back: [0, 0.45, -0.38] };
const ANCHOR_NORMALS = { head: [0, 1, 0], face: [0, 0.1, 1], left: [-1, 0, 0], right: [1, 0, 0], back: [0, 0, -1] };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Hue shift, saturation and value scales that move the reference fur colour onto `hex`. */
export function tintFor(hex) {
  const ref = {}, target = {};
  new THREE.Color(FUR_REFERENCE).getHSL(ref); new THREE.Color(hex).getHSL(target);
  const hsv = c => { const color = new THREE.Color(c), max = Math.max(color.r, color.g, color.b), min = Math.min(color.r, color.g, color.b); return [max ? (max - min) / max : 0, max]; };
  const [rs, rv] = hsv(FUR_REFERENCE), [ts, tv] = hsv(hex);
  return { hue: target.h - ref.h, sat: ts / rs, val: tv / rv, identity: hex.toUpperCase() === '#B57AE5' };
}

/** Rest-space positions/normals as floats (undoes KHR_mesh_quantization's node transform) and the arm weights. */
function prepareGeometry(mesh) {
  mesh.updateMatrixWorld(true);
  const source = mesh.geometry, matrix = mesh.matrixWorld, normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
  const count = source.attributes.position.count, positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const weights = new Float32Array(count * 2), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(source.attributes.position, i).applyMatrix4(matrix); p.toArray(positions, i * 3);
    n.fromBufferAttribute(source.attributes.normal, i).applyMatrix3(normalMatrix).normalize(); n.toArray(normals, i * 3);
    weights[i * 2] = armWeight(p.x, p.y, p.z, -1); weights[i * 2 + 1] = armWeight(p.x, p.y, p.z, 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', source.attributes.uv);
  geometry.setAttribute('armWeight', new THREE.BufferAttribute(weights, 2));
  geometry.computeBoundingSphere(); geometry.boundingSphere.radius *= 1.3;
  source.dispose();
  return geometry;
}

function bodyMaterial(source, compact, uniforms) {
  const material = compact ? new THREE.MeshStandardMaterial() : new THREE.MeshPhysicalMaterial({ sheen: 0.2, sheenRoughness: 0.9 });
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) material[key] = source[key] ?? null;
  material.normalScale.copy(source.normalScale ?? new THREE.Vector2(1, 1));
  material.roughness = source.roughness; material.metalness = source.metalness; material.aoMapIntensity = 1;
  if (!compact) material.sheenColor.set(FUR_REFERENCE);
  source.dispose();
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = DEFORM_GLSL + shader.vertexShader
      .replace('#include <beginnormal_vertex>', DEFORM_MAIN)
      .replace('#include <begin_vertex>', DEFORM_POSITION);
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAGMENT_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAGMENT_ROUGHNESS)
      .replace('#include <opaque_fragment>', FRAGMENT_WRAP + '#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => `boule-glb-2-${compact ? 'm' : 'd'}`;
  return material;
}

/** Loads one GLB and returns the animated model. `quality`: 'mobile' | 'desktop'. */
export async function loadBouleGlbModel({ color = '#B57AE5', quality = 'desktop', url, renderer } = {}) {
  const tier = Object.hasOwn(SHELLS, quality) ? quality : 'desktop', compact = tier === 'mobile';
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url ?? BOULE_GLB_URLS[tier]);
  let found = null; gltf.scene.traverse(object => { if (!found && object.isMesh) found = object; });
  if (!found) throw new Error('Boule GLB has no mesh');
  const rig = BOULE_GLB_RIG, resources = new Set(), own = resource => { resources.add(resource); return resource; };
  const uniforms = {
    uH: { value: rig.height }, uSquash: { value: 1 }, uBreath: { value: 0 }, uLeanX: { value: 0 }, uLeanZ: { value: 0 },
    uArm: { value: 0 }, uArmR: { value: 0 }, uPokeAmp: { value: 0 }, uPokeR: { value: REST_DEFORM.pokeRadius }, uFurLag: { value: 0.22 },
    uPokeP: { value: new THREE.Vector3() }, uPokeD: { value: new THREE.Vector3() }, uArmPivot: { value: new THREE.Vector3(...rig.arm.pivot) },
    uVel: { value: new THREE.Vector3() },
    uMouthC: { value: new THREE.Vector3(rig.mouth.center[0], rig.mouth.center[1], rig.mouth.minZ) },
    uMouth: { value: new THREE.Vector4(rig.mouth.halfWidth, 1, 0, 0) },
    uHsv: { value: new THREE.Vector3(0, 1, 1) }, uTint: { value: 0 },
    uKeyView: { value: new THREE.Vector3(2, 3, 4).normalize() }, uWrap: { value: 0.2 },
  };
  const geometry = own(prepareGeometry(found));
  const material = own(bodyMaterial(found.material, compact, uniforms));
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (material[key]) resources.add(material[key]);
  const anisotropy = renderer?.capabilities.getMaxAnisotropy() ?? 1;
  for (const key of ['map', 'roughnessMap', 'metalnessMap', 'aoMap']) if (material[key]) { material[key].anisotropy = anisotropy; material[key].needsUpdate = true; }
  // Soft studio reflections (as in the Tripo preview): a small prefiltered room, used by this material only.
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
    material.envMap = own(pmrem.fromScene(room, 0.04).texture); material.envMapIntensity = 1;
    room.dispose?.(); pmrem.dispose();
  }
  const body = new THREE.Group(); body.name = 'body'; body.scale.setScalar(SCALE); body.position.y = FLOOR;
  const root = new THREE.Group(); root.name = 'boule-01-glb'; root.add(body);
  const mesh = new THREE.Mesh(geometry, material); mesh.name = 'fur'; mesh.frustumCulled = false; body.add(mesh);
  const triangles = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
  const shells = Array.from({ length: SHELLS[tier] }, (_, layer) => {
    const shellMaterial = own(new THREE.ShaderMaterial({
      uniforms: { ...uniforms, map: { value: material.map }, uShell: { value: 0.0035 * (layer + 1) }, uLayer: { value: layer },
        uDensity: { value: compact ? 1100 : 1700 } },
      vertexShader: SHELL_VERTEX, fragmentShader: SHELL_FRAGMENT, transparent: true, depthWrite: false,
    }));
    const shell = new THREE.Mesh(geometry, shellMaterial); shell.name = `fur-shell-${layer + 1}`;
    shell.frustumCulled = false; shell.renderOrder = 1 + layer; body.add(shell); return shell;
  });

  const eyeGeometry = own(new THREE.SphereGeometry(1, compact ? 32 : 48, compact ? 22 : 32));
  const furColor = new THREE.Color(FUR_REFERENCE);
  const eyes = rig.eyes.map((eye, index) => {
    const eyeUniforms = {
      uGaze: { value: new THREE.Vector2() }, uIris: { value: 1 }, uSide: { value: index === 0 ? 1 : -1 },
      uOpenA: { value: EYE_OPEN_ANGLE }, uLid: { value: new THREE.Vector4(1, -1, 0, 0) }, uSadTilt: { value: 0 },
      uUpperArch: { value: 0.12 }, uFur: { value: furColor.clone() }, uKeyDir: { value: new THREE.Vector3(-0.45, 0.6, 0.66) },
    };
    const eyeMaterial = own(new THREE.ShaderMaterial({ uniforms: eyeUniforms, vertexShader: EYE_VERTEX, fragmentShader: EYE_FRAGMENT }));
    const object = new THREE.Mesh(eyeGeometry, eyeMaterial); object.name = eye.name; body.add(object);
    const normal = norm(eye.normal), radius = rig.eyeRadius * EYE_SIZE;
    const center = sub(eye.apex, normal.map(v => v * (radius - EYE_PROUD)));
    return { object, uniforms: eyeUniforms, center, normal, radius };
  });
  const anchors = PLUSH_ACCESSORY_SLOTS.map(name => {
    const anchor = new THREE.Group(); anchor.name = name; anchor.position.set(...ANCHORS[name]);
    anchor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...ANCHOR_NORMALS[name]).normalize());
    anchor.userData.accessorySlot = true; body.add(anchor); return anchor;
  });

  // Motion state.
  const blinker = createBlinker(), glancer = createGlancer();
  const squash = createSpring({ stiffness: 160, damping: 9, rest: 1 });
  const wobbleX = createSpring({ stiffness: 70, damping: 4.2 }), wobbleZ = createSpring({ stiffness: 70, damping: 4.2 });
  const dent = createSpring({ stiffness: 120, damping: 8 }), hop = createHop();
  let face = { ...expressionFor('idle') }, look = [0, 0], family = 'idle', familyTime = 0, waveTime = -10, pokeTime = -10;
  let nextHop = 0, lastTime = 0, waveLift = 0;
  const d = { ...REST_DEFORM, pokePoint: [0, 0.5, 0.3], pokeDir: [0, 0, 0] };
  const basis = new THREE.Matrix4(), axisX = new THREE.Vector3(), axisY = new THREE.Vector3(), axisZ = new THREE.Vector3();

  function placeEyes(eyeScale) {
    for (const eye of eyes) {
      const c = deform(eye.center, d), f = norm(sub(deform(eye.normal.map((v, k) => eye.center[k] + v * eye.radius), d), c));
      const u = norm(sub(deform([eye.center[0], eye.center[1] + eye.radius, eye.center[2]], d), c));
      axisZ.set(...f); axisX.set(...u).cross(axisZ).normalize(); axisY.crossVectors(axisZ, axisX);
      basis.makeBasis(axisX, axisY, axisZ);
      eye.object.position.set(...c); eye.object.quaternion.setFromRotationMatrix(basis);
      eye.object.scale.setScalar(eye.radius * eyeScale);
    }
  }
  let disposed = false;
  return {
    root, body, anchors, furStrands: 0, furShells: shells.length, triangles, quality: tier, hitTarget: mesh,
    setColor(hex) {
      const tint = tintFor(hex);
      uniforms.uTint.value = tint.identity ? 0 : 1; uniforms.uHsv.value.set(tint.hue, tint.sat, tint.val);
      const hsl = {}; new THREE.Color(FUR_REFERENCE).getHSL(hsl);
      const lid = tint.identity ? furColor.clone() : new THREE.Color(hex).multiplyScalar(0.92);
      for (const eye of eyes) eye.uniforms.uFur.value.copy(lid);
      if (!compact) material.sheenColor.set(tint.identity ? FUR_REFERENCE : hex);
    },
    /** Touch at a rest-space point with its outward normal (both in the GLB's model space). */
    poke(point = [0.03, 0.62, 0.34], normal = [0, 0, 1]) {
      d.pokePoint = [...point]; d.pokeDir = norm(normal).map(v => -v);
      dent.impulse(-2.2); squash.impulse(-1.6);
      wobbleX.impulse(-Math.sign(point[0] - 0.03 || 1) * 0.45 * (0.5 + Math.abs(normal[0])));
      wobbleZ.impulse(-0.35 * normal[2]); blinker.trigger(); pokeTime = lastTime;
    },
    /** One-shot gestures for the DEV page and state changes: 'wave' | 'hop'. */
    trigger(kind) { if (kind === 'wave') waveTime = lastTime; if (kind === 'hop') hop.start(0.07); },
    pose({ time, dt = 1 / 30, active, state, level = 0, gaze = [0, 0], pointerActive = false }) {
      lastTime = time;
      const nextFamily = expressionState(state);
      if (nextFamily !== family) {
        family = nextFamily; familyTime = time;
        if (active && family === 'happy') { hop.start(0.075); waveTime = time; }
        if (active && family !== 'sleeping') blinker.trigger();
      }
      const target = { ...expressionFor(state) };
      const sincePoke = time - pokeTime;
      if (active && sincePoke < 1.6) { target.squint = Math.max(target.squint, sincePoke > 0.25 ? 0.85 : 0); target.mouthCurve = Math.max(target.mouthCurve, 1.25); }
      face = active ? blendExpression(face, target, dt, 6) : target;
      const blink = blinker.step(dt, active && family !== 'sleeping');
      let wanted = pointerActive ? gaze : family === 'thinking' ? [0, 0] : glancer.step(dt);
      wanted = [clamp(wanted[0] + face.lookX, -1, 1), clamp(wanted[1] + face.lookY, -1, 1)];
      if (!active) look = [face.lookX, face.lookY];
      else { const k = 1 - Math.exp(-dt * 16); look = look.map((v, i) => v + (wanted[i] - v) * k); }
      // Body.
      if (active && family === 'happy' && face.bounce > 0.5 && time - familyTime > 1.2 && time > nextHop && hop.start(0.05)) nextHop = time + 2.4;
      const air = active ? hop.step(dt) : { height: 0, crouching: false, landed: 0 };
      if (air.landed) { squash.impulse(-air.landed * 2.4); wobbleZ.impulse(air.landed * 0.12); }
      const stretch = air.crouching ? 0.9 : air.height > 0 ? 1 + clamp(Math.abs(hop.velocity) * 0.07, 0, 0.09) : 1;
      d.squash = active ? squash.step(dt, stretch) : 1;
      d.breath = active ? Math.sin(time * (family === 'sleeping' ? 1.25 : 1.9)) * 0.011 * face.breath : 0;
      const sway = face.sway * 0.035 * Math.sin(time * 1.3);
      d.leanX = face.tilt + sway + (active ? wobbleX.step(dt) : 0) + (active ? look[0] * 0.012 : 0);
      d.leanZ = face.lean + (active ? wobbleZ.step(dt) : 0);
      d.pokeAmp = active ? dent.step(dt) * 0.012 : 0;
      // Wave: the -x arm rises above the shoulder (≈ 2.1 rad) and swings; otherwise both arms sway a little.
      const sinceWave = time - waveTime;
      const gesture = sinceWave < 2.6 ? Math.min(1, sinceWave / 0.35, (2.6 - sinceWave) / 0.45) : 0;
      waveLift += ((active ? Math.max(face.wave, gesture) : 0) - waveLift) * (1 - Math.exp(-dt * 7));
      const idleSwing = active ? Math.sin(time * 1.7) * 0.035 + d.leanX * 0.6 : 0;
      d.arm = -waveLift * (2.1 + 0.26 * Math.sin(time * 9)) + idleSwing;
      d.armR = (active ? -Math.sin(time * 1.7 + 1.1) * 0.035 + d.leanX * 0.6 : 0) + waveLift * 0.08;
      for (const [key, value] of [['uSquash', d.squash], ['uBreath', d.breath], ['uLeanX', d.leanX], ['uLeanZ', d.leanZ], ['uArm', d.arm], ['uArmR', d.armR], ['uPokeAmp', d.pokeAmp]]) uniforms[key].value = value;
      uniforms.uPokeP.value.set(...d.pokePoint); uniforms.uPokeD.value.set(...d.pokeDir);
      uniforms.uVel.value.set(wobbleX.velocity * 0.6, (squash.velocity - hop.velocity) * 0.2, wobbleZ.velocity * 0.6);
      body.position.y = FLOOR + air.height * SCALE;
      // Face.
      const mouth = mouthFromAmplitude(active && family === 'speaking' ? level : 0, face);
      uniforms.uMouth.value.set(rig.mouth.halfWidth * mouth.width, mouth.curve, mouth.open, mouth.round);
      const lids = eyelids({ eyeOpen: face.eyeOpen, blink, squint: face.squint, sad: face.sad });
      for (const eye of eyes) {
        eye.uniforms.uGaze.value.set(look[0], look[1]); eye.uniforms.uIris.value = face.iris;
        eye.uniforms.uLid.value.set(lids.upper, lids.lower, lids.lowerArch, 0);
        eye.uniforms.uUpperArch.value = lids.upperArch; eye.uniforms.uSadTilt.value = lids.sadTilt;
      }
      const closure = clamp(1 - (lids.upper - lids.lower) / 1.6);
      placeEyes((1 + 0.25 * clamp(face.eyeOpen - 1, -0.2, 0.3)) * (1 - 0.1 * closure));
    },
    dispose() {
      if (disposed) return; disposed = true;
      for (const resource of resources) resource.dispose();
      root.clear();
    },
  };
}
