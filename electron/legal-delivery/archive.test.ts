import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { sha256Hex } from '../../src/features/legalDelivery/fingerprint';
import { createLegalDeliveryArchive, hashFileSha256, validateArchivePath, verifyFileSha256, verifyManifestHashes } from './archive';

const directories: string[] = [];
async function temporaryDirectory(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'legal-delivery-archive-'));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => fs.rm(directory, { recursive: true, force: true })));
});

describe('legal delivery archive', () => {
  it('streams real ZIP entries and returns verifiable manifest hashes', async () => {
    const directory = await temporaryDirectory();
    const source = path.join(directory, 'source.bin');
    const sourceBytes = Buffer.alloc(200_000, 37);
    await fs.writeFile(source, sourceBytes);
    const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, title: '交付包' }));
    const target = path.join(directory, 'delivery.zip');
    const result = await createLegalDeliveryArchive({
      targetPath: target,
      files: [
        { path: 'evidence/source.bin', sourcePath: source, sha256: sha256Hex(sourceBytes) },
        { path: 'manifest.json', data: manifest },
        { path: 'readme.txt', data: new TextEncoder().encode('律师包') },
      ],
    });

    const archiveBytes = await fs.readFile(target);
    expect(result.path).toBe(target);
    expect(result.size).toBe(archiveBytes.length);
    expect(result.sha256).toBe(sha256Hex(archiveBytes));
    const files = unzipSync(archiveBytes);
    expect(Object.keys(files).sort()).toEqual(['evidence/source.bin', 'manifest.json', 'readme.txt']);
    expect(Buffer.from(files['evidence/source.bin'])).toEqual(sourceBytes);
    expect(Buffer.from(files['manifest.json'])).toEqual(manifest);
    expect(strFromU8(files['readme.txt'])).toBe('律师包');
    expect(result.entries.map(entry => entry.path)).toEqual(['evidence/source.bin', 'manifest.json', 'readme.txt']);
    for (const entry of result.entries) expect(sha256Hex(files[entry.path])).toBe(entry.sha256);
    verifyManifestHashes(result.entries.map(entry => ({ relativePath: entry.path, sha256: entry.sha256 })), files);
    await expect(verifyFileSha256(source, sha256Hex(sourceBytes))).resolves.toEqual({ size: sourceBytes.length, sha256: sha256Hex(sourceBytes) });
  });

  it('rejects traversal, absolute paths, backslashes and duplicate entries before publishing', async () => {
    const invalid = ['/absolute.pdf', '../escape.pdf', 'a/../../escape.pdf', 'a/../escape.pdf', 'a\\escape.pdf', 'C:/absolute.pdf', 'a//b.pdf', './a.pdf'];
    for (const entryPath of invalid) expect(() => validateArchivePath(entryPath)).toThrow(/路径无效/);
    expect(validateArchivePath('nested/合同.pdf')).toBe('nested/合同.pdf');

    const directory = await temporaryDirectory();
    const target = path.join(directory, 'delivery.zip');
    await expect(createLegalDeliveryArchive({ targetPath: target, files: [{ path: '../escape', data: new Uint8Array([1]) }] })).rejects.toThrow(/路径无效/);
    await expect(createLegalDeliveryArchive({
      targetPath: target,
      files: [{ path: 'same.txt', data: new Uint8Array([1]) }, { path: 'same.txt', data: new Uint8Array([2]) }],
    })).rejects.toThrow(/重复/);
    await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('never overwrites an existing target', async () => {
    const directory = await temporaryDirectory();
    const target = path.join(directory, 'delivery.zip');
    await fs.writeFile(target, 'keep-me', { flag: 'wx' });
    await expect(createLegalDeliveryArchive({ targetPath: target, files: [{ path: 'a.txt', data: new TextEncoder().encode('new') }] }))
      .rejects.toThrow(/拒绝覆盖/);
    expect(await fs.readFile(target, 'utf8')).toBe('keep-me');
  });

  it('detects source and manifest hash mismatches', async () => {
    const directory = await temporaryDirectory();
    const source = path.join(directory, 'source.txt');
    await fs.writeFile(source, 'actual');
    const actualHash = (await hashFileSha256(source)).sha256;
    await expect(verifyFileSha256(source, '0'.repeat(64))).rejects.toThrow(/SHA-256 不匹配/);
    const target = path.join(directory, 'delivery.zip');
    await expect(createLegalDeliveryArchive({ targetPath: target, files: [{ path: 'source.txt', sourcePath: source, sha256: '0'.repeat(64) }] }))
      .rejects.toThrow(/SHA-256 不匹配/);
    await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' });

    const files = { 'source.txt': new TextEncoder().encode('actual') };
    expect(() => verifyManifestHashes([{ relativePath: 'source.txt', sha256: actualHash }], files)).not.toThrow();
    expect(() => verifyManifestHashes([{ relativePath: 'source.txt', sha256: actualHash }], { 'source.txt': new TextEncoder().encode('changed') })).toThrow(/SHA-256 不匹配/);
    expect(() => verifyManifestHashes([{ relativePath: 'source.txt', sha256: actualHash }], {})).toThrow(/SHA-256 不匹配/);
  });
});
