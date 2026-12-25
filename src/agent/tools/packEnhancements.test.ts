import { afterEach, describe, expect, it, vi } from 'vitest';
import { unpackPackRichArtifacts } from './packArtifactUnpacker';
import { buildPackSchemaRepairHint, normalizePackExecutionInput } from './packInputNormalizer';
import { clearPackLineageForTests, getPackLineage, recordPackLineage } from './packCheckpointStore';
import { detectCrossPackSynergy, executeCrossPackSynergyDag } from '../crossPackSynergy';
import { evaluateRulepackFreshness } from '../../features/packs/rulepackFreshness';
import { detectAttachmentDomainHint } from '../../features/routing/domainIntentRouter';
import { mapCsvToBenfordPayload, mapCsvToTrialBalancePayload, parseCsvTable } from './tabularPackBridge';
import { sanitizeSvgContent } from '../../../electron/utils/safeSvg';

afterEach(() => {
  vi.restoreAllMocks();
  clearPackLineageForTests();
});

describe('Phase 1-4 pack enhancements', () => {
  it('unpacks SVG plots, long Markdown reports, and generates native Word Track Changes DOCX for lawyer playbook', async () => {
    const saveSpy = vi.fn(async ({ name, kind }: { name: string; content: string; kind: string }) => ({
      ok: true as const,
      file: { name, path: `/tmp/${name}`, size: 128, type: kind === 'svg' ? 'image/svg+xml' : 'text/markdown' },
    }));
    const docxSpy = vi.fn(async ({ fileName }: { fileName: string }) => ({
      ok: true as const,
      file: { name: fileName, path: `/tmp/${fileName}`, size: 4096, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    }));
    (window.electron as unknown as Record<string, unknown>).packArtifactSave = saveSpy;
    (window.electron as unknown as Record<string, unknown>).packTrackChangesDocx = docxSpy;

    const longMd = '# 完整报告\n' + '内容段落。'.repeat(400);
    const out = await unpackPackRichArtifacts({
      packId: 'lawyer-cn',
      executionId: 'pro.contract-playbook-matrix',
      rawResult: {
        output: {
          archetype: 'tech-development',
          stance: 'buyer',
          reportMarkdown: longMd,
          findings: [{ ruleId: 'td-ip', severity: 'high', clauseTopic: 'IP归属', riskDetail: '缺失第859条约定', redlineTemplate: '知识产权归甲方独占享有。', legalBasis: '民法典第859条' }],
          claimTreeSvg: '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
        },
      },
    });
    expect(saveSpy).toHaveBeenCalledTimes(2);
    expect(docxSpy).toHaveBeenCalledTimes(1);
    expect(out.files).toHaveLength(3);
    const serialized = JSON.stringify(out.compactedResult);
    expect(serialized).toContain('完整底稿共');
    expect(serialized).toContain('trackChangesDocxArtifact');
    expect(serialized).not.toContain('<svg');
  });

  it('auto-wraps flat small-model inputs and emits exact repair hints', () => {
    const res = normalizePackExecutionInput('finance-tax-cit-adjustment', {
      entityName: '示例', taxYear: 2026, regime: 'small-low-profit', accountingProfit: 100, operatingRevenue: 1000, totalWages: 200,
    });
    expect(res.normalized).toBe(true);
    expect(res.input).toMatchObject({ action: 'tax-cit-adjustment', cit: { entityName: '示例' } });

    const med = normalizePackExecutionInput('medical-quick-analyze', { binaryOutcomes: [] });
    expect(med.normalized).toBe(true);
    expect(med.input).toMatchObject({ operation: 'run', revision: 1, research: { binaryOutcomes: [] } });
    expect(buildPackSchemaRepairHint('ip-cn-claim-tree')).toContain('ip-cn-claim-tree');
  });

  it('chains multi-turn Matter revision lineage with previousFingerprint', () => {
    const r1 = recordPackLineage({ scopeKey: 'matter-1', packId: 'ip-cn', taskId: 't1', executionId: 'ip-cn-draft-filing', fingerprint: 'fp1', nowMs: 10 });
    const r2 = recordPackLineage({ scopeKey: 'matter-1', packId: 'ip-cn', taskId: 't2', executionId: 'ip-cn-claim-tree', fingerprint: 'fp2', nowMs: 20 });
    expect(r1.revision).toBe(1);
    expect(r2.revision).toBe(2);
    expect(r2.parentTaskId).toBe('t1');
    expect(r2.previousFingerprint).toBe('fp1');
    expect(getPackLineage('matter-1', 'ip-cn')?.taskId).toBe('t2');
  });

  it('activates cross-pack synergy playbooks only when >=2 required packs are mounted', () => {
    expect(detectCrossPackSynergy('这份委托研发合同怎么看专利归属和研发加计扣除', ['lawyer-cn'])).toBeNull();
    const plan = detectCrossPackSynergy('这份委托研发合同怎么看专利归属和研发加计扣除', ['lawyer-cn', 'ip-cn', 'finance-cn']);
    expect(plan?.id).toBe('rd-deal-tri-pack');
    expect(plan?.steps).toHaveLength(3);
  });

  it('flags expired rulepacks and stale LPR snapshots accurately', () => {
    const now = Date.parse('2026-12-25T00:00:00Z');
    expect(evaluateRulepackFreshness({ ruleSetId: 'CN-TAX', effectiveTo: '2026-12-01' }, now)?.status).toBe('expired');
    expect(evaluateRulepackFreshness({ ruleSetId: 'CN-TAX', effectiveTo: '2027-01-10' }, now)?.status).toBe('stale-soon');
    expect(evaluateRulepackFreshness({ ruleSetId: 'CN-LEGAL', lprReference: [{ effectiveDate: '2025-05-20' }] }, now)?.status).toBe('stale-soon');
    expect(evaluateRulepackFreshness({ ruleSetId: 'CN-TAX', effectiveTo: '2027-12-31' }, now)?.status).toBe('fresh');
  });

  it('suggests the right pack based on dropped attachment filenames', () => {
    expect(detectAttachmentDomainHint([{ name: 'cohort_survival.csv' }])?.packId).toBe('medical-research-cn');
    expect(detectAttachmentDomainHint([{ name: 'ledger_2026.xlsx' }])?.packId).toBe('finance-cn');
    expect(detectAttachmentDomainHint([{ name: '主协议MSA.docx' }, { name: '补充协议SOW.pdf' }])?.packId).toBe('lawyer-cn');
    expect(detectAttachmentDomainHint([{ name: '技术交底书.docx' }])?.packId).toBe('ip-cn');
  });

  it('sanitizes XSS vectors from SVG artifacts before persisting', () => {
    const dirty = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><foreignObject><div>x</div></foreignObject><a href="javascript:alert(2)"><rect/></a><image xlink:href="https://evil.example/x.png"/></svg>';
    const clean = sanitizeSvgContent(dirty);
    expect(clean).toContain('<svg');
    expect(clean).not.toMatch(/script|foreignObject|onload|javascript:|https:\/\/evil/i);
    expect(() => sanitizeSvgContent('<html><body>not svg</body></html>')).toThrow();
  });

  it('executes cross-pack synergy DAG deterministically and preserves partial outputs on step failure', async () => {
    const plan = detectCrossPackSynergy('这份委托研发合同怎么看专利归属和研发加计扣除', ['lawyer-cn', 'ip-cn', 'finance-cn'])!;
    const seenPrevLengths: number[] = [];
    const dag = await executeCrossPackSynergyDag(plan, {
      inputsByStep: {},
      runStep: async ({ packId, previousResults }) => {
        seenPrevLengths.push(previousResults.length);
        if (packId === 'ip-cn') return { ok: false, error: '模拟超时' };
        return { ok: true, text: `${packId}-done` };
      },
    });
    expect(seenPrevLengths).toEqual([0, 1, 2]);
    expect(dag.completedCount).toBe(2);
    expect(dag.failedCount).toBe(1);
    expect(dag.summaryMarkdown).toContain('模拟超时');
  });

  it('parses RFC-4180 CSV into Benford and Trial Balance QuickJS payloads directly', () => {
    const parsed = parseCsvTable('科目编码,科目名称,借方,贷方\n"1001","库存现金,总部",1000,0\n4001,实收资本,0,1000\n');
    expect(parsed.rows[0]['科目名称']).toBe('库存现金,总部');
    const tb = mapCsvToTrialBalancePayload('科目编码,科目名称,借方,贷方\n1001,现金,500,0\n4001,资本,0,500');
    expect(tb.trialBalance).toHaveLength(2);
    const benford = mapCsvToBenfordPayload(`金额\n${Array.from({ length: 12 }, (_, i) => (i + 1) * 123).join('\n')}`);
    expect(benford.amounts).toHaveLength(12);
  });

  it('emits real beforeText only for exact-span findings and omits beforeText for missing-clause insertions', async () => {
    const docxSpy = vi.fn(async () => ({
      ok: true as const,
      file: { name: 'r.docx', path: '/tmp/r.docx', size: 1024, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    }));
    (window.electron as unknown as Record<string, unknown>).packTrackChangesDocx = docxSpy;

    await unpackPackRichArtifacts({
      packId: 'lawyer-cn',
      executionId: 'pro.contract-playbook-matrix',
      rawResult: {
        output: {
          archetype: 'tech-development',
          stance: 'buyer',
          findings: [
            { ruleId: 'arb', severity: 'high', clauseTopic: '或裁或审', riskDetail: '无效', redlineTemplate: '仅仲裁', legalBasis: '仲裁法解释7', anchorKind: 'exact-span', anchoredOriginalSpan: '可仲裁或向法院起诉' },
            { ruleId: 'ip', severity: 'high', clauseTopic: 'IP归属', riskDetail: '缺失', redlineTemplate: '归甲方', legalBasis: '民法典859', anchorKind: 'missing-insertion' },
          ],
        },
      },
    });
    const revisions = (docxSpy.mock.calls[0] as unknown as Array<{ revisions: Array<{ beforeText?: string; afterText?: string }> }>)[0].revisions;
    expect(revisions[0].beforeText).toBe('可仲裁或向法院起诉');
    expect(revisions[1].beforeText).toBeUndefined();
    expect(revisions[1].afterText).toBe('归甲方');
  });
});
