import { calculateLoss } from '../legalPro/calculation';
import { calculateLegalLossClaim } from '../legalPro/lossClaim';
import type { CaseIssue, EvidenceItem, LegalLossClaimInput, LossResult } from '../legalPro/types';
import { processContract } from './processors/contract';
import { processInvoice } from './processors/invoice';
import { processWeb } from './processors/web';
import { normalizedText, parseMoney } from './source';
import type { LegalMatterContext, LegalFieldOverride, LegalParty, LegalSourceDocument, MatterContradiction, MatterFact, SourcedField } from './types';
import { documentNeedsOcrReview } from './overrides';

function isoDate(value?: string): string | undefined {
  if (!value) return undefined;
  const match = value.match(/(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})/);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : undefined;
}

function fallbackParties(documents: LegalSourceDocument[], overrides: readonly LegalFieldOverride[]): LegalParty[] {
  const invoice = documents.find((document) => document.kind === 'invoice');
  if (!invoice) return [];
  const extraction = processInvoice(invoice, overrides);
  const buyer = extraction.fields.find((field) => field.id === 'invoice-buyer');
  const seller = extraction.fields.find((field) => field.id === 'invoice-seller');
  return [
    ...(buyer ? [{ id: 'buyer' as const, name: { ...buyer, id: 'buyer-name', label: '买方名称' } }] : []),
    ...(seller ? [{ id: 'seller' as const, name: { ...seller, id: 'seller-name', label: '卖方名称' } }] : []),
  ];
}

function sameParty(left?: SourcedField, right?: SourcedField): boolean | undefined {
  if (!left?.value || !right?.value || left.status === 'missing' || right.status === 'missing') return undefined;
  return normalizedText(left.value) === normalizedText(right.value);
}

function evidenceFromDocument(document: LegalSourceDocument): EvidenceItem {
  const excerpt = document.text.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length >= 12)?.slice(0, 500) || document.text.slice(0, 200) || document.name;
  const ocr = documentNeedsOcrReview(document);
  return {
    id: document.id,
    factId: `fact-${document.id}`,
    kind: document.kind.startsWith('web-') ? 'electronic' : ocr ? 'copy' : 'original',
    status: ocr || document.truncated ? 'alleged' : 'reviewed',
    support: 'direct',
    source: { path: document.snapshotPaths?.text || document.path, ref: document.sourceUrl || '原始材料', excerpt, ...(document.sourceUrl ? { url: document.sourceUrl } : {}) },
    purpose: document.kind === 'contract' ? '证明合同关系及条款内容' : document.kind === 'invoice' ? '证明开票内容及金额，不单独证明实际付款' : '证明网页在某时点展示的内容',
    authenticity: 'unverified',
    legality: document.kind === 'web-evidence' ? 'review' : 'clear',
    fileHash: document.sha256,
    ...(ocr ? { transcriptVersion: '本机 OCR 自动识别，待人工复核' } : {}),
  };
}

function issueForContract(evidenceIds: string[]): CaseIssue[] {
  return [{
    id: 'issue-sale-performance',
    question: '合同履行、质量异议及损失是否具备事实和证据基础？',
    positions: { claimant: '买方主张依据合同及现有材料核查卖方履行责任。', respondent: '卖方是否完成合格交付、是否存在其他抗辩，尚需其陈述和证据。' },
    relatedFactIds: evidenceIds.map((id) => `fact-${id}`),
    paths: [{
      id: 'buyer-claim', name: '买方请求路径', party: 'claimant', position: '按合同义务、实际履行、有效异议和具体损失逐项审查，不预设裁判结果。',
      elements: [
        { id: 'contract-relation', title: '合同关系及义务内容', rule: '以合同原文、附件及双方实际履行材料确定义务。', burdenHolder: '主张合同权利的一方', factsToProve: ['合同主体与成立', '交付、质量、付款及违约条款'], requiredEvidenceIds: evidenceIds.filter((id) => id.includes('contract')) },
        { id: 'loss-proof', title: '实际损失及因果关系', rule: '损失项目须有真实支出、责任关联和金额依据，开票不当然等于付款。', burdenHolder: '主张赔偿的一方', factsToProve: ['损失实际发生', '金额及支付事实', '与违约行为的关联'], requiredEvidenceIds: evidenceIds.filter((id) => id.includes('invoice')) },
      ],
    }],
  }];
}

