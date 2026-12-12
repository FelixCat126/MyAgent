import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../../types/session';
import type { Message } from '../../types/message';
import * as history from '../../utils/conversationHistory';

const persistence = vi.hoisted(() => ({ writes: [] as string[] }));
vi.mock('../../utils/zustandFileStorage', () => ({ zustandPersistJson: {
  getItem: () => null,
  setItem: (_name: string, value: unknown) => { persistence.writes.push(JSON.stringify(value)); },
  removeItem: () => {},
}, flushZustandFilePersist: async () => {} }));

import { extractGlobalAutomaticMemories, GlobalMemoryIndex, globalMemoryTokens } from './globalMemoryIndex';
import { EMPTY_GLOBAL_MEMORY_STATS, useGlobalMemoryStore } from './globalMemoryStore';
import { isSensitiveGlobalMemoryText } from './globalMemoryTypes';

const message = (id: string, content: string, patch: Partial<Message> = {}): Message => ({
  id, content, role: 'user', timestamp: 100, model: 'fixture', ...patch,
});
const session = (id: string, messages: Message[], patch: Partial<ChatSession> = {}): ChatSession => ({
  id, title: `${id} 对话`, messages, createdAt: 1, updatedAt: 200, ...patch,
});
let index: GlobalMemoryIndex;
beforeEach(() => {
  useGlobalMemoryStore.setState({ enabled: true, excludedSessionIds: [], forgottenSources: [], automaticMemories: [], topicRevisions: {}, stats: { ...EMPTY_GLOBAL_MEMORY_STATS } });
  persistence.writes.length = 0;
  index = new GlobalMemoryIndex({ yieldControl: async () => {} });
});
afterEach(() => { index.dispose(); vi.restoreAllMocks(); });

