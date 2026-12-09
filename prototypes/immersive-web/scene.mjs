// WD02.1 — provider-neutral scene contract. No network or DOM dependency.
const idPattern = /^[a-z][a-z0-9-]{0,63}$/;
const assetPattern = /^assets\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.(?:png|webp|jpg|jpeg|svg)$/i;
const finite = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = message => { throw new TypeError(message); };
export function validateScene(input) {
  if (!record(input) || input.version !== 1 || !idPattern.test(typeof input.id === 'string' ? input.id : '')) fail('invalid scene header');
  if (!record(input.canvas) || !Number.isInteger(input.canvas.width) || !Number.isInteger(input.canvas.height) || !finite(input.canvas.width, 1, 8192) || !finite(input.canvas.height, 1, 8192)) fail('invalid canvas');
  if (!Array.isArray(input.layers) || input.layers.length < 1 || input.layers.length > 64) fail('invalid layer count');
  const ids = new Set(), depths = new Set();
  const layers = input.layers.map(layer => {
    if (!record(layer) || typeof layer.id !== 'string' || !idPattern.test(layer.id) || ids.has(layer.id)) fail('invalid or duplicate layer id');
    if (typeof layer.asset !== 'string' || !assetPattern.test(layer.asset)) fail('invalid local asset');
    if (!Number.isInteger(layer.z) || !finite(layer.z, -1000, 1000) || depths.has(layer.z)) fail('invalid or duplicate z');
    if (!finite(layer.opacity, 0, 1) || !record(layer.anchor) || !finite(layer.anchor.x, 0, 1) || !finite(layer.anchor.y, 0, 1)) fail('invalid opacity or anchor');
    if (!record(layer.travel) || !finite(layer.travel.x, -1, 1) || !finite(layer.travel.y, -1, 1)) fail('invalid travel');
    ids.add(layer.id); depths.add(layer.z);
    return {id:layer.id, asset:layer.asset, z:layer.z, opacity:layer.opacity, anchor:{x:layer.anchor.x,y:layer.anchor.y}, travel:{x:layer.travel.x,y:layer.travel.y}};
  });
  return {version:1,id:input.id,canvas:{width:input.canvas.width,height:input.canvas.height},layers:layers.sort((a,b)=>a.z-b.z)};
}
export function frameAt(scene, progress, {reducedMotion=false}={}) {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) fail('invalid progress');
  const p = reducedMotion ? 0 : Math.max(0, Math.min(1, progress));
  return scene.layers.map(layer => ({id:layer.id, z:layer.z, opacity:layer.opacity, x:layer.travel.x*p*100, y:layer.travel.y*p*100, originX:layer.anchor.x*100, originY:layer.anchor.y*100}));
}
export function scrollProgress(top, height, viewport) {
  if (![top,height,viewport].every(Number.isFinite) || height <= 0 || viewport <= 0) fail('invalid scroll geometry');
  return Math.max(0, Math.min(1, -top/Math.max(1,height-viewport)));
}
