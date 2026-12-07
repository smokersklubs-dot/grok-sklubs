import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {collectionProfile} from '../src/collection.mjs';

test('Blender MASTER exports the same NOVA profile as the live collection',async()=>{
 const master=JSON.parse(await readFile(new URL('../blender/master-profile.json',import.meta.url),'utf8'));
 assert.deepEqual(master,collectionProfile('nova'));
});
