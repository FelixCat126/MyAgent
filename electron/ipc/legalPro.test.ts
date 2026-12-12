// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { LEGAL_PRO_DEMO_EVIDENCE, LEGAL_PRO_DEMO_ISSUES } from '../../src/features/legalPro/analysis';
import { LEGAL_AUTHORITIES } from '../../src/features/legalPro/research';
import type { DraftInput, LegalAuthority } from '../../src/features/legalPro/types';

const state = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), savePath: '' }));
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
  dialog: { showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: state.savePath })) },
}));
import './legalPro';

let fixture = '';
beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-legal-pro-'));
  state.savePath = path.join(fixture, 'work-package.docx');
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(fixture, { recursive: true, force: true });
});

const draftInput = (): DraftInput => ({ matterName: '设备采购质量争议', claimant: '【原告待填写】', respondent: '【被告待填写】', court: '', kind: 'civil-complaint', issues: LEGAL_PRO_DEMO_ISSUES, evidence: LEGAL_PRO_DEMO_EVIDENCE, loss: undefined, authorities: LEGAL_AUTHORITIES });

function mockOfficialAuthority(authority: LegalAuthority) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/law-search/search/flfgDetails')) {
      return new Response(JSON.stringify({ code: 200, data: { title: authority.law, sxrq: authority.effectiveDate, sxx: 3 } }), { status: 200 });
    }
    if (url.includes('/law-search/search/hitDisplay')) {
      const body = JSON.parse(String(init?.body)) as { searchContent: string };
      expect(body.searchContent).toBe(authority.quotedText);
      return new Response(JSON.stringify({ code: 200, data: { contentHitDisplay: [`第八章 ${authority.article} <em>${authority.quotedText}</em>`] } }), { status: 200 });
    }
    throw new Error(`unexpected request: ${url}`);
  });
}

describe('legalPro IPC', () => {
  it('runs analysis and writes a real DOCX work package', async () => {
    const analysis = await state.handlers.get('legalPro:analyze')!({}, { issues: LEGAL_PRO_DEMO_ISSUES, evidence: LEGAL_PRO_DEMO_EVIDENCE });
    expect(analysis.ok).toBe(true);
    expect(analysis.analysis.issues[0].paths[0].status).toBe('supported');
    const exported = await state.handlers.get('legalPro:export-docx')!({}, draftInput());
    expect(exported).toEqual({ ok: true, path: state.savePath });
    const entries = unzipSync(await fs.readFile(state.savePath));
    expect(new TextDecoder().decode(entries['word/document.xml'])).toContain('民事起诉状');
  });

  it('verifies official metadata and exact article text through the current NPC API', async () => {
    const authority = LEGAL_AUTHORITIES[0];
    const fetchMock = mockOfficialAuthority(authority);
    vi.stubGlobal('fetch', fetchMock);
    const response = await state.handlers.get('legalPro:verify-authority')!({}, authority);
    expect(response.authority.status).toBe('official-verified');
    expect(response.authority.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('bbbs=ff808081729d1efe01729d50b5c500bf');
  });

  it('decodes legacy detail2 links without silently changing the cited source', async () => {
    const authority = { ...LEGAL_AUTHORITIES[0], sourceUri: 'https://flk.npc.gov.cn/detail2.html?ZmY4MDgxODE3MjlkMWVmZTAxNzI5ZDUwYjVjNTAwYmY%3D' };
    const fetchMock = mockOfficialAuthority(authority);
    vi.stubGlobal('fetch', fetchMock);
    const response = await state.handlers.get('legalPro:verify-authority')!({}, authority);
    expect(response.authority.status).toBe('official-verified');
    expect(response.authority.sourceUri).toBe(authority.sourceUri);
    expect(String(fetchMock.mock.calls[0][0])).toContain('bbbs=ff808181729d1efe01729d50b5c500bf');
  });

  it('rejects unofficial URLs before any network request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await state.handlers.get('legalPro:verify-authority')!({}, { ...LEGAL_AUTHORITIES[0], sourceUri: 'https://example.com/law' });
    expect(response.authority.status).toBe('unofficial');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
