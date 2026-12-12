import { describe, expect, it } from 'vitest';
import { markdownTableStructureErrors } from '../../tests/fixtures';
import { buildEvidenceTimeline } from './evidenceTimeline';
import { buildPatentClaimChart } from './patentClaims';
import { runIpQa } from './qa';
import { renderIpReviewMarkdown } from './report';
import { confirmPatentClaim } from './review';
import { compareTrademarkSigns } from './trademarkComparison';
import type {
  IpEvidenceEvent,
  PatentClaim,
  TrademarkSign,
} from './types';

function patentResult() {
  const selected: PatentClaim = confirmPatentClaim({
    id: 'claim-report',
    patentId: 'CN-REPORT',
    claimNumber: '1',
    text: '一种装置；包括未在对照材料中出现的模块。',
    kind: 'independent',
    source: { id: 'patent-original', quality: 'original', locator: '权利要求1' },
    revision: 1,
  });
  return buildPatentClaimChart({
    patentId: 'CN-REPORT',
    claims: [selected],
    selectedClaimId: selected.id,
    materials: [{
      id: 'ocr-material',
      text: '一种装置',
      revision: 1,
      source: {
        id: 'ocr-scan',
        quality: 'ocr',
        ocr: true,
        truncated: true,
        locator: '扫描件第1页',
        warnings: [{ code: 'source-quality', message: '扫描件边缘缺失，需核对原件。' }],
      },
    }],
  });
}

function trademarkSign(patch: Partial<TrademarkSign> = {}): TrademarkSign {
  return {
    id: 'mark-left',
    text: 'ＡＢＣ',
    revision: 1,
    sources: [{ id: 'mark-source', quality: 'original' }],
    goods: [{
      id: 'goods-left',
      description: '计算机软件',
      classNumber: 9,
      classificationVersion: 'NCL-12-2026',
      sources: [{ id: 'goods-source', quality: 'original' }],
    }],
    image: {
      uri: 'file:///evidence/actual-mark.png',
      mimeType: 'image/png',
      width: 800,
      height: 600,
      byteLength: 8888,
      sha256: 'c'.repeat(64),
      source: { id: 'actual-image', quality: 'original' },
    },
    ...patch,
  };
}

describe('structured QA', () => {
  it('retains source, OCR, truncation and unlocated warnings', () => {
    const result = patentResult();
    const qa = runIpQa({ kind: 'patent', result });
    expect(qa.warnings.map((warning) => warning.code)).toEqual(expect.arrayContaining([
      'ocr',
      'truncation',
      'source-quality',
    ]));
    expect(qa.warnings.some((warning) => warning.message === '扫描件边缘缺失，需核对原件。')).toBe(true);
    expect(qa.issues.map((item) => item.code)).toContain('ELEMENT_UNLOCATED');
    expect(qa.issues.find((item) => item.code === 'ELEMENT_UNLOCATED')?.message).toContain('未定位不等于未具备该特征');
    expect(qa.pendingReviewCount).toBe(2);
  });

  it('merges repeated source ids cautiously without dropping warning flags', () => {
    const selected = confirmPatentClaim({
      id: 'same-source-claim',
      patentId: 'CN-SAME',
      claimNumber: '1',
      text: '一种装置。',
      kind: 'independent',
      source: { id: 'shared-source', quality: 'original' },
      revision: 1,
    });
    const result = buildPatentClaimChart({
      patentId: 'CN-SAME',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [{
        id: 'material',
        text: '一种装置。',
        revision: 1,
        source: { id: 'shared-source', quality: 'ocr', ocr: true, truncated: true },
      }],
    });
    const qa = runIpQa({ kind: 'patent', result });
    expect(qa.sources).toHaveLength(1);
    expect(qa.sources[0]).toMatchObject({ id: 'shared-source', quality: 'ocr', ocr: true, truncated: true });
    expect(qa.warnings.map((warning) => warning.code)).toEqual(expect.arrayContaining([
      'ocr',
      'truncation',
      'source-quality',
    ]));
  });

  it('surfaces ambiguous earliest source-backed assertions', () => {
    const result = buildEvidenceTimeline([
      { id: 'year', workId: 'work', kind: 'creation-claim', occurredAt: '2020', sources: [{ id: 's1', quality: 'original' }], revision: 1 },
      { id: 'month', workId: 'work', kind: 'creation-claim', occurredAt: '2020-06', sources: [{ id: 's2', quality: 'original' }], revision: 1 },
    ]);
    const qa = runIpQa({ kind: 'work', result });
    expect(qa.issues.map((item) => item.code)).toContain('EARLIEST_SOURCE_ASSERTION_AMBIGUOUS');
  });
});

