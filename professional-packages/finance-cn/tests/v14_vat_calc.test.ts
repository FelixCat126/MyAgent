import { describe, expect, it } from 'vitest';
import { calculateGeneralVatAndSurtaxes } from '../src/tax/vatCalculation';

describe('finance-cn Round 2 (1.14.0): VAT general taxpayer, 5% advanced manufacturing super-credit & surtaxes', () => {
  it('computes multi-rate output VAT, input transfer-out, 5% super-credit and half surtaxes for small-micro enterprise', () => {
    const res = calculateGeneralVatAndSurtaxes({
      entityName: '精密制造有限公司',
      period: '2026-03',
      salesBuckets: [
        { label: '设备销售(13%)', taxExclusiveRevenue: 1_000_000, rate: 0.13 }, // 130,000
        { label: '技术服务(6%)', taxExclusiveRevenue: 200_000, rate: 0.06 }, // 12,000
      ],
      currentInputVat: 90_000,
      inputVatTransferOut: 10_000, // net current input = 80,000 -> 5% super-credit = 4,000
      isAdvancedManufacturing: true,
      cityMaintenanceTaxRate: 0.07,
      smallMicroHalfSurtax: true,
    });

    expect(res.totalOutputVat).toBe('142000.00');
    expect(res.netDeductibleInputVat).toBe('80000.00');
    expect(res.vatBeforeSuperCredit).toBe('62000.00');
    expect(res.superCreditAccrued).toBe('4000.00');
    expect(res.superCreditUsed).toBe('4000.00');
    expect(res.vatPayable).toBe('58000.00');
    // Surtaxes: 58000 * (7%+3%+2%) * 0.5 = 58000 * 0.06 = 3480
    expect(res.surtaxes.totalSurtaxes).toBe('3480.00');
  });
});
