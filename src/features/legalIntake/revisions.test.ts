import { describe, expect, it } from 'vitest';
import { legalIntakeDemoDocuments } from './fixtures';
import { createLegalFieldOverrides } from './revisions';
import { synthesizeMatter } from './matterSynthesis';
import { fillElementPleading } from '../legalPleading/fillPleading';

describe('legal intake revisions and OCR provenance', () => {
  it('applies structured overrides through matter, loss and pleading without changing source text', () => {
    const documents = structuredClone(legalIntakeDemoDocuments());
    const contract = documents.find((document) => document.kind === 'contract')!;
    const invoice = documents.find((document) => document.kind === 'invoice')!;
    const originalText = contract.text;
    const overrides = createLegalFieldOverrides(documents, [], [
      { documentId: contract.id, fieldId: 'buyer-name', value: '修订后的买方有限公司', reason: '律师依据营业执照复核' },
      { documentId: invoice.id, fieldId: 'invoice-total', value: '6000', reason: '律师对照原图修正 OCR 金额' },
    ], () => 'override-1', () => 123);
    const revisedDocuments = documents.map((document) => document.id === invoice.id ? { ...document, ocrPages: [{ page: 1, method: 'ocr' as const, confidence: 42 }] } : document);
    const matter = synthesizeMatter(revisedDocuments, undefined, overrides);
    const pleading = fillElementPleading(matter);
    expect(contract.text).toBe(originalText);
    expect(matter.parties.find((party) => party.id === 'buyer')?.name.value).toBe('修订后的买方有限公司');
    expect(matter.loss?.scenarios.find((scenario) => scenario.id === 'expected')?.total).toBe('6000.00');
    expect(pleading.fields.find((field) => field.id === 'claimant-name')?.value).toBe('修订后的买方有限公司');
    expect(matter.invoices[0].fields.find((field) => field.id === 'invoice-total')).toMatchObject({ value: '6000', status: 'needs-review' });
    expect(matter.invoices[0].fields.find((field) => field.id === 'invoice-total')?.sourceRefs.length).toBeGreaterThan(0);
  });

  it('treats OCR pages inside an ordinary PDF extraction as review-required evidence', () => {
    const documents = structuredClone(legalIntakeDemoDocuments()).map((document) => document.kind === 'contract'
      ? { ...document, extractionKind: 'pdf', ocrPages: [{ page: 2, method: 'ocr' as const, confidence: 55 }] }
      : document);
    const matter = synthesizeMatter(documents);
    expect(matter.evidence.find((item) => item.id === documents[0].id)?.status).toBe('alleged');
    expect(matter.missingItems.some((item) => item.includes('OCR'))).toBe(true);
    expect(matter.contract?.parties[0].name.status).toBe('needs-review');
  });
});
