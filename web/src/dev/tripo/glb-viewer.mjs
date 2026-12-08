// DEV only (?dev=tripo-studio): a small 360° viewer for a downloaded Tripo candidate (GLB). Neutral studio light,
// auto-rotation (stopped under reduced motion), a yaw slider, resources released on dispose.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export function createGlbViewer(host, { url, reducedMotion = false, onInfo, onError } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, .01, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8494, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2.5, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 1.1); rim.position.set(-3, 2, -3); scene.add(rim);
  const pivot = new THREE.Group(); scene.add(pivot);
  let yaw = 0, auto = !reducedMotion, raf = 0, disposed = false, root = null;
  const resize = () => {
    const w = host.clientWidth || 320, h = host.clientHeight || 320;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw();
  };
  const draw = () => { pivot.rotation.y = yaw; renderer.render(scene, camera); };
  const loop = () => { raf = 0; if (disposed) return; if (auto) { yaw += .01; draw(); raf = requestAnimationFrame(loop); } };
  const observer = new ResizeObserver(resize); observer.observe(host);
  new GLTFLoader().load(url, (gltf) => {
    if (disposed) return;
    root = gltf.scene;
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    root.position.sub(center); pivot.add(root);
    const radius = Math.max(size.x, size.y, size.z) || 1;
    camera.position.set(0, radius * .15, radius * 2.4); camera.lookAt(0, 0, 0);
    let triangles = 0, meshes = 0;
    root.traverse((o) => { if (o.isMesh) { meshes++; const g = o.geometry; triangles += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    onInfo?.({ meshes, triangles: Math.round(triangles), size: [size.x, size.y, size.z].map((v) => Number(v.toFixed(3))) });
    resize(); if (auto) raf = requestAnimationFrame(loop);
  }, undefined, (err) => onError?.(err instanceof Error ? err : new Error(String(err))));
  return {
    setYaw(value) { auto = false; yaw = value; draw(); },
    setAuto(on) { auto = !!on && !reducedMotion; if (auto && !raf) raf = requestAnimationFrame(loop); },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); observer.disconnect();
      root?.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const m of [].concat(o.material)) { for (const v of Object.values(m)) if (v && v.isTexture) v.dispose(); m.dispose(); } } });
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