describe('stable Markdown source review report', () => {
  it('renders patent full text, offsets, location limits and all warnings deterministically', () => {
    const input = { kind: 'patent', result: patentResult() } as const;
    const markdown = renderIpReviewMarkdown(input);
    expect(renderIpReviewMarkdown(input)).toBe(markdown);
    expect(markdownTableStructureErrors(markdown)).toEqual([]);
    expect(markdown).toContain('一种装置；包括未在对照材料中出现的模块。');
    expect(markdown).toContain('候选边界数：1');
    expect(markdown).toContain('定位规范化：none');
    expect(markdown).toContain('未定位不等于未具备该特征');
    expect(markdown).toContain('ocr-scan');
    expect(markdown).toContain('扫描件边缘缺失，需核对原件。');
    expect(markdown).toContain('truncation');
    expect(markdown).toContain('OCR 文本');
  });

  it('renders trademark classification versions and actual image metadata', () => {
    const left = trademarkSign();
    const right = trademarkSign({
      id: 'mark-right',
      text: 'abc',
      goods: [{
        id: 'goods-right',
        description: '集成电路',
        classNumber: 9,
        classificationVersion: 'NCL-12-2026',
        sources: [{ id: 'goods-source-right', quality: 'original' }],
      }],
      image: {
        ...left.image!,
        uri: 'file:///evidence/right-mark.jpg',
        mimeType: 'image/jpeg',
        width: 1200,
        height: 600,
        byteLength: 9999,
        sha256: 'd'.repeat(64),
        source: { id: 'right-image', quality: 'original' },
      },
    });
    const markdown = renderIpReviewMarkdown({ kind: 'trademark', result: compareTrademarkSigns(left, right) });
    expect(markdown).toContain('文字相同性：same');
    expect(markdown).toContain('NCL-12-2026');
    expect(markdown).toContain('same-class-intersection');
    expect(markdown).toContain('file:///evidence/actual-mark.png');
    expect(markdown).toContain('file:///evidence/right-mark.jpg');
    expect(markdown).toContain('c'.repeat(64));
    expect(markdown).toContain('d'.repeat(64));
    expect(markdown).toContain('image/png');
    expect(markdown).toContain('image/jpeg');
    expect(markdown).toContain('| 元数据 | 左图样 | 右图样 |\n| --- | --- | --- |');
    expect(markdown).toContain('| 宽 × 高 | 800 × 600 | 1200 × 600 |');
    expect(markdown).toContain('| 字节数 | 8888 | 9999 |');
    expect(markdown).toContain('| 来源 | actual-image | right-image |');
    expect(markdown).not.toContain('| 侧别 | URI | MIME | 宽 | 高 | 字节数 | SHA-256 | 来源 |');
    expect(markdownTableStructureErrors(markdown)).toEqual([]);
    expect(markdown).not.toContain('混淆可能性');
    expect(markdown).not.toContain('注册有效结论');
  });

  it('renders work date conflicts, source exclusions and original date precision', () => {
    const events: IpEvidenceEvent[] = [
      {
        id: 'unsourced-early',
        workId: 'work-report',
        kind: 'creation-claim',
        occurredAt: '2018-01-01',
        sources: [],
        revision: 1,
      },
      {
        id: 'creation-year',
        workId: 'work-report',
        kind: 'creation-claim',
        occurredAt: '2020',
        capturedAt: '2026-01-01T00:00:00Z',
        sources: [{ id: 'work-ocr', quality: 'ocr', ocr: true }],
        revision: 1,
      },
      {
        id: 'creation-conflict',
        workId: 'work-report',
        kind: 'creation-claim',
        occurredAt: '2021-02-03',
        recordedAt: '2026-01-02T00:00:00',
        sources: [{ id: 'work-source-2', quality: 'verified-copy', truncated: true }],
        revision: 1,
      },
    ];
    const result = buildEvidenceTimeline(events);
    const markdown = renderIpReviewMarkdown({ kind: 'work', result });
    expect(markdownTableStructureErrors(markdown)).toEqual([]);
    expect(markdown).toContain('creation-year');
    expect(markdown).toContain('2020（year）');
    expect(markdown).toContain('2021-02-03（day）');
    expect(markdown).toContain('conflict:work-report:creation-claim:');
    expect(markdown).toContain('因无来源而排除：unsourced-early');
    expect(markdown).toContain('missing-timezone');
    expect(markdown).toContain('work-ocr');
    expect(markdown).toContain('truncation');
    expect(markdown).not.toContain('权属成立');
    expect(markdown).not.toContain('实质性相似成立');
  });
});
