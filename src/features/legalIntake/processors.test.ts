import { describe, expect, it } from 'vitest';
import { legalIntakeDemoDocuments } from './fixtures';
import { processContract } from './processors/contract';
import { processInvoice } from './processors/invoice';
import { processWeb } from './processors/web';
import { synthesizeMatter } from './matterSynthesis';

describe('legal material processors and matter synthesis', () => {
  it('extracts sourced contract, invoice and official web fields', () => {
    const [contract, invoice, web] = legalIntakeDemoDocuments();
    const contractResult = processContract(contract);
    expect(contractResult.contractType).toBe('equipment-sale');
    expect(contractResult.parties.find((party) => party.id === 'buyer')?.name.value).toBe('远山制造有限公司');
    expect(contractResult.fields.find((field) => field.id === 'contract-price')?.value).toBe('100000');
    expect(contractResult.fields.find((field) => field.id === 'subject-matter')?.sourceRefs[0].locator).toMatch(/^L/);
    const invoiceResult = processInvoice(invoice);
    expect(invoiceResult.invoiceType).toBe('repair');
    expect(invoiceResult.total?.value).toBe('5000.00');
    expect(invoiceResult.arithmeticWarning).toBeUndefined();
    expect(invoiceResult.fields.every((field) => field.status === 'needs-review')).toBe(true);
    expect(processWeb(web).authorities.map((authority) => authority.article)).toEqual(['第五百七十七条', '第五百八十四条']);
    expect(processWeb({ ...web, text: '请使用IE以外的主流浏览器，建议使用Edge129，Chrome125，360浏览器。' }).fields).toHaveLength(0);
  });

  it('accepts OCR whitespace inside labels while preserving original source lines', () => {
    const [, invoice] = legalIntakeDemoDocuments();
    const spaced = { ...invoice, text: `[OCR · confidence 92%]\n发 票 号 码 : 268310000001\n开票 日 期 : 2026 年 4 月 12 日\n购买 方 名 称 : 远 山 制造 有 限 公司\n销售 方 名 称 : 安泰 设备 维修 有 限 公司\n设备 维修 费 : X-200 设 备 故障 修复\n金额 : 4500.00 元\n税额 : 500.00 元\n价 税 合计 : 5000.00 元` };
    const result = processInvoice(spaced);
    expect(result.total?.value).toBe('5000.00');
    expect(result.fields.find((field) => field.id === 'invoice-total')?.sourceRefs[0].excerpt).toBe('价 税 合计 : 5000.00 元');
    expect(result.fields.find((field) => field.id === 'invoice-buyer')?.value).toBe('远山制造有限公司');
    expect(result.invoiceType).toBe('repair');
  });

  it('synthesizes repair loss without treating third-party repair as seller or price conflict', () => {
    const matter = synthesizeMatter(legalIntakeDemoDocuments(), '设备采购质量争议');
    expect(matter.loss?.total).toBe('5000.00');
    expect(matter.contradictions.some((item) => item.kind === 'party')).toBe(false);
    expect(matter.contradictions.some((item) => item.kind === 'amount' && item.message.includes('合同价款'))).toBe(false);
    expect(matter.warnings.join('\n')).toContain('实际付款');
    expect(matter.missingItems.join('\n')).toContain('受诉法院');
    expect(matter.evidence.find((item) => item.id.includes('invoice'))?.status).toBe('alleged');
    expect(matter.authorities).toHaveLength(2);
  });

  it('detects arithmetic errors and duplicate invoices before calculating loss', () => {
    const [contract, invoice] = legalIntakeDemoDocuments();
    const changed = { ...invoice, text: invoice.text.replace('税额：500.00元', '税额：400.00元') };
    const matter = synthesizeMatter([contract, changed, changed]);
    expect(matter.contradictions.some((item) => item.kind === 'amount' && item.message.includes('不一致'))).toBe(true);
    expect(matter.contradictions.some((item) => item.kind === 'duplicate')).toBe(true);
    expect(matter.loss).toBeUndefined();
  });
});
