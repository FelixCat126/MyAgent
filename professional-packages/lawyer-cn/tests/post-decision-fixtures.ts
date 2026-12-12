import type { LegalPostDecisionInput, LegalPostDecisionSource } from '../src/legalPostDecision';

const source = (sourceId: string, locator = '测试来源定位'): LegalPostDecisionSource => ({
  sourceId, locator, excerpt: `SENSITIVE-EXCERPT-${sourceId}`, sha256: 'a'.repeat(64),
});

/** Synthetic records only; no real party, case number, court or payment reference. */
export function postDecisionInput(): LegalPostDecisionInput {
  return {
    schemaVersion: 1,
    asOf: '2026-05-20',
    decision: {
      decisionId: 'DECISION-SECRET', kind: 'judgment', caseNumber: 'CASE-NUMBER-SECRET', issuedDate: '2026-05-01',
      operativeText: 'OPERATIVE-TEXT-SECRET', source: source('SRC-DECISION', '判决主文第一段'),
    },
    parties: [
      { partyId: 'DEBTOR', name: 'DEBTOR-NAME-SECRET', serviceDate: '2026-05-02', serviceSource: source('SRC-SERVICE-D'), effectiveDate: '2026-05-17', effectivenessSource: source('SRC-EFFECTIVE-D') },
      { partyId: 'CREDITOR', name: 'CREDITOR-NAME-SECRET', serviceDate: '2026-05-03', serviceSource: source('SRC-SERVICE-C'), effectiveDate: '2026-05-17', effectivenessSource: source('SRC-EFFECTIVE-C') },
    ],
    obligations: [
      {
        obligationId: 'MONEY-1', kind: 'money', obligorPartyId: 'DEBTOR', creditorPartyId: 'CREDITOR',
        operativeText: 'MONEY-OPERATIVE-SECRET', source: source('SRC-MONEY'), amount: '100.00', currency: 'CNY',
        due: { trigger: 'effective', partyId: 'DEBTOR', offsetDays: 10, mode: 'calendar' }, nonMoneyAction: null,
      },
      {
        obligationId: 'ACTION-1', kind: 'non-money', obligorPartyId: 'DEBTOR', creditorPartyId: 'CREDITOR',
        operativeText: 'ACTION-OPERATIVE-SECRET', source: source('SRC-ACTION'), amount: null, currency: null,
        due: { trigger: 'effective', partyId: 'DEBTOR', offsetDays: 10, mode: 'calendar' }, nonMoneyAction: 'NON-MONEY-ACTION-SECRET',
      },
    ],
    remedies: [{
      remedyId: 'APPEAL-1', partyId: 'DEBTOR', kind: 'appeal', trigger: 'effective', offsetDays: 15,
      mode: 'calendar', basisSource: source('SRC-REMEDY'), rightsDecisionId: 'RIGHTS-APPEAL',
    }],
    receipts: [{
      receiptId: 'RECEIPT-1', uniqueReference: 'BANK-REFERENCE-SECRET', amount: '100.00', currency: 'CNY',
      payerPartyId: 'DEBTOR', payeePartyId: 'CREDITOR', receivedAt: '2026-05-25', source: source('SRC-RECEIPT'),
    }],
    allocations: [{ allocationId: 'ALLOCATION-1', receiptId: 'RECEIPT-1', obligationId: 'MONEY-1', amount: '100.00', source: source('SRC-ALLOCATION') }],
    otherDispositions: [],
    nonMoneyPerformances: [{
      performanceId: 'PERFORMANCE-1', obligationId: 'ACTION-1', performedAt: '2026-05-26', status: 'complete',
      evidence: [source('SRC-PERFORMANCE')], note: 'PERFORMANCE-NOTE-SECRET',
    }],
    rightsDecisions: [{
      rightsDecisionId: 'RIGHTS-APPEAL', partyId: 'DEBTOR', subjectType: 'remedy', subjectId: 'APPEAL-1',
      choice: 'defer', decidedAt: '2026-05-20', note: 'PARTY-RIGHTS-NOTE-SECRET',
    }],
  };
}

export const POST_DECISION_SECRETS = [
  'CASE-NUMBER-SECRET', 'OPERATIVE-TEXT-SECRET', 'DEBTOR-NAME-SECRET', 'CREDITOR-NAME-SECRET',
  'MONEY-OPERATIVE-SECRET', 'ACTION-OPERATIVE-SECRET', 'NON-MONEY-ACTION-SECRET', 'BANK-REFERENCE-SECRET',
  'PERFORMANCE-NOTE-SECRET', 'PARTY-RIGHTS-NOTE-SECRET', 'SENSITIVE-EXCERPT-', '判决主文第一段',
];
