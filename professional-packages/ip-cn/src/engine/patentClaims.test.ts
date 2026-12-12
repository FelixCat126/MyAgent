import { describe, expect, it } from 'vitest';
import {
  buildPatentClaimChart,
  normalizeClaimTextForComparison,
  resolvePatentClaimReferences,
  segmentPatentClaim,
} from './patentClaims';
import { confirmPatentClaim, revisePatentClaim } from './review';
import type {
  ClaimComparisonMaterial,
  IpSourceRef,
  PatentClaim,
} from './types';

const source: IpSourceRef = {
  id: 'patent-source',
  quality: 'original',
  locator: '权利要求书',
};

function claim(patch: Partial<PatentClaim> = {}): PatentClaim {
  return {
    id: 'claim-1',
    patentId: 'CN-1',
    claimNumber: '1',
    text: '一种装置；包括处理器。',
    kind: 'independent',
    references: [],
    source,
    revision: 1,
    ...patch,
  };
}

function confirmedClaim(patch: Partial<PatentClaim> = {}): PatentClaim {
  return confirmPatentClaim(claim(patch), { reviewer: 'user', decidedAt: '2026-01-01T00:00:00Z' });
}

function material(text: string, patch: Partial<ClaimComparisonMaterial> = {}): ClaimComparisonMaterial {
  return {
    id: 'material-1',
    text,
    source: { id: 'material-source', quality: 'original', locator: '第1页' },
    revision: 1,
    ...patch,
  };
}

describe('patent candidate segmentation', () => {
  it('does not split semicolons inside brackets, quotes or angle parameters', () => {
    const original = '一种装置，包括第一模块；第二模块，具有（参数A=1；参数B=2）的处理器；第三模块，执行“步骤一；步骤二”；第四模块，参数为<甲；乙>；第五模块。';
    const result = segmentPatentClaim(claim({ text: original }));

    expect(result.boundaries).toHaveLength(4);
    expect(result.candidates).toHaveLength(5);
    expect(result.candidates.map((candidate) => candidate.text)).toEqual([
      '一种装置，包括第一模块',
      '第二模块，具有（参数A=1；参数B=2）的处理器',
      '第三模块，执行“步骤一；步骤二”',
      '第四模块，参数为<甲；乙>',
      '第五模块。',
    ]);
    expect(result.originalText).toBe(original);
    for (const candidate of result.candidates) {
      expect(original.slice(candidate.start, candidate.end)).toBe(candidate.text);
      expect(candidate.source).toBe(source);
    }
  });

  it('supports nested and full-width delimiters without losing exact offsets', () => {
    const original = '  第一特征；【第二（参数一；参数二）特征】；第三特征  ';
    const result = segmentPatentClaim(claim({ text: original }));
    expect(result.candidates.map((candidate) => candidate.text)).toEqual([
      '第一特征',
      '【第二（参数一；参数二）特征】',
      '第三特征',
    ]);
    expect(result.candidates[0].start).toBe(2);
    expect(result.candidates[2].end).toBe(original.trimEnd().length);
  });

  it('does not mistake spaced comparison operators for angle parameter brackets', () => {
    const result = segmentPatentClaim(claim({ text: '一种装置，其中a < b；c > d；包括处理器。' }));
    expect(result.boundaries).toHaveLength(2);
    expect(result.candidates.map((candidate) => candidate.text)).toEqual([
      '一种装置，其中a < b',
      'c > d',
      '包括处理器。',
    ]);
  });

  it('keeps one complete candidate when there is no candidate boundary', () => {
    const original = '一种没有分号的完整权利要求。';
    const result = segmentPatentClaim(claim({ text: original }));
    expect(result.boundaries).toEqual([]);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].text).toBe(original);
    expect(result.candidates[0].start).toBe(0);
    expect(result.candidates[0].end).toBe(original.length);
  });

  it('returns no invented candidate for blank text', () => {
    const result = segmentPatentClaim(claim({ text: '  \n ' }));
    expect(result.boundaries).toEqual([]);
    expect(result.candidates).toEqual([]);
  });

  it('resolves explicit references without merging referenced claim text', () => {
    const independent = claim({ id: 'claim-1', claimNumber: '1', text: '一种独立方案。' });
    const dependent = claim({
      id: 'claim-2',
      claimNumber: '2',
      kind: 'dependent',
      text: '根据权利要求1所述的方案；还包括附加模块。',
      references: ['1', '9'],
    });
    const otherPatent = claim({ id: 'other-3', patentId: 'CN-2', claimNumber: '3' });
    const resolved = resolvePatentClaimReferences(dependent, [independent, dependent, otherPatent]);
    expect(resolved.resolved.map((item) => item.id)).toEqual(['claim-1']);
    expect(resolved.missingClaimNumbers).toEqual(['9']);

    const segmented = segmentPatentClaim(dependent);
    expect(segmented.references).toEqual(['1', '9']);
    expect(segmented.originalText).not.toContain('一种独立方案。');
    expect(segmented.candidates.every((candidate) => !candidate.text.includes('一种独立方案'))).toBe(true);
  });

  it('distinguishes cross-patent references from missing references', () => {
    const dependent = claim({ references: ['3'] });
    const other = claim({ id: 'other', patentId: 'CN-2', claimNumber: '3' });
    expect(resolvePatentClaimReferences(dependent, [dependent, other])).toMatchObject({
      missingClaimNumbers: [],
      crossPatentClaimNumbers: ['3'],
    });
  });
});

