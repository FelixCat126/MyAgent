// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  PACK_CAPABILITY_LIMITS,
  createVerifiedZip,
  freezeSourceFile,
  publishStaging,
  readStrictTable,
  renderDocumentModel,
} from './index';
import { writeExclusiveBuffer } from './io';
import { resolveRoot } from './paths';

const documentBufferMock = vi.hoisted(() => vi.fn());
vi.mock('../utils/documentBuffer', () => ({ documentBuffer: documentBufferMock }));

const directories: string[] = [];
let root = '';

async function temporaryDirectory(prefix = 'pack-capabilities-'): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  directories.push(directory);
  return fs.realpath(directory);
}

function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

async function realPdfBuffer(): Promise<Buffer> {
  const document = await PDFDocument.create();
  const page = document.addPage([320, 480]);
  const font = await document.embedFont(StandardFonts.Helvetica);
  page.drawText('Real pack capability PDF', { x: 30, y: 420, size: 14, font });
  return Buffer.from(await document.save());
}

beforeEach(async () => {
  root = await temporaryDirectory();
  documentBufferMock.mockReset();
  documentBufferMock.mockImplementation(realPdfBuffer);
});

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

describe('freezeSourceFile', () => {
  it('streams a stable source, returns SHA-256 and never overwrites', async () => {
    const source = path.join(root, 'source.bin');
    const destination = path.join(root, 'frozen', 'source.bin');
    const bytes = Buffer.alloc(200_000, 37);
    await fs.writeFile(source, bytes);

    const result = await freezeSourceFile({ root, path: source, destination });
    expect(result).toEqual({ path: destination, size: bytes.length, sha256: sha256(bytes) });
    expect(await fs.readFile(destination)).toEqual(bytes);

    await fs.writeFile(destination, 'keep-me');
    await expect(freezeSourceFile({ root, path: source, destination })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    expect(await fs.readFile(destination, 'utf8')).toBe('keep-me');
  });
});

describe('readStrictTable', () => {
  it('reads a real XLSX sheet and range through strict readTable', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Data');
    sheet.addRows([
      ['Name', 'Amount'],
      ['Alpha', 12.5],
      ['Beta', 0],
    ]);
    workbook.addWorksheet('Other').addRow(['not selected']);
    const file = path.join(root, 'actual.xlsx');
    await fs.writeFile(file, Buffer.from(await workbook.xlsx.writeBuffer()));

    const result = await readStrictTable({ root, path: file, sheet: 'Data', range: 'A1:B3' });
    expect(result.sheets).toEqual(['Data', 'Other']);
    expect(result.table.sheet).toBe('Data');
    expect(result.table.range).toBe('A1:B3');
    expect(result.table.columns).toEqual(['A', 'B']);
    expect(result.table.rows.map((row) => row.map((cell) => cell.value))).toEqual([
      ['Name', 'Amount'],
      ['Alpha', 12.5],
      ['Beta', 0],
    ]);
    expect(result.table.truncated).toBe(false);
  });
});

