import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOULE_ATTACHMENT_CONTRACT,
  PLUSH_ACCESSORY_SLOTS,
  validateAccessoryDeclaration,
  validateAccessorySet,
} from '../src/components/plush3d/accessory-contract.mjs';

const declaration = (id = 'sample-hat', slot = 'head') => ({
  schemaVersion: 1, id, shapeId: '01', slot, preserveFace: true,
  transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
});

test('future local attachments preserve face visibility and do not enable accessories', () => {
  assert.equal(BOULE_ATTACHMENT_CONTRACT.accessoriesEnabled, false);
  assert.deepEqual(BOULE_ATTACHMENT_CONTRACT.mustKeepVisible, ['left-eye', 'right-eye', 'mouth']);
  const input = declaration();
  const output = validateAccessoryDeclaration(input);
  input.transform.position[0] = 100;
  assert.equal(output.transform.position[0], 0);
  assert.ok(Object.isFrozen(output.transform.position));
  assert.ok(Object.isFrozen(output));
  for (const slot of PLUSH_ACCESSORY_SLOTS) {
    assert.equal(validateAccessoryDeclaration(declaration(`sample-${slot}`, slot)).slot, slot);
  }
});

test('rejects unsupported shapes, versions, slots, fields and nonlocal identities', () => {
  const invalid = [
    null, [], {},
    { ...declaration(), schemaVersion: 2 },
    { ...declaration(), schemaVersion: '1' },
    { ...declaration(), shapeId: '02' },
    { ...declaration(), slot: 'body' },
    { ...declaration(), preserveFace: false },
    { ...declaration(), source: 'https://example.com/hat.glb' },
    { ...declaration(), code: 'run()' },
    ...['', 'x'.repeat(49), '../hat', 'https://example.com', 'data:hat', '__proto__', 'Hat'].map(id => declaration(id)),
    Object.assign(Object.create({ source: 'remote' }), declaration()),
  ];
  for (const input of invalid) assert.throws(() => validateAccessoryDeclaration(input));
  const withGetter = declaration();
  Object.defineProperty(withGetter, 'id', { get() { assert.fail('metadata getter must not run'); } });
  assert.throws(() => validateAccessoryDeclaration(withGetter), TypeError);
});

test('rejects nonfinite, malformed, hidden and out-of-range transforms without clamping', () => {
  for (const field of ['position', 'rotation', 'scale']) {
    for (const bad of [NaN, Infinity, -Infinity, '0', null, undefined]) {
      const input = declaration();
      input.transform[field][1] = bad;
      assert.throws(() => validateAccessoryDeclaration(input));
    }
    for (const vector of [[0, 0], [0, 0, 0, 0], new Array(3)]) {
      const input = declaration();
      input.transform[field] = vector;
      assert.throws(() => validateAccessoryDeclaration(input));
    }
  }
  for (const [field, bad] of [['position', .751], ['rotation', Math.PI + .001], ['scale', 0], ['scale', -1], ['scale', 2.001]]) {
    const input = declaration();
    input.transform[field][0] = bad;
    assert.throws(() => validateAccessoryDeclaration(input));
  }
  const input = declaration();
  Object.defineProperty(input.transform.scale, 'source', { value: 'extra', enumerable: false });
  assert.throws(() => validateAccessoryDeclaration(input));
});

test('complete sets reject duplicate identities or occupied slots atomically', () => {
  assert.deepEqual(validateAccessorySet([]), []);
  const all = PLUSH_ACCESSORY_SLOTS.map(slot => declaration(`sample-${slot}`, slot));
  assert.equal(validateAccessorySet(all).length, 5);
  const input = [declaration(), declaration('sample-bow', 'back')];
  assert.ok(Object.isFrozen(validateAccessorySet(input)));
  const before = structuredClone(input);
  for (const invalid of [
    [declaration(), declaration('sample-hat', 'back')],
    [declaration(), declaration('sample-bow', 'head')],
    [...all, declaration('sixth')],
    new Array(1),
    [declaration(), null],
  ]) assert.throws(() => validateAccessorySet(invalid));
  assert.deepEqual(input, before);
});
