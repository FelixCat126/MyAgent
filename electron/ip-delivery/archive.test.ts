// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import type { IpDeliveryManifest } from '../../src/features/ipCn/api';
import { createIpDeliveryArchive, verifyIpDeliveryArchive } from './archive';
import { sha256 } from './files';

let fixture = '';

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-ip-archive-'));
});

afterEach(async () => {
  await fs.rm(fixture, { recursive: true, force: true });
});

function manifest(bytes: Uint8Array): IpDeliveryManifest {
  return {
    schemaVersion: 1,
    generatorVersion: 'ip-cn-1.0.0',
    kind: 'work',
    generationId: 'generation-test',
    reviewTaskId: 'review-test',
    lineageId: 'lineage-test',
    revision: 1,
    createdAt: 1,
    sourceFingerprint: 'fingerprint-test',
    artifacts: [{
      id: 'generation-test:result.json', kind: 'json', relativePath: 'result.json',
      mimeType: 'application/json', size: bytes.length, sha256: sha256(bytes),
    }],
    sources: [], warnings: [], issues: [],
    disclaimer: '仅交付确定性来源核查成果，不构成侵权、无效、近似、混淆或权属结论。',
  };
}

describe('immutable ip-cn ZIP archive', () => {
  it('is retry-stable, verifies manifest hashes and rejects replacement or tampering', async () => {
    const resultBytes = Buffer.from('{"sources":[{"sha256":"source"}]}');
    const resultPath = path.join(fixture, 'result.json');
    const manifestPath = path.join(fixture, 'manifest.json');
    const archivePath = path.join(fixture, 'delivery.zip');
    await fs.writeFile(resultPath, resultBytes);
    await fs.writeFile(manifestPath, JSON.stringify(manifest(resultBytes)));
    const files = [
      { relativePath: 'result.json', sourcePath: resultPath, sha256: sha256(resultBytes) },
      { relativePath: 'manifest.json', sourcePath: manifestPath },
    ];
    const first = await createIpDeliveryArchive(archivePath, files);
    const second = await createIpDeliveryArchive(archivePath, files);
    expect(second).toEqual(first);
    expect(verifyIpDeliveryArchive(await fs.readFile(archivePath)).artifacts[0].sha256).toBe(sha256(resultBytes));

    await fs.writeFile(resultPath, 'different');
    await expect(createIpDeliveryArchive(archivePath, [
      { relativePath: 'result.json', sourcePath: resultPath },
      { relativePath: 'manifest.json', sourcePath: manifestPath },
    ])).rejects.toThrow('不可变文件');
    expect((await fs.readFile(archivePath)).length).toBe(first.size);

    const tampered = zipSync({ 'result.json': Buffer.from('tampered'), 'manifest.json': await fs.readFile(manifestPath) });
    expect(() => verifyIpDeliveryArchive(tampered)).toThrow('哈希不匹配');
    expect(unzipSync(await fs.readFile(archivePath))['result.json']).toBeDefined();
  });
});
