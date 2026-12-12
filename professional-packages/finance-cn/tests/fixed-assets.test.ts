import { describe, expect, it } from 'vitest';
import { calculateFixedAssets } from '../src/fixed-assets';
import type {
  FinanceFixedAssetCard,
  FinanceFixedAssetEvent,
  FinanceFixedAssetInput,
} from '../src/fixed-assets';
import type { FinanceSourceRef } from '../src/types';
import { financeIssueResolution } from '../src/review';

const period = { id: '2026-01', start: '2026-01-01', end: '2026-01-31' };

function source(id: string, sheet = '固定资产卡片'): FinanceSourceRef {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 10_000;
  const cell = `A${hash + 1}`;
  return { sourceId: 'fixed-test', sheet, cell, address: `${sheet}!${cell}` };
}

function card(options: Partial<FinanceFixedAssetCard> = {}): FinanceFixedAssetCard {
  return {
    assetId: 'FA-1', originalCost: '1200.00', residualValue: '0.00', inServiceMonth: '2020-01', usefulLifeYears: '10',
    openingAccumulatedDepreciation: '200.00', openingNetBookValue: '1000.00',
    depreciationMethod: 'straight-line-monthly', depreciationRounding: 'half-up-fen',
    additionConvention: 'next-month', disposalConvention: 'after-current-depreciation', finalPeriodConvention: 'remaining-balance',
    fixedAssetAccountCode: '1601', accumulatedDepreciationAccountCode: '1602', source: source('FA-1'), ...options,
  };
}

function events(): FinanceFixedAssetEvent[] {
  return [
    {
      eventId: 'ADD-1', assetId: 'FA-1', eventKind: 'addition', date: '2026-01-15', additionAmount: '300.00',
      disposalCost: '0.00', disposalAccumulatedDepreciation: '0.00', disposalProceeds: '0.00', source: source('ADD-1', '追加处置'),
    },
    {
      eventId: 'DISP-1', assetId: 'FA-1', eventKind: 'disposal', date: '2026-01-20', additionAmount: '0.00',
      disposalCost: '240.00', disposalAccumulatedDepreciation: '40.00', disposalProceeds: '180.00', source: source('DISP-1', '追加处置'),
    },
  ];
}

function input(options: { card?: FinanceFixedAssetCard; events?: FinanceFixedAssetEvent[]; cost?: string; accumulated?: string } = {}): FinanceFixedAssetInput {
  const fixedSource = source('1601', '科目');
  const accumulatedSource = source('1602', '科目');
  const cost = options.cost ?? '1260.00';
  const accumulated = options.accumulated ?? '170.00';
  return {
    period,
    cards: [options.card ?? card()],
    events: options.events ?? events(),
    accounts: [
      { code: '1601', name: '固定资产', category: 'asset', normalDirection: 'debit', auxiliary: 'none', source: fixedSource },
      { code: '1602', name: '累计折旧', category: 'asset', normalDirection: 'debit', auxiliary: 'none', source: accumulatedSource },
    ],
    trialBalance: [
      { accountCode: '1601', openingDebit: '1200.00', openingCredit: '0.00', periodDebit: '300.00', periodCredit: '240.00', closingDebit: cost, closingCredit: '0.00', conserved: true, sourceRefs: [fixedSource] },
      { accountCode: '1602', openingDebit: '0.00', openingCredit: '200.00', periodDebit: '40.00', periodCredit: '10.00', closingDebit: '0.00', closingCredit: accumulated, conserved: true, sourceRefs: [accumulatedSource] },
    ],
  };
}

function fen(value: string): bigint {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(value);
  if (!match) throw new Error(`invalid CNY ${value}`);
  const amount = BigInt(match[2]) * 100n + BigInt(match[3]);
  return match[1] ? -amount : amount;
}

