import { describe, expect, it } from 'vitest';
import { buildMatterPromptContext, collectCrossDocumentAlerts } from './matterContextBuilder';
import type { Matter } from './types';
import type { RuntimeTask } from '../runtime/api';
import type { RedlineReport } from '../redline/types';

describe('matterContextBuilder', () => {
  const matter: Matter = {
    id: 'matter-01',
    title: '星辰科技专利侵权纠纷案',
    kind: 'case',
    status: 'active',
    description: '涉及液冷板结构发明专利侵权与违约金核对',
    createdAt: 1000,
    updatedAt: 2000,
  };

  const tasks: RuntimeTask[] = [
    {
      id: 't1',
      kind: 'professional-pack',
      title: '专利权利要求形式审查',
      status: 'completed',
      workspaceId: 'matter-01',
      origin: { packId: 'ip-cn', version: '2.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
      createdAt: 1000,
      updatedAt: 2000,
      steps: [],
    },
    {
      id: 't2',
      kind: 'professional-pack',
      title: '违约金与诉讼时效核验',
      status: 'awaiting_action',
      workspaceId: 'matter-01',
      createdAt: 1500,
      updatedAt: 2500,
      steps: [],
      error: '待律师确认起算日',
    },
  ];

  const redlineReports = [
    {
      id: 'rep-1',
      generatedAt: '2026-12-13T10:00:00.000Z',
      changes: [
        {
          id: 'c1',
          kind: 'clause',
          label: '第 8 条 违约责任',
          clauseTitle: '第 8 条 违约责任',
          changeType: 'modified',
          reverted: false,
          left: { value: '违约金 5%' },
          right: { value: '违约金 20%' },
        },
      ],
    },
  ] as unknown as RedlineReport[];

  it('aggregates cross-document redline & pack alerts and builds bounded Matter prompt context', () => {
    const alerts = collectCrossDocumentAlerts({ matterId: 'matter-01', tasks, redlineReports });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].source).toBe('redline');
    expect(alerts[1].source).toBe('professional-pack');

    const ctx = buildMatterPromptContext({ matter, tasks, redlineReports, maxChars: 2000 });
    expect(ctx.matterName).toBe('星辰科技专利侵权纠纷案');
    expect(ctx.alertCount).toBe(2);
    expect(ctx.markdown).toContain('[ip-cn@2.0.0] 专利权利要求形式审查');
    expect(ctx.markdown).toContain('第 8 条 违约责任');
    expect(ctx.truncated).toBe(false);
  });
});
