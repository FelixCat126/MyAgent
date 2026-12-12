// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { legalIntakeDemoDocuments } from '../../src/features/legalIntake/fixtures';
import { synthesizeMatter } from '../../src/features/legalIntake/matterSynthesis';
import type { CaseLawIndex } from '../../src/features/legalCaseLaw/types';

const state = vi.hoisted(() => ({ fixture: '', handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('electron', () => ({ app: { getPath: () => state.fixture, isPackaged: false }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('./researchBrowser', () => ({
  ResearchBrowserSession: class {
    async capture(candidate: { url: string }) {
      const index = JSON.parse(await fs.readFile(path.join(process.cwd(), 'resources', 'legal-case-law', 'seed-v1.json'), 'utf8')) as CaseLawIndex;
      const item = index.cases.find((entry) => entry.officialUrl === candidate.url)!;
      return { url: item.officialUrl, requestedUrl: item.officialUrl, title: item.title, text: item.fullText, excerpt: item.fullText.slice(0, 100), contentHash: item.contentHash, capturedAt: 2, screenshotPath: '/tmp/case.png', domPath: '/tmp/case.html', textPath: '/tmp/case.txt', links: [], depth: 0, origin: 'seed', ref: item.id, warnings: [] };
    }
    async close() {}
  },
}));
import './legalCaseLaw';

beforeEach(async () => { state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-case-law-ipc-')); });
afterEach(async () => { await fs.rm(state.fixture, { recursive: true, force: true }); });

describe('legalCaseLaw IPC', () => {
  it('searches the official seed and returns source-bound real cases', async () => {
    const response = await state.handlers.get('legal-case-law:search')!({}, { matter: synthesizeMatter(legalIntakeDemoDocuments()), sessionId: 's', userMessageId: 'm' });
    expect(response.ok).toBe(true);
    expect(response.result.guidingCases.map((match: any) => match.case.id)).toEqual(expect.arrayContaining(['guiding-107', 'guiding-17']));
    expect(response.result.guidingCases.every((match: any) => match.case.sourceVerified && match.excerpts.length > 0)).toBe(true);
  });

  it('refreshes and atomically persists all verified cases', async () => {
    const response = await state.handlers.get('legal-case-law:refresh')!();
    expect(response).toMatchObject({ ok: true });
    expect(response.index.cases).toHaveLength(5);
    const stored = JSON.parse(await fs.readFile(path.join(state.fixture, 'MyAgent', 'CaseLaw', 'index-v1.json'), 'utf8'));
    expect(stored.cases.every((item: any) => item.sourceVerified && item.snapshotPaths.text)).toBe(true);
  });
});
