import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.cwd();
const assetsDir = path.join(root, 'dist', 'assets');
if (!fs.existsSync(assetsDir)) throw new Error('dist/assets 不存在，请先运行 npm run build');
const files = fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js')).sort();
const assets = files.map((name) => {
  const bytes = fs.readFileSync(path.join(assetsDir, name));
  return { name, bytes: bytes.length, gzipBytes: gzipSync(bytes).length };
});
const initial = assets.find((asset) => /^index-.*\.js$/.test(asset.name));
if (!initial) throw new Error('未找到首屏 index JS');
const report = {
  measuredAt: new Date().toISOString(),
  initial,
  lazyChunks: assets.filter((asset) => asset !== initial).map((asset) => ({ name: asset.name, bytes: asset.bytes, gzipBytes: asset.gzipBytes })),
  electronMainBytes: fs.existsSync(path.join(root, 'dist-electron', 'main.js')) ? fs.statSync(path.join(root, 'dist-electron', 'main.js')).size : null,
  requiredArtifacts: ['main.js', 'documentAnalysisWorker.js'].map((name) => {
    const file = path.join(root, 'dist-electron', name);
    return { name, bytes: fs.existsSync(file) ? fs.statSync(file).size : 0 };
  }),
  budgets: { initialBytes: 1_100_000, initialGzipBytes: 360_000, lazyChunkBytes: 600_000, electronMainBytes: 2_000_000 },
};
console.log(JSON.stringify(report, null, 2));
if (initial.bytes > report.budgets.initialBytes || initial.gzipBytes > report.budgets.initialGzipBytes) {
  throw new Error(`首屏 JS 超出预算：${initial.bytes} bytes / gzip ${initial.gzipBytes} bytes`);
}
for (const artifact of report.requiredArtifacts) if (!artifact.bytes) throw new Error(`缺少必要构建产物：${artifact.name}`);
for (const chunk of report.lazyChunks) if (chunk.bytes > report.budgets.lazyChunkBytes) throw new Error(`懒加载块过大：${chunk.name} ${chunk.bytes} bytes`);
if (report.electronMainBytes > report.budgets.electronMainBytes) throw new Error(`Electron 主进程包超出预算：${report.electronMainBytes} bytes`);
