import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnimStream, createReasoningBuffer } from './runModelReplyShared';

describe('createReasoningBuffer', () => {
  it('announces the first chunk immediately and buffers the rest until flush/finish', async () => {
    const append = vi.fn();
    const buffer = createReasoningBuffer('s', 'a', append);

    buffer.push('第一步：');
    expect(append).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenLastCalledWith('s', 'a', '第一步：');

    buffer.push('分析需求。');
    buffer.push('第二步：校验结论。');
    expect(append).toHaveBeenCalledTimes(1);

    await buffer.finish();
    expect(append).toHaveBeenCalledTimes(2);
    expect(append).toHaveBeenLastCalledWith('s', 'a', '分析需求。第二步：校验结论。');
  });

  it('flushes buffered reasoning on cancel and ignores late chunks', () => {
    const append = vi.fn();
    const buffer = createReasoningBuffer('s', 'a', append);

    buffer.push('先导');
    buffer.push('中间');
    buffer.cancel();
    buffer.push('迟到');

    expect(append.mock.calls.map((c) => c[2]).join('')).toBe('先导中间');
  });
});

describe('createAnimStream', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('cancels queued output immediately with zero leftover timers', async () => {
    vi.useFakeTimers();
    const append = vi.fn();
    const stream = createAnimStream('s', 'a', append);
    stream.push('这是一段待显示文字'.repeat(5));
    const finish = stream.finish();
    await vi.advanceTimersByTimeAsync(55);
    const emittedBeforeCancel = append.mock.calls.map((call) => call[2]).join('');
    expect(emittedBeforeCancel.length).toBeGreaterThan(0);
    expect(emittedBeforeCancel.length).toBeLessThan(40);
    stream.cancel();
    await finish;
    stream.push('迟到增量');
    await vi.advanceTimersByTimeAsync(1000);
    expect(append.mock.calls.map((call) => call[2]).join('')).toBe(emittedBeforeCancel);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('delivers small buffers smoothly on a steady ~55ms section cadence and drains completely', async () => {
    vi.useFakeTimers();
    const append = vi.fn();
    const stream = createAnimStream('session', 'assistant', append);

    stream.push('Mini');
    stream.push('Max');
    expect(append).not.toHaveBeenCalled();
    const finished = stream.finish();

    await vi.advanceTimersByTimeAsync(54);
    expect(append).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(append).toHaveBeenCalledTimes(1);

    await vi.runAllTimersAsync();
    await finished;
    expect(append.mock.calls.map((call) => call[2]).join('')).toBe('MiniMax');
  });

  it('flows large backlogs in confident phrase/line chunks without dumping everything in one frame', async () => {
    vi.useFakeTimers();
    const chunks: string[] = [];
    const stream = createAnimStream('s', 'a', (_s, _a, chunk) => {
      chunks.push(chunk);
    });
    stream.push('汉'.repeat(400));
    const finished = stream.finish();

    // First frame emits a composed section chunk (~64-74 chars), never the whole 400-char block.
    await vi.advanceTimersByTimeAsync(55);
    expect(chunks[0].length).toBeGreaterThanOrEqual(48);
    expect(chunks[0].length).toBeLessThanOrEqual(80);

    // Finishes briskly (~0.6s) with smooth multi-step progression.
    await vi.advanceTimersByTimeAsync(1200);
    await finished;
    expect(chunks.length).toBeGreaterThanOrEqual(5);
    expect(chunks.join('')).toHaveLength(400);
  });

  it('prefers newline boundaries so structured lines reveal cleanly', async () => {
    vi.useFakeTimers();
    const chunks: string[] = [];
    const stream = createAnimStream('s', 'a', (_s, _a, chunk) => {
      chunks.push(chunk);
    });
    stream.push('第一行要点说明。\n第二行要点说明。');
    const finished = stream.finish();

    await vi.advanceTimersByTimeAsync(55);
    expect(chunks[0]).toBe('第一行要点说明。\n');
    await vi.advanceTimersByTimeAsync(55);
    await finished;
    expect(chunks.join('')).toBe('第一行要点说明。\n第二行要点说明。');
  });

  it('replays completed Agent answers in smooth section sweeps', async () => {
    vi.useFakeTimers();
    const chunks: string[] = [];
    const stream = createAnimStream('s', 'a', (_s, _a, chunk) => {
      chunks.push(chunk);
    }, { pace: 'completed' });
    stream.push('汉'.repeat(360));
    const finished = stream.finish();

    await vi.advanceTimersByTimeAsync(42);
    expect(chunks[0].length).toBeGreaterThanOrEqual(60);
    expect(chunks[0].length).toBeLessThanOrEqual(125);

    await vi.advanceTimersByTimeAsync(800);
    await finished;
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.join('')).toHaveLength(360);
  });

  it('never splits emoji surrogate pairs', async () => {
    vi.useFakeTimers();
    const chunks: string[] = [];
    const stream = createAnimStream('s', 'a', (_s, _a, chunk) => chunks.push(chunk));
    stream.push('🙂🎉好世界');
    const finished = stream.finish();

    await vi.runAllTimersAsync();
    await finished;
    for (const chunk of chunks) {
      expect(chunk).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    }
    expect(chunks.join('')).toBe('🙂🎉好世界');
  });

  it('starts paused content immediately after reasoning buffer flushes', async () => {
    vi.useFakeTimers();
    const reasoningAppend = vi.fn();
    const contentAppend = vi.fn();
    const reasoning = createReasoningBuffer('s', 'a', reasoningAppend);
    const content = createAnimStream('s', 'a', contentAppend, { startPaused: true });

    reasoning.push('思考首段');
    reasoning.push('思考后续');
    content.push('正式回答');
    await reasoning.finish().then(() => content.resume());

    expect(reasoningAppend.mock.calls.map((c) => c[2]).join('')).toBe('思考首段思考后续');
    expect(contentAppend).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(55);
    expect(contentAppend.mock.calls.map((c) => c[2]).join('')).toBe('正式回答');
  });

  it('flushes immediately on error or abort without leaving timers', () => {
    vi.useFakeTimers();
    const append = vi.fn();
    const stream = createAnimStream('s', 'a', append);

    stream.push('完整结尾');
    stream.flush();

    expect(append).toHaveBeenCalledWith('s', 'a', '完整结尾');
    expect(vi.getTimerCount()).toBe(0);
  });
});
