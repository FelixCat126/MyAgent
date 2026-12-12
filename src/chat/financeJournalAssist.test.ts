import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasJournalAuditIntent, planJournalAudit, runFinanceJournalAuditReply, shouldRunFinanceJournalAudit } from './financeJournalAssist';
import { useChatStore } from '../store/chatStore';
import { useEntitlementStore } from '../features/entitlement/store';
import type { Message } from '../types';
import type { ChatSession } from '../types/session';
import type { ProfessionalPackActiveDetails, ProfessionalPackRunInput } from '../features/packs/api';
import type { EntitlementSnapshot } from '../features/entitlement/types';

function entitled(active: boolean): Record<string, unknown> {
  const snapshot: EntitlementSnapshot = {
    mode: 'community', code: 'finance-cn' as EntitlementSnapshot['code'], status: active ? 'active' : 'inactive', active,
    message: active ? 'ok' : 'inactive', lastValidatedAt: 0,
  };
  return { loaded: true, snapshots: active ? { 'finance-cn': snapshot } : {}, mode: 'community', serviceConfigured: false };
}
import type { RuntimeSnapshot } from '../features/runtime/api';

function journalFile(name = '11月凭证.xlsx'): { name: string; path: string; type: string; size: number } {
  return { name, path: `/fixture/${name}`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 512 };
}

