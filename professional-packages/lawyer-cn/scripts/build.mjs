import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (relative) => JSON.parse(await fs.readFile(path.join(root, relative), 'utf8'));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

await build({
  absWorkingDir: root,
  entryPoints: ['src/engine.ts'],
  outfile: 'runtime/engine.js',
  bundle: true,
  format: 'iife',
  platform: 'neutral',
  target: 'es2020',
  charset: 'utf8',
  sourcemap: false,
  minify: false,
  legalComments: 'inline',
  logLevel: 'silent',
});

const [rolePack, workspace, executions, capabilities, history, templateMetadata, seed] = await Promise.all([
  readJson('role-pack.json'),
  readJson('workspace.json'),
  readJson('executions.json'),
  readJson('capabilities.json'),
  readJson('history/releases.json'),
  readJson('resources/legal-forms/sale-contract/complaint-template.json'),
  readJson('resources/legal-case-law/seed-v1.json'),
]);
if (rolePack.id !== 'lawyer-cn' || rolePack.version !== '2.0.0') throw new Error('Current role pack must be lawyer-cn@2.0.0');
if (history.versions.map((item) => item.version).join(',') !== '1.0.0,1.3.0,1.4.0,1.5.0,1.6.0,1.7.0,1.8.0,1.8.1,1.8.2,1.8.3,1.8.4,1.8.5,1.8.6,1.8.7,1.9.0,1.10.0,1.11.0,1.12.0,1.12.1,1.13.0,2.0.0') throw new Error('Unexpected lawyer-cn version history');
for (const item of history.versions) {
  const snapshot = await readJson(item.path);
  if (snapshot.id !== 'lawyer-cn' || snapshot.version !== item.version) throw new Error(`History snapshot mismatch: ${item.path}`);
}
const templateBytes = await fs.readFile(path.join(root, 'resources/legal-forms/sale-contract/complaint-template.docx'));
if (sha256(templateBytes) !== templateMetadata.templateSha256) throw new Error('Copied official DOCX template hash does not match its source metadata');
if (seed.schemaVersion !== 1 || !Array.isArray(seed.cases) || !seed.cases.length) throw new Error('Case-law seed is empty or invalid');

const declaredFiles = [
  'runtime/engine.js',
  'role-pack.json',
  'workspace.json',
  'executions.json',
  'capabilities.json',
  'host-contract.json',
  'history/releases.json',
  'README.md',
  ...history.versions.filter((item) => !item.bundleBuilt).map((item) => item.path),
  'resources/legal-forms/sale-contract/complaint-template.docx',
  'resources/legal-forms/sale-contract/complaint-template.json',
  'resources/legal-case-law/seed-v1.json',
  'resources/legal-standards-2026.json',
].sort();
const files = [];
for (const relative of declaredFiles) {
  const data = await fs.readFile(path.join(root, relative));
  files.push({ path: relative, size: data.length, sha256: sha256(data) });
}
const manifest = {
  schemaVersion: 1,
  packId: 'lawyer-cn',
  version: rolePack.version,
  releaseId: 'lawyer-cn-2.0.0-source-core-1',
  publisherId: 'myagent-official',
  minHostVersion: '1.4.0',
  hostApiVersion: '1.0.0',
  rolePack,
  runtime: {
    kind: 'quickjs',
    apiVersion: '1.0.0',
    entry: 'runtime/engine.js',
    memoryBytes: 64 * 1024 * 1024,
    timeoutMs: 30_000,
    maxOutputBytes: 8 * 1024 * 1024,
  },
  workspace,
  executions,
  capabilities,
  files,
};
await fs.writeFile(path.join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ ok: true, entry: manifest.runtime.entry, engineBytes: files.find((file) => file.path === manifest.runtime.entry)?.size, version: manifest.version, declaredFiles: files.length, historicalSnapshots: history.versions.length - 1, signing: 'unsigned-source-manifest' }, null, 2));
