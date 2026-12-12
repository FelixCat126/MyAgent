// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({ windows: [] as any[], clearStorage: vi.fn(), clearCache: vi.fn() }));
vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: class {
    webContents: any;
    destroyed = false;
    constructor() {
      const contents = {
        getURL: () => this.url,
        getTitle: () => 'Pooled page',
        setWindowOpenHandler: vi.fn(),
        loadURL: vi.fn(async (url: string) => { this.url = url; }),
        executeJavaScript: vi.fn(async () => ({ text: '用于验证窗口复用的完整页面正文内容。', html: '<html><body>正文</body></html>', links: [], domTruncated: false })),
        capturePage: vi.fn(async () => ({ toPNG: () => Buffer.from('png-evidence') })),
        stop: vi.fn(),
        session: { clearStorageData: state.clearStorage, clearCache: state.clearCache },
      };
      this.webContents = contents;
      state.windows.push(this);
    }
    url = 'about:blank';
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
  },
}));

import { ResearchBrowserSession, researchBrowserPoolStats } from './researchBrowser';

let fixture = '';
beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-browser-pool-'));
  process.env.MYAGENT_TEST_MODE = '1';
});
afterEach(async () => {
  delete process.env.MYAGENT_TEST_MODE;
  await fs.rm(fixture, { recursive: true, force: true });
});

describe('research browser window reuse', () => {
  it('reuses one cleaned window across sequential research tasks', async () => {
    const controller = new AbortController();
    const candidate = { url: 'https://example.test/page', title: 'Page', snippet: '', depth: 0, origin: 'seed' as const };
    const first = new ResearchBrowserSession(fixture);
    await first.capture(candidate, 'W1', controller.signal);
    await first.close();
    expect(researchBrowserPoolStats().busy).toBe(0);
    const second = new ResearchBrowserSession(fixture);
    await second.capture(candidate, 'W2', controller.signal);
    await second.close();
    expect(state.windows).toHaveLength(1);
    expect(state.clearStorage).toHaveBeenCalled();
    expect(state.clearCache).toHaveBeenCalled();
    expect(researchBrowserPoolStats()).toEqual({ created: 1, busy: 0 });
  });
});
