// Stage 1: master GLB -> reoriented (+Z face), centered, feet on y=0, simplified to N triangles. Writes an
// uncompressed intermediate GLB (textures untouched) and a raw dump (pos f32, uv f32, idx u32) for Python.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, weld, simplify, transformMesh, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
const [input, output, targetTris, dumpPrefix] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(input);
const t0 = Date.now();
await doc.transform(dequantize());
for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|quantization/i.test(e.extensionName)) e.dispose();
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const tris = prim.getIndices().getCount() / 3;
// Rotation -90 deg around Y: +X (face) -> +Z.
const rot = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]; // column-major
transformMesh(doc.getRoot().listMeshes()[0], rot);
const pos = prim.getAttribute('POSITION');
let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]; const v = [0, 0, 0];
for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); } }
const off = [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2];
transformMesh(doc.getRoot().listMeshes()[0], [1,0,0,0, 0,1,0,0, 0,0,1,0, off[0], off[1], off[2], 1]);
console.log('bounds', min, max, 'offset', off, 'tris', tris);
const ratio = Number(targetTris) / tris;
if (ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: Number(process.env.SIMPLIFY_ERROR ?? 0.02), lockBorder: process.env.LOCK_BORDER === "1" }), prune());
const p2 = doc.getRoot().listMeshes()[0].listPrimitives()[0];
console.log('simplified tris', p2.getIndices().getCount() / 3, 'verts', p2.getAttribute('POSITION').getCount(), 's', (Date.now() - t0) / 1000);
if (dumpPrefix) {
  writeFileSync(dumpPrefix + '.pos', Buffer.from(p2.getAttribute('POSITION').getArray().buffer));
  writeFileSync(dumpPrefix + '.uv', Buffer.from(p2.getAttribute('TEXCOORD_0').getArray().buffer));
  writeFileSync(dumpPrefix + '.idx', Buffer.from(Uint32Array.from(p2.getIndices().getArray()).buffer));
}
await io.write(output, doc);
