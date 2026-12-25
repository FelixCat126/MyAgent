import { app, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildOoxmlTrackChangesDocx, type OoxmlTrackedRevision } from '../utils/ooxmlTrackChanges';
import { sanitizeExportFilename } from '../utils/safeFilename';
import { sanitizeSvgContent } from '../utils/safeSvg';

export { sanitizeSvgContent };

const MAX_ARTIFACT_BYTES = 4 * 1024 * 1024;
const ALLOWED_EXT_MIME = new Map<string, string>([
  ['.svg', 'image/svg+xml'],
  ['.md', 'text/markdown'],
  ['.txt', 'text/plain'],
  ['.json', 'application/json'],
]);

async function writeAtomicBytes(targetPath: string, bytes: Buffer): Promise<void> {
  const tmpPath = `${targetPath}.${randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tmpPath, bytes);
  await fs.rename(tmpPath, targetPath);
}

async function artifactDir(): Promise<string> {
  const dir = path.join(app.getPath('userData'), 'pack-artifacts');
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function savePackRichArtifact(input: {
  name: string;
  content: string;
  kind: 'svg' | 'md' | 'txt' | 'json';
}): Promise<{ ok: true; file: { name: string; path: string; size: number; type: string } } | { ok: false; error: string }> {
  try {
    const ext = `.${input.kind}`;
    const mime = ALLOWED_EXT_MIME.get(ext);
    if (!mime) return { ok: false, error: `不支持的产物类型：${input.kind}` };
    const raw = input.kind === 'svg' ? sanitizeSvgContent(input.content) : String(input.content ?? '');
    const bytes = Buffer.from(raw, 'utf8');
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ARTIFACT_BYTES) {
      return { ok: false, error: '产物大小为空或超过 4MB 安全上限' };
    }
    const base = sanitizeExportFilename(input.name || `pack-output${ext}`).replace(/\.[^.]+$/, '');
    const finalName = `${base}${ext}`;
    const diskName = `${base}-${randomUUID().slice(0, 8)}${ext}`;
    const filePath = path.join(await artifactDir(), diskName);
    await writeAtomicBytes(filePath, bytes);
    return {
      ok: true,
      file: { name: finalName, path: filePath, size: bytes.byteLength, type: mime },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function savePackTrackChangesDocx(input: {
  fileName: string;
  title: string;
  author?: string;
  introParagraphs?: string[];
  revisions: OoxmlTrackedRevision[];
}): Promise<{ ok: true; file: { name: string; path: string; size: number; type: string } } | { ok: false; error: string }> {
  try {
    if (!Array.isArray(input.revisions) || input.revisions.length === 0) {
      return { ok: false, error: '缺少待写入 Word 修订的条款列表' };
    }
    const buffer = buildOoxmlTrackChangesDocx({
      title: input.title || '合同红线修订建议（Word 原生修订版）',
      author: input.author || 'MyAgent 律师包 2.0',
      introParagraphs: input.introParagraphs ?? [
        '本文件包含标准 OOXML Word 原生修订标记（<w:del>/<w:ins>）与批注，可在 Microsoft Word / WPS「审阅」模式下逐条接受或拒绝。',
        '所有修订建议仅供执业律师人工复核，不构成正式法律意见。',
      ],
      revisions: input.revisions,
    });
    const base = sanitizeExportFilename(input.fileName || 'contract-redlines.docx').replace(/\.[^.]+$/, '');
    const finalName = `${base}.docx`;
    const diskName = `${base}-${randomUUID().slice(0, 8)}.docx`;
    const filePath = path.join(await artifactDir(), diskName);
    await writeAtomicBytes(filePath, buffer);
    return {
      ok: true,
      file: {
        name: finalName,
        path: filePath,
        size: buffer.byteLength,
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function registerPackRichArtifactsIpc(): void {
  ipcMain.handle('pack-artifact-save', async (_e, arg: Parameters<typeof savePackRichArtifact>[0]) => savePackRichArtifact(arg));
  ipcMain.handle('pack-track-changes-docx', async (_e, arg: Parameters<typeof savePackTrackChangesDocx>[0]) => savePackTrackChangesDocx(arg));
}