function activeDetails(): ProfessionalPackActiveDetails {
  return {
    origin: { packId: 'finance-cn', version: '1.12.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
    manifest: { rolePack: { name: '财务对账与期末结账助手' }, workspace: { views: [], actions: [] } },
  } as unknown as ProfessionalPackActiveDetails;
}

const voucherCandidate = {
  candidateId: 'C1', sourceId: 'vouchers', fileId: 'F1', kind: 'vouchers', missingFields: [],
  sheet: '凭证', range: 'A1:H8', hasHeader: true,
  mapping: { columns: { voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', accountName: 'E', summary: 'F', debit: 'G', credit: 'H' } },
  discoverySha256: 'b'.repeat(64), discoverySize: 512,
};
const chartCandidate = {
  candidateId: 'C2', sourceId: 'chart', fileId: 'F1', kind: 'accounts', missingFields: [],
  sheet: '科目', range: 'A1:B5', hasHeader: true, mapping: { columns: { accountCode: 'A', accountName: 'B' } },
  discoverySha256: 'b'.repeat(64), discoverySize: 512,
};

function auditInputOf(runMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return runMock.mock.calls[0]![0].input;
}

describe('finance journal chat intent', () => {
  it('runs only on an explicit audit request with spreadsheet attachments', () => {
    expect(hasJournalAuditIntent('请检查这个月的会计分录差错')).toBe(true);
    expect(hasJournalAuditIntent('帮我查一下凭证有没有错账')).toBe(true);
    expect(hasJournalAuditIntent('这份流水账帮我核对一下借贷')).toBe(true);
    expect(hasJournalAuditIntent('先不要检查凭证差错，我先核对银行')).toBe(false);
    expect(hasJournalAuditIntent('总结一下这个月的费用')).toBe(false);
    const session = { rolePackIds: ['finance-cn'], workspaceId: 'ws' } as unknown as ChatSession;
    const message: Message = { id: 'm1', role: 'user', content: '检查分录差错', timestamp: 1, model: 't', files: [journalFile()] };
    expect(shouldRunFinanceJournalAudit(session, message)).toBe(false); // not entitled by default
    useEntitlementStore.setState(entitled(true) as never);
    expect(shouldRunFinanceJournalAudit(session, message)).toBe(true);
    expect(shouldRunFinanceJournalAudit(session, { ...message, files: [{ ...journalFile(), name: '合同.pdf' }] })).toBe(false);
    expect(shouldRunFinanceJournalAudit({ ...session, rolePackIds: ['lawyer-cn'] } as unknown as ChatSession, message)).toBe(false);
    expect(shouldRunFinanceJournalAudit(session, { ...message, content: '总结一下' })).toBe(false);
  });
});

describe('planJournalAudit candidate adoption', () => {
  it('adopts a single fully mapped voucher sheet with optional chart and openings', () => {
    const plan = planJournalAudit({ candidates: [chartCandidate, voucherCandidate, { ...chartCandidate, candidateId: 'C3', sourceId: 'opening', kind: 'opening-balances', sheet: '期初', mapping: { columns: { accountCode: 'A', debit: 'B', credit: 'C' } } }] });
    expect(typeof plan).toBe('object');
    const adopted = plan as { vouchers: Record<string, unknown>; optional: Array<Record<string, unknown>> };
    expect(adopted.vouchers.sourceId).toBe('vouchers');
    expect(adopted.optional.map((candidate) => candidate.kind)).toEqual(['accounts', 'opening-balances']);
  });

  it('never runs without a complete voucher sheet or with ambiguous choices', () => {
    expect(planJournalAudit({ candidates: [chartCandidate] })).toContain('没有识别出完整可读的凭证表');
    const partial = { ...voucherCandidate, missingFields: ['credit'] };
    expect(planJournalAudit({ candidates: [partial] })).toContain('没有识别出完整可读的凭证表');
    expect(planJournalAudit({ candidates: [voucherCandidate, { ...voucherCandidate, candidateId: 'C4', sourceId: 'vouchers2', sheet: '凭证2' }] })).toContain('无法自动确定');
  });
});

describe('runFinanceJournalAuditReply', () => {
  beforeEach(() => {
    useChatStore.setState({
      sessions: [{ id: 's1', title: 't', messages: [], createdAt: 1, updatedAt: 1, rolePackIds: ['finance-cn'], workspaceId: 'ws' } as unknown as ChatSession],
      currentSessionId: 's1',
      loadingSessionIds: new Set(['s1']),
      compressingSessionIds: new Set<string>(),
    });
    useEntitlementStore.setState(entitled(true) as never);
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it('discovers header mappings, runs the audit and keeps chat text at aggregate level', async () => {
    const file = journalFile();
    const activeSpy = vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(activeDetails());
    const grantSpy = vi.spyOn(window.electron, 'professionalPackGrantSources').mockResolvedValue({ files: [file], grantIds: ['grant-read', 'grant-discover'] });
    const discoverSpy = vi.spyOn(window.electron, 'professionalPackDiscoverWorkbooks').mockResolvedValue({
      requestId: 'discovery-1', boundary: 'TEST', candidates: [voucherCandidate, chartCandidate], warnings: [],
    });
    const runSpy = vi.spyOn(window.electron, 'professionalPackRun').mockResolvedValue({ ok: true, taskId: 'audit-task' });
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [], schedules: [], connections: [] } as unknown as RuntimeSnapshot);
    vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(() => undefined);

    const message: Message = { id: 'user-1', role: 'user', content: '检查这批分录的差错', timestamp: 1, model: 't', files: [file] };
    const handled = await runFinanceJournalAuditReply('s1', message);
    expect(handled).toBe(true);
    expect(activeSpy).toHaveBeenCalledWith('finance-cn');
    expect(grantSpy).toHaveBeenCalledWith({ packId: 'finance-cn', files: [file] });
    expect(discoverSpy).toHaveBeenCalledWith(expect.objectContaining({ packId: 'finance-cn', executionId: 'finance-preflight-identify-sources', grantIds: ['grant-read', 'grant-discover'], expectedOrigin: activeDetails().origin }));
    const request = runSpy.mock.calls[0]![0] as ProfessionalPackRunInput;
    expect(request).toMatchObject({ packId: 'finance-cn', executionId: 'finance-journal-audit', actionId: 'audit-journal-entries', operation: 'run', grantIds: ['grant-read', 'grant-discover'] });
    const input = auditInputOf(runSpy);
    expect(input).toMatchObject({
      requestId: 'chat-journal-audit-user-1', operation: 'run', revision: 1,
      journalAudit: {
        title: '会计分录差错检查',
        sources: [
          expect.objectContaining({ id: 'vouchers', kind: 'vouchers', sheet: '凭证', discoverySha256: 'b'.repeat(64) }),
          expect.objectContaining({ id: 'chart', kind: 'accounts' }),
        ],
      },
    });
    const chat = useChatStore.getState().sessions[0].messages;
    expect(chat[0]).toMatchObject({ role: 'assistant', model: '财务包 · 会计分录差错检查', meta: { professionalPack: { packId: 'finance-cn', taskId: 'audit-task', status: 'running' } } });
    expect(chat[0].content).toContain('已按表头自动识别 2 张表');
    // Aggregate text only; no voucher numbers or amounts leak into the completion message.
    expect(JSON.stringify(chat)).not.toContain('记-1');
    expect(chat[0].meta.professionalPack.taskId).toBe('audit-task');
  });

  it('does not fabricate a run when discovery cannot identify a complete voucher sheet', async () => {
    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(activeDetails());
    vi.spyOn(window.electron, 'professionalPackGrantSources').mockResolvedValue({ files: [journalFile()], grantIds: ['grant-1'] });
    const discoverSpy = vi.spyOn(window.electron, 'professionalPackDiscoverWorkbooks').mockResolvedValue({
      requestId: 'discovery-2', boundary: 'TEST', candidates: [{ ...voucherCandidate, missingFields: ['accountCode'] }], warnings: [],
    });
    const runSpy = vi.spyOn(window.electron, 'professionalPackRun');
    const message: Message = { id: 'user-2', role: 'user', content: '检查分录差错', timestamp: 1, model: 't', files: [journalFile()] };
    expect(await runFinanceJournalAuditReply('s1', message)).toBe(true);
    expect(runSpy).not.toHaveBeenCalled();
    const chat = useChatStore.getState().sessions[0].messages;
    expect(chat[0].content).toContain('没有识别出完整可读的凭证表');
    expect(discoverSpy).toHaveBeenCalledTimes(1);
  });

  it('replies without running when the pack is missing or attachments fail to authorize', async () => {
    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(null);
    let message: Message = { id: 'user-3', role: 'user', content: '检查分录差错', timestamp: 1, model: 't', files: [journalFile()] };
    expect(await runFinanceJournalAuditReply('s1', message)).toBe(true);
    expect(useChatStore.getState().sessions[0].messages[0].content).toContain('财务包尚未安装或启用');

    vi.spyOn(window.electron, 'professionalPackActive').mockResolvedValue(activeDetails());
    vi.spyOn(window.electron, 'professionalPackGrantSources').mockResolvedValue({ files: [], grantIds: [] });
    message = { ...message, id: 'user-4' };
    expect(await runFinanceJournalAuditReply('s1', message)).toBe(true);
    const messages = useChatStore.getState().sessions[0].messages;
    expect(messages.at(-1)!.content).toContain('附件授权失败');
  });

  it('stays on the ordinary model path without attachments, entitlement or intent', async () => {
    const runSpy = vi.spyOn(window.electron, 'professionalPackRun');
    const activeSpy = vi.spyOn(window.electron, 'professionalPackActive');
    const session = { rolePackIds: ['finance-cn'], workspaceId: 'ws' } as unknown as ChatSession;
    expect(await runFinanceJournalAuditReply('s1', { id: 'u5', role: 'user', content: '检查分录差错', timestamp: 1, model: 't' })).toBe(false);
    useEntitlementStore.setState(entitled(false) as never);
    expect(await runFinanceJournalAuditReply('s1', { id: 'u6', role: 'user', content: '检查分录差错', timestamp: 1, model: 't', files: [journalFile()] })).toBe(false);
    expect(runSpy).not.toHaveBeenCalled();
    expect(activeSpy).not.toHaveBeenCalled();
    void session;
  });
});
