/** Local attachment metadata only. This module does not load or render accessories. */
export const PLUSH_ACCESSORY_SLOTS = Object.freeze(['head', 'face', 'left', 'right', 'back']);
export const BOULE_ATTACHMENT_CONTRACT = Object.freeze({
  schemaVersion: 1,
  shapeId: '01',
  slots: PLUSH_ACCESSORY_SLOTS,
  mustKeepVisible: Object.freeze(['left-eye', 'right-eye', 'mouth']),
  accessoriesEnabled: false,
});

const slots = new Set(PLUSH_ACCESSORY_SLOTS);
const declarationKeys = ['schemaVersion', 'id', 'shapeId', 'slot', 'transform', 'preserveFace'];
const transformKeys = ['position', 'rotation', 'scale'];
const localId = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function record(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError('Accessory metadata must be a plain local record');
  }
  const ownKeys = Reflect.ownKeys(value);
  if (ownKeys.length !== keys.length || keys.some(key => !Object.hasOwn(value, key)) ||
    ownKeys.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))) {
    throw new TypeError('Unexpected accessory metadata fields');
  }
  return value;
}

function vector(value, min, max) {
  if (!Array.isArray(value) || value.length !== 3 ||
    Reflect.ownKeys(value).length !== 4 ||
    [0, 1, 2].some(index => !Object.hasOwn(value, index) ||
      !Object.hasOwn(Object.getOwnPropertyDescriptor(value, String(index)), 'value') ||
      typeof value[index] !== 'number' || !Number.isFinite(value[index]) ||
      value[index] < min || value[index] > max)) {
    throw new TypeError('Accessory transform must contain three finite bounded numbers');
  }
  return Object.freeze([...value]);
}

/**
 * Offsets are local to the named anchor, in character units; rotations use radians.
 * preserveFace is an authoring requirement, not proof of geometric non-occlusion.
 * Every future accessory still needs a visual check across expressions and angles.
 */
export function validateAccessoryDeclaration(value) {
  const input = record(value, declarationKeys);
  if (input.schemaVersion !== 1 || input.shapeId !== '01' ||
    typeof input.id !== 'string' || input.id.length > 48 || !localId.test(input.id) ||
    !slots.has(input.slot) || input.preserveFace !== true) {
    throw new TypeError('Unsupported local accessory declaration');
  }
  const transform = record(input.transform, transformKeys);
  return Object.freeze({
    schemaVersion: 1,
    id: input.id,
    shapeId: '01',
    slot: input.slot,
    transform: Object.freeze({
      position: vector(transform.position, -0.75, 0.75),
      rotation: vector(transform.rotation, -Math.PI, Math.PI),
      scale: vector(transform.scale, 0.1, 2),
    }),
    preserveFace: true,
  });
}

/** Validate a whole local set atomically, reserving at most one item per anchor. */
export function validateAccessorySet(value) {
  if (!Array.isArray(value) || value.length > PLUSH_ACCESSORY_SLOTS.length ||
    Reflect.ownKeys(value).length !== value.length + 1) {
    throw new TypeError('Invalid local accessory set');
  }
  const result = [];
  const ids = new Set();
  const occupiedSlots = new Set();
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) ||
      !Object.hasOwn(Object.getOwnPropertyDescriptor(value, String(index)), 'value')) {
      throw new TypeError('Invalid local accessory set entry');
    }
    const item = validateAccessoryDeclaration(value[index]);
    if (ids.has(item.id) || occupiedSlots.has(item.slot)) {
      throw new TypeError('Duplicate accessory identity or occupied anchor');
    }
    ids.add(item.id);
    occupiedSlots.add(item.slot);
    result.push(item);
  }
  return Object.freeze(result);
}
