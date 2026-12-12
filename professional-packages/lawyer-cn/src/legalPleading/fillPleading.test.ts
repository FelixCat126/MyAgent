import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { fillElementPleading } from './fillPleading';
import { pleadingTemplateData, pleadingSourceTable } from './data';

function pleadingFixture() {
  const matter = synthesizeMatter(legalIntakeDemoDocuments(), '设备采购质量争议');
  matter.authorities = matter.authorities.map((authority) => ({ ...authority, status: 'official-verified' as const }));
  return fillElementPleading(matter);
}

describe('portable element pleading and copied official template', () => {
  it('fills sourced fields while preserving court and discretionary decisions', () => {
    const pleading = pleadingFixture();
    expect(pleading.templateKind).toBe('official');
    expect(pleading.claimedAmount).toBe('5000.00');
    const fields = Object.fromEntries(pleading.fields.map((field) => [field.id, field]));
    expect(fields['claimant-name'].value).toBe('远山制造有限公司');
    expect(fields['respondent-name'].value).toBe('华辰设备有限公司');
    expect(fields['loss-claim'].value).toContain('5000.00');
    expect(fields['court'].status).toBe('missing');
    expect(fields['performance-remedy'].status).toBe('missing');
    expect(fields['performance-delivered'].status).toBe('missing');
    expect(fields['evidence-list'].value).not.toContain('/fixtures');
    expect(fields['mediation-preference'].status).toBe('missing');
    expect(pleading.issues.some((issue) => issue.code === 'amount-mismatch')).toBe(false);
    expect(pleadingTemplateData(pleading).claimantName).toBe('远山制造有限公司');
    expect(pleadingSourceTable(pleading)).toContain('| 字段 | 填写值 | 状态 | 来源 |');
  });

  it('keeps the official blank DOCX bytes and source hash without rendering them in QuickJS', async () => {
    const templatePath = fileURLToPath(new URL('../../resources/legal-forms/sale-contract/complaint-template.docx', import.meta.url));
    const metadataPath = fileURLToPath(new URL('../../resources/legal-forms/sale-contract/complaint-template.json', import.meta.url));
    const [bytes, metadata] = await Promise.all([fs.readFile(templatePath), fs.readFile(metadataPath, 'utf8').then(JSON.parse)]);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(metadata.templateSha256);
    const entries = unzipSync(bytes);
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toContain('民事起诉状');
    expect(xml).not.toContain('民事答辩状');
    expect(xml).toContain('[[');
    expect(entries['word/styles.xml']).toBeDefined();
  });
});
