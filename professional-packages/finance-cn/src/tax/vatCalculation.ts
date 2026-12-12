import Decimal from 'decimal.js';
import { formatCny as fmt, toDecimal as d } from './decimalHelpers';

export interface VatSalesBucket {
  label: string;
  taxExclusiveRevenue: number;
  rate: 0.13 | 0.09 | 0.06 | 0;
}

export interface VatCalculationInput {
  entityName: string;
  period: string;
  salesBuckets: VatSalesBucket[];
  /** 当期认证可抵扣进项税额（元） */
  currentInputVat: number;
  /** 期初留抵税额（元） */
  openingCreditCarryforward?: number;
  /** 当期进项税额转出（非正常损失/集体福利/免税项目，元） */
  inputVatTransferOut?: number;
  /** 先进制造业企业 5% 加计抵减（财政部税务总局2023年第43号公告） */
  isAdvancedManufacturing?: boolean;
  /** 期初结余加计抵减额（元） */
  openingSuperCreditBalance?: number;
  /** 城建税适用税率：市区 0.07、县城/镇 0.05、其他 0.01 */
  cityMaintenanceTaxRate?: 0.07 | 0.05 | 0.01;
  /** 是否适用小微企业“六税两费”减半征收优惠 */
  smallMicroHalfSurtax?: boolean;
}

export interface VatCalculationResult {
  schemaVersion: 1;
  entityName: string;
  period: string;
  totalTaxExclusiveRevenue: string;
  totalOutputVat: string;
  netDeductibleInputVat: string;
  vatBeforeSuperCredit: string;
  superCreditAccrued: string;
  superCreditUsed: string;
  superCreditEndingBalance: string;
  vatPayable: string;
  endingCreditCarryforward: string;
  surtaxes: {
    cityMaintenanceTax: string;
    educationSurcharge: string;
    localEducationSurcharge: string;
    totalSurtaxes: string;
  };
  vatBurdenRatePct: string;
  reportMarkdown: string;
  disclaimer: string;
}

export function calculateGeneralVatAndSurtaxes(input: VatCalculationInput): VatCalculationResult {
  let totalRev = new Decimal(0);
  let totalOutput = new Decimal(0);

  for (const b of input.salesBuckets ?? []) {
    const rev = Decimal.max(0, d(b.taxExclusiveRevenue));
    totalRev = totalRev.plus(rev);
    totalOutput = totalOutput.plus(rev.mul(b.rate));
  }

  const currentInput = Decimal.max(0, d(input.currentInputVat));
  const openingCredit = Decimal.max(0, d(input.openingCreditCarryforward));
  const transferOut = Decimal.max(0, d(input.inputVatTransferOut));

  const netDeductibleInput = Decimal.max(0, currentInput.plus(openingCredit).minus(transferOut));
  const rawDiff = totalOutput.minus(netDeductibleInput);

  const vatBeforeSuperCredit = Decimal.max(0, rawDiff);
  const endingCreditCarryforward = rawDiff.lt(0) ? rawDiff.abs() : new Decimal(0);

  // Advanced Manufacturing 5% Super-Credit (Announcement 2023 No. 43)
  const netCurrentInputForSuperCredit = Decimal.max(0, currentInput.minus(transferOut));
  const superCreditAccrued = input.isAdvancedManufacturing
    ? netCurrentInputForSuperCredit.mul('0.05')
    : new Decimal(0);
  const availableSuperCredit = Decimal.max(0, d(input.openingSuperCreditBalance)).plus(superCreditAccrued);
  const superCreditUsed = Decimal.min(vatBeforeSuperCredit, availableSuperCredit);
  const superCreditEndingBalance = availableSuperCredit.minus(superCreditUsed);

  const vatPayable = vatBeforeSuperCredit.minus(superCreditUsed);

  // Surtaxes (城建税 7%/5%/1% + 教育费附加 3% + 地方教育附加 2%, 小微六税两费减半)
  const factor = input.smallMicroHalfSurtax ? new Decimal('0.5') : new Decimal('1');
  const cityRate = new Decimal(input.cityMaintenanceTaxRate ?? 0.07);
  const cityTax = vatPayable.mul(cityRate).mul(factor);
  const eduSur = vatPayable.mul('0.03').mul(factor);
  const localEduSur = vatPayable.mul('0.02').mul(factor);
  const totalSurtaxes = cityTax.plus(eduSur).plus(localEduSur);

  const vatBurdenRatePct = totalRev.gt(0)
    ? vatPayable.div(totalRev).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
    : '0.00';

  const reportMarkdown = [
    `# 增值税（一般纳税人）及附加税费申报测算表（${input.entityName} · ${input.period}）`,
    '',
    `- **不含税销售额合计**：¥${fmt(totalRev)} | **销项税额合计**：¥${fmt(totalOutput)}`,
    `- **净可抵扣进项税额**（当期+期初留抵-进项转出）：¥${fmt(netDeductibleInput)}`,
    `- **抵减前应纳税额**：¥${fmt(vatBeforeSuperCredit)} | **5%加计抵减实际抵减**：-¥${fmt(superCreditUsed)}（期末结余 ¥${fmt(superCreditEndingBalance)}）`,
    `- **本期应纳增值税**：**¥${fmt(vatPayable)}** | **期末留抵税额**：¥${fmt(endingCreditCarryforward)} | **增值税税负率**：${vatBurdenRatePct}%`,
    `- **附加税费合计**（${input.smallMicroHalfSurtax ? '已享六税两费减半' : '全额征收'}）：¥${fmt(totalSurtaxes)}（城建税 ¥${fmt(cityTax)} + 教育费附加 ¥${fmt(eduSur)} + 地方教育附加 ¥${fmt(localEduSur)}）`,
  ].join('\n');

  return {
    schemaVersion: 1,
    entityName: input.entityName,
    period: input.period,
    totalTaxExclusiveRevenue: fmt(totalRev),
    totalOutputVat: fmt(totalOutput),
    netDeductibleInputVat: fmt(netDeductibleInput),
    vatBeforeSuperCredit: fmt(vatBeforeSuperCredit),
    superCreditAccrued: fmt(superCreditAccrued),
    superCreditUsed: fmt(superCreditUsed),
    superCreditEndingBalance: fmt(superCreditEndingBalance),
    vatPayable: fmt(vatPayable),
    endingCreditCarryforward: fmt(endingCreditCarryforward),
    surtaxes: {
      cityMaintenanceTax: fmt(cityTax),
      educationSurcharge: fmt(eduSur),
      localEducationSurcharge: fmt(localEduSur),
      totalSurtaxes: fmt(totalSurtaxes),
    },
    vatBurdenRatePct,
    reportMarkdown,
    disclaimer: '本增值税及附加税费测算仅供一般纳税人申报预核，实际抵扣与先进制造业加计抵减名单资格请以电子税务局勾选认证结果为准。',
  };
}
