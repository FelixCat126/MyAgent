import { deepStrictEqual } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const entry = path.join(root, 'engine.ts');
const manifestPath = path.join(root, 'pack.json');

await fs.mkdir(dist, { recursive: true });

await build({
  entryPoints: [entry],
  outfile: path.join(dist, 'engine.js'),
  bundle: true,
  format: 'iife',
  platform: 'neutral',
  target: ['es2020'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
});

// Compile declarative TypeScript sources as data for manifest generation.
// They have no runtime dependencies and are never included as pack JS files.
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

const [roleModule, workspaceModule, executionsModule] = await Promise.all([
  importDeclaration('role-pack-source.ts'),
  importDeclaration('workspace.ts'),
  importDeclaration('executions.ts'),
]);
const workspace = workspaceModule.FINANCE_CN_WORKSPACE;
const executions = executionsModule.FINANCE_CN_EXECUTIONS;

const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
manifest.rolePack = roleModule.FINANCE_CN_ROLE_PACK;
manifest.workspace = workspace;
manifest.executions = executions;
const includedPaths = [manifest.runtime.entry, 'rules/structural-close-policy.json', 'rules/tax-policy-2026.json'];
manifest.files = [];
for (const relativePath of includedPaths) {
  const bytes = await fs.readFile(path.join(root, relativePath));
  manifest.files.push({
    path: relativePath,
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
}
const engineBytes = await fs.readFile(path.join(root, manifest.runtime.entry));

const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
await fs.writeFile(manifestPath, serialized);
const writtenManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
deepStrictEqual(writtenManifest.workspace, workspace, 'pack.json workspace must come from workspace.ts');
deepStrictEqual(writtenManifest.executions, executions, 'pack.json executions must come from executions.ts');
// Release tooling can consume this manifest beside the runtime. This JSON is not
// an additional archive member; manifest.files exactly describes the pack ZIP.
await fs.writeFile(path.join(dist, 'finance-cn.manifest.json'), serialized);
console.log(`Built ${manifest.runtime.entry} (${engineBytes.byteLength} bytes)`);
