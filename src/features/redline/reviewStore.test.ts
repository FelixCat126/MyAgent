import { beforeEach, describe, expect, it } from 'vitest';
import { flushZustandFilePersist } from '../../utils/zustandFileStorage';
import { buildRedlineReport } from './engine';
import { redlineFixtureDocument } from './fixtures';
import {
  getReviewDecision,
  REDLINE_REVIEW_STORAGE_KEY,
  summarizeReviewDecisions,
  useRedlineReviewStore,
} from './reviewStore';

describe('redline human review store', () => {
  beforeEach(() => {
    useRedlineReviewStore.setState({ decisions: {} });
  });

  it('keeps every new change pending and never auto-accepts after notes or reruns', () => {
    const documents = [
      redlineFixtureDocument('/tmp/v1.md', '第一条 价款100元。'),
      redlineFixtureDocument('/tmp/v2.md', '第一条 价款120元。'),
      redlineFixtureDocument('/tmp/v3.md', '第一条 价款100元。'),
    ];
    const report = buildRedlineReport(documents);
    const first = report.changes[0];
    const second = report.changes[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) return;

    expect(getReviewDecision(undefined, first.id).status).toBe('pending');
    useRedlineReviewStore.getState().setDecision(report.id, first.id, 'accepted', '', 10);
    useRedlineReviewStore.getState().setDecision(report.id, second.id, 'rejected', '', 11);
    useRedlineReviewStore.getState().setNote(report.id, first.id, '人工核对原合同', 12);
    const rerun = buildRedlineReport(documents);
    const decisions = useRedlineReviewStore.getState().decisions[rerun.id];

    expect(rerun.id).toBe(report.id);
    expect(getReviewDecision(decisions, first.id)).toMatchObject({ status: 'accepted', note: '人工核对原合同', updatedAt: 12 });
    expect(getReviewDecision(decisions, second.id).status).toBe('rejected');
    expect(summarizeReviewDecisions(report.changes.map((change) => change.id), decisions)).toMatchObject({ accepted: 1, rejected: 1 });
    expect(report.changes.filter((change) => ![first.id, second.id].includes(change.id)).every((change) => getReviewDecision(decisions, change.id).status === 'pending')).toBe(true);
  });

  it('persists explicit human status and note through the repository storage', async () => {
    useRedlineReviewStore.getState().setDecision('report-persist', 'change-persist', 'note', '保留人工说明', 123);
    await flushZustandFilePersist();
    const raw = window.electron.persistGetSync(REDLINE_REVIEW_STORAGE_KEY);
    expect(raw).toContain('change-persist');
    expect(raw).toContain('保留人工说明');
    await useRedlineReviewStore.persist.rehydrate();
    expect(getReviewDecision(useRedlineReviewStore.getState().decisions['report-persist'], 'change-persist')).toMatchObject({ status: 'note', note: '保留人工说明', updatedAt: 123 });
  });
});