export function synthesizeMatter(documents: LegalSourceDocument[], matterName?: string, overrides: readonly LegalFieldOverride[] = [], lossClaim?: LegalLossClaimInput | null): LegalMatterContext {
  const uniqueDocuments = documents.filter((document) => !document.duplicateOf);
  const contractDocument = uniqueDocuments.find((document) => document.kind === 'contract');
  const contract = contractDocument ? processContract(contractDocument, overrides) : undefined;
  const invoices = uniqueDocuments.filter((document) => document.kind === 'invoice').map((document) => processInvoice(document, overrides));
  const web = uniqueDocuments.filter((document) => document.kind.startsWith('web-')).map(processWeb);
  const parties = contract?.parties.length ? contract.parties : fallbackParties(uniqueDocuments, overrides);
  const facts: MatterFact[] = [];
  const contradictions: MatterContradiction[] = [];
  const missingItems: string[] = [];
  const warnings = documents.flatMap((document) => document.warnings);

  for (const document of uniqueDocuments) {
    if (document.kind === 'contract' && contract) {
      for (const field of contract.fields) facts.push({ id: `fact-${field.id}`, date: field.id === 'signed-at' ? isoDate(field.value) : undefined, text: `${field.label}：${field.value}`, status: documentNeedsOcrReview(document) || field.status === 'needs-review' ? 'alleged' : 'reviewed', sourceRefs: field.sourceRefs });
      for (const clause of contract.clauses) facts.push({ id: `fact-${clause.id}`, text: `${clause.label}条款：${clause.value}`, status: 'reviewed', sourceRefs: clause.sourceRefs });
    }
    if (document.kind === 'invoice') {
      const extraction = invoices[uniqueDocuments.filter((item) => item.kind === 'invoice').findIndex((item) => item.id === document.id)];
      for (const field of extraction.fields) facts.push({ id: `fact-${field.id}-${document.id}`, date: field.id === 'invoice-date' ? isoDate(field.value) : undefined, text: `${field.label}：${field.value}`, status: 'alleged', sourceRefs: field.sourceRefs });
      if (extraction.arithmeticWarning) contradictions.push({ id: `amount-${document.id}`, kind: 'amount', severity: 'error', message: extraction.arithmeticWarning, sourceRefs: extraction.fields.find((field) => field.id === 'invoice-total')?.sourceRefs ?? [] });
      warnings.push('票据仅证明开票内容；实际付款仍需银行回单、收据或其他支付凭证印证。');
    }
    if (document.kind.startsWith('web-')) {
      const extraction = web[uniqueDocuments.filter((item) => item.kind.startsWith('web-')).findIndex((item) => item.id === document.id)];
      for (const field of extraction.fields) facts.push({ id: `fact-${field.id}-${document.id}`, text: `网页摘录：${field.value}`, status: 'alleged', sourceRefs: field.sourceRefs });
    }
  }

  if (contract) {
    const invoiceBuyer = invoices.flatMap((invoice) => invoice.fields).find((field) => field.id === 'invoice-buyer');
    const invoiceSeller = invoices.filter((invoice) => invoice.invoiceType !== 'repair').flatMap((invoice) => invoice.fields).find((field) => field.id === 'invoice-seller');
    for (const [id, contractField, invoiceField, label] of [
      ['buyer', contract.parties.find((party) => party.id === 'buyer')?.name, invoiceBuyer, '买方'],
      ['seller', contract.parties.find((party) => party.id === 'seller')?.name, invoiceSeller, '卖方'],
    ] as const) {
      if (sameParty(contractField, invoiceField) === false) contradictions.push({ id: `party-${id}`, kind: 'party', severity: 'review', message: `合同${label}“${contractField?.value}”与票据名称“${invoiceField?.value}”不一致，需核查简称、代开或主体差异。`, sourceRefs: [...(contractField?.sourceRefs ?? []), ...(invoiceField?.sourceRefs ?? [])] });
    }
    const price = contract.fields.find((field) => field.id === 'contract-price');
    const contractAmount = price ? parseMoney(price.value) : undefined;
    const signedAt = isoDate(contract.fields.find((field) => field.id === 'signed-at')?.value);
    for (const invoice of invoices) {
      if (invoice.invoiceType !== 'repair' && contractAmount && invoice.total && invoice.total.value !== contractAmount) contradictions.push({ id: `amount-contract-${invoice.total.id}`, kind: 'amount', severity: 'review', message: `合同价款 ${contractAmount} 元与票据合计 ${invoice.total.value} 元不同，需核查是否部分开票、含税口径或变更。`, sourceRefs: [...(price?.sourceRefs ?? []), ...invoice.total.sourceRefs] });
      const invoiceDate = isoDate(invoice.fields.find((field) => field.id === 'invoice-date')?.value);
      if (signedAt && invoiceDate && invoiceDate < signedAt) contradictions.push({ id: `date-${invoice.total?.id ?? invoice.duplicateKey}`, kind: 'date', severity: 'review', message: `票据日期 ${invoiceDate} 早于合同签订日期 ${signedAt}，需核查交易对应关系。`, sourceRefs: invoice.fields.find((field) => field.id === 'invoice-date')?.sourceRefs ?? [] });
    }
  }

  const duplicates = new Map<string, number>();
  for (const invoice of invoices) if (invoice.duplicateKey) duplicates.set(invoice.duplicateKey, (duplicates.get(invoice.duplicateKey) ?? 0) + 1);
  for (const [key, count] of duplicates) if (count > 1) contradictions.push({ id: `duplicate-${key}`, kind: 'duplicate', severity: 'error', message: `检测到 ${count} 份重复票据（${key}），损失计算前必须去重。`, sourceRefs: [] });

  for (const party of parties) {
    if (party.name.status === 'missing') missingItems.push(party.name.note ?? party.name.label);
    if (!party.creditCode) missingItems.push(`${party.id === 'buyer' ? '原告' : '被告'}统一社会信用代码需从营业执照或权威登记信息补齐`);
    if (!party.address) missingItems.push(`${party.id === 'buyer' ? '原告' : '被告'}住所地及送达地址需补齐`);
  }
  missingItems.push('受诉法院须结合合同管辖条款、被告住所地和履行地核查，不自动推定');
  if (invoices.some((invoice) => invoice.invoiceType === 'repair')) missingItems.push('维修票据对应的实际付款凭证、维修记录及故障关联材料');
  if (!contract) missingItems.push('尚未识别到合同原文，合同关系及具体义务需另行补充');
  if (uniqueDocuments.some(documentNeedsOcrReview)) missingItems.push('OCR 材料须对照原图或原件复核，不得将识别结果直接视为已确认事实');

  const amounts = [
    ...(contract?.fields.find((field) => field.id === 'contract-price') && parseMoney(contract.fields.find((field) => field.id === 'contract-price')!.value) ? [{ id: 'contract-price', label: '合同价款', kind: 'contract-price' as const, value: parseMoney(contract.fields.find((field) => field.id === 'contract-price')!.value)!, currency: 'CNY' as const, sourceRefs: contract.fields.find((field) => field.id === 'contract-price')!.sourceRefs }] : []),
    ...invoices.flatMap((invoice) => invoice.total ? [invoice.total] : []),
  ];
  const repairItems = invoices.filter((invoice) => invoice.invoiceType === 'repair' && invoice.total);
  const duplicateRepair = repairItems.some((invoice) => invoice.duplicateKey && (duplicates.get(invoice.duplicateKey) ?? 0) > 1);
  // An explicit claim is a complete replacement, never an implicit addition to repair invoices.
  let loss: LossResult | undefined;
  if (lossClaim) {
    loss = calculateLegalLossClaim(lossClaim);
    loss.warnings.push('索赔额仅为用户主张及现有材料支持下的暂计值，不代表法院支持金额，也不表示已向法院或第三方递交。');
  } else {
    loss = repairItems.length && !duplicateRepair ? calculateLoss({ currency: 'CNY', items: repairItems.map((invoice, index) => ({ id: `repair-${index + 1}`, label: `维修损失 ${index + 1}`, kind: 'repair', amount: invoice.total!.value, evidenceIds: invoice.total!.sourceRefs.map((ref) => ref.documentId), explanation: '依据维修票据暂计，实际支付、责任关联及是否属于可赔损失须复核。' })) }) : undefined;
    if (loss) loss.warnings.push('维修票据及支付事实尚未完成人工复核，金额不得直接视为法院支持金额。');
  }

  const evidence = uniqueDocuments.map(evidenceFromDocument);
  const title = matterName?.trim() || (contractDocument ? `${contractDocument.name.replace(/\.[^.]+$/, '')}法律材料整理` : '法律材料整理');
  return {
    id: `matter-${documents.map((document) => document.id).join('-')}`,
    title,
    causeOfAction: contract && contract.contractType !== 'unknown' ? 'sale-contract' : 'unknown',
    sources: documents,
    parties,
    facts,
    amounts,
    contradictions,
    missingItems: [...new Set(missingItems)],
    warnings: [...new Set(warnings)],
    issues: contract ? issueForContract(uniqueDocuments.map((document) => document.id)) : [],
    evidence,
    authorities: web.flatMap((item) => item.authorities),
    ...(lossClaim ? { lossClaim: { ...lossClaim, reason: lossClaim.reason.trim() } } : {}),
    ...(loss ? { loss } : {}),
    ...(contract ? { contract } : {}),
    invoices,
    web,
  };
}
