// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>() }));
const read = vi.hoisted(() => vi.fn());
const compare = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) }, dialog: { showOpenDialog: vi.fn() } }));
vi.mock('./semanticDocument', () => ({ readSemanticDocument: read }));
vi.mock('./documentAnalysisWorker', () => ({ compareSemanticDocumentsInWorker: compare }));
import './semanticDiff';

beforeEach(() => { read.mockReset(); compare.mockReset(); });

describe('semantic diff IPC', () => {
  it('reads both sides independently and returns the structured result', async () => {
    read.mockImplementation(async (filePath, side) => ({ path: filePath, segments: [{ text: side, line: 1 }] }));
    compare.mockReturnValue({ summary: { semanticChanges: 1 } });
    const response = await state.handlers.get('semantic-diff:compare')!({}, { leftPath: '/tmp/old.md', rightPath: '/tmp/new.md', requestId: 'diff-1' });
    expect(response).toMatchObject({ ok: true, result: { summary: { semanticChanges: 1 } }, left: { path: '/tmp/old.md' }, right: { path: '/tmp/new.md' } });
    expect(read).toHaveBeenNthCalledWith(1, '/tmp/old.md', 'left', expect.any(AbortSignal));
    expect(read).toHaveBeenNthCalledWith(2, '/tmp/new.md', 'right', expect.any(AbortSignal));
  });

  it('cancels an active document analysis', async () => {
    read.mockImplementation((_path, _side, signal: AbortSignal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('DOCUMENT_CANCELED')), { once: true });
    }));
    const pending = state.handlers.get('semantic-diff:compare')!({}, { leftPath: '/tmp/old.pdf', rightPath: '/tmp/new.pdf', requestId: 'diff-cancel' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await state.handlers.get('semantic-diff:cancel')!({}, 'diff-cancel')).toEqual({ ok: true });
    expect(await pending).toEqual({ ok: false, error: '语义比较已取消' });
  });
});