describe('renderDocumentModel', () => {
  it('renders real DOCX and Markdown while keeping HTML/script inert', async () => {
    const directory = path.join(root, 'rendered');
    const content = '# 合同标题\n\n<script>globalThis.compromised = true</script>\n\n**正文**';
    const docx = await renderDocumentModel({
      root,
      directory,
      relativePath: 'nested/report.docx',
      model: { format: 'docx', content },
    });
    expect(docx.format).toBe('docx');
    const docxBytes = await fs.readFile(docx.path);
    expect(docxBytes.subarray(0, 2).toString()).toBe('PK');
    const xml = strFromU8(unzipSync(docxBytes)['word/document.xml']);
    expect(xml).toContain('合同标题');
    expect(xml).toContain('&lt;script&gt;');
    expect(xml).not.toContain('<script>');

    const markdown = await renderDocumentModel({
      root,
      directory,
      relativePath: 'notes/readme.markdown',
      model: { format: 'markdown', content },
    });
    expect(await fs.readFile(markdown.path, 'utf8')).toBe(content);
    expect(markdown.sha256).toBe(sha256(Buffer.from(content)));
    expect((globalThis as typeof globalThis & { compromised?: boolean }).compromised).toBeUndefined();
  });

  it('writes a real PDF through documentBuffer with cancellation support', async () => {
    const signal = new AbortController().signal;
    const result = await renderDocumentModel({
      root,
      directory: root,
      relativePath: 'report.pdf',
      model: { format: 'pdf', content: '# PDF title' },
      signal,
    });
    expect(documentBufferMock).toHaveBeenCalledWith({
      format: 'pdf',
      content: '# PDF title',
      defaultBaseName: 'report.pdf',
    }, signal);
    const bytes = await fs.readFile(result.path);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const document = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
    expect(document.getPageCount()).toBe(1);
    expect(result.sha256).toBe(sha256(bytes));
  });

  it('rejects mismatched models, oversized content and existing outputs', async () => {
    await expect(renderDocumentModel({
      root,
      directory: root,
      relativePath: 'report.html',
      model: { format: 'markdown', content: '# no HTML output' },
    })).rejects.toMatchObject({ code: 'INVALID_MODEL' });
    await expect(renderDocumentModel({
      root,
      directory: root,
      relativePath: 'report.docx',
      model: { format: 'pdf', content: '# wrong extension' },
    })).rejects.toMatchObject({ code: 'INVALID_MODEL' });
    await expect(renderDocumentModel({
      root,
      directory: root,
      relativePath: 'large.md',
      model: { format: 'markdown', content: 'x'.repeat(PACK_CAPABILITY_LIMITS.maxDocumentModelBytes + 1) },
    })).rejects.toMatchObject({ code: 'SIZE_LIMIT' });

    const target = path.join(root, 'keep.md');
    await fs.writeFile(target, 'keep-me');
    await expect(renderDocumentModel({
      root,
      directory: root,
      relativePath: 'keep.md',
      model: { format: 'markdown', content: 'replacement' },
    })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    expect(await fs.readFile(target, 'utf8')).toBe('keep-me');
  });
});

describe('createVerifiedZip', () => {
  it('streams real ZIP entries and verifies entry and archive hashes', async () => {
    const binary = Buffer.alloc(200_000, 41);
    const text = Buffer.from('律师包\n第二行');
    await fs.writeFile(path.join(root, 'source.bin'), binary);
    await fs.writeFile(path.join(root, 'readme.txt'), text);

    const result = await createVerifiedZip({
      root,
      directory: path.join(root, 'archives'),
      relativePath: 'nested/delivery.zip',
      files: [
        { path: 'evidence/source.bin', sourcePath: path.join(root, 'source.bin'), sha256: sha256(binary) },
        { path: 'readme.txt', sourcePath: 'readme.txt' },
      ],
    });
    const archiveBytes = await fs.readFile(result.path);
    expect(result.size).toBe(archiveBytes.length);
    expect(result.sha256).toBe(sha256(archiveBytes));
    const entries = unzipSync(archiveBytes);
    expect(Object.keys(entries).sort()).toEqual(['evidence/source.bin', 'readme.txt']);
    expect(Buffer.from(entries['evidence/source.bin'])).toEqual(binary);
    expect(Buffer.from(entries['readme.txt'])).toEqual(text);
    expect(result.entries).toEqual([
      { path: 'evidence/source.bin', size: binary.length, sha256: sha256(binary) },
      { path: 'readme.txt', size: text.length, sha256: sha256(text) },
    ]);

    await expect(createVerifiedZip({
      root,
      directory: path.dirname(result.path),
      relativePath: path.basename(result.path),
      files: [{ path: 'replacement.txt', sourcePath: 'readme.txt' }],
    })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    expect(await fs.readFile(result.path)).toEqual(archiveBytes);
  });

  it('recovers an identical exclusive write explicitly but still rejects different content', async () => {
    const target = path.join(root, 'artifact.txt');
    const bytes = Buffer.from('committed result');
    const first = await writeExclusiveBuffer(await resolveRoot(root), target, bytes, 1024);
    const recovered = await writeExclusiveBuffer(await resolveRoot(root), target, bytes, 1024, undefined, { allowSameContent: true });
    expect(recovered).toEqual(first);
    await expect(writeExclusiveBuffer(await resolveRoot(root), target, Buffer.from('different'), 1024, undefined, { allowSameContent: true }))
      .rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    await expect(writeExclusiveBuffer(await resolveRoot(root), target, bytes, 1024))
      .rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
  });

  it('recovers an identical ZIP when explicitly requested and rejects different bytes', async () => {
    await fs.writeFile(path.join(root, 'source.txt'), 'stable source');
    const input = {
      root,
      directory: root,
      relativePath: 'recoverable.zip',
      files: [{ path: 'source.txt', sourcePath: 'source.txt' }],
      allowSameContent: true,
    } as const;
    const first = await createVerifiedZip(input);
    const recovered = await createVerifiedZip(input);
    expect(recovered).toEqual(first);
    await expect(createVerifiedZip({
      ...input,
      files: [{ path: 'renamed.txt', sourcePath: 'source.txt' }],
    })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    expect(await fs.readFile(path.join(root, 'recoverable.zip'))).toEqual(await fs.readFile(first.path));
  });

  it('rejects unsafe entries, wrong hashes and sources outside root before publishing', async () => {
    const outside = await temporaryDirectory('pack-capabilities-outside-');
    await fs.writeFile(path.join(outside, 'secret.txt'), 'secret');
    await fs.writeFile(path.join(root, 'source.txt'), 'actual');
    for (const entryPath of ['../escape.txt', '/absolute.txt', 'C:/absolute.txt', 'a\\escape.txt']) {
      await expect(createVerifiedZip({
        root,
        directory: root,
        relativePath: 'invalid.zip',
        files: [{ path: entryPath, sourcePath: 'source.txt' }],
      })).rejects.toThrow();
    }
    await expect(fs.lstat(path.join(root, 'invalid.zip'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(createVerifiedZip({
      root,
      directory: root,
      relativePath: 'outside.zip',
      files: [{ path: 'secret.txt', sourcePath: path.join(outside, 'secret.txt') }],
    })).rejects.toMatchObject({ code: 'PATH_ESCAPE' });
    await expect(createVerifiedZip({
      root,
      directory: root,
      relativePath: 'wrong-hash.zip',
      files: [{ path: 'source.txt', sourcePath: 'source.txt', sha256: '0'.repeat(64) }],
    })).rejects.toMatchObject({ code: 'HASH_MISMATCH' });
    await expect(fs.lstat(path.join(root, 'wrong-hash.zip'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('publishStaging', () => {
  it('preflights every destination before linking an earlier new file', async () => {
    const staging = path.join(root, 'preflight-staging');
    const final = path.join(root, 'preflight-final');
    await fs.mkdir(staging, { recursive: true });
    await fs.mkdir(final, { recursive: true });
    await fs.writeFile(path.join(staging, 'a-new.txt'), 'must not be left behind');
    await fs.writeFile(path.join(staging, 'z-conflict.txt'), 'replacement');
    await fs.writeFile(path.join(final, 'z-conflict.txt'), 'old bytes');

    await expect(publishStaging({ root, staging, final })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    await expect(fs.lstat(path.join(final, 'a-new.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(final, 'z-conflict.txt'), 'utf8')).toBe('old bytes');
  });

  it('atomically renames only a fully verified new generation and retries after rename I/O failure', async () => {
    const staging = path.join(root, 'atomic-staging');
    const final = path.join(root, 'atomic-final');
    await fs.mkdir(path.join(staging, 'nested'), { recursive: true });
    await fs.writeFile(path.join(staging, 'a.txt'), 'alpha');
    await fs.writeFile(path.join(staging, 'nested', 'b.txt'), 'beta');
    const renameSpy = vi.spyOn(fs, 'rename');
    let inspectedTemporary = false;
    renameSpy.mockImplementationOnce(async (temporary, destination) => {
      expect(destination).toBe(final);
      expect(await fs.readFile(path.join(String(temporary), 'a.txt'), 'utf8')).toBe('alpha');
      expect(await fs.readFile(path.join(String(temporary), 'nested', 'b.txt'), 'utf8')).toBe('beta');
      await expect(fs.lstat(final)).rejects.toMatchObject({ code: 'ENOENT' });
      inspectedTemporary = true;
      throw Object.assign(new Error('synthetic rename I/O failure'), { code: 'EIO' });
    });
    try {
      await expect(publishStaging({ root, staging, final })).rejects.toMatchObject({ code: 'EIO' });
    } finally {
      renameSpy.mockRestore();
    }
    expect(inspectedTemporary).toBe(true);
    await expect(fs.lstat(final)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await fs.readdir(root)).filter((name) => name.startsWith('.publish-'))).toEqual([]);

    const first = await publishStaging({ root, staging, final });
    expect(first.entries.map((entry) => entry.path)).toEqual(['a.txt', 'nested/b.txt']);
    await expect(publishStaging({ root, staging, final })).resolves.toEqual(first);
  });

  it('rolls back only newly linked files after existing-generation I/O failure and preserves old files on retry', async () => {
    const staging = path.join(root, 'rollback-staging');
    const final = path.join(root, 'rollback-final');
    await fs.mkdir(staging, { recursive: true });
    await fs.mkdir(final, { recursive: true });
    await fs.writeFile(path.join(staging, 'a-new.txt'), 'new alpha');
    await fs.writeFile(path.join(staging, 'm-existing.txt'), 'old same');
    await fs.writeFile(path.join(staging, 'z-new.txt'), 'new zulu');
    await fs.writeFile(path.join(final, 'm-existing.txt'), 'old same');
    await fs.writeFile(path.join(final, 'old-only.txt'), 'untouched history');
    const link = fs.link.bind(fs);
    const linkSpy = vi.spyOn(fs, 'link');
    let attempted = 0;
    linkSpy.mockImplementation(async (source, destination) => {
      attempted += 1;
      if (attempted === 2) throw Object.assign(new Error('synthetic link I/O failure'), { code: 'EIO' });
      return link(source, destination);
    });
    try {
      await expect(publishStaging({ root, staging, final, existingGeneration: 'merge' })).rejects.toMatchObject({ code: 'EIO' });
    } finally {
      linkSpy.mockRestore();
    }
    await expect(fs.lstat(path.join(final, 'a-new.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.lstat(path.join(final, 'z-new.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(final, 'm-existing.txt'), 'utf8')).toBe('old same');
    expect(await fs.readFile(path.join(final, 'old-only.txt'), 'utf8')).toBe('untouched history');

    const recovered = await publishStaging({ root, staging, final, existingGeneration: 'merge' });
    expect(await fs.readFile(path.join(final, 'a-new.txt'), 'utf8')).toBe('new alpha');
    expect(await fs.readFile(path.join(final, 'z-new.txt'), 'utf8')).toBe('new zulu');
    expect(await fs.readFile(path.join(final, 'old-only.txt'), 'utf8')).toBe('untouched history');
    await expect(publishStaging({ root, staging, final, existingGeneration: 'merge' })).resolves.toEqual(recovered);
  });

  it('reuses only a complete byte-identical generation inventory and never merges changed content', async () => {
    for (const kind of ['extra', 'missing', 'renamed', 'changed', 'extra-existing'] as const) {
      const staging = path.join(root, `strict-${kind}-staging`);
      const final = path.join(root, `strict-${kind}-final`);
      await fs.mkdir(path.join(staging, 'nested'), { recursive: true });
      await fs.writeFile(path.join(staging, 'nested', 'a.txt'), 'alpha');
      await fs.writeFile(path.join(staging, 'b.txt'), 'beta');
      const first = await publishStaging({ root, staging, final });
      if (kind === 'extra') await fs.writeFile(path.join(staging, 'extra.txt'), 'new');
      if (kind === 'missing') await fs.rm(path.join(staging, 'b.txt'));
      if (kind === 'renamed') await fs.rename(path.join(staging, 'b.txt'), path.join(staging, 'renamed.txt'));
      if (kind === 'changed') {
        const replacement = path.join(staging, 'nested', 'replacement.txt');
        await fs.writeFile(replacement, 'changed');
        await fs.rename(replacement, path.join(staging, 'nested', 'a.txt'));
      }
      if (kind === 'extra-existing') await fs.writeFile(path.join(final, 'old-only.txt'), 'old');
      await expect(publishStaging({ root, staging, final })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
      expect(await fs.readFile(path.join(final, 'nested', 'a.txt'), 'utf8')).toBe('alpha');
      expect(await fs.readFile(path.join(final, 'b.txt'), 'utf8')).toBe('beta');
      for (const entry of first.entries) {
        expect(sha256(await fs.readFile(path.join(final, entry.path)))).toBe(entry.sha256);
      }
      if (kind === 'extra') await expect(fs.lstat(path.join(final, 'extra.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
      if (kind === 'renamed') await expect(fs.lstat(path.join(final, 'renamed.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
      if (kind === 'extra-existing') expect(await fs.readFile(path.join(final, 'old-only.txt'), 'utf8')).toBe('old');
    }
  });

  it('publishes immutable files, supports identical retries and rejects replacement', async () => {
    const staging = path.join(root, 'staging');
    const final = path.join(root, 'final');
    await fs.mkdir(path.join(staging, 'nested'), { recursive: true });
    await fs.writeFile(path.join(staging, 'nested', 'a.txt'), 'alpha');
    await fs.writeFile(path.join(staging, 'b.bin'), Buffer.from([1, 2, 3]));

    const result = await publishStaging({ root, staging, final });
    expect(result.size).toBe(8);
    expect(result.entries.map((entry) => entry.path)).toEqual(['b.bin', 'nested/a.txt']);
    expect(await fs.readFile(path.join(final, 'nested', 'a.txt'), 'utf8')).toBe('alpha');
    for (const entry of result.entries) {
      expect(sha256(await fs.readFile(path.join(final, entry.path)))).toBe(entry.sha256);
    }
    await expect(publishStaging({ root, staging, final })).resolves.toEqual(result);

    const replacement = path.join(staging, 'nested', 'replacement.txt');
    await fs.writeFile(replacement, 'different');
    await fs.rename(replacement, path.join(staging, 'nested', 'a.txt'));
    await expect(publishStaging({ root, staging, final })).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });
    expect(await fs.readFile(path.join(final, 'nested', 'a.txt'), 'utf8')).toBe('alpha');
  });
});

describe('shared capability boundaries', () => {
  it('rejects traversal and absolute relativePath values without creating outside files', async () => {
    const outside = await temporaryDirectory('pack-capabilities-outside-');
    const outsideOutput = path.join(outside, 'escape.md');
    for (const relativePath of ['../escape.md', outsideOutput, 'C:/escape.md', 'a\\escape.md']) {
      await expect(renderDocumentModel({
        root,
        directory: root,
        relativePath,
        model: { format: 'markdown', content: 'must stay inside' },
      })).rejects.toThrow();
    }
    await expect(fs.lstat(outsideOutput)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(freezeSourceFile({
      root,
      path: path.join(outside, 'missing.txt'),
      destination: path.join(root, 'copy.txt'),
    })).rejects.toMatchObject({ code: 'PATH_ESCAPE' });
  });

  it('rejects symlink sources, output directories and staging directories', async () => {
    const outside = await temporaryDirectory('pack-capabilities-outside-');
    await fs.writeFile(path.join(outside, 'source.txt'), 'secret');
    await fs.symlink(outside, path.join(root, 'link'));

    await expect(freezeSourceFile({
      root,
      path: path.join(root, 'link', 'source.txt'),
      destination: path.join(root, 'frozen.txt'),
    })).rejects.toMatchObject({ code: 'PATH_SYMLINK' });
    await expect(renderDocumentModel({
      root,
      directory: path.join(root, 'link'),
      relativePath: 'escape.md',
      model: { format: 'markdown', content: 'no' },
    })).rejects.toMatchObject({ code: 'PATH_SYMLINK' });
    await expect(publishStaging({
      root,
      staging: path.join(root, 'link'),
      final: path.join(root, 'published'),
    })).rejects.toMatchObject({ code: 'PATH_SYMLINK' });
    await expect(fs.lstat(path.join(outside, 'escape.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('honors pre-aborted signals before touching the filesystem', async () => {
    const controller = new AbortController();
    controller.abort();
    const signal = controller.signal;
    const calls = [
      () => freezeSourceFile({ root, path: 'source', destination: 'destination', signal }),
      () => readStrictTable({ root, path: 'table.xlsx', signal }),
      () => renderDocumentModel({ root, directory: root, relativePath: 'a.md', model: { format: 'markdown', content: 'a' }, signal }),
      () => createVerifiedZip({ root, directory: root, relativePath: 'a.zip', files: [], signal }),
      () => publishStaging({ root, staging: 'staging', final: 'final', signal }),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('does not leave a rendered file when PDF generation is aborted', async () => {
    const controller = new AbortController();
    documentBufferMock.mockImplementation(async () => {
      const bytes = await realPdfBuffer();
      controller.abort();
      return bytes;
    });
    await expect(renderDocumentModel({
      root,
      directory: root,
      relativePath: 'aborted.pdf',
      model: { format: 'pdf', content: '# abort' },
      signal: controller.signal,
    })).rejects.toMatchObject({ code: 'ABORTED' });
    await expect(fs.lstat(path.join(root, 'aborted.pdf'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
