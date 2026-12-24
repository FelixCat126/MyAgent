import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fromRoot = (...segments) => path.join(root, ...segments);
const utf8 = (bytes) => Buffer.from(bytes).toString('utf8');

function descriptor(relativePath, bytes) {
  return {
    path: relativePath,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

const engineBuild = await build({
  entryPoints: [fromRoot('engine.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'neutral',
  target: ['es2020'],
  charset: 'utf8',
  legalComments: 'none',
  sourcemap: false,
});
const engineBytes = Buffer.from(engineBuild.outputFiles[0].contents);
await writeFile(fromRoot('runtime', 'engine.js'), engineBytes);

// Bundle the typed factory for this build only. No application-src module is imported.
const manifestBuild = await build({
  entryPoints: [fromRoot('manifest.ts')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: ['node20'],
  charset: 'utf8',
  legalComments: 'none',
});
const manifestModuleUrl = `data:text/javascript;base64,${Buffer.from(manifestBuild.outputFiles[0].contents).toString('base64')}`;
const { createIpCnManifest } = await import(manifestModuleUrl);

const includedPaths = ['runtime/engine.js', 'README.md', 'docs/host-contract.md', 'resources/ip-standards-2026.json'];
const files = [];
for (const relativePath of includedPaths) {
  const bytes = relativePath === 'runtime/engine.js'
    ? engineBytes
    : await readFile(fromRoot(...relativePath.split('/')));
  files.push(descriptor(relativePath, bytes));
}
const manifest = createIpCnManifest(files);
await writeFile(fromRoot('manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

// A post-build assertion makes accidental placeholder or stale descriptors fail the build.
for (const file of manifest.files) {
  const bytes = await readFile(fromRoot(...file.path.split('/')));
  const actual = descriptor(file.path, bytes);
  if (actual.size !== file.size || actual.sha256 !== file.sha256) throw new Error(`Stale descriptor: ${file.path}`);
}
console.log(`Built ${utf8(engineBuild.outputFiles[0].contents).length} character QuickJS entry and manifest with ${files.length} verified files.`);
