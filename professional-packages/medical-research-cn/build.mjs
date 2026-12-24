import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, 'dist');
await fs.mkdir(distDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src', 'engine.ts')],
  outfile: path.join(distDir, 'engine.js'),
  bundle: true,
  format: 'iife',
  platform: 'neutral',
  target: ['es2020'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
});

async function importDeclaration(file) {
  const result = await build({
    entryPoints: [path.join(root, file)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: ['node20'],
    minify: false,
    legalComments: 'none',
  });
  const output = result.outputFiles[0];
  if (!output) throw new Error(`No compiled output for ${file}`);
  return import(`data:text/javascript;base64,${Buffer.from(output.text).toString('base64')}`);
}

const { createMedicalManifest } = await importDeclaration('manifest.ts');
const engineBytes = await fs.readFile(path.join(distDir, 'engine.js'));
const checklistBytes = await fs.readFile(path.join(root, 'resources', 'reporting-checklists-2026.json'));
const manifest = createMedicalManifest([
  {
    path: 'dist/engine.js',
    size: engineBytes.byteLength,
    sha256: createHash('sha256').update(engineBytes).digest('hex'),
  },
  {
    path: 'resources/reporting-checklists-2026.json',
    size: checklistBytes.byteLength,
    sha256: createHash('sha256').update(checklistBytes).digest('hex'),
  },
]);

await fs.writeFile(path.join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Built medical-research-cn dist/engine.js (${engineBytes.byteLength} bytes)`);