describe('patent claim chart preconditions and location basis', () => {
  it('never auto-selects among multiple independent claims', () => {
    const first = confirmedClaim({ id: 'independent-1', claimNumber: '1' });
    const second = confirmedClaim({ id: 'independent-2', claimNumber: '8', text: '另一种装置。' });
    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [first, second],
      materials: [material('一种装置；包括处理器。')],
    });
    expect(result.selectedClaimId).toBeUndefined();
    expect(result.segmentation).toBeUndefined();
    expect(result.rows).toEqual([]);
    expect(result.issues.map((item) => item.code)).toContain('MULTIPLE_INDEPENDENT_CLAIMS_REQUIRE_SELECTION');
  });

  it('requires explicit selection even for one independent claim', () => {
    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [confirmedClaim()],
      materials: [material('一种装置；包括处理器。')],
    });
    expect(result.segmentation).toBeUndefined();
    expect(result.issues[0].code).toBe('CLAIM_SELECTION_REQUIRED');
  });

  it('rejects a selected claim whose confirmation is stale or revoked', () => {
    const edited = revisePatentClaim(confirmedClaim(), { text: '一种修改后的装置；包括处理器。' });
    expect(edited.revision).toBe(2);
    expect(edited.confirmation).toEqual({ status: 'pending', subjectRevision: 2 });

    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [edited],
      selectedClaimId: edited.id,
      materials: [material('一种修改后的装置')],
    });
    expect(result.rows).toEqual([]);
    expect(result.issues.map((item) => item.code)).toContain('CLAIM_CONFIRMATION_REQUIRED_FOR_REVISION');
  });

  it('rejects dependent claims and foreign patent claims as chart targets', () => {
    const dependent = confirmedClaim({ kind: 'dependent', references: ['1'] });
    const dependentResult = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [dependent],
      selectedClaimId: dependent.id,
      materials: [material('一种装置')],
    });
    expect(dependentResult.issues[0].code).toBe('INDEPENDENT_CLAIM_REQUIRED');

    const foreign = confirmedClaim({ patentId: 'CN-2' });
    const foreignResult = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [foreign],
      selectedClaimId: foreign.id,
      materials: [material('一种装置')],
    });
    expect(foreignResult.issues[0].code).toBe('SINGLE_PATENT_REQUIRED');
  });

  it('uses verbatim location by default and leaves OCR-spaced text unlocated', () => {
    const selected = confirmedClaim({ text: '一种数据处理方法；包括处理器。' });
    const input = {
      patentId: 'CN-1',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [material('一 种 数 据 处 理 方 法；包 括 处 理 器。')],
    } as const;
    const verbatimOnly = buildPatentClaimChart(input);
    expect(verbatimOnly.rows.every((row) => row.status === 'unlocated')).toBe(true);
    expect(verbatimOnly.rows.every((row) => row.note === '未定位不等于未具备该特征。')).toBe(true);
    expect(verbatimOnly.rows.every((row) => row.basis === undefined)).toBe(true);
  });

  it('uses explicitly requested NFKC/whitespace normalization for OCR spaces and maps back to source text', () => {
    const selected = confirmedClaim({ text: '一种数据处理方法；包括处理器。' });
    const comparisonText = '前缀：一 种 数 据 处 理 方 法；包 括 处 理 器。';
    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [material(comparisonText)],
      normalization: 'nfkc-whitespace',
    });
    expect(result.rows.map((row) => row.basis)).toEqual(['normalized-verbatim', 'normalized-verbatim']);
    expect(result.rows[0].materialExcerpt).toBe('一 种 数 据 处 理 方 法');
    expect(result.rows[1].materialExcerpt).toBe('包 括 处 理 器。');
    expect(normalizeClaimTextForComparison('一 种\t数 据\n处 理')).toBe('一种数据处理');
  });

  it('prefers exact original location when both original and normalized location are possible', () => {
    const selected = confirmedClaim({ text: '一种装置。' });
    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [material('一种装置。')],
      normalization: 'nfkc-whitespace',
    });
    expect(result.rows[0]).toMatchObject({ status: 'located', basis: 'verbatim', materialExcerpt: '一种装置。' });
  });

  it('accepts only a confirmed manual location bound to current claim and material revisions', () => {
    const selected = confirmedClaim({ text: '一种秘密结构。' });
    const comparisonMaterial = material('无法自动定位的技术描述。', { revision: 4 });
    const manual = {
      elementId: `${selected.id}:element:0`,
      materialId: comparisonMaterial.id,
      claimRevision: selected.revision,
      materialRevision: comparisonMaterial.revision,
      excerpt: '无法自动定位的技术描述。',
      source: { id: 'human-source', quality: 'manual' as const, locator: '第8段' },
      confirmation: { status: 'confirmed' as const, subjectRevision: selected.revision, reviewer: 'user' },
    };
    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [comparisonMaterial],
      manualLocations: [manual],
    });
    expect(result.rows[0]).toMatchObject({ status: 'located', basis: 'manual', source: manual.source });

    const stale = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [comparisonMaterial],
      manualLocations: [{ ...manual, materialRevision: 3 }],
    });
    expect(stale.rows[0].status).toBe('unlocated');
    expect(stale.issues.map((item) => item.code)).toContain('MANUAL_LOCATION_NOT_CONFIRMED_FOR_REVISION');
  });

  it('does not emit coverage or legal-conclusion fields', () => {
    const selected = confirmedClaim();
    const result = buildPatentClaimChart({
      patentId: 'CN-1',
      claims: [selected],
      selectedClaimId: selected.id,
      materials: [material('完全不同的文字')],
    });
    expect(result.rows[0].status).toBe('unlocated');
    expect(result).not.toHaveProperty('coverage');
    expect(result).not.toHaveProperty('infringement');
    expect(result).not.toHaveProperty('validity');
  });
});
