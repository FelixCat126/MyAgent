import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';

const execFileAsync = promisify(execFile);
const LIBREOFFICE = '/Users/Felix/.zcode/cli/plugins/cache/zcode-plugins-official/documents/0.2.9/scripts/zcode_libreoffice.py';
const FORMATS = new Map([['.docx', 'docx'], ['.xlsx', 'xlsx'], ['.pdf', 'pdf']]);
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function packIdFor(fileName) {
  if (fileName.includes('知识')) return 'ip-cn';
  if (fileName.includes('税务')) return 'tax-cn';
  if (fileName.includes('判后') || fileName.includes('律师')) return 'lawyer-cn';
  if (fileName.includes('报关') || fileName.includes('RVC')) return 'customs-trade-cn';
  if (fileName.includes('招投标')) return 'bid-cn';
  if (fileName.includes('法证') || fileName.includes('法务')) return 'forensic-accounting-cn';
  if (fileName.includes('审计')) return 'audit-assurance-cn';
  if (fileName.includes('薪酬')) return 'hr-payroll-cn';
  if (fileName.includes('理赔')) return 'insurance-claims-cn';
  if (fileName.includes('工程') || fileName.includes('造价')) return 'construction-cost-cn';
  if (fileName.includes('个人信息')) return 'compliance-cn';
  if (fileName.includes('财务')) return 'finance-cn';
  return 'unknown-pack';
}

async function main() {
  const args = process.argv.slice(2);
  const outputIndex = args.indexOf('--output');
  if (outputIndex < 0 || !args[outputIndex + 1]) throw new Error('Usage: node visualize-professional-pack-artifacts.mjs --output NEW_DIRECTORY ARCHIVE...');
  const outputRoot = path.resolve(args[outputIndex + 1]);
  const archives = args.filter((_, index) => index !== outputIndex && index !== outputIndex + 1).map((value) => path.resolve(value));
  if (!archives.length) throw new Error('At least one ZIP archive is required');
  await fs.mkdir(outputRoot, { recursive: false });
  const manifest = { outputRoot, archives: [] };

  for (const [archiveIndex, archivePath] of archives.entries()) {
    const archiveBytes = await fs.readFile(archivePath);
    if (archiveBytes.length > MAX_ARCHIVE_BYTES) throw new Error(`Archive exceeds input budget: ${archivePath}`);
    const archiveName = path.basename(archivePath);
    const packId = packIdFor(archiveName);
    const archiveRoot = path.join(outputRoot, `${String(archiveIndex + 1).padStart(2, '0')}-${packId}`);
    const sourceRoot = path.join(archiveRoot, 'source');
    await fs.mkdir(sourceRoot, { recursive: true });
    const entries = unzipSync(archiveBytes);
    const record = { packId, archivePath, archiveSha256: sha256(archiveBytes), artifacts: [] };

    for (const [entryName, bytes] of Object.entries(entries)) {
      const format = FORMATS.get(path.extname(entryName).toLowerCase());
      if (!format) continue;
      if (path.posix.isAbsolute(entryName) || entryName.includes('\\') || entryName.includes('\0')
        || path.posix.normalize(entryName) !== entryName
        || entryName.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
        throw new Error(`Unsafe visual entry name: ${entryName}`);
      }
      if (bytes.length > MAX_ENTRY_BYTES) throw new Error(`Visual entry exceeds budget: ${entryName}`);
      const artifactKey = entryName.slice(0, -path.extname(entryName).length).split('/').join('__');
      const sourcePath = path.join(sourceRoot, entryName);
      await fs.mkdir(path.dirname(sourcePath), { recursive: true });
      await fs.writeFile(sourcePath, bytes, { flag: 'wx' });
      const formatRoot = path.join(archiveRoot, format);
      const pdfRoot = path.join(formatRoot, 'pdf');
      const pagesRoot = path.join(formatRoot, 'pages', artifactKey);
      await fs.mkdir(pdfRoot, { recursive: true });
      await fs.mkdir(pagesRoot, { recursive: true });
      const pdfPath = path.join(pdfRoot, `${artifactKey}.pdf`);
      if (format === 'pdf') {
        await fs.writeFile(pdfPath, bytes, { flag: 'wx' });
      } else {
        await execFileAsync(process.env.ZCODE_PYTHON || 'zcode-python', [LIBREOFFICE, 'run', '--', '--convert-to', 'pdf', '--outdir', pdfRoot, sourcePath], {
          env: { ...process.env, SAL_USE_VCLPLUGIN: 'mac' },
          maxBuffer: 4 * 1024 * 1024,
        });
        await fs.rename(path.join(pdfRoot, `${path.parse(entryName).name}.pdf`), pdfPath);
      }
      const info = await execFileAsync('pdfinfo', [pdfPath], { maxBuffer: 1024 * 1024 });
      const pageCount = Number(info.stdout.match(/^Pages:\s+(\d+)$/m)?.[1]);
      if (!Number.isSafeInteger(pageCount) || pageCount < 1) throw new Error(`Invalid rendered PDF page count: ${pdfPath}`);
      await execFileAsync('pdftoppm', ['-png', '-r', '144', pdfPath, path.join(pagesRoot, 'page')], { maxBuffer: 1024 * 1024 });
      const pages = (await fs.readdir(pagesRoot)).filter((name) => /^page-\d+\.png$/.test(name)).sort().map((name) => path.join(pagesRoot, name));
      if (pages.length !== pageCount) throw new Error(`Rendered page count mismatch: ${pdfPath} (${pages.length}/${pageCount})`);
      record.artifacts.push({ format, entryName, sourcePath, sourceSha256: sha256(bytes), pdfPath, pageCount, pages });
    }
    if (!record.artifacts.length) record.skipped = 'no-docx-xlsx-pdf-artifacts';
    manifest.archives.push(record);
  }
  const manifestPath = path.join(outputRoot, 'VISUAL_MANIFEST.json');
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ ok: true, outputRoot, manifestPath, archives: manifest.archives.length, artifacts: manifest.archives.reduce((sum, item) => sum + item.artifacts.length, 0), pages: manifest.archives.reduce((sum, item) => sum + item.artifacts.reduce((count, artifact) => count + artifact.pageCount, 0), 0) }, null, 2));
}

await main();
