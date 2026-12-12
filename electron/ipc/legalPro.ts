import { dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildCaseAnalysis } from '../../src/features/legalPro/analysis';
import { calculateLoss, computeDeadline } from '../../src/features/legalPro/calculation';
import { assessContractPlaybook, isOfficialAuthoritySource, verifyAuthorityText, type AuthoritySourceSnapshot } from '../../src/features/legalPro/research';
import { assertEntitlementEnabled } from './entitlement';
import { fetchNpcAuthority, npcIdentifier } from '../utils/npcAuthority';
import { createLegalWorkPackage, legalDraftToDocxBuffer } from '../../src/features/legalPro/drafting';
import type { CaseIssue, DeadlineInput, DraftInput, EvidenceItem, LegalAuthority, LossInput, SemanticDiffResult } from '../../src/features/legalPro/types';

function errorOf(error: unknown): { ok: false; error: string } {
  return { ok: false, error: error instanceof Error ? error.message : String(error) };
}

async function readCappedText(response: Response, cap: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > cap) {
      await reader.cancel().catch(() => undefined);
      throw new Error('官方来源页面超过 2 MB，已停止读取');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function fetchOfficialPage(authority: LegalAuthority, signal: AbortSignal): Promise<AuthoritySourceSnapshot> {
  const response = await fetch(authority.sourceUri, { signal, redirect: 'follow', headers: { Accept: 'text/html,application/xhtml+xml,text/plain' } });
  const text = await readCappedText(response, 2_000_000);
  return {
    ok: response.ok,
    status: response.status,
    text,
    checkedAt: Date.now(),
    contentHash: createHash('sha256').update(text).digest('hex'),
    finalUrl: response.url || undefined,
  };
}

ipcMain.handle('legalPro:analyze', async (_event, input: { issues: CaseIssue[]; evidence: EvidenceItem[] }) => {
  await assertEntitlementEnabled('legal.pro');
  try { return { ok: true as const, analysis: buildCaseAnalysis(input.issues, input.evidence) }; }
  catch (error) { return errorOf(error); }
});

ipcMain.handle('legalPro:calculate-loss', async (_event, input: LossInput) => {
  await assertEntitlementEnabled('legal.pro');
  try { return { ok: true as const, result: calculateLoss(input) }; }
  catch (error) { return errorOf(error); }
});

ipcMain.handle('legalPro:deadline', async (_event, input: DeadlineInput) => {
  await assertEntitlementEnabled('legal.pro');
  try { return { ok: true as const, result: computeDeadline(input) }; }
  catch (error) { return errorOf(error); }
});

ipcMain.handle('legalPro:playbook', async (_event, input: { playbookId: string; diff: SemanticDiffResult }) => {
  await assertEntitlementEnabled('legal.pro');
  try { return { ok: true as const, assessment: assessContractPlaybook(input.playbookId, input.diff) }; }
  catch (error) { return errorOf(error); }
});

export async function verifyAuthorityOnline(authority: LegalAuthority): Promise<LegalAuthority> {
  if (!isOfficialAuthoritySource(authority.sourceUri)) {
    return verifyAuthorityText(authority, { ok: true, status: 200, text: '', checkedAt: Date.now(), contentHash: '' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const snapshot = npcIdentifier(authority.sourceUri)
      ? await fetchNpcAuthority(authority, controller.signal)
      : await fetchOfficialPage(authority, controller.signal);
    return verifyAuthorityText(authority, snapshot);
  } catch (error) {
    return { ...authority, status: 'invalid' as const, checkedAt: Date.now(), error: error instanceof Error ? error.message : String(error) };
  } finally { clearTimeout(timer); }
}

ipcMain.handle('legalPro:verify-authority', async (_event, authority: LegalAuthority) => {
  await assertEntitlementEnabled('legal.pro');
  return { ok: true as const, authority: await verifyAuthorityOnline(authority) };
});

ipcMain.handle('legalPro:draft', async (_event, input: DraftInput) => {
  await assertEntitlementEnabled('legal.pro');
  try { return { ok: true as const, work: createLegalWorkPackage(input) }; }
  catch (error) { return errorOf(error); }
});

ipcMain.handle('legalPro:export-docx', async (_event, input: DraftInput & { outputPath?: string }) => {
  await assertEntitlementEnabled('legal.pro');
  try {
    const bytes = await legalDraftToDocxBuffer(input);
    let destination = process.env.MYAGENT_TEST_MODE === '1' && input.outputPath ? input.outputPath : undefined;
    if (!destination) {
      const result = await dialog.showSaveDialog({
        title: '导出法律文书',
        defaultPath: 'legal-work-package.docx',
        filters: [{ name: 'Word 法律文书', extensions: ['docx'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false as const, canceled: true };
      destination = result.filePath;
    }
    if (path.extname(destination).toLowerCase() !== '.docx') destination = `${destination}.docx`;
    await fs.writeFile(destination, bytes, { mode: 0o600 });
    return { ok: true as const, path: destination };
  } catch (error) { return errorOf(error); }
});