describe('finance fixed asset depreciation, disposal and ledger reconciliation', () => {
  it('calculates exact monthly depreciation, partial disposal and all conservation equations', () => {
    const result = calculateFixedAssets(input());
    expect(result.exceptions).toEqual([]);
    expect(result.conserved).toBe(true);
    expect(result.assets).toHaveLength(1);
    const asset = result.assets[0]!;
    expect(asset).toMatchObject({
      assetId: 'FA-1', openingCost: '1200.00', currentPeriodAdditions: '300.00', disposalCost: '240.00', closingCost: '1260.00',
      openingAccumulatedDepreciation: '200.00', currentPeriodDepreciation: '10.00', disposalAccumulatedDepreciation: '40.00',
      closingAccumulatedDepreciation: '170.00', openingNetBookValue: '1000.00', closingNetBookValue: '1090.00',
      disposalNetBookValue: '200.00', disposalProceeds: '180.00', disposalModelDifference: '-20.00',
      costDifference: '0.00', accumulatedDepreciationDifference: '0.00', netBookValueDifference: '0.00', conserved: true,
    });
    expect(fen(asset.openingCost) + fen(asset.currentPeriodAdditions) - fen(asset.disposalCost)).toBe(fen(asset.closingCost));
    expect(fen(asset.openingAccumulatedDepreciation) + fen(asset.currentPeriodDepreciation) - fen(asset.disposalAccumulatedDepreciation)).toBe(fen(asset.closingAccumulatedDepreciation));
    expect(fen(asset.closingCost) - fen(asset.closingAccumulatedDepreciation)).toBe(fen(asset.closingNetBookValue));
    expect(fen(asset.disposalProceeds) - fen(asset.disposalNetBookValue)).toBe(fen(asset.disposalModelDifference));
    expect(result.accountReconciliations).toEqual([
      expect.objectContaining({ kind: 'accumulated-depreciation', accountCode: '1602', calculatedClosing: '170.00', ledgerBalance: '170.00', difference: '0.00', conserved: true }),
      expect.objectContaining({ kind: 'cost', accountCode: '1601', calculatedClosing: '1260.00', ledgerBalance: '1260.00', difference: '0.00', conserved: true }),
    ]);
    expect(result).toMatchObject({ externalPosting: false, ledgerWriteback: false, voucherGeneration: false, taxDepreciationConclusion: false });
  });

  it('makes half-up fen rounding explicit and rejects hidden rounding under exact policy', () => {
    const roundedCard = card({ originalCost: '1000.00', residualValue: '0.00', usefulLifeYears: '3', inServiceMonth: '2025-12', openingAccumulatedDepreciation: '0.00', openingNetBookValue: '1000.00' });
    const rounded = calculateFixedAssets(input({ card: roundedCard, events: [], cost: '1000.00', accumulated: '27.78' }));
    expect(rounded.exceptions).toEqual([]);
    expect(rounded.assets[0]?.currentPeriodDepreciation).toBe('27.78');

    const exact = calculateFixedAssets(input({ card: { ...roundedCard, depreciationRounding: 'exact' }, events: [], cost: '1000.00', accumulated: '0.00' }));
    expect(exact.exceptions.map((exception) => exception.code)).toContain('fixed-asset-rounding-required');
    expect(exact.assets[0]?.currentPeriodDepreciation).toBe('0.00');
    expect(exact.conserved).toBe(false);
  });

  it('rejects negative/zero life, residual beyond cost and over-depreciation', () => {
    for (const usefulLifeYears of ['-1', '0']) {
      const result = calculateFixedAssets(input({ card: card({ usefulLifeYears }) }));
      expect(result.exceptions.map((exception) => exception.code)).toContain('fixed-asset-input-invalid');
      expect(result.conserved).toBe(false);
    }
    const residual = calculateFixedAssets(input({ card: card({ originalCost: '100.00', residualValue: '100.01', openingAccumulatedDepreciation: '0.00', openingNetBookValue: '100.00' }), events: [] }));
    expect(residual.exceptions.map((exception) => exception.code)).toContain('fixed-asset-input-invalid');

    const fullResidualCard = card({ originalCost: '100.00', residualValue: '100.00', openingAccumulatedDepreciation: '0.00', openingNetBookValue: '100.00' });
    const fullResidual = calculateFixedAssets(input({ card: fullResidualCard, events: [], cost: '100.00', accumulated: '0.00' }));
    expect(fullResidual.exceptions).toEqual([]);
    expect(fullResidual.assets[0]).toMatchObject({ currentPeriodDepreciation: '0.00', closingNetBookValue: '100.00' });

    const overDepreciated = calculateFixedAssets(input({ card: card({ openingAccumulatedDepreciation: '1200.01', openingNetBookValue: '-0.01' }) }));
    expect(overDepreciated.exceptions.map((exception) => exception.code)).toContain('fixed-asset-conservation-violation');
  });

  it('rejects excess disposal, excess accumulated transfer, duplicate assets and duplicate events', () => {
    const excessDisposal = events();
    excessDisposal[1]!.disposalCost = '1500.01';
    expect(calculateFixedAssets(input({ events: excessDisposal })).exceptions.map((exception) => exception.code)).toContain('fixed-asset-conservation-violation');

    const excessTransfer = events();
    excessTransfer[1]!.disposalAccumulatedDepreciation = '210.01';
    expect(calculateFixedAssets(input({ events: excessTransfer })).exceptions.map((exception) => exception.code)).toContain('fixed-asset-conservation-violation');

    const duplicate = input();
    duplicate.cards = [card(), card({ source: source('FA-1-copy') })];
    expect(calculateFixedAssets(duplicate).exceptions.map((exception) => exception.code)).toContain('duplicate-fixed-asset');

    const duplicatedEvents = [...events(), { ...events()[0]!, source: source('ADD-copy', '追加处置') }];
    expect(calculateFixedAssets(input({ events: duplicatedEvents })).exceptions.map((exception) => exception.code)).toContain('duplicate-fixed-asset');
  });

  it('fails closed for unknown accounts and turns ledger differences into revise blockers', () => {
    const unknown = calculateFixedAssets(input({ card: card({ fixedAssetAccountCode: '9999' }) }));
    expect(unknown.exceptions.map((exception) => exception.code)).toContain('unknown-account');
    expect(unknown.conserved).toBe(false);

    const difference = calculateFixedAssets(input({ accumulated: '169.99' }));
    const exception = difference.exceptions.find((item) => item.code === 'fixed-asset-ledger-difference');
    expect(exception).toBeDefined();
    expect(difference.accountReconciliations.find((row) => row.kind === 'accumulated-depreciation')).toMatchObject({ calculatedClosing: '170.00', ledgerBalance: '169.99', difference: '0.01', conserved: false });
    expect(financeIssueResolution(exception!)).toBe('revise');
    expect(difference.conserved).toBe(false);
  });
});
