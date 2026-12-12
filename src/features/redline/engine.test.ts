import { describe, expect, it } from 'vitest';
import type { SemanticDocument } from '../semanticDiff/types';
import { buildRedlineReport } from './engine';
import { redlineFixtureDocument } from './fixtures';

describe('multi-version redline engine', () => {
  it('compares adjacent versions in order and detects a three-version reversion with sources', () => {
    const report = buildRedlineReport([
      redlineFixtureDocument('/tmp/contract-v1.md', '第一条 价款100元。', 7),
      redlineFixtureDocument('/tmp/contract-v2.md', '第一条 价款120元。', 8),
      redlineFixtureDocument('/tmp/contract-v3.md', '第一条 价款100元。', 9),
    ]);

    expect(report.versions.map((version) => version.label)).toEqual(['V1', 'V2', 'V3']);
    expect(report.comparisons).toHaveLength(2);
    expect(report.comparisons.map((comparison) => [comparison.diff.leftPath, comparison.diff.rightPath])).toEqual([
      ['/tmp/contract-v1.md', '/tmp/contract-v2.md'],
      ['/tmp/contract-v2.md', '/tmp/contract-v3.md'],
    ]);
    expect(report.timeline.map((entry) => entry.versionIndex)).toEqual([0, 1, 2]);
    expect(report.timeline[2]?.reverted).toBeGreaterThan(0);

    const change = report.changes.find((item) => item.kind === 'semantic' && item.reverted);
    expect(change).toBeDefined();
    expect(change?.left?.value).toBe('120元');
    expect(change?.right?.value).toBe('100元');
    expect(change?.reversion).toMatchObject({
      earlierVersionIndex: 0,
      restoredVersionIndex: 2,
      earlierValue: {
        value: '100元',
        anchor: { path: '/tmp/contract-v1.md', line: 7, side: 'left' },
      },
      intermediateValue: {
        value: '120元',
        anchor: { path: '/tmp/contract-v2.md', line: 8 },
      },
      restoredValue: {
        value: '100元',
        anchor: { path: '/tmp/contract-v3.md', line: 9, side: 'right' },
      },
    });
    expect(report.revertedChangeIds).toContain(change?.id);
    expect(report.reversions.some((item) => item.changeId === change?.id)).toBe(true);
    expect(report.clauseSummaries[0]?.revertedChanges).toBeGreaterThan(0);
  });

  it('retains table-cell and deletion/re-addition locations for manual review', () => {
    const base = {
      segments: [],
      tables: [{ sheet: '价格表', rows: [[{ value: '项目', cell: 'A1', line: 2 }, { value: '金额', cell: 'B1', line: 2 }], [{ value: '设备', cell: 'A2', line: 3 }, { value: '100元', cell: 'B2', line: 3 }]] }],
    };
    const changed = {
      segments: [],
      tables: [{ sheet: '价格表', rows: [[{ value: '项目', cell: 'A1', line: 2 }, { value: '金额', cell: 'B1', line: 2 }], [{ value: '设备', cell: 'A2', line: 3 }, { value: '150元', cell: 'B2', line: 3 }]] }],
    };
    const report = buildRedlineReport([
      { ...base, path: '/tmp/v1.xlsx' },
      { ...changed, path: '/tmp/v2.xlsx' },
      { ...base, path: '/tmp/v3.xlsx' },
    ]);
    const restored = report.changes.find((change) => change.kind === 'table-cell' && change.reverted);
    expect(restored?.key).toBe('table:价格表|cell:B2');
    expect(restored?.reversion?.earlierValue.anchor).toMatchObject({ path: '/tmp/v1.xlsx', sheet: '价格表', cell: 'B2', line: 3 });
    expect(restored?.reversion?.restoredValue.anchor).toMatchObject({ path: '/tmp/v3.xlsx', sheet: '价格表', cell: 'B2', line: 3 });
  });

  it('tracks a clause by title across renumbering and detects the restored value', () => {
    const report = buildRedlineReport([
      { path: '/tmp/v1.md', segments: [{ text: '第一条 付款方式', line: 1 }, { text: '甲方应在10日内支付100元。', line: 2 }] },
      { path: '/tmp/v2.md', segments: [{ text: '第一条 保密条款', line: 1 }, { text: '双方应在30日内保密。', line: 2 }, { text: '第二条 付款方式', line: 3 }, { text: '甲方应在15日内支付120元。', line: 4 }] },
      { path: '/tmp/v3.md', segments: [{ text: '第一条 付款方式', line: 1 }, { text: '甲方应在10日内支付100元。', line: 2 }] },
    ]);
    const restored = report.changes.find((change) => change.kind === 'semantic' && change.category === 'amount' && change.reverted);
    expect(restored).toBeDefined();
    expect(restored?.clauseKey).toBe('clause:title:付款方式');
    expect(restored?.left?.value).toBe('120元');
    expect(restored?.right?.value).toBe('100元');
    expect(restored?.reversion?.earlierVersionIndex).toBe(0);
  });

  it('enforces the 2–8 version boundary and produces deterministic report ids', () => {
    const two = [redlineFixtureDocument('/tmp/a.md', '第一条 价款100元。'), redlineFixtureDocument('/tmp/b.md', '第一条 价款120元。')];
    expect(buildRedlineReport(two).id).toBe(buildRedlineReport(two).id);
    expect(() => buildRedlineReport([two[0] as SemanticDocument])).toThrow('2–8');
    expect(() => buildRedlineReport(Array.from({ length: 9 }, (_, index) => redlineFixtureDocument(`/tmp/${index}.md`, '内容')))).toThrow('2–8');
  });
});
