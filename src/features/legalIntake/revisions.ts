import { processContract } from './processors/contract';
import { processInvoice } from './processors/invoice';
import { legalFieldLabel } from './overrides';
import type { LegalFieldOverride, LegalFieldOverrideInput, LegalSourceDocument, SourcedField } from './types';

function contractFields(document: LegalSourceDocument, overrides: readonly LegalFieldOverride[]): SourcedField[] {
  const extraction = processContract(document, overrides);
  return [
    ...extraction.parties.flatMap((party) => [party.name, party.creditCode, party.address, party.legalRepresentative, party.contact].filter((field): field is SourcedField => Boolean(field))),
    ...extraction.fields,
    ...extraction.clauses,
  ];
}

export function findLegalField(document: LegalSourceDocument, fieldId: string, overrides: readonly LegalFieldOverride[] = []): SourcedField | undefined {
  if (document.kind === 'contract') return contractFields(document, overrides).find((field) => field.id === fieldId);
  if (document.kind === 'invoice') return processInvoice(document, overrides).fields.find((field) => field.id === fieldId);
  return undefined;
}

export function createLegalFieldOverrides(
  documents: readonly LegalSourceDocument[],
  current: readonly LegalFieldOverride[],
  inputs: readonly LegalFieldOverrideInput[],
  createId: () => string,
  now: () => number,
): LegalFieldOverride[] {
  if (!inputs.length || inputs.length > 50) throw new Error('每次修订需包含 1–50 个字段');
  const seen = new Set<string>();
  return inputs.map((input) => {
    const key = `${input.documentId}:${input.fieldId}`;
    if (seen.has(key)) throw new Error(`同一字段不能在一次修订中重复修改：${input.fieldId}`);
    seen.add(key);
    const document = documents.find((item) => item.id === input.documentId);
    if (!document) throw new Error('修订对应的材料不存在');
    const field = findLegalField(document, input.fieldId, current);
    if (!field && !legalFieldLabel(input.fieldId)) throw new Error(`不支持修订字段：${input.fieldId}`);
    const value = input.value.trim();
    const reason = input.reason.trim();
    if (!value || value.length > 500 || !reason || reason.length > 500) throw new Error('修订值和理由不能为空，且均不能超过 500 字');
    if (field?.value === value) throw new Error(`${field.label}未发生变化`);
    return { ...input, value, reason, id: createId(), previousValue: field?.value ?? '', createdAt: now() };
  });
}
