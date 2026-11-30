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
  textureCompress,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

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

const SMALL_TEXTURE_PATTERNS = [/vinyl/i, /vinylcover/i, /display/i];

const DATA_TEXTURE_PATTERNS = [/normal/i, /_nrm/i, /rough/i, /metal/i, /_orm/i, /_arm/i];

const MAX_EDGE_DEFAULT = 1024;
const MAX_EDGE_SMALL = 512;
const WEBP_QUALITY = 80;

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function isSmall(name) {
  return SMALL_TEXTURE_PATTERNS.some((re) => re.test(name || ''));
}

function collectDataTextures(doc) {
  const dataTextures = new Set();
  for (const mat of doc.getRoot().listMaterials()) {
    for (const tex of [
      mat.getNormalTexture(),
      mat.getMetallicRoughnessTexture(),
      mat.getOcclusionTexture(),
    ]) {
      if (tex) dataTextures.add(tex);
    }
  }
  for (const tex of doc.getRoot().listTextures()) {
    if (DATA_TEXTURE_PATTERNS.some((re) => re.test(tex.getName() || ''))) {
      dataTextures.add(tex);
    }
  }
  return dataTextures;
}

function textureStats(doc) {
  const out = [];
  for (const tex of doc.getRoot().listTextures()) {
    let dim = '?';
    try {
      const s = tex.getSize();
      if (s) dim = `${s[0]}x${s[1]}`;
    } catch { }
    const img = tex.getImage();
    out.push({
      name: tex.getName(),
      mime: tex.getMimeType(),
      dim,
      bytes: img ? img.byteLength : 0,
    });
  }
  return out;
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
  const beforeTex = textureStats(doc);
  const beforeMeshes = root.listMeshes().length;
  const beforeMats = root.listMaterials().length;
  const beforeNodes = root.listNodes().length;

  await doc.transform(
    dedup(),
    weld(),
    prune({ keepLeaves: false }),
  );

  const dataTextures = collectDataTextures(doc);

  for (const tex of root.listTextures()) {
    const image = tex.getImage();
    if (!image) continue;

    const lossless = dataTextures.has(tex);
    const maxEdge = isSmall(tex.getName()) ? MAX_EDGE_SMALL : MAX_EDGE_DEFAULT;

    let pipeline = sharp(Buffer.from(image), { failOn: 'none' });
    const meta = await pipeline.metadata();
    const longest = Math.max(meta.width || 0, meta.height || 0);
    if (longest > maxEdge) {
      pipeline = pipeline.resize({
        width: meta.width >= meta.height ? maxEdge : undefined,
        height: meta.height > meta.width ? maxEdge : undefined,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    const encoded = await pipeline
      .webp(lossless ? { lossless: true, effort: 6 } : { quality: WEBP_QUALITY, effort: 6 })
      .toBuffer();

    tex.setImage(new Uint8Array(encoded));
    tex.setMimeType('image/webp');
  }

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
  const afterTex = textureStats(afterDoc);
  const afterRoot = afterDoc.getRoot();

  return {
    name,
    beforeBytes,
    afterBytes,
    beforeTex,
    afterTex,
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
    console.log(`  textures:  ${r.beforeTex.length} -> ${r.afterTex.length}`);
    for (let i = 0; i < r.afterTex.length; i++) {
      const b = r.beforeTex[i];
      const a = r.afterTex[i];
      console.log(
        `    ${(a.name || '(unnamed)').padEnd(22)} ` +
        `${(b ? `${b.dim} ${b.mime} ${fmtBytes(b.bytes)}` : '-').padEnd(34)} -> ` +
        `${a.dim} ${a.mime} ${fmtBytes(a.bytes)}`,
      );
    }
  }
  console.log('\n=========================================');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
