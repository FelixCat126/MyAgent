// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { KnowledgeSource } from '../../src/types';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>() }));
const search = vi.hoisted(() => vi.fn());
const execute = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('../utils/vectorIndexPersistence', () => ({ searchIndex: search }));
vi.mock('./modelExecution', () => ({ executeModelRequest: execute }));
import './investigation';

const sources: KnowledgeSource[] = [
  { ref: 'K1', id: 'a', path: 'a.md', text: '2026年4月5日，原告提出质量异议。' },
  { ref: 'K1', id: 'b', path: 'b.md', text: '2025年12月8日，被告回复会检查。' },
];

describe('investigation IPC', () => {
  it('merges sources and filters fabricated citations from model analysis', async () => {
    search.mockResolvedValue({ ok: true, hits: sources, meta: { usedChunks: 2, chunkCount: 2 } });
    execute.mockResolvedValue({ content: JSON.stringify({ questions: [{ question: '首次异议时间', query: '质量', status: 'answered', facts: [{ text: '4月5日', sourceRef: 'K1', support: 'support' }, { text: '伪造编号', sourceRef: 'K99', support: 'contradict' }] }] }) });
    const result = await state.handlers.get('investigation:run')!({}, { goal: '设备质量异议最早日期', root: '/tmp', embed: { provider: 'ollama', baseUrl: 'http://localhost', model: 'embed' }, model: { id: 'm', name: 'm' } });
    expect(result.ok).toBe(true);
    expect(result.report.questions[0].facts).toHaveLength(1);
    expect(result.report.sources).toHaveLength(2);
    expect(search).toHaveBeenCalled();
  });

  it('uses a local matrix when no model is supplied', async () => {
    search.mockResolvedValue({ ok: true, hits: sources, meta: { usedChunks: 2, chunkCount: 2 } });
    const result = await state.handlers.get('investigation:run')!({}, { goal: '首次异议', root: '/tmp', embed: { provider: 'ollama', baseUrl: 'http://localhost', model: 'embed' } });
    expect(result.ok).toBe(true);
    expect(result.report.questions[0].status).toBe('partial');
  });
});
