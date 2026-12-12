// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { buildRedlineReport } from './engine';
import { redlineToDocxBuffer } from './docx';
import { redlineToMarkdown } from './report';
import type { SemanticDocument } from '../semanticDiff/types';

let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-redline-docx-')); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

function document(pathName: string, text: string): SemanticDocument {
  return { path: pathName, segments: [{ text, line: 4 }] };
}

describe('redline DOCX report', () => {
  it('writes a non-empty real DOCX whose OOXML contains visual redline, sources and human decisions', async () => {
    const report = buildRedlineReport([
      document('/tmp/contract-v1.md', '第一条 价款100元。'),
      document('/tmp/contract-v2.md', '第一条 价款120元。'),
      document('/tmp/contract-v3.md', '第一条 价款100元。'),
    ]);
    const reviewed = report.changes.find((change) => change.kind === 'semantic' && change.reverted) || report.changes[0];
    expect(reviewed).toBeDefined();
    const decisions = reviewed ? { [reviewed.id]: { status: 'rejected' as const, note: '人工核验后拒绝', updatedAt: 42 } } : {};
    const bytes = await redlineToDocxBuffer(report, decisions);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    const output = path.join(fixture, 'visual-redline.docx');
    await fs.writeFile(output, bytes);
    expect((await fs.stat(output)).size).toBeGreaterThan(1000);

    const entries = unzipSync(new Uint8Array(await fs.readFile(output)));
    expect(entries['[Content_Types].xml']).toBeDefined();
    expect(entries['word/document.xml']).toBeDefined();
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toContain('w:strike');
    expect(xml).toContain('w:u');
    expect(xml).toContain('C00000');
    expect(xml).toContain('0000CC');
    expect(xml).toContain('人工拒绝');
    expect(xml).toContain('人工核验后拒绝');
    expect(xml).toContain('/tmp/contract-v1.md#L4');
    expect(xml).toContain('/tmp/contract-v3.md#L4');
    expect(xml).toContain('改回早期值');
    expect(xml).toContain('视觉红线');
    expect(xml).not.toMatch(/<w:(?:ins|del)(?:\s|>)/);
  });

  it('also exports Markdown with reversion provenance, review state and adjacent semantic reports', () => {
    const report = buildRedlineReport([
      document('/tmp/v1.md', '第一条 价款100元。'),
      document('/tmp/v2.md', '第一条 价款120元。'),
      document('/tmp/v3.md', '第一条 价款100元。'),
    ]);
    const change = report.changes[0];
    const markdown = redlineToMarkdown(report, change ? { [change.id]: { status: 'accepted', note: '人工确认', updatedAt: 1 } } : {});
    expect(markdown).toContain('早期值（V1）');
    expect(markdown).toContain('/tmp/v1.md#L4');
    expect(markdown).toContain('人工接受');
    expect(markdown).toContain('人工确认');
    expect(markdown).toContain('相邻版本 SemanticDiffResult 原始报告');
    expect(markdown).toContain('文档语义差异与一致性报告');
    expect(markdown).toContain('不是 Word 修订标记');
  });
});
