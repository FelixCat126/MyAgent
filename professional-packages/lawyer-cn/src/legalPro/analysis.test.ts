import { describe, expect, it } from 'vitest';
import { buildCaseAnalysis, LEGAL_PRO_DEMO_EVIDENCE, LEGAL_PRO_DEMO_ISSUES } from './analysis';

describe('legal issue and evidence analysis', () => {
  it('separates supported quality evidence from the seller acceptance rebuttal', () => {
    const result = buildCaseAnalysis(LEGAL_PRO_DEMO_ISSUES, LEGAL_PRO_DEMO_EVIDENCE);
    expect(result.issues[0].paths[0].status).toBe('supported');
    expect(result.issues[0].paths[1].status).toBe('needs-review');
    expect(result.issues[0].paths[0].elements[0].supportingEvidenceIds).toEqual(['evidence-contract', 'evidence-call']);
    expect(result.gaps.some((gap) => gap.kind === 'rebuttal')).toBe(true);
    expect(result.gaps.some((gap) => gap.message.includes('复印件'))).toBe(true);
    expect(JSON.stringify(result)).not.toContain('胜诉率');
  });

  it('marks an element unsupported when no usable evidence exists', () => {
    const result = buildCaseAnalysis(LEGAL_PRO_DEMO_ISSUES, LEGAL_PRO_DEMO_EVIDENCE.filter((item) => item.id === 'evidence-acceptance'));
    expect(result.issues[0].paths[0].elements[0].status).toBe('unsupported');
    expect(result.gaps.some((gap) => gap.kind === 'missing-evidence')).toBe(true);
  });

  it('checks recording version, speaker confidence and edit history', () => {
    const recording = { ...LEGAL_PRO_DEMO_EVIDENCE[1], fileHash: '', speakerConfidence: 0.4, editHistory: [] };
    const result = buildCaseAnalysis(LEGAL_PRO_DEMO_ISSUES, [...LEGAL_PRO_DEMO_EVIDENCE.slice(0, 1), recording, ...LEGAL_PRO_DEMO_EVIDENCE.slice(2)]);
    expect(result.evidenceIssues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['recording-hash-missing', 'speaker-confidence-low', 'edit-history-missing']));
  });
});
