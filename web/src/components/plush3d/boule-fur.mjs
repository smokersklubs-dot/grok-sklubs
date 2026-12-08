import * as THREE from 'three';

/** Deterministic short, tapered ribbon hairs. No textures, network or per-frame CPU rebuild. */
export function makeFurGeometry(count, radii, seed = 41, face = false) {
  let value = seed >>> 0;
  const random = () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 4294967296);
  const positions = [], normals = [], shades = [], weights = [], phases = [], indices = [];
  const normal = new THREE.Vector3(), tangent = new THREE.Vector3(), across = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), direction = new THREE.Vector3();
  const sections = 3;
  for (let hair = 0; hair < count; hair++) {
    const y = 1 - 2 * random(), a = random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    direction.set(Math.cos(a) * r, y, Math.sin(a) * r);
    p.set(direction.x * radii[0], direction.y * radii[1], direction.z * radii[2]);
    normal.set(direction.x / radii[0], direction.y / radii[1], direction.z / radii[2]).normalize();
    tangent.copy(down).addScaledVector(normal, -down.dot(normal));
    if (tangent.lengthSq() < .001) tangent.set(1, 0, 0);
    tangent.normalize();
    across.crossVectors(normal, tangent).normalize();
    const swirl = (random() - .5) * .75;
    tangent.addScaledVector(across, swirl).normalize();
    across.crossVectors(normal, tangent).normalize();
    // Keep the eye sockets and smile readable while preserving fur around their rims.
    let trim = 1;
    if (face && p.z > .25) {
      const eyes = Math.min(((p.x - .28) / .205) ** 2, ((p.x + .28) / .205) ** 2) + ((p.y - .28) / .205) ** 2;
      const mouth = (p.x / .22) ** 2 + ((p.y + .025) / .115) ** 2;
      trim = Math.min(1, Math.max(.12, Math.min(eyes, mouth) - .55));
    }
    const small = radii[0] < .4;
    const length = (small ? .035 + random() * .045 : .055 + random() * .075) * trim;
    const width = (small ? .0025 : .0034) * (.65 + random() * .8);
    const rootShade = .62 + random() * .48, phase = random() * Math.PI * 2;
    const start = positions.length / 3;
    for (let section = 0; section <= sections; section++) {
      const t = section / sections;
      const bend = length * t * t * .65;
      q.copy(p).addScaledVector(normal, length * t * .82).addScaledVector(tangent, bend);
      const halfWidth = width * (1 - t * .96), shade = rootShade * (.78 + .22 * t);
      for (const side of [-1, 1]) {
        positions.push(q.x + across.x * halfWidth * side, q.y + across.y * halfWidth * side, q.z + across.z * halfWidth * side);
        normals.push(normal.x, normal.y, normal.z);
        shades.push(shade, shade, shade);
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
  geometry.setAttribute('furWeight', new THREE.Float32BufferAttribute(weights, 1));
  geometry.setAttribute('furPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setIndex(indices); geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += .025;
  return geometry;
}

export function makeFurMaterial(color) {
  const time = { value: 0 }, movement = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0,
    side: THREE.DoubleSide, vertexColors: true, envMapIntensity: .35 });
  material.onBeforeCompile = shader => {
    shader.uniforms.furTime = time; shader.uniforms.furMovement = movement;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute float furWeight;
      attribute float furPhase;
      uniform float furTime;
      uniform float furMovement;`);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.x += sin(furTime * 1.65 + furPhase) * furWeight * furMovement * .006;
      transformed.z += cos(furTime * 1.25 + furPhase) * furWeight * furMovement * .003;`);
  };
  material.customProgramCacheKey = () => 'sklubot-boule-ribbon-fur-v1';
  return { material, tick: (elapsed, active) => { time.value = elapsed; movement.value = active ? 1 : 0; } };
}
