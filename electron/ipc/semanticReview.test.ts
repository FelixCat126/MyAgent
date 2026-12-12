// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelConfig } from '../../src/types/model';
import type { SemanticReviewRunRequest } from '../../src/features/semanticReview/types';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>() }));
const execute = vi.hoisted(() => vi.fn());
const saveDialog = vi.hoisted(() => vi.fn());
const writeFile = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) }, dialog: { showSaveDialog: saveDialog } }));
vi.mock('node:fs/promises', () => ({ default: { writeFile } }));
vi.mock('./modelExecution', () => ({ executeModelRequest: execute }));
vi.mock('./model', () => ({ callModelRequest: vi.fn() }));
import './semanticReview';

function request(): SemanticReviewRunRequest {
  const leftText = '第一条 甲方应支付人民币一千元。';
  const rightText = '第一条 甲方应支付人民币1000元。';
  const change = {
    id: 'change-ipc', clauseId: 'clause-ipc', category: 'amount' as const, changeType: 'modified' as const, field: 'payment',
    left: { value: '一千元', anchor: { side: 'left' as const, path: '/tmp/old.md', line: 1, excerpt: leftText } },
    right: { value: '1000元', anchor: { side: 'right' as const, path: '/tmp/new.md', line: 1, excerpt: rightText } }, normalizedLeft: '1000', normalizedRight: '1000',
  };
  return {
    left: { path: '/tmp/old.md', segments: [{ text: leftText }] }, right: { path: '/tmp/new.md', segments: [{ text: rightText }] },
    diff: {
      leftPath: '/tmp/old.md', rightPath: '/tmp/new.md', changes: [change],
      clauses: [{ id: 'clause-ipc', changeType: 'modified', left: { text: leftText, anchor: change.left.anchor }, right: { text: rightText, anchor: change.right.anchor }, changes: [change] }],
      tables: [], files: [], issues: [], warnings: [], incomplete: false,
      summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 1, semanticChanges: 1, tableCellChanges: 0, fileChanges: 0, errors: 0, reviews: 0, warnings: 0 },
      disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
    },
  };
}

beforeEach(() => { execute.mockReset(); saveDialog.mockReset(); writeFile.mockReset(); });

describe('hybrid semantic review IPC', () => {
  it('does not select or call a model when the caller omits it', async () => {
    const result = await state.handlers.get('semantic-review:run')!({}, request());
    expect(result.ok).toBe(true);
    expect(result.review.model).toBeUndefined();
    expect(result.review.suggestions.every((item: { status: string }) => item.status === 'pending')).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('uses only the explicit model, strips invalid evidence and persists human decisions for export', async () => {
    const model = { id: 'local-1', name: 'Local', provider: 'ollama', isLocal: true } as ModelConfig;
    execute.mockResolvedValue({ content: JSON.stringify({ suggestions: [
      { kind: 'amount-basis', title: '有效', rationale: '核对', clauseId: 'clause-ipc', changeId: 'change-ipc', status: 'accepted', citations: [{ side: 'left', excerpt: '人民币一千元' }] },
      { kind: 'amount-basis', title: '伪造', rationale: '丢弃', clauseId: 'clause-ipc', changeId: 'change-ipc', citations: [{ side: 'left', excerpt: '虚构原文' }] },
    ] }) });
    const run = await state.handlers.get('semantic-review:run')!({}, { ...request(), model });
    expect(run.ok).toBe(true);
    expect(execute).toHaveBeenCalledWith(expect.anything(), expect.any(Array), model, expect.objectContaining({ kind: 'judge', temperature: 0 }));
    const generated = run.review.suggestions.filter((item: { source: string }) => item.source === 'model');
    expect(generated).toHaveLength(1);
    expect(generated[0].status).toBe('pending');
    expect(run.review.droppedSuggestions).toBe(1);
    const decided = await state.handlers.get('semantic-review:decide')!({}, { reviewId: run.review.id, suggestionId: generated[0].id, status: 'accepted', note: '人工确认' });
    expect(decided.review.suggestions.find((item: { id: string }) => item.id === generated[0].id).status).toBe('accepted');
    const fetched = await state.handlers.get('semantic-review:get')!({}, run.review.id);
    expect(fetched.review.id).toBe(run.review.id);
    saveDialog.mockResolvedValue({ canceled: false, filePath: '/tmp/semantic-audit.md' });
    const exported = await state.handlers.get('semantic-review:export')!({}, { reviewId: run.review.id, format: 'md' });
    expect(exported).toEqual({ ok: true, path: '/tmp/semantic-audit.md' });
    expect(writeFile).toHaveBeenCalledWith('/tmp/semantic-audit.md', expect.stringContaining('人工接受'), expect.objectContaining({ mode: 0o600 }));
  });
});
