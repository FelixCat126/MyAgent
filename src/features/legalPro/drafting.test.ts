// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { createLegalWorkPackage, legalDraftToDocxBuffer } from './drafting';
import { calculateLoss, LEGAL_PRO_DEMO_LOSS } from './calculation';
import { LEGAL_PRO_DEMO_EVIDENCE, LEGAL_PRO_DEMO_ISSUES } from './analysis';
import { LEGAL_AUTHORITIES } from './research';
import type { DraftInput } from './types';

const input = (kind: DraftInput['kind'] = 'civil-complaint'): DraftInput => ({
  matterName: '设备采购质量争议', claimant: '【原告完整身份信息待填写】', respondent: '【被告完整身份待填写】', court: '', kind,
  issues: LEGAL_PRO_DEMO_ISSUES, evidence: LEGAL_PRO_DEMO_EVIDENCE,
  loss: calculateLoss(LEGAL_PRO_DEMO_LOSS), authorities: LEGAL_AUTHORITIES,
});

describe('legal drafting and work packages', () => {
  it('generates a sourced civil complaint with QA and no invented court identity', () => {
    const work = createLegalWorkPackage(input());
    expect(work.draft.content).toContain('民事起诉状');
    expect(work.draft.content).toContain('18594.52 CNY');
    expect(work.draft.content).toContain('录音16.m4a');
    expect(work.draft.content).toContain('【管辖法院待核查】');
    expect(work.draft.issues.some((issue) => issue.code === 'missing-court')).toBe(true);
    expect(work.draft.issues.some((issue) => issue.code === 'unverified-authority')).toBe(true);
    expect(work.json).toContain('设备采购质量争议');
  });

  it('writes a real DOCX with paragraphs and an evidence table', async () => {
    const bytes = await legalDraftToDocxBuffer(input('evidence-list'));
    const entries = unzipSync(bytes);
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(entries['[Content_Types].xml']).toBeDefined();
    expect(xml).toContain('证据清单');
    expect(xml).toContain('w:tbl');
    expect(xml).toContain('录音16.m4a');
    expect(new TextDecoder().decode(entries['word/footer1.xml'])).toContain('律师复核');
  });
});
