#!/usr/bin/env node

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync, copyFileSync, statSync } from 'node:fs';

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import {
  dedup,
  weld,
  prune,
  reorder,
  quantize,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');

const TARGETS = [
  { name: 'hobbies/boot.glb' },
  { name: 'hobbies/car.glb' },
  { name: 'hobbies/cursor.glb' },
  { name: 'hobbies/donut.glb' },
  { name: 'hobbies/glove.glb' },
  { name: 'hobbies/gpu.glb' },
  { name: 'hobbies/keyboard.glb' },
  { name: 'hobbies/luggage.glb' },
  { name: 'hobbies/piano.glb' },
  { name: 'hobbies/ski.glb' },
];

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

async function optimizeOne(io, name) {
  const dest = join(PUBLIC_DIR, name);
  const backup = join(PUBLIC_DIR, name.replace(/\.glb$/, '.original.glb'));

  if (!existsSync(dest) && !existsSync(backup)) {
    console.log(`  [skip] ${name} not found.`);
    return null;
  }

  if (!existsSync(backup)) {
    copyFileSync(dest, backup);
    console.log(`  [backup] created ${name.replace(/\.glb$/, '.original.glb')}`);
  }

  const beforeBytes = statSync(backup).size;
  const doc = await io.read(backup);

  const root = doc.getRoot();
  const beforeMeshes = root.listMeshes().length;
  const beforeMats = root.listMaterials().length;
  const beforeNodes = root.listNodes().length;

  await doc.transform(
    dedup(),
    weld(),
    prune({ keepLeaves: false }),
  );

  await MeshoptEncoder.ready;
  try {
    await doc.transform(
      reorder({ encoder: MeshoptEncoder, target: 'size' }),
      quantize({
        quantizePosition: 14,
        quantizeNormal: 10,
        quantizeTexcoord: 12,
        quantizeColor: 8,
        quantizeWeight: 8,
        quantizeGeneric: 12,
      }),
    );
  } catch (err) {
    console.warn(`  [warn] quantize failed (${err.message}); retrying without quantization.`);
    await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
  }

  doc.createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

  await io.write(dest, doc);

  const afterBytes = statSync(dest).size;

  const afterDoc = await io.read(dest);
  const afterRoot = afterDoc.getRoot();

  return {
    name,
    beforeBytes,
    afterBytes,
    beforeMeshes,
    afterMeshes: afterRoot.listMeshes().length,
    beforeMats,
    afterMats: afterRoot.listMaterials().length,
    beforeNodes,
    afterNodes: afterRoot.listNodes().length,
  };
}

async function main() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  io.registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

  const results = [];
  for (const t of TARGETS) {
    console.log(`\nOptimizing ${t.name} ...`);
    const r = await optimizeOne(io, t.name);
    if (r) {
      results.push(r);
      console.log(
        `  done: ${fmtBytes(r.beforeBytes)} -> ${fmtBytes(r.afterBytes)} ` +
        `(${((1 - r.afterBytes / r.beforeBytes) * 100).toFixed(1)}% smaller)`,
      );
    }
  }

  console.log('\n================ SUMMARY ================');
  for (const r of results) {
    console.log(`\n${r.name}`);
    console.log(`  size:      ${fmtBytes(r.beforeBytes)} -> ${fmtBytes(r.afterBytes)}`);
    console.log(`  meshes:    ${r.beforeMeshes} -> ${r.afterMeshes}`);
    console.log(`  materials: ${r.beforeMats} -> ${r.afterMats}`);
    console.log(`  nodes:     ${r.beforeNodes} -> ${r.afterNodes}`);
  }
  console.log('\n=========================================');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
