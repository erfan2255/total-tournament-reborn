// Bundles src/handheld/handheldMain.ts into a standalone CommonJS module for PMJS Node v26 ARM64
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const outDir = path.resolve('dist-handheld');
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.resolve('src/handheld/handheldMain.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(outDir, 'handheld.cjs'),
  sourcemap: false,
  minify: true,
  logLevel: 'info',
});

// Copy boot shim right beside handheld.cjs
fs.copyFileSync(path.resolve('scripts/handheld-boot.cjs'), path.join(outDir, 'handheld-boot.cjs'));
console.log('Built dist-handheld/handheld.cjs + handheld-boot.cjs successfully!');
