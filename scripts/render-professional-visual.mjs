import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOFFICE = '/Applications/LibreOffice.app/Contents/MacOS/soffice';
const DOCUMENT_EXTENSIONS = new Set(['docx', 'xlsx', 'xlsm', 'pdf']);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const relativeToRoot = (target) => path.relative(ROOT, target).split(path.sep).join('/');

function insideRoot(target) {
  const relative = path.relative(ROOT, target);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function safeEntryName(name) {
  return name && !name.startsWith('/') && !name.includes('\\')
    && !name.split('/').some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\0'));
}

async function pdfPages(pdfPath) {
  const { stdout } = await execFileAsync('pdfinfo', [pdfPath], { timeout: 30_000 });
  const pages = Number(stdout.match(/^Pages:\s+(\d+)$/m)?.[1]);
  if (!Number.isSafeInteger(pages) || pages < 1) throw new Error(`无法读取 PDF 页数：${pdfPath}`);
  return pages;
}

async function convertToPdf(inputPath, outputDirectory, profilePath) {
  await fs.mkdir(outputDirectory, { recursive: true });
  await execFileAsync(SOFFICE, [
    '--headless', `-env:UserInstallation=${new URL(`file://${profilePath}`).href}`,
    '--convert-to', 'pdf', '--outdir', outputDirectory, inputPath,
  ], { env: { ...process.env, SAL_USE_VCLPLUGIN: 'mac' }, timeout: 120_000 });
  const expected = path.join(outputDirectory, `${path.basename(inputPath, path.extname(inputPath))}.pdf`);
  const stat = await fs.stat(expected).catch(() => undefined);
  if (!stat?.isFile() || !stat.size) throw new Error(`LibreOffice 未生成有效 PDF：${inputPath}`);
  return expected;
}

async function renderPdf(pdfPath, imageDirectory) {
  const pageCount = await pdfPages(pdfPath);
  await fs.mkdir(imageDirectory, { recursive: true });
  const prefix = path.join(imageDirectory, 'page');
  await execFileAsync('pdftoppm', ['-png', '-r', '144', pdfPath, prefix], { timeout: 120_000 });
  const names = (await fs.readdir(imageDirectory)).filter((name) => /^page-\d+\.png$/.test(name))
    .sort((left, right) => Number(left.match(/\d+/)?.[0]) - Number(right.match(/\d+/)?.[0]));
  if (names.length !== pageCount) throw new Error(`PDF 页面渲染数量不一致：${pdfPath}，pdfinfo=${pageCount}，PNG=${names.length}`);
  const pages = [];
  for (const [index, name] of names.entries()) {
    const imagePath = path.join(imageDirectory, name);
    const bytes = await fs.readFile(imagePath);
    pages.push({ page: index + 1, image: relativeToRoot(imagePath), bytes: bytes.length, sha256: sha256(bytes) });
  }
  return pages;
}

async function main() {
  const reportPath = path.resolve(process.argv[2] ?? '');
  const outputDirectory = path.resolve(process.argv[3] ?? '');
  if (!insideRoot(reportPath) || !insideRoot(outputDirectory) || !relativeToRoot(outputDirectory).startsWith('artifacts/visual/')) {
    throw new Error('报告和视觉输出必须位于仓库内，视觉输出只能使用 artifacts/visual 下的新目录');
  }
  const existing = await fs.readdir(outputDirectory).catch((error) => error.code === 'ENOENT' ? [] : Promise.reject(error));
  if (existing.length) throw new Error(`视觉输出目录必须为空，拒绝覆盖：${outputDirectory}`);
  const report = JSON.parse(await fs.readFile(reportPath, 'utf8'));
  const archives = Object.entries(report.samples ?? {}).filter(([, value]) => typeof value === 'string' && value.toLowerCase().endsWith('.zip'));
  if (!archives.length) throw new Error('巡游报告没有可渲染的 ZIP 成果');
  await fs.mkdir(outputDirectory, { recursive: true });
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    report: relativeToRoot(reportPath),
    render: { dpi: 144, libreOfficeProfile: 'mac', pdfInfo: true, pdftoppm: true },
    archives: [],
    documents: [],
    totalPages: 0,
  };
  for (const [archiveKey, rawArchivePath] of archives) {
    const archivePath = path.resolve(rawArchivePath);
    if (!insideRoot(archivePath)) throw new Error(`成果路径不在仓库内，拒绝生成不可复现 manifest：${archivePath}`);
    const archiveBytes = await fs.readFile(archivePath);
    const archiveRecord = { key: archiveKey, path: relativeToRoot(archivePath), bytes: archiveBytes.length, sha256: sha256(archiveBytes), documents: 0 };
    const entries = unzipSync(archiveBytes);
    const allEntries = Object.entries(entries);
    for (const [entryName] of allEntries) {
      if (!safeEntryName(entryName)) throw new Error(`ZIP 含不安全条目：${entryName}`);
    }
    const documentEntries = allEntries.filter(([entryName]) => DOCUMENT_EXTENSIONS.has(path.extname(entryName).slice(1).toLowerCase()));
    if (!documentEntries.length) {
      manifest.archives.push({ ...archiveRecord, visualStatus: 'no-renderable-documents' });
      continue;
    }
    const extractionRoot = path.join(outputDirectory, 'extracted', archiveKey);
    await fs.mkdir(extractionRoot, { recursive: true });
    let documentIndex = 0;
    for (const [entryName, bytes] of documentEntries) {
      const extension = path.extname(entryName).slice(1).toLowerCase();
      if (!bytes.length || bytes.length > 128 * 1024 * 1024) throw new Error(`文档条目为空或超过 128 MB：${entryName}`);
      documentIndex += 1;
      const sourceName = `${String(documentIndex).padStart(3, '0')}-${path.basename(entryName)}`;
      const sourcePath = path.join(extractionRoot, sourceName);
      await fs.writeFile(sourcePath, bytes, { flag: 'wx' });
      const documentDirectory = path.join(outputDirectory, 'rendered', archiveKey, String(documentIndex).padStart(3, '0'));
      const pdfPath = extension === 'pdf'
        ? sourcePath
        : await convertToPdf(sourcePath, documentDirectory, path.join(outputDirectory, '.lo-profile', archiveKey, String(documentIndex)));
      const pages = await renderPdf(pdfPath, path.join(documentDirectory, 'pages'));
      const pdfBytes = await fs.readFile(pdfPath);
      manifest.documents.push({
        archiveKey, entryName, source: relativeToRoot(sourcePath), sourceBytes: bytes.length, sourceSha256: sha256(bytes),
        pdf: relativeToRoot(pdfPath), pdfSha256: sha256(pdfBytes), pageCount: pages.length, pages,
      });
      archiveRecord.documents += 1;
      manifest.totalPages += pages.length;
    }
    manifest.archives.push(archiveRecord);
  }
  await fs.rm(path.join(outputDirectory, '.lo-profile'), { recursive: true, force: true });
  const manifestPath = path.join(outputDirectory, 'VISUAL_RENDER_MANIFEST.json');
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ ok: true, manifest: relativeToRoot(manifestPath), archives: manifest.archives.length, documents: manifest.documents.length, totalPages: manifest.totalPages }, null, 2));
}

await main();