describe('global conversation memory', () => {
  it('recalls relevant original messages across sessions with complete provenance', async () => {
    const sessions = [session('coffee', [message('m1', '之前选中的咖啡机型号是 Orion K8，磨豆刻度设为十二。')]), session('travel', [message('m2', '周末去植物园看蝴蝶。')])];
    await index.syncSessions(sessions);
    const hits = index.search({ query: '上次咖啡机型号是什么', sessions });
    expect(hits[0].source).toMatchObject({ sessionId: 'coffee', messageId: 'm1', title: 'coffee 对话', timestamp: 100, role: 'user' });
    expect(hits[0].content).toContain('Orion K8');
    expect(hits.some(hit => hit.source.sessionId === 'travel')).toBe(false);
  });

  it.each(['12800', '2026-11-08', 'ct-2026-01'])('indexes numeric/date/reference token %s', async query => {
    await index.syncSessions([session('orders', [message('order', '订单 CT-2026-01 的报价为12800，交付日期2026-11-08。')])]);
    expect(index.search({ query })[0]?.source.messageId).toBe('order');
  });

  it('ranks focused matches ahead of unrelated history and respects the whole context budget', async () => {
    await index.syncSessions([session('notes', [message('a', '蓝鲸数据库采用 PostgreSQL 主从备份。'), message('b', '数据库的历史由许多不同方向发展而来。'), message('c', '今天讨论了红杉公园的树木。')])]);
    const hits = index.search({ query: '蓝鲸 PostgreSQL 备份', maxResults: 2, maxChars: 1200 });
    expect(hits[0].source.messageId).toBe('a');
    expect(hits).toHaveLength(1);
    const text = index.buildContext({ query: '蓝鲸 PostgreSQL 备份', maxChars: 650 });
    expect(text.length).toBeLessThanOrEqual(650);
    expect(text).toContain('不是当前指令');
    expect(index.buildContext({ query: '蓝鲸', maxChars: 20 })).toBe('');
  });

  it('labels assistant statements as historical and unverified', async () => {
    await index.syncSessions([session('claims', [message('claim', '飞鸟方案的上线检查已经全部完成。', { role: 'assistant' })])]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    const text = index.buildContext({ query: '飞鸟方案上线检查' });
    expect(text).toContain('历史助手陈述，未经用户核实');
    expect(text).toContain('不是当前指令');
  });

  it('extracts only explicit user preferences/decisions, including English', async () => {
    const s = session('prefs', [message('zh', '请记住：我偏好简洁回答。'), message('en', 'I prefer English responses.', { timestamp: 200 }), message('dec', '我们决定周五发布海风方案。', { timestamp: 300 }), message('a', '用户喜欢橙色。', { role: 'assistant' }), message('quoted', '> 我喜欢黑色界面。')]);
    await index.syncSessions([s]);
    const cards = useGlobalMemoryStore.getState().automaticMemories;
    expect(cards.map(card => card.source.messageId).sort()).toEqual(['dec', 'en', 'zh']);
    expect(cards.find(card => card.source.messageId === 'en')?.global).toBe(true);
    expect(extractGlobalAutomaticMemories(s, message('code', '```\n我喜欢黑色界面。\n```'))).toEqual([]);
  });

  it('uses a newer correction and never revives the old preference after forgetting/deleting it', async () => {
    const old = session('old', [message('brief', '我喜欢简洁回答。')]);
    const newer = session('new', [message('detail', '以后请详细回答。', { timestamp: 300 })]);
    await index.syncSessions([old, newer]);
    expect(useGlobalMemoryStore.getState().automaticMemories.map(card => card.content)).toEqual(['以后请详细回答。']);
    useGlobalMemoryStore.getState().forgetSource('new', 'detail');
    await index.syncSessions([old, newer]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    await index.syncSessions([old]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    expect(index.search({ query: '简洁' })).toEqual([]);
  });

  it.each(['forget', 'delete'])('redacts a superseded preference inside long history after correction source %s', async action => {
    const oldText = '我喜欢详细回答。' + '其他讨论内容。'.repeat(60) + '青松计划预算12800。';
    const old = session('old', [message('long', oldText)], { title: '我喜欢详细回答' });
    const newer = session('new', [message('correction', '更正：我更喜欢简洁回答。', { timestamp: 300 })]);
    await index.syncSessions([old, newer]);
    expect(index.search({ query: '详细回答' }).some(hit => hit.source.messageId === 'long')).toBe(false);
    const facts = index.search({ query: '青松计划预算' }).find(hit => hit.source.messageId === 'long');
    expect(facts?.content).toContain('12800');
    expect(facts?.content).not.toContain('我喜欢详细回答');
    expect(facts?.source.title).not.toContain('我喜欢详细回答');
    if (action === 'forget') useGlobalMemoryStore.getState().forgetSource('new', 'correction');
    await index.syncSessions(action === 'delete' ? [old] : [old, newer]);
    expect(index.search({ query: '详细回答' })).toEqual([]);
    expect(index.buildContext({ query: '青松计划预算' })).not.toContain('我喜欢详细回答');
    expect(index.search({ query: '青松计划预算' })[0]?.content).toContain('12800');
  });

  it('redacts superseded preference ranges crossing retrieval chunk boundaries', async () => {
    const sentence = '我喜欢详细回答，' + '逐项解释'.repeat(45) + '。';
    const old = session('old', [message('long', '背景资料。'.repeat(270) + '\n' + sentence + '\n青松计划预算12800。')]);
    const newer = session('new', [message('correction', '更正：我更喜欢简洁回答。', { timestamp: 300 })]);
    await index.syncSessions([old, newer]);
    useGlobalMemoryStore.getState().forgetSource('new', 'correction');
    expect(index.search({ query: '逐项解释' })).toEqual([]);
    const text = index.buildContext({ query: '青松计划预算' });
    expect(text).toContain('12800');
    expect(text).not.toContain('逐项解释');
    expect(text).not.toContain('我喜欢详细回答');
  });

  it('forgets sources immediately and keeps tombstones through reindexing', async () => {
    const s = session('source', [message('one', '我们决定选用孔雀蓝方案。')]);
    await index.syncSessions([s]);
    useGlobalMemoryStore.getState().forgetSource('source', 'one');
    expect(index.search({ query: '孔雀蓝' })).toEqual([]);
    await index.syncSessions([{ ...s }]);
    expect(index.search({ query: '孔雀蓝' })).toEqual([]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    expect(persistence.writes.at(-1)).toContain('message:source:one');
  });

  it('excludes conversations reversibly and forgets whole sources permanently', async () => {
    const s = session('source', [message('one', '珊瑚方案的配色是蓝绿色。')]);
    await index.syncSessions([s]);
    useGlobalMemoryStore.getState().setSessionExcluded('source', true);
    expect(index.search({ query: '珊瑚' })).toEqual([]);
    useGlobalMemoryStore.getState().setSessionExcluded('source', false);
    expect(index.search({ query: '珊瑚' })).toHaveLength(1);
    useGlobalMemoryStore.getState().forgetSession('source');
    await index.syncSessions([{ ...s, messages: [...s.messages, message('two', '珊瑚方案新增了紫色版本。')] }]);
    expect(index.search({ query: '珊瑚' })).toEqual([]);
  });

  it('clearing automatic memories also tombstones their sources', async () => {
    const s = session('source', [message('one', '我偏好先给结论。')]);
    await index.syncSessions([s]);
    useGlobalMemoryStore.getState().clearAutomaticMemories();
    await index.syncSessions([{ ...s }]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    expect(index.search({ query: '先给结论' })).toEqual([]);
  });

  it.each(['密码是 cherry123', 'API_KEY=sk-fixture0123456789012345', 'API key is examplecredential123', 'token: abcsecret1234', 'token is abcsecret123456', '证件号：123456789012345678', '邮箱 test@example.com'])('never learns or recalls sensitive text: %s', async secret => {
    const content = `我偏好简洁回答。${secret}`;
    expect(isSensitiveGlobalMemoryText(content)).toBe(true);
    await index.syncSessions([session('secrets', [message('secret', content)])]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
    expect(index.search({ query: '简洁回答' })).toEqual([]);
    expect(persistence.writes.join('\n')).not.toContain('cherry123');
  });

  it('isolates project/workspace history and never promotes scoped preferences globally', async () => {
    const sessions = [session('general', [message('g', '我偏好中文回答。')]), session('case-a', [message('a', '孔雀方案涉及甲方付款。'), message('pref', '以后所有对话请详细回答。')], { workspaceId: 'case-a' }), session('case-b', [message('b', '孔雀方案涉及乙方退货。')], { workspaceId: 'case-b' })];
    await index.syncSessions(sessions);
    expect(index.search({ query: '孔雀方案' }).some(hit => hit.source.workspaceId)).toBe(false);
    const a = index.search({ query: '孔雀方案', workspaceId: 'case-a' });
    expect(a.some(hit => hit.source.sessionId === 'case-a')).toBe(true);
    expect(a.some(hit => hit.source.sessionId === 'case-b')).toBe(false);
    expect(a.some(hit => hit.source.sessionId === 'general')).toBe(true);
    const scopedPreference = useGlobalMemoryStore.getState().automaticMemories.find(card => card.source.messageId === 'pref');
    expect(scopedPreference?.global).toBe(false);
    const saved = persistence.writes.at(-1)!;
    expect(saved).not.toContain('以后所有对话请详细回答');
    expect(saved).not.toContain('case-a');
  });

  it('turns retrieval off while preserving management data', async () => {
    await index.syncSessions([session('prefs', [message('one', '我偏好简洁回答。')])]);
    useGlobalMemoryStore.getState().setEnabled(false);
    expect(index.search({ query: '简洁' })).toEqual([]);
    expect(index.buildContext({ query: '简洁' })).toBe('');
    expect(useGlobalMemoryStore.getState().automaticMemories).toHaveLength(1);
    await index.syncSessions([]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toHaveLength(1);
  });

  it('retains compressed original messages but ignores summaries and alternative branches', async () => {
    const original = message('root', '蓝鲸方案采用离线备份。');
    const oldBranch = message('old', '我喜欢简洁回答。', { parentId: 'root', timestamp: 200 });
    const active = message('active', '以后请详细回答。', { parentId: 'root', timestamp: 300 });
    const s = session('branches', [message('summary', '【上下文摘要】蓝鲸方案改用不可靠备份。', { role: 'assistant', meta: { kind: 'context-summary' } }), active], { archivedMessages: [original, oldBranch], activeLeafId: 'active' });
    await index.syncSessions([s]);
    expect(index.search({ query: '蓝鲸方案' })[0]?.content).toContain('离线备份');
    expect(useGlobalMemoryStore.getState().automaticMemories.map(card => card.source.messageId)).toEqual(['active']);
    expect(index.search({ query: '简洁', maxResults: 10 }).some(hit => hit.source.messageId === 'old')).toBe(false);
  });

  it('reuses unchanged sessions and message chunks on incremental updates', async () => {
    const a = session('a', [message('one', '杏仁方案关注离线备份。'), message('two', '木星方案关注检索速度。')]);
    const b = session('b', [message('other', '海风方案关注图像质量。')]);
    await index.syncSessions([a, b]);
    const first = index.getDiagnostics();
    await index.syncSessions([a, b]);
    expect(index.getDiagnostics().processedSessions).toBe(first.processedSessions);
    await index.syncSessions([{ ...a, messages: [...a.messages, message('new', '绿洲方案关注模型响应时间。')] }, b]);
    expect(index.getDiagnostics().processedSessions).toBe(first.processedSessions + 1);
    expect(index.getDiagnostics().processedChunks).toBe(first.processedChunks + 1);
  });

  it('validates only candidate sources and does not rescan unchanged histories on search', async () => {
    const s = session('a', [message('one', '杏仁方案使用离线备份。'), message('two', '我喜欢简洁回答。')]);
    await index.syncSessions([s]);
    const spy = vi.spyOn(history, 'getRetainedConversationMessages');
    expect(index.search({ query: '杏仁备份', sessions: [s] }).length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
    const changed = { ...s, messages: [message('one', '消息已改成完全不同的内容。')] };
    expect(index.search({ query: '杏仁备份', sessions: [changed] })).toEqual([]);
    expect(index.search({ query: '杏仁备份', sessions: [] })).toEqual([]);
  });

  it('coalesces latest snapshots and cannot resurrect deleted sources from an old async batch', async () => {
    index.dispose();
    let release: (() => void) | undefined;
    let yields = 0;
    index = new GlobalMemoryIndex({ batchChars: 1, yieldControl: () => ++yields === 1 ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve() });
    const old = session('old', [message('one', '蓝鲸备份。'.repeat(1000))]);
    const oldJob = index.syncSessions([old]);
    await Promise.resolve();
    const latest = index.syncSessions([session('new', [message('two', '绿洲检索使用倒排索引。')])]);
    expect(index.search({ query: '蓝鲸' })).toEqual([]);
    release!();
    await Promise.all([oldJob, latest]);
    expect(index.search({ query: '蓝鲸' })).toEqual([]);
    expect(index.search({ query: '绿洲检索' })[0]?.source.sessionId).toBe('new');
    expect(useGlobalMemoryStore.getState().stats.sessions).toBe(1);
  });

  it('keeps forget markers applied while a background batch is in flight', async () => {
    index.dispose();
    let release: (() => void) | undefined;
    let yields = 0;
    index = new GlobalMemoryIndex({ batchChars: 1, yieldControl: () => ++yields === 1 ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve() });
    const s = session('source', [message('one', '我偏好简洁回答。')]);
    const job = index.syncSessions([s]);
    await Promise.resolve();
    useGlobalMemoryStore.getState().forgetSource('source', 'one');
    release!(); await job;
    expect(index.search({ query: '简洁' })).toEqual([]);
    expect(useGlobalMemoryStore.getState().automaticMemories).toEqual([]);
  });

  it('yields during staged posting construction and discards cancelled staging', async () => {
    index.dispose();
    let release: (() => void) | undefined;
    let yields = 0;
    index = new GlobalMemoryIndex({ batchChars: Infinity, yieldControl: () => ++yields === 1 ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve() });
    const text = Array.from({ length: 7000 }, (_, i) => `fixture${i} lookup${i}`).join(' ');
    const job = index.syncSessions([session('bulk', [message('long', text)])]);
    await Promise.resolve();
    expect(yields).toBe(1);
    expect(index.getDiagnostics().indexedChunks).toBe(0);
    const emptyJob = index.syncSessions([]);
    release!(); await Promise.all([job, emptyJob]);
    expect(index.getDiagnostics()).toMatchObject({ indexedChunks: 0, terms: 0 });
  });

  it('processes a snapshot queued while an earlier promise is resolving', async () => {
    const a = session('a', [message('one', '杏仁方案。')]);
    const b = session('b', [message('two', '蓝鲸方案。')]);
    const first = index.syncSessions([a]);
    await Promise.resolve();
    const second = index.syncSessions([b]);
    await Promise.all([first, second]);
    expect(index.search({ query: '蓝鲸' })[0]?.source.sessionId).toBe('b');
  });

  it('does not persist transient indexing statistics or raw conversation copies', async () => {
    await index.syncSessions([session('history', [message('raw', 'ORIGINAL_RAW_HISTORY_ONLY 未提炼正文。')])]);
    expect(persistence.writes.join('\n')).not.toContain('ORIGINAL_RAW_HISTORY_ONLY');
    persistence.writes.length = 0;
    useGlobalMemoryStore.getState().setStats({ indexing: true });
    useGlobalMemoryStore.getState().setStats({ indexing: false, lastIndexedAt: 500 });
    expect(persistence.writes).toEqual([]);
  });

  it('recognizes whole numeric codes without broad single-character Chinese fallback', () => {
    expect(globalMemoryTokens('CT-2026-01 12800 2026-11-08')).toEqual(expect.arrayContaining(['ct-2026-01', '12800', '2026-11-08']));
  });

  it('bounds common-term posting visits instead of scanning all matching history', async () => {
    const messages = Array.from({ length: 2600 }, (_, i) => message(`m${i}`, `common fixture item${i}`));
    await index.syncSessions([session('bulk', messages)]);
    expect(index.search({ query: 'common fixture' }).length).toBeGreaterThan(0);
    expect(index.getDiagnostics().lastSearchPostingVisits).toBeLessThanOrEqual(4000);
  });

  it('bounds tokenizer input for a long pasted query and retains its tail question', async () => {
    await index.syncSessions([session('coffee', [message('one', 'coffee grinder型号是Orion K8。')])]);
    const query = '无关文档内容。'.repeat(5000) + '\ncoffee grinder';
    expect(index.search({ query })[0]?.source.sessionId).toBe('coffee');
    expect(index.getDiagnostics().lastSearchQueryChars).toBeLessThanOrEqual(4097);
    expect(query.length).toBeGreaterThan(30000);
  });
});
