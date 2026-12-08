import * as THREE from 'three';
import { COLORS } from '../plush/catalog.mjs';
import { makeBouleModel } from './boule-model.mjs';

const ANGLES = Object.freeze({ front: 0, threeQuarter: -.58, side: -Math.PI / 2, back: Math.PI });
const DEFAULTS = Object.freeze({ colorId: 'violet', state: 'idle', level: 0,
  reducedMotion: false, paused: false, angle: 'front' });
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Local WebGL pilot. It reads no account, network, microphone or audio source. */
export function createBouleRenderer(host, initial = {}) {
  if (!host || typeof host.append !== 'function') throw new TypeError('A renderer host is required');
  let options = { ...DEFAULTS, ...initial }, renderer, model, resizeObserver, intersectionObserver;
  let disposed = false, failed = false, ready = false, raf = 0, visible = true, sized = false;
  let dirty = true, frames = 0, previousDraw = 0, previousTime = 0, elapsed = 0, pokeStart = -100;
  let gaze = [0, 0], gazeTarget = [0, 0], voice = 0, lastPose = null;
  const cleanups = [], resources = new Set(), own = resource => { resources.add(resource); return resource; };
  const compact = (window.matchMedia?.('(pointer: coarse)').matches ?? false) || window.innerWidth < 700;
  const lod = compact ? 'compact' : 'detailed';
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 25);
  const colorHex = () => (COLORS.find(entry => entry.id === options.colorId) ?? COLORS[0]).hex;
  const motionAllowed = () => !options.paused && !options.reducedMotion;
  const drawable = () => !disposed && visible && !document.hidden && sized;
  const mode = () => failed ? 'error' : disposed ? 'disposed' : options.paused ? 'paused'
    : options.reducedMotion ? 'reduced-motion' : (!visible || document.hidden) ? 'suspended' : 'animated';
  const listen = (target, type, callback, config) => {
    target.addEventListener(type, callback, config);
    cleanups.push(() => target.removeEventListener(type, callback, config));
  };
  function getDiagnostics() {
    return { ready: ready && !disposed, frames, mode: mode(), lod, furStrands: model?.furStrands ?? 0,
      anchors: model?.anchors.map(anchor => anchor.name) ?? [], disposed, colorId: options.colorId,
      angle: options.angle, state: options.state, voiceLevel: Number(voice.toFixed(3)),
      gaze: gaze.map(value => Number(value.toFixed(3))), canvasCount: disposed ? 0 : 1 };
  }
  function dispose() {
    if (disposed) return;
    disposed = true; ready = false; cancelAnimationFrame(raf); raf = 0;
    resizeObserver?.disconnect(); intersectionObserver?.disconnect();
    for (const cleanup of cleanups) cleanup();
    model?.dispose(); for (const resource of resources) resource.dispose();
    if (renderer) {
      renderer.dispose();
      try { if (!renderer.getContext().isContextLost()) renderer.forceContextLoss(); } catch { /* Context already lost. */ }
      renderer.domElement.remove();
    }
    scene.clear();
  }
  function fail(reason) {
    if (disposed) return;
    failed = true; dispose();
    options.onError?.(reason instanceof Error ? reason : new Error('Boule renderer unavailable'));
  }
  function schedule() {
    if (drawable() && !raf && (dirty || motionAllowed())) raf = requestAnimationFrame(draw);
  }
  function invalidate() { dirty = true; schedule(); }
  function draw(now) {
    raf = 0;
    if (!drawable()) { previousTime = 0; return; }
    if (previousDraw && now - previousDraw < 1000 / 30 - 1) { schedule(); return; }
    if (!dirty && !motionAllowed()) return;
    try {
      const active = motionAllowed();
      const dt = previousTime ? clamp((now - previousTime) / 1000, 0, .06) : 1 / 30;
      previousTime = now; previousDraw = now; dirty = false;
      if (active) elapsed += dt;
      const blend = 1 - Math.exp(-dt * 11);
      gaze = active ? gaze.map((value, i) => value + (gazeTarget[i] - value) * blend) : [0, 0];
      const level = options.state === 'speaking' && active ? options.level : 0;
      voice += (level - voice) * (1 - Math.exp(-dt * (level > voice ? 18 : 10)));
      if (!active) voice = 0;
      const blinkPhase = elapsed % 4.7;
      const blink = active && blinkPhase > 4.46 ? Math.sin((blinkPhase - 4.46) / .24 * Math.PI) : 0;
      const pokeAge = elapsed - pokeStart;
      const impulse = active && pokeAge < 1.2 ? Math.exp(-pokeAge * 4.8) * Math.cos(pokeAge * 18) : 0;
      const pose = { time: elapsed, active, state: options.state, level: voice, gaze, blink, impulse };
      if (options.paused && lastPose && !options.reducedMotion) model.pose(lastPose);
      else { model.pose(pose); lastPose = pose; }
      model.root.rotation.y = ANGLES[options.angle] ?? 0;
      renderer.render(scene, camera);
      if (disposed) return;
      const firstFrame = !ready; frames++; ready = true;
      host.dataset.bouleMode = mode(); host.dataset.bouleState = options.state;
      host.dataset.bouleColor = options.colorId;
      if (firstFrame) options.onReady?.();
      schedule();
    } catch (reason) { fail(reason); }
  }
  function update(partial = {}) {
    if (disposed) return;
    const next = { ...options, ...partial };
    next.colorId = COLORS.some(entry => entry.id === next.colorId) ? next.colorId : 'violet';
    next.angle = Object.hasOwn(ANGLES, next.angle) ? next.angle : 'front';
    next.level = Number.isFinite(next.level) ? clamp(next.level, 0, 1) : 0;
    next.state = typeof next.state === 'string' ? next.state : 'idle';
    next.paused = !!next.paused; next.reducedMotion = !!next.reducedMotion;
    const changed = Object.keys(DEFAULTS).some(key => next[key] !== options[key]);
    const changedBeyondLevel = Object.keys(DEFAULTS).some(key => key !== 'level' && next[key] !== options[key]);
    const recolor = next.colorId !== options.colorId;
    const activityChanged = next.paused !== options.paused || next.reducedMotion !== options.reducedMotion;
    options = next;
    if (recolor) model?.setColor(colorHex());
    if (activityChanged) {
      previousTime = 0;
      if (!motionAllowed()) { cancelAnimationFrame(raf); raf = 0; gazeTarget = [0, 0]; }
    }
    if (changed && (motionAllowed() || changedBeyondLevel)) invalidate();
  }
  function poke() {
    if (disposed || !motionAllowed() || !drawable()) return;
    pokeStart = elapsed; invalidate();
  }

  try {
    options.colorId = COLORS.some(entry => entry.id === options.colorId) ? options.colorId : 'violet';
    options.angle = Object.hasOwn(ANGLES, options.angle) ? options.angle : 'front';
    options.state = typeof options.state === 'string' ? options.state : 'idle';
    options.level = Number.isFinite(options.level) ? clamp(options.level, 0, 1) : 0;
    options.paused = !!options.paused; options.reducedMotion = !!options.reducedMotion;
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .96;
    renderer.setClearColor(0, 0); renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block'; host.append(renderer.domElement);
    renderer.debug.onShaderError = () => fail(new Error('Boule shader compilation failed'));
    const hemisphere = new THREE.HemisphereLight('#fffaff', '#51435f', .82); scene.add(hemisphere);
    const key = new THREE.DirectionalLight('#fff9f3', 2.4); key.position.set(-3.5, 5, 4.5); scene.add(key);
    const fill = new THREE.DirectionalLight('#e5edff', .75); fill.position.set(3.8, 1.5, 3.5); scene.add(fill);
    const rim = new THREE.DirectionalLight('#ffffff', 1.4); rim.position.set(1.5, 4, -3.2); scene.add(rim);
    model = makeBouleModel({ color: colorHex(), compact,
      antialias: renderer.getContext().getContextAttributes()?.antialias === true });
    scene.add(model.root);
    const shadowMaterial = own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: {}, vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'varying vec2 vUv; void main(){float r=length((vUv-.5)*2.0); float a=exp(-r*r*5.5)*.24*(1.0-smoothstep(.70,1.0,r)); gl_FragColor=vec4(.20,.17,.27,a);}' }));
    const shadow = new THREE.Mesh(own(new THREE.PlaneGeometry(3.1, 2.25)), shadowMaterial);
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, -1.025, 0); scene.add(shadow);
    function resize() {
      if (disposed) return;
      const width = host.clientWidth, height = host.clientHeight;
      sized = width > 0 && height > 0;
      if (!sized) { cancelAnimationFrame(raf); raf = 0; return; }
      renderer.setSize(width, height, false); camera.aspect = width / height;
      const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const distance = Math.max(2.38 / (2 * tangent), 2.65 / (2 * tangent * camera.aspect));
      camera.position.set(0, .19, distance); camera.lookAt(0, -.015, 0); camera.updateProjectionMatrix();
      invalidate();
    }
    if ('ResizeObserver' in window) { resizeObserver = new ResizeObserver(resize); resizeObserver.observe(host); }
    else listen(window, 'resize', resize);
    if ('IntersectionObserver' in window) {
      intersectionObserver = new IntersectionObserver(([entry]) => {
        visible = !!entry?.isIntersecting; previousTime = 0;
        if (!visible) { cancelAnimationFrame(raf); raf = 0; } else invalidate();
      });
      intersectionObserver.observe(host);
    }
    listen(document, 'visibilitychange', () => {
      previousTime = 0;
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else invalidate();
    });
    listen(renderer.domElement, 'webglcontextlost', event => { event.preventDefault(); fail(new Error('WebGL context lost')); });
    listen(host, 'pointermove', event => {
      if (!motionAllowed()) return;
      const rect = host.getBoundingClientRect(); if (!rect.width || !rect.height) return;
      gazeTarget = [clamp((event.clientX - rect.left) / rect.width * 2 - 1, -1, 1),
        clamp(1 - (event.clientY - rect.top) / rect.height * 2, -1, 1)];
      invalidate();
    }, { passive: true });
    listen(host, 'pointerleave', () => { gazeTarget = [0, 0]; if (motionAllowed()) invalidate(); });
    listen(host, 'pointerdown', poke, { passive: true });
    resize();
  } catch (reason) { fail(reason); }
  return { update, poke, dispose, getDiagnostics };
}
