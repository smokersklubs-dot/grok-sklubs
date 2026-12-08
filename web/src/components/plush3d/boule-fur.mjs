import * as THREE from 'three';

/** Combed micro-tuft cards: soft coverage, coherent flow and shorter paws.
 * This remains a real-time approximation, separate from the Cycles curve groom.
 */
export function makeFurGeometry(count, radii, seed = 41, face = false, kind = 'body') {
  let value = seed >>> 0;
  const random = () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 4294967296);
  const positions = [], normals = [], shades = [], weights = [], phases = [], uvs = [], indices = [];
  const normal = new THREE.Vector3(), tangent = new THREE.Vector3(), across = new THREE.Vector3();
  const flow = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), direction = new THREE.Vector3();
  const sections = 3;
  for (let hair = 0; hair < count; hair++) {
    const y = 1 - 2 * random(), a = random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    direction.set(Math.cos(a) * r, y, Math.sin(a) * r);
    p.set(direction.x * radii[0], direction.y * radii[1], direction.z * radii[2]);
    normal.set(direction.x / radii[0], direction.y / radii[1], direction.z / radii[2]).normalize();
    // Forehead parting radiates towards the cheeks, then drops down the belly.
    // Nearby tufts share a small directional wave instead of unrelated random spins.
    flow.set(0, -1, 0);
    if (face && p.z > .18) flow.set(p.x * .75, p.y - .30, -.10);
    tangent.copy(flow).addScaledVector(normal, -flow.dot(normal));
    if (tangent.lengthSq() < .001) tangent.set(1, 0, 0);
    tangent.normalize(); across.crossVectors(normal, tangent).normalize();
    const combWave = Math.sin(a * 24 + y * 18) * .10 + (random() - .5) * .10;
    tangent.addScaledVector(across, combWave).normalize();
    across.crossVectors(normal, tangent).normalize();
    let trim = 1;
    if (face && p.z > .25) {
      const eyes = Math.min(((p.x - .257) / .155) ** 2, ((p.x + .257) / .155) ** 2) + ((p.y - .295) / .165) ** 2;
      const mouth = (p.x / .16) ** 2 + ((p.y - .09) / .085) ** 2;
      trim = Math.min(1, Math.max(.22, Math.min(eyes, mouth) - .30));
    }
    const size = kind === 'foot' ? .023 : kind === 'arm' ? .052 : .089;
    const clumpLength = .90 + .10 * Math.sin(a * 21 + y * 16);
    const length = size * clumpLength * (.82 + random() * .35) * trim;
    const width = (kind === 'foot' ? .004 : kind === 'arm' ? .0055 : .0065) * (.8 + random() * .35);
    const rootShade = .94 + random() * .10, phase = random() * Math.PI * 2;
    const start = positions.length / 3;
    for (let section = 0; section <= sections; section++) {
      const t = section / sections;
      // Low lift and long tangent travel give a coat laid along the body, not spikes.
      const lift = length * (.23 * t + .12 * Math.sin(Math.PI * t));
      const comb = length * (.58 * t + .42 * t * t);
      q.copy(p).addScaledVector(normal, lift).addScaledVector(tangent, comb)
        .addScaledVector(across, Math.sin(t * Math.PI) * length * .045 * Math.sin(phase));
      const halfWidth = width * (1 - t * .88), shade = rootShade * (.88 + .12 * t);
      for (const side of [-1, 1]) {
        positions.push(q.x + across.x * halfWidth * side, q.y + across.y * halfWidth * side, q.z + across.z * halfWidth * side);
        normals.push(normal.x, normal.y, normal.z);
        shades.push(shade, shade, shade); uvs.push(side < 0 ? 0 : 1, t);
        weights.push(t * t); phases.push(phase);
      }
      if (section < sections) {
        const v = start + section * 2;
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setAttribute('furUv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('furWeight', new THREE.Float32BufferAttribute(weights, 1));
  geometry.setAttribute('furPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setIndex(indices); geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += .015;
  return geometry;
}

export function makeFurMaterial(color, antialias = true) {
  const time = { value: 0 }, movement = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ color, roughness: .96, metalness: 0,
    side: THREE.DoubleSide, vertexColors: true, envMapIntensity: .25,
    alphaTest: .22, alphaToCoverage: antialias });
  material.onBeforeCompile = shader => {
    shader.uniforms.furTime = time; shader.uniforms.furMovement = movement;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute float furWeight;
      attribute float furPhase;
      attribute vec2 furUv;
      varying vec2 vFurUv;
      varying float vFurPhase;
      uniform float furTime;
      uniform float furMovement;`);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vFurUv = furUv;
      vFurPhase = furPhase;
      transformed.x += sin(furTime * 1.45 + furPhase) * furWeight * furMovement * .0025;
      transformed.z += cos(furTime * 1.15 + furPhase) * furWeight * furMovement * .0013;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vFurUv;
      varying float vFurPhase;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `
      float fiber = vFurUv.x * 5.0 + sin(vFurUv.y * 9.0 + vFurPhase) * .08;
      float distanceToFiber = abs(fract(fiber) - .5);
      float softEdge = min(.18, max(.035, fwidth(fiber) * .6));
      float fiberWidth = mix(.39, .18, vFurUv.y);
      float coverage = 1.0 - smoothstep(fiberWidth - softEdge, fiberWidth + softEdge, distanceToFiber);
      float cardEdge = smoothstep(0.0, .07, vFurUv.x) * (1.0 - smoothstep(.93, 1.0, vFurUv.x));
      float tip = 1.0 - smoothstep(.88, 1.0, vFurUv.y);
      diffuseColor.a *= coverage * cardEdge * tip;
      #include <alphatest_fragment>`);
  };
  material.customProgramCacheKey = () => 'sklubot-boule-combed-microtufts-v2';
  return { material, tick: (elapsed, active) => { time.value = elapsed; movement.value = active ? 1 : 0; } };
}
