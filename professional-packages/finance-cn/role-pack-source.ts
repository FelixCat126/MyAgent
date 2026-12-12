import type { RolePackManifest } from './role-pack-types';

const decimalAmountSchema = {
  type: 'string',
  pattern: '^(?:0|[1-9]\\d*)\\.\\d{2}$',
};
const signedDecimalAmountSchema = {
  type: 'string',
  pattern: '^-?(?:0|[1-9]\\d*)\\.\\d{2}$',
};

const identifierSchema = { type: 'string', minLength: 1 };
const dateSchema = { type: 'string', format: 'date' };
const revisionSchema = { type: 'integer', minimum: 1 };
const timestampSchema = { type: 'integer', minimum: 0 };
const directionSchema = { type: 'string', enum: ['debit', 'credit'] };
const periodRecordKindSchema = { type: 'string', enum: ['invoice', 'bank'] };
const recordOriginSchema = { type: 'string', enum: ['opening', 'current'] };
const financeFieldSchema = {
  type: 'string',
  enum: [
    'id', 'businessKey', 'invoiceNumber', 'amount', 'direction', 'date', 'counterparty', 'matchGroupId', 'invoiceId', 'bankTransactionId',
    'accountCode', 'accountName', 'accountCategory', 'normalDirection', 'auxiliary', 'debit', 'credit', 'voucherId', 'lineId',
    'documentId', 'dueOn', 'cashFlowItem', 'postedEvidence', 'summary',
    'assetId', 'eventId', 'eventKind', 'originalCost', 'residualValue', 'inServiceMonth', 'usefulLifeYears',
    'openingAccumulatedDepreciation', 'openingNetBookValue', 'additionAmount', 'disposalCost',
    'disposalAccumulatedDepreciation', 'disposalProceeds', 'depreciationMethod', 'depreciationRounding',
    'additionConvention', 'disposalConvention', 'finalPeriodConvention', 'fixedAssetAccountCode',
    'accumulatedDepreciationAccountCode', 'evidenceId', 'reference', 'verified', 'item', 'code',
  ],
};
const sha256Schema = { type: 'string', pattern: '^[a-f0-9]{64}$' };

function objectSchema(required: string[], properties: Record<string, unknown>) {
  return { type: 'object', required, properties, additionalProperties: false };
}

const stringListSchema = {
  type: 'array',
  items: identifierSchema,
  uniqueItems: true,
};
const idListSchema = { ...stringListSchema, minItems: 1 };

const financeSourceRefSchema = objectSchema(
  ['sourceId', 'sheet', 'cell', 'address'],
  {
    sourceId: identifierSchema,
    sheet: identifierSchema,
    cell: identifierSchema,
    address: identifierSchema,
    field: financeFieldSchema,
  },
);

// Avoid repeating the full FinanceField enum inside every fieldSources property.
// A per-property const retains the complete source-ref validation and also binds
// the optional field marker to its property name; the engine still verifies the
// referenced authorized cells and their contents.
const financeFieldSourcesSchema = objectSchema([], Object.fromEntries(
  financeFieldSchema.enum.map((field) => [field, {
    ...financeSourceRefSchema,
    properties: {
      ...financeSourceRefSchema.properties,
      field: { type: 'string', const: field },
    },
  }]),
));

const financePeriodSchema = objectSchema(['id', 'start', 'end'], {
  id: identifierSchema,
  start: dateSchema,
  end: dateSchema,
});

const financeCarriedFromSchema = objectSchema(['periodId', 'lineageId', 'revision', 'closingItemId'], {
  periodId: identifierSchema,
  lineageId: identifierSchema,
  revision: revisionSchema,
  closingItemId: identifierSchema,
});

const financeBusinessRecordProperties = {
  id: identifierSchema,
  invoiceNumber: identifierSchema,
  amount: decimalAmountSchema,
  direction: directionSchema,
  date: dateSchema,
  counterparty: identifierSchema,
  businessKey: identifierSchema,
  opening: { type: 'boolean' },
  carriedFrom: financeCarriedFromSchema,
  source: financeSourceRefSchema,
  fieldSources: financeFieldSourcesSchema,
};

const financeBusinessRecordSchema = objectSchema(
  ['id', 'amount', 'direction', 'source'],
  financeBusinessRecordProperties,
);
const financeInvoiceRecordSchema = objectSchema(
  ['id', 'invoiceNumber', 'amount', 'direction', 'source'],
  financeBusinessRecordProperties,
);
const financeBankTransactionSchema = financeBusinessRecordSchema;
const financeLedgerEntrySchema = objectSchema(['id', 'amount', 'direction', 'source'], {
  id: identifierSchema,
  amount: decimalAmountSchema,
  direction: directionSchema,
  date: dateSchema,
  matchGroupId: identifierSchema,
  invoiceId: identifierSchema,
  bankTransactionId: identifierSchema,
  businessKey: identifierSchema,
  source: financeSourceRefSchema,
  fieldSources: financeFieldSourcesSchema,
});

/** Public union-shaped record retained for existing schema and capability IDs. */
const financeRecordSchema = objectSchema(['id', 'amount', 'direction', 'source'], {
  ...financeBusinessRecordProperties,
  matchGroupId: identifierSchema,
  invoiceId: identifierSchema,
  bankTransactionId: identifierSchema,
});

const financeMatchAllocationSchema = objectSchema(['invoiceId', 'bankTransactionId', 'amount'], {
  invoiceId: identifierSchema,
  bankTransactionId: identifierSchema,
  amount: decimalAmountSchema,
});

const financeMatchGroupSchema = objectSchema(
  ['id', 'kind', 'status', 'direction', 'invoiceIds', 'bankTransactionIds', 'invoiceTotal', 'bankTotal', 'matchedAmount', 'invoiceRemainder', 'bankRemainder', 'allocations', 'ledgerEntryIds', 'groupOnly'],
  {
    id: identifierSchema,
    kind: { type: 'string', enum: ['strong-reference', 'exact-one-to-one', 'exact-subset', 'many-to-many-total'] },
    status: { type: 'string', enum: ['matched', 'partial', 'overpaid', 'group-only'] },
    direction: directionSchema,
    invoiceIds: idListSchema,
    bankTransactionIds: idListSchema,
    invoiceTotal: decimalAmountSchema,
    bankTotal: decimalAmountSchema,
    matchedAmount: decimalAmountSchema,
    invoiceRemainder: decimalAmountSchema,
    bankRemainder: decimalAmountSchema,
    allocations: { type: 'array', items: financeMatchAllocationSchema },
    ledgerEntryIds: stringListSchema,
    groupOnly: { type: 'boolean' },
  },
);

const financeGroupOnlyMatchSchema = {
  ...financeMatchGroupSchema,
  properties: {
    ...financeMatchGroupSchema.properties,
    kind: { type: 'string', const: 'many-to-many-total' },
    status: { type: 'string', const: 'group-only' },
    invoiceIds: { ...idListSchema, minItems: 2 },
    bankTransactionIds: { ...idListSchema, minItems: 2 },
    matchedAmount: { type: 'string', const: '0.00' },
    allocations: { type: 'array', items: financeMatchAllocationSchema, maxItems: 0 },
    groupOnly: { type: 'boolean', const: true },
  },
};

const financeExceptionCodeSchema = {
  type: 'string',
  enum: [
    'invalid-row', 'invalid-record', 'identifier-precision-risk', 'leading-zero-amount',
    'duplicate-record-id', 'duplicate-business-key', 'direction-conflict', 'counterparty-conflict',
    'unresolved-strong-reference', 'ambiguous-match', 'subset-search-limit', 'partial-match',
    'over-match', 'group-only', 'unmatched-invoice', 'unmatched-bank-transaction',
    'ledger-unattached', 'ledger-attachment-ambiguous', 'ledger-direction-conflict', 'outside-period',
    'duplicate-occupancy', 'invalid-allocation', 'conservation-violation',
    'accounting-input-invalid', 'voucher-unbalanced', 'duplicate-voucher', 'unknown-account', 'opening-incomplete',
    'opening-unbalanced', 'trial-balance-violation', 'auxiliary-incomplete', 'auxiliary-conservation-violation',
    'cash-flow-unclassified', 'cash-flow-conservation-violation', 'statement-mapping-invalid',
    'statement-conservation-violation', 'invalid-close-adjustment',
    'fixed-asset-input-invalid', 'duplicate-fixed-asset', 'fixed-asset-conservation-violation',
    'fixed-asset-rounding-required', 'fixed-asset-ledger-difference', 'UNVERIFIED_MATERIAL', 'unverified-evidence',
  ],
};
const financeExceptionSchema = objectSchema(
  ['code', 'severity', 'message', 'recordIds', 'candidateIds', 'sourceRefs'],
  {
    code: financeExceptionCodeSchema,
    severity: { type: 'string', enum: ['warning', 'error'] },
    message: { type: 'string' },
    recordIds: stringListSchema,
    candidateIds: stringListSchema,
    sourceRefs: { type: 'array', items: financeSourceRefSchema, uniqueItems: true },
  },
);

const financeClosingItemSchema = objectSchema(
  ['id', 'kind', 'recordId', 'origin', 'status', 'amount', 'availableAmount', 'allocatedAmount', 'source'],
  {
    id: identifierSchema,
    kind: periodRecordKindSchema,
    recordId: identifierSchema,
    origin: recordOriginSchema,
    status: { type: 'string', enum: ['unmatched', 'partial', 'excess', 'group-only'] },
    amount: decimalAmountSchema,
    availableAmount: decimalAmountSchema,
    allocatedAmount: decimalAmountSchema,
    resolvedAmount: decimalAmountSchema,
    source: financeSourceRefSchema,
    carriedFrom: financeCarriedFromSchema,
  },
);

const financeOpeningItemSchema = objectSchema(['kind', 'record', 'amount', 'carriedFrom'], {
  kind: periodRecordKindSchema,
  record: financeBusinessRecordSchema,
  amount: decimalAmountSchema,
  carriedFrom: financeCarriedFromSchema,
});
const financeOpeningEvidenceSchema = objectSchema(['period', 'lineageId', 'revision', 'closingItems'], {
  period: financePeriodSchema,
  lineageId: identifierSchema,
  revision: revisionSchema,
  resultFingerprint: sha256Schema,
  closingItems: { type: 'array', items: financeClosingItemSchema },
  excludedClosingItems: { type: 'array', items: objectSchema(['closingItemId', 'reason', 'reviewer', 'reviewedAt', 'source'], {
    closingItemId: identifierSchema,
    reason: identifierSchema,
    reviewer: identifierSchema,
    reviewedAt: identifierSchema,
    source: financeSourceRefSchema,
  }) },
});

const financeRecordBalanceSchema = objectSchema(
  ['kind', 'recordId', 'origin', 'availableAmount', 'allocatedAmount', 'remainingAmount', 'source'],
  {
    kind: periodRecordKindSchema,
    recordId: identifierSchema,
    origin: recordOriginSchema,
    availableAmount: decimalAmountSchema,
    allocatedAmount: decimalAmountSchema,
    remainingAmount: decimalAmountSchema,
    source: financeSourceRefSchema,
    carriedFrom: financeCarriedFromSchema,
  },
);
const financeDeferredItemSchema = objectSchema(
  ['kind', 'recordId', 'record', 'amount', 'date', 'reason', 'source'],
  {
    kind: periodRecordKindSchema,
    recordId: identifierSchema,
    record: financeBusinessRecordSchema,
    amount: decimalAmountSchema,
    date: dateSchema,
    reason: { type: 'string', const: 'outside-period' },
    source: financeSourceRefSchema,
  },
);
const financePeriodSideConservationSchema = objectSchema(
  ['openingAmount', 'currentAmount', 'allocatedAmount', 'closingAmount', 'deferredAmount', 'resolvedAmount', 'difference', 'conserved'],
  {
    openingAmount: decimalAmountSchema,
    currentAmount: decimalAmountSchema,
    allocatedAmount: decimalAmountSchema,
    closingAmount: decimalAmountSchema,
    deferredAmount: decimalAmountSchema,
    resolvedAmount: decimalAmountSchema,
    difference: signedDecimalAmountSchema,
    conserved: { type: 'boolean' },
  },
);
const financePeriodConservationSchema = objectSchema(['invoice', 'bank'], {
  invoice: financePeriodSideConservationSchema,
  bank: financePeriodSideConservationSchema,
});

const financePendingReasonSchema = {
  type: 'string',
  enum: ['missing-invoice', 'missing-payment', 'missing-evidence', 'partial-match', 'excess-payment', 'group-only', 'amount-difference', 'counterparty-review', 'other'],
};
const financePendingActionKindSchema = {
  type: 'string',
  enum: ['follow-up', 'supplement-evidence', 'receipt', 'payment', 'refund', 'write-off', 'clearing-reversal'],
};
const financePendingEvidenceSchema = objectSchema(
  ['evidenceId', 'reference', 'amount', 'direction', 'date', 'verified', 'source', 'fieldSources'],
  {
    evidenceId: identifierSchema,
    reference: identifierSchema,
    amount: decimalAmountSchema,
    direction: directionSchema,
    date: dateSchema,
    verified: { type: 'boolean' },
    source: financeSourceRefSchema,
    fieldSources: financeFieldSourcesSchema,
  },
);
const financePendingActionProperties = {
  id: identifierSchema,
  closingItemId: identifierSchema,
  kind: financePendingActionKindSchema,
  amount: decimalAmountSchema,
  pendingReason: financePendingReasonSchema,
  ownerId: identifierSchema,
  dueOn: dateSchema,
  actionOn: dateSchema,
  note: identifierSchema,
  reviewer: identifierSchema,
  reviewedAt: { type: 'string', format: 'date-time' },
  source: financeSourceRefSchema,
  evidence: financePendingEvidenceSchema,
  reversesActionId: identifierSchema,
};
const financePendingActionRequired = ['id', 'closingItemId', 'kind', 'amount', 'pendingReason', 'ownerId', 'dueOn', 'actionOn', 'note', 'reviewer', 'reviewedAt', 'source'];
const financePendingActionInputSchema = objectSchema(financePendingActionRequired, financePendingActionProperties);
const financePendingActionSchema = objectSchema(
  [...financePendingActionRequired, 'revision'],
  { ...financePendingActionProperties, revision: revisionSchema },
);
const financePendingActionStateSchema = objectSchema(
  [...financePendingActionRequired, 'revision'],
  {
    ...financePendingActionProperties, revision: revisionSchema, reversedByActionId: identifierSchema,
    clearingStatus: { type: 'string', enum: ['source-verified', 'review-approved', 'unverified-draft'] },
  },
);
const financePendingItemStateSchema = objectSchema(
  ['closingItemId', 'kind', 'recordId', 'originalAmount', 'clearedAmount', 'remainingAmount', 'status', 'pendingReason', 'ownerId', 'dueOn', 'ageDays', 'overdue', 'source', 'actionIds'],
  {
    closingItemId: identifierSchema,
    kind: periodRecordKindSchema,
    recordId: identifierSchema,
    originalAmount: decimalAmountSchema,
    clearedAmount: decimalAmountSchema,
    remainingAmount: decimalAmountSchema,
    status: { type: 'string', enum: ['open', 'partially-cleared', 'cleared'] },
    pendingReason: financePendingReasonSchema,
    ownerId: identifierSchema,
    dueOn: dateSchema,
    ageDays: { type: ['integer', 'null'], minimum: 0 },
    overdue: { type: 'boolean' },
    source: financeSourceRefSchema,
    actionIds: stringListSchema,
  },
);
const financePendingResolutionSchema = objectSchema(
  ['asOf', 'states', 'actions', 'clearedAmount', 'remainingAmount', 'openCount', 'clearedCount', 'conserved', 'externalPosting', 'bankExecution'],
  {
    asOf: dateSchema,
    states: { type: 'array', items: financePendingItemStateSchema },
    actions: { type: 'array', items: financePendingActionStateSchema },
    clearedAmount: decimalAmountSchema,
    remainingAmount: decimalAmountSchema,
    openCount: { type: 'integer', minimum: 0 },
    clearedCount: { type: 'integer', minimum: 0 },
    conserved: { type: 'boolean', const: true },
    externalPosting: { type: 'boolean', const: false },
    bankExecution: { type: 'boolean', const: false },
  },
);

const nonNegativeIntegerSchema = { type: 'integer', minimum: 0 };
const financeReconciliationSummarySchema = objectSchema(
  ['invoiceCount', 'bankTransactionCount', 'ledgerEntryCount', 'matchGroupCount', 'allocationGroupCount', 'groupOnlyCount', 'invoiceTotal', 'bankTransactionTotal', 'matchedAmount', 'groupOnlyAmount', 'unmatchedInvoiceAmount', 'unmatchedBankTransactionAmount', 'partialInvoiceAmount', 'excessBankTransactionAmount', 'exceptionCount'],
  {
    invoiceCount: nonNegativeIntegerSchema,
    bankTransactionCount: nonNegativeIntegerSchema,
    ledgerEntryCount: nonNegativeIntegerSchema,
    matchGroupCount: nonNegativeIntegerSchema,
    allocationGroupCount: nonNegativeIntegerSchema,
    groupOnlyCount: nonNegativeIntegerSchema,
    invoiceTotal: decimalAmountSchema,
    bankTransactionTotal: decimalAmountSchema,
    matchedAmount: decimalAmountSchema,
    groupOnlyAmount: decimalAmountSchema,
    unmatchedInvoiceAmount: decimalAmountSchema,
    unmatchedBankTransactionAmount: decimalAmountSchema,
    partialInvoiceAmount: decimalAmountSchema,
    excessBankTransactionAmount: decimalAmountSchema,
    exceptionCount: nonNegativeIntegerSchema,
  },
);

const financeLedgerAttachmentSchema = objectSchema(['ledgerEntryId', 'matchGroupId', 'amount'], {
  ledgerEntryId: identifierSchema,
  matchGroupId: identifierSchema,
  amount: decimalAmountSchema,
});
const financeReconciliationSchema = objectSchema(
  ['invoices', 'bankTransactions', 'ledgerEntries', 'groups', 'allocations', 'ledgerAttachments', 'exceptions', 'summary'],
  {
    invoices: { type: 'array', items: financeInvoiceRecordSchema },
    bankTransactions: { type: 'array', items: financeBankTransactionSchema },
    ledgerEntries: { type: 'array', items: financeLedgerEntrySchema },
    groups: { type: 'array', items: financeMatchGroupSchema },
    allocations: { type: 'array', items: financeMatchAllocationSchema },
    ledgerAttachments: { type: 'array', items: financeLedgerAttachmentSchema },
    exceptions: { type: 'array', items: financeExceptionSchema },
    summary: financeReconciliationSummarySchema,
    period: financePeriodSchema,
    openingEvidence: financeOpeningEvidenceSchema,
    openingItems: { type: 'array', items: financeOpeningItemSchema },
    balances: { type: 'array', items: financeRecordBalanceSchema },
    closingItems: { type: 'array', items: financeClosingItemSchema },
    deferredItems: { type: 'array', items: financeDeferredItemSchema },
    periodConservation: financePeriodConservationSchema,
    pendingResolution: financePendingResolutionSchema,
  },
);

const financeColumnSchema = { type: 'string', pattern: '^[A-Za-z]{1,3}$' };
const financeMappingColumnsSchema = objectSchema([], {
  id: financeColumnSchema,
  businessKey: financeColumnSchema,
  invoiceNumber: financeColumnSchema,
  amount: financeColumnSchema,
  direction: financeColumnSchema,
  date: financeColumnSchema,
  counterparty: financeColumnSchema,
  matchGroupId: financeColumnSchema,
  invoiceId: financeColumnSchema,
  bankTransactionId: financeColumnSchema,
  accountCode: financeColumnSchema,
  accountName: financeColumnSchema,
  accountCategory: financeColumnSchema,
  normalDirection: financeColumnSchema,
  auxiliary: financeColumnSchema,
  debit: financeColumnSchema,
  credit: financeColumnSchema,
  voucherId: financeColumnSchema,
  lineId: financeColumnSchema,
  summary: financeColumnSchema,
  documentId: financeColumnSchema,
  dueOn: financeColumnSchema,
  cashFlowItem: financeColumnSchema,
  postedEvidence: financeColumnSchema,
  assetId: financeColumnSchema,
  eventId: financeColumnSchema,
  eventKind: financeColumnSchema,
  originalCost: financeColumnSchema,
  residualValue: financeColumnSchema,
  inServiceMonth: financeColumnSchema,
  usefulLifeYears: financeColumnSchema,
  openingAccumulatedDepreciation: financeColumnSchema,
  openingNetBookValue: financeColumnSchema,
  additionAmount: financeColumnSchema,
  disposalCost: financeColumnSchema,
  disposalAccumulatedDepreciation: financeColumnSchema,
  disposalProceeds: financeColumnSchema,
  depreciationMethod: financeColumnSchema,
  depreciationRounding: financeColumnSchema,
  additionConvention: financeColumnSchema,
  disposalConvention: financeColumnSchema,
  finalPeriodConvention: financeColumnSchema,
  fixedAssetAccountCode: financeColumnSchema,
  accumulatedDepreciationAccountCode: financeColumnSchema,
});
const financeSourceMappingSchema = objectSchema(['columns'], {
  columns: financeMappingColumnsSchema,
  direction: directionSchema,
});
const financeSourceProvenanceSchema = objectSchema([], {
  originalPath: identifierSchema,
  snapshotPath: identifierSchema,
  size: nonNegativeIntegerSchema,
  sha256: sha256Schema,
});

const financeTableCellSchema = objectSchema(['address', 'value'], {
  address: identifierSchema,
  value: { type: ['string', 'number', 'boolean', 'null'] },
  formula: { type: 'string' },
});
const financeTablePreviewSchema = objectSchema(
  ['sheet', 'range', 'columns', 'rows', 'totalRows', 'truncated', 'warnings'],
  {
    sheet: identifierSchema,
    range: identifierSchema,
    columns: { type: 'array', items: financeColumnSchema, minItems: 1, uniqueItems: true },
    rows: { type: 'array', items: { type: 'array', items: financeTableCellSchema } },
    totalRows: nonNegativeIntegerSchema,
    truncated: { type: 'boolean' },
    warnings: { type: 'array', items: { type: 'string' }, uniqueItems: true },
  },
);
const financeSourceKindSchema = { type: 'string', enum: ['invoice', 'bank', 'ledger', 'accounts', 'opening-balances', 'vouchers', 'fixed-assets', 'fixed-asset-events', 'prior-period-income', 'prior-period-cash-flow'] };
const financeEngineSourceInputSchema = objectSchema(['id', 'kind', 'sheet', 'range', 'hasHeader', 'mapping'], {
  id: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,80}$' },
  kind: financeSourceKindSchema,
  name: { type: 'string' },
  path: identifierSchema,
  sheet: identifierSchema,
  range: identifierSchema,
  hasHeader: { type: 'boolean' },
  mapping: financeSourceMappingSchema,
  table: financeTablePreviewSchema,
  provenance: financeSourceProvenanceSchema,
});
const financeSourceAuditSchema = objectSchema(
  ['id', 'kind', 'name', 'sheet', 'range', 'hasHeader', 'mapping', 'recordCount', 'warnings'],
  {
    id: identifierSchema,
    kind: financeSourceKindSchema,
    name: identifierSchema,
    path: identifierSchema,
    sheet: identifierSchema,
    range: identifierSchema,
    hasHeader: { type: 'boolean' },
    mapping: financeSourceMappingSchema,
    recordCount: nonNegativeIntegerSchema,
    warnings: { type: 'array', items: { type: 'string' } },
    provenance: financeSourceProvenanceSchema,
  },
);

const financeSourceRevisionInputSchema = objectSchema(
  ['operation', 'sourceId', 'newSha256', 'reason', 'reviewer', 'reviewedAt'],
  {
    operation: { type: 'string', enum: ['add', 'replace'] },
    sourceId: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,80}$' },
    expectedPreviousSha256: sha256Schema,
    newSha256: sha256Schema,
    reason: identifierSchema,
    reviewer: identifierSchema,
    reviewedAt: { type: 'string', format: 'date-time' },
  },
);

const financeAmountOverrideInputSchema = objectSchema(['kind', 'recordId', 'amount', 'reason'], {
  kind: { type: 'string', enum: ['invoice', 'bank', 'ledger'] },
  recordId: identifierSchema,
  amount: decimalAmountSchema,
  reason: identifierSchema,
});
const financeMappingOverrideInputSchema = objectSchema(['sourceId', 'mapping', 'reason'], {
  sourceId: identifierSchema,
  mapping: financeSourceMappingSchema,
  reason: identifierSchema,
});
const financeManualAllocationInputSchema = objectSchema(['groupId', 'invoiceId', 'bankTransactionId', 'amount', 'reason'], {
  groupId: identifierSchema,
  invoiceId: identifierSchema,
  bankTransactionId: identifierSchema,
  amount: decimalAmountSchema,
  reason: identifierSchema,
});
const withRevision = (schema: ReturnType<typeof objectSchema>) => ({
  ...schema,
  required: [...schema.required, 'revision'],
  properties: { ...schema.properties, revision: revisionSchema },
});
const financeAmountOverrideSchema = withRevision(financeAmountOverrideInputSchema);
const financeMappingOverrideSchema = withRevision(financeMappingOverrideInputSchema);
const financeManualAllocationSchema = withRevision(financeManualAllocationInputSchema);
const financeSourceRevisionSchema = {
  ...withRevision(financeSourceRevisionInputSchema),
  required: [...withRevision(financeSourceRevisionInputSchema).required, 'source'],
  properties: {
    ...withRevision(financeSourceRevisionInputSchema).properties,
    source: {
      ...financeSourceAuditSchema,
      required: [...financeSourceAuditSchema.required, 'path', 'provenance'],
    },
  },
};

const financeReviewInputSchema = objectSchema(['exceptionIds', 'decision', 'reason', 'decidedAt'], {
  exceptionIds: idListSchema,
  decision: { type: 'string', enum: ['reviewed', 'rejected'] },
  reason: identifierSchema,
  decidedAt: timestampSchema,
});
const financeCurrentReviewDecisionInputSchema = objectSchema(
  ['issueId', 'fingerprint', 'issueRevision', 'decision', 'reviewer', 'reason', 'decidedAt'],
  {
    issueId: identifierSchema,
    fingerprint: identifierSchema,
    issueRevision: revisionSchema,
    decision: { type: 'string', enum: ['reviewed', 'rejected'] },
    reviewer: identifierSchema,
    reason: identifierSchema,
    decidedAt: timestampSchema,
  },
);
const financeReviewDecisionSchema = objectSchema(['exceptionId', 'decision', 'reason', 'decidedAt', 'revision'], {
  exceptionId: identifierSchema,
  decision: { type: 'string', enum: ['reviewed', 'rejected'] },
  reason: identifierSchema,
  decidedAt: timestampSchema,
  revision: revisionSchema,
  fingerprint: identifierSchema,
  reviewer: identifierSchema,
});
const financeReviewIssueSchema = objectSchema(
  ['id', 'fingerprint', 'revision', 'code', 'severity', 'message', 'recordIds', 'candidateIds', 'sourceRefs', 'resolution', 'status'],
  {
    id: identifierSchema,
    fingerprint: identifierSchema,
    revision: revisionSchema,
    code: financeExceptionCodeSchema,
    severity: { type: 'string', enum: ['warning', 'error'] },
    message: { type: 'string' },
    recordIds: stringListSchema,
    candidateIds: stringListSchema,
    sourceRefs: { type: 'array', items: financeSourceRefSchema, uniqueItems: true },
    resolution: { type: 'string', enum: ['review', 'revise'] },
    status: { type: 'string', enum: ['pending', 'reviewed', 'rejected'] },
  },
);
const financeReviewSummarySchema = objectSchema(
  ['revision', 'total', 'pendingCount', 'reviewedCount', 'rejectedCount', 'reviseRequiredCount', 'readyForFinalDelivery'],
  {
    revision: nonNegativeIntegerSchema,
    total: nonNegativeIntegerSchema,
    pendingCount: nonNegativeIntegerSchema,
    reviewedCount: nonNegativeIntegerSchema,
    rejectedCount: nonNegativeIntegerSchema,
    reviseRequiredCount: nonNegativeIntegerSchema,
    readyForFinalDelivery: { type: 'boolean' },
  },
);

const financeWorkbookCellSchema = { type: ['string', 'number', 'boolean', 'null'] };
const financeWorkbookSheetSchema = objectSchema(['name', 'columns', 'rows', 'stringAmountColumns'], {
  name: identifierSchema,
  columns: { type: 'array', items: { type: 'string' } },
  rows: { type: 'array', items: { type: 'array', items: financeWorkbookCellSchema } },
  stringAmountColumns: { type: 'array', items: nonNegativeIntegerSchema, uniqueItems: true },
});
const financeWorkbookSpecSchema = objectSchema(['name', 'sheets'], {
  name: identifierSchema,
  sheets: { type: 'array', items: financeWorkbookSheetSchema },
});
const financeExceptionRowSchema = objectSchema(['code', 'severity', 'message', 'recordIds', 'candidateIds', 'sourceCells'], {
  code: financeExceptionCodeSchema,
  severity: { type: 'string', enum: ['warning', 'error'] },
  message: { type: 'string' },
  recordIds: stringListSchema,
  candidateIds: stringListSchema,
  sourceCells: { type: 'array', items: { type: 'string' } },
});
const financeReportDataSchema = objectSchema(['markdown', 'exceptionRows', 'workbook'], {
  markdown: { type: 'string' },
  exceptionRows: { type: 'array', items: financeExceptionRowSchema },
  workbook: financeWorkbookSpecSchema,
});

const financeDeliveryModeSchema = { type: 'string', enum: ['draft', 'final'] };
const financeDeliveryScopeSchema = { type: 'string', enum: ['redacted-summary', 'sensitive-detail'] };
const financeSignedRuleBasisSchema = objectSchema(['kind', 'asOf', 'resources'], {
  kind: { type: 'string', const: 'signed-rule-resources' },
  asOf: dateSchema,
  // Descriptor identity/SHA/cardinality is enforced by the host and engine, not duplicated into a deep manifest tree.
  resources: { type: 'array', minItems: 1, maxItems: 1, items: {} },
});
const financeRuleBasisSchema = objectSchema(['kind'], {
  kind: { type: 'string', enum: ['rule-free-deterministic', 'signed-rule-resources'] },
  reason: identifierSchema,
  asOf: dateSchema,
  resources: { type: 'array', items: {} },
});
const financeDeliveryClassificationSchema = objectSchema(
  ['mode', 'testDraft', 'scope', 'resultFingerprint', 'readyForFinalDelivery', 'ruleBasis'],
  {
    mode: financeDeliveryModeSchema,
    testDraft: { type: 'boolean', const: false },
    scope: financeDeliveryScopeSchema,
    resultFingerprint: sha256Schema,
    readyForFinalDelivery: { type: 'boolean' },
    ruleBasis: financeRuleBasisSchema,
  },
);
const financeArtifactStepArchiveEntrySchema = objectSchema(['kind', 'stepId', 'path', 'name'], {
  kind: { type: 'string', const: 'artifact-step' },
  stepId: { type: 'string', enum: ['render-document', 'render-pdf', 'render-workbook'] },
  path: { type: 'string', const: 'artifact' },
  name: identifierSchema,
});
const financeInlineJsonArchiveEntrySchema = objectSchema(['kind', 'name', 'content'], {
  kind: { type: 'string', const: 'inline-json' },
  name: { type: 'string', const: 'run.json' },
  content: {},
});
const financeArchiveEntrySchema = {
  oneOf: [financeArtifactStepArchiveEntrySchema, financeInlineJsonArchiveEntrySchema],
};
const financeDeliveryPlanSchema = objectSchema(
  ['generationId', 'sourceRequestId', 'lineageId', 'revision', 'mode', 'testDraft', 'scope', 'resultFingerprint', 'review', 'document', 'pdf', 'workbook', 'archive'],
  {
    generationId: identifierSchema,
    sourceRequestId: identifierSchema,
    lineageId: identifierSchema,
    revision: revisionSchema,
    mode: financeDeliveryModeSchema,
    testDraft: { type: 'boolean', const: false },
    scope: financeDeliveryScopeSchema,
    resultFingerprint: sha256Schema,
    review: financeReviewSummarySchema,
    document: objectSchema(['name', 'format', 'content'], {
      name: identifierSchema,
      format: { type: 'string', const: 'docx' },
      content: objectSchema(['format', 'text'], {
        format: { type: 'string', const: 'markdown' },
        text: { type: 'string' },
      }),
    }),
    pdf: objectSchema(['name', 'format', 'content'], {
      name: identifierSchema,
      format: { type: 'string', const: 'pdf' },
      content: objectSchema(['format', 'text'], {
        format: { type: 'string', const: 'markdown' },
        text: { type: 'string' },
      }),
    }),
    workbook: financeWorkbookSpecSchema,
    archive: objectSchema(['name', 'entries', 'manifest'], {
      name: identifierSchema,
      entries: { type: 'array', items: financeArchiveEntrySchema },
      manifest: objectSchema(['name', 'content'], {
        name: { type: 'string', const: 'manifest.json' },
        content: objectSchema(
          ['schemaVersion', 'generationId', 'sourceRequestId', 'lineageId', 'revision', 'mode', 'testDraft', 'scope', 'resultFingerprint', 'readyForFinalDelivery', 'ruleBasis', 'classification', 'review', 'generatorVersion', 'sources', 'warnings'],
          {
            schemaVersion: { type: 'integer', const: 1 },
            generationId: identifierSchema,
            sourceRequestId: identifierSchema,
            lineageId: identifierSchema,
            revision: revisionSchema,
            mode: financeDeliveryModeSchema,
            testDraft: { type: 'boolean', const: false },
            scope: financeDeliveryScopeSchema,
            resultFingerprint: sha256Schema,
            readyForFinalDelivery: { type: 'boolean' },
            ruleBasis: financeRuleBasisSchema,
            classification: financeDeliveryClassificationSchema,
            review: financeReviewSummarySchema,
            generatorVersion: { type: 'string', const: 'finance-cn-1.12.0' },
            sources: { type: 'array', items: {} },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        ),
      }),
    }),
  },
);

const financePublishedArtifactSchema = objectSchema(['kind', 'name', 'path', 'size', 'type'], {
  kind: { type: 'string', enum: ['workbook', 'explanation', 'run', 'manifest', 'archive'] },
  name: identifierSchema,
  path: identifierSchema,
  size: nonNegativeIntegerSchema,
  type: identifierSchema,
  sha256: sha256Schema,
});
const financePublicationSchema = objectSchema(['published', 'generationId', 'lineageId', 'revision', 'mode', 'testDraft', 'scope', 'resultFingerprint', 'artifacts'], {
  published: { type: 'boolean', const: true },
  generationId: identifierSchema,
  lineageId: identifierSchema,
  revision: revisionSchema,
  mode: financeDeliveryModeSchema,
  testDraft: { type: 'boolean', const: false },
  scope: financeDeliveryScopeSchema,
  resultFingerprint: sha256Schema,
  artifacts: { type: 'array', items: financePublishedArtifactSchema },
});

const financeRunResultSchema = objectSchema(
  ['requestId', 'title', 'lineageId', 'revision', 'resultFingerprint', 'sources', 'reconciliation', 'warnings', 'amountOverrides', 'mappingOverrides', 'manualAllocations', 'sourceRevisions', 'pendingActions', 'closeAdjustments', 'reviewDecisions', 'issues', 'reviewSummary', 'report', 'deliveryPreparations', 'publications'],
  {
    requestId: identifierSchema,
    title: { type: 'string' },
    lineageId: identifierSchema,
    revision: revisionSchema,
    resultFingerprint: sha256Schema,
    parentRequestId: identifierSchema,
    sources: { type: 'array', items: financeSourceAuditSchema },
    reconciliation: financeReconciliationSchema,
    accountingClose: {},
    financialManagement: {},
    warnings: { type: 'array', items: { type: 'string' } },
    amountOverrides: { type: 'array', items: financeAmountOverrideSchema },
    mappingOverrides: { type: 'array', items: financeMappingOverrideSchema },
    manualAllocations: { type: 'array', items: financeManualAllocationSchema },
    sourceRevisions: { type: 'array', items: financeSourceRevisionSchema },
    pendingActions: { type: 'array', items: financePendingActionSchema },
    closeAdjustments: { type: 'array', items: {} },
    reviewDecisions: { type: 'array', items: financeReviewDecisionSchema },
    issues: { type: 'array', items: financeReviewIssueSchema },
    reviewSummary: financeReviewSummarySchema,
    report: financeReportDataSchema,
    deliveryPreparations: { type: 'array', items: financeDeliveryPlanSchema },
    publications: { type: 'array', items: financePublicationSchema },
  },
);

const financePriorPeriodItemSchema = objectSchema(['item', 'amount', 'source'], {
  item: identifierSchema, amount: signedDecimalAmountSchema, source: financeSourceRefSchema,
  fieldSources: financeFieldSourcesSchema,
});
const financePriorPeriodCashFlowSchema = objectSchema(['code', 'amount', 'source'], {
  code: identifierSchema, amount: signedDecimalAmountSchema, source: financeSourceRefSchema,
  fieldSources: financeFieldSourcesSchema,
});
const financePriorPeriodActivitySchema = objectSchema(['period', 'source', 'incomeItems', 'cashFlowItems'], {
  period: financePeriodSchema,
  source: financeSourceRefSchema,
  incomeItems: { type: 'array', minItems: 1, items: financePriorPeriodItemSchema },
  cashFlowItems: { type: 'array', minItems: 1, items: financePriorPeriodCashFlowSchema },
});

const journalSourceKindSchema = { type: 'string', enum: ['vouchers', 'accounts', 'opening-balances'] };
const journalMappingColumnsSchema = objectSchema([], Object.fromEntries(
  ['voucherId', 'lineId', 'date', 'accountCode', 'accountName', 'debit', 'credit', 'amount', 'direction', 'summary', 'counterparty', 'documentId', 'accountCategory', 'normalDirection']
    .map((field) => [field, financeColumnSchema]),
));
const financeJournalAuditSourceInputSchema = objectSchema(['id', 'kind', 'sheet', 'range', 'hasHeader', 'mapping'], {
  id: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,80}$' },
  kind: journalSourceKindSchema,
  name: { type: 'string' },
  path: identifierSchema,
  sheet: identifierSchema,
  range: identifierSchema,
  hasHeader: { type: 'boolean' },
  mapping: objectSchema(['columns'], { columns: journalMappingColumnsSchema }),
});
const financeJournalAuditOptionsSchema = objectSchema([], {
  informational: { type: 'boolean' },
  hideInformational: { type: 'boolean' },
});
const financeEngineInputSchema = objectSchema(['operation', 'requestId', 'revision'], {
  operation: { type: 'string', enum: ['run', 'revise', 'review', 'deliver'] },
  requestId: identifierSchema,
  title: { type: 'string', maxLength: 200 },
  revision: revisionSchema,
  period: financePeriodSchema,
  priorPeriodActivity: financePriorPeriodActivitySchema,
  openingEvidence: financeOpeningEvidenceSchema,
  openingItems: { type: 'array', items: financeOpeningItemSchema },
  closePolicy: {},
  closeAdjustments: { type: 'array', items: {} },
  expectedFingerprint: sha256Schema,
  ruleResourceBasis: financeSignedRuleBasisSchema,
  resource: {},
  sources: { type: 'array', items: financeEngineSourceInputSchema },
  sourceRevisions: { type: 'array', minItems: 1, maxItems: 30, items: financeSourceRevisionInputSchema },
  amountOverrides: { type: 'array', items: financeAmountOverrideInputSchema },
  mappingOverrides: { type: 'array', items: financeMappingOverrideInputSchema },
  manualAllocations: { type: 'array', items: financeManualAllocationInputSchema },
  pendingActions: { type: 'array', items: financePendingActionInputSchema },
  review: financeReviewInputSchema,
  decisions: { type: 'array', items: financeCurrentReviewDecisionInputSchema },
  delivery: objectSchema(['generationId'], {
    generationId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$' },
    mode: financeDeliveryModeSchema,
    scope: financeDeliveryScopeSchema,
    sensitiveAuthorization: objectSchema(['detailGranted', 'scopeGranted'], {
      detailGranted: { type: 'boolean' }, scopeGranted: { type: 'boolean' },
    }),
  }),
  financialManagement: {},
  workbench: {},
  journalAudit: objectSchema(['sources'], {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    period: financePeriodSchema,
    options: financeJournalAuditOptionsSchema,
    sources: { type: 'array', minItems: 1, maxItems: 3, items: financeJournalAuditSourceInputSchema },
  }),
});

const financeWorkbenchSolveSchema = objectSchema(['output', 'target', 'parameter'], {
  output: { type: 'string' }, target: { type: 'string' }, parameter: { type: 'string' },
});
const financeWorkbenchScenarioSchema = objectSchema(['id', 'label', 'overrides'], {
  id: identifierSchema, label: { type: 'string' }, overrides: {},
});
const financeWorkbenchSensitivitySchema = objectSchema(['parameter', 'values'], {
  parameter: { type: 'string' }, values: { type: 'array', minItems: 1, maxItems: 128, items: { type: 'string' } },
  output: { type: 'string' },
});
const financeWorkbenchRequestSchema = objectSchema(['calculator', 'input'], {
  calculator: { type: 'string', enum: ['cvp', 'leverage', 'capital-cost', 'investment', 'valuation'] },
  input: {},
  solve: financeWorkbenchSolveSchema,
  scenarios: { type: 'array', items: financeWorkbenchScenarioSchema },
  sensitivity: financeWorkbenchSensitivitySchema,
});
const financeWorkbenchSolveResultSchema = objectSchema(['output', 'parameter', 'target', 'status', 'value', 'verifiedValue', 'expression'], {
  output: { type: 'string' }, parameter: { type: 'string' }, target: { type: 'string' },
  status: { type: 'string', enum: ['solved', 'no-root', 'non-unique', 'not-converged', 'invalid'] },
  value: { type: ['string', 'null'] }, verifiedValue: { type: ['string', 'null'] },
  verification: { type: 'string', enum: ['exact', 'rounded-residual'] },
  residual: { type: ['string', 'null'] }, expression: { type: 'string' },
  iterations: nonNegativeIntegerSchema, reason: { type: 'string' },
});
const financeWorkbenchRowSchema = objectSchema(['id', 'label', 'output', 'value', 'delta', 'inputs', 'status'], {
  id: identifierSchema, label: { type: 'string' }, output: { type: 'string' },
  value: { type: ['string', 'null'] }, delta: { type: ['string', 'null'] }, inputs: {},
  status: { type: 'string', enum: ['ok', 'invalid'] }, reason: { type: 'string' },
});
const financeWorkbenchTraceNodeSchema = objectSchema(['nodeId', 'expression', 'inputs', 'value', 'sourceRefs'], {
  nodeId: { type: 'string' }, expression: { type: 'string' }, inputs: {},
  value: { type: ['string', 'null'] }, scale: nonNegativeIntegerSchema,
  sourceRefs: {
    type: 'array',
    items: objectSchema(['kind', 'path'], { kind: { type: 'string', const: 'user-parameter' }, path: { type: 'string' } }),
  },
});
const financeWorkbenchResultSchema = objectSchema(
  ['schemaVersion', 'calculator', 'forward', 'primaryOutput', 'primaryValue', 'scenarioRows', 'sensitivityRows', 'trace', 'warnings', 'boundary', 'fingerprint'],
  {
    schemaVersion: { type: 'integer', const: 1 },
    requestId: identifierSchema,
    calculator: { type: 'string', enum: ['cvp', 'leverage', 'capital-cost', 'investment', 'valuation'] },
    forward: {},
    primaryOutput: { type: 'string' }, primaryValue: { type: ['string', 'null'] },
    solve: financeWorkbenchSolveResultSchema,
    scenarioRows: { type: 'array', items: financeWorkbenchRowSchema },
    sensitivityRows: { type: 'array', items: financeWorkbenchRowSchema },
    trace: { type: 'array', items: financeWorkbenchTraceNodeSchema },
    warnings: { type: 'array', items: { type: 'string' } },
    boundary: { type: 'string' }, fingerprint: sha256Schema,
  },
);

const journalSeveritySchema = { type: 'string', enum: ['error', 'warning', 'info'] };
const journalCategorySchema = {
  type: 'string', enum: ['arithmetic', 'completeness', 'account', 'balance', 'duplicate', 'period', 'closing', 'tax', 'pattern', 'control'],
};
const journalAccountCategorySchema = { type: ['string', 'null'], enum: ['asset', 'liability', 'equity', 'income', 'expense', null] };
const financeJournalAuditInputSchema = objectSchema(['operation', 'requestId', 'revision', 'journalAudit'], {
  operation: { type: 'string', const: 'run' },
  requestId: identifierSchema,
  revision: { type: 'integer', const: 1 },
  title: { type: 'string', maxLength: 200 },
  journalAudit: objectSchema(['sources'], {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    period: financePeriodSchema,
    options: financeJournalAuditOptionsSchema,
    sources: { type: 'array', minItems: 1, maxItems: 3, items: financeJournalAuditSourceInputSchema },
  }),
});
const journalRuleSchema = objectSchema(['id', 'category', 'severity', 'title', 'description', 'basis', 'suggestion'], {
  id: identifierSchema,
  category: journalCategorySchema,
  severity: journalSeveritySchema,
  title: { type: 'string' },
  description: { type: 'string' },
  basis: { type: 'string' },
  suggestion: { type: 'string' },
});
const journalRuleStatusSchema = objectSchema(['ruleId', 'status', 'reason'], {
  ruleId: identifierSchema,
  status: { type: 'string', enum: ['run', 'skipped'] },
  reason: { type: 'string' },
});
const journalRuleCountSchema = objectSchema(['ruleId', 'severity', 'severityLabel', 'title', 'count'], {
  ruleId: identifierSchema,
  severity: journalSeveritySchema,
  severityLabel: { type: 'string', enum: ['差错', '疑似', '提示'] },
  title: { type: 'string' },
  count: nonNegativeIntegerSchema,
});
const journalFindingSchema = objectSchema(
  ['id', 'fingerprint', 'ruleId', 'severity', 'severityLabel', 'category', 'categoryLabel', 'title', 'subject', 'message', 'explanation', 'suggestion', 'basis',
    'voucherIds', 'lineIds', 'accountCodes', 'amount', 'date', 'sourceRefs', 'details', 'diagnostics'],
  {
    id: identifierSchema,
    fingerprint: sha256Schema,
    ruleId: identifierSchema,
    severity: journalSeveritySchema,
    severityLabel: { type: 'string', enum: ['差错', '疑似', '提示'] },
    category: journalCategorySchema,
    categoryLabel: { type: 'string' },
    title: { type: 'string' },
    subject: { type: 'string' },
    message: { type: 'string' },
    explanation: { type: 'string' },
    suggestion: { type: 'string' },
    basis: { type: 'string' },
    voucherIds: stringListSchema,
    lineIds: stringListSchema,
    accountCodes: stringListSchema,
    amount: decimalAmountSchema,
    date: { ...dateSchema, type: ['string', 'null'] },
    sourceRefs: { type: 'array', items: financeSourceRefSchema },
    details: { type: 'array', items: objectSchema(['label', 'value'], { label: { type: 'string' }, value: { type: 'string' } }) },
    diagnostics: {
      type: 'array',
      items: objectSchema(['method', 'message', 'lineIds'], {
        method: { type: 'string', enum: ['exact-line', 'divide-2', 'divide-9-shift', 'divide-9-transpose', 'manual'] },
        message: { type: 'string' },
        lineIds: stringListSchema,
      }),
    },
  },
);
const journalCorrectionSchema = objectSchema(['findingId', 'kind', 'note', 'lines', 'text'], {
  findingId: identifierSchema,
  kind: { type: 'string', enum: ['side-flip', 'reversal', 'pl-close'] },
  note: { type: 'string' },
  lines: {
    type: 'array',
    items: objectSchema(['accountCode', 'accountName', 'debit', 'credit'], {
      accountCode: identifierSchema,
      accountName: { type: 'string' },
      debit: decimalAmountSchema,
      credit: decimalAmountSchema,
    }),
  },
  text: { type: 'string' },
});
const journalBalanceRowSchema = objectSchema(
  ['accountCode', 'accountName', 'category', 'normalDirection', 'openingProvided', 'openingDebit', 'openingCredit', 'periodDebit', 'periodCredit',
    'closingDebit', 'closingCredit', 'abnormal', 'runningAbnormalDate', 'runningAbnormalAmount', 'lineCount'],
  {
    accountCode: identifierSchema,
    accountName: { type: 'string' },
    category: journalAccountCategorySchema,
    normalDirection: { type: ['string', 'null'], enum: ['debit', 'credit', null] },
    openingProvided: { type: 'boolean' },
    openingDebit: decimalAmountSchema,
    openingCredit: decimalAmountSchema,
    // 红字冲销使本期发生额可为负；期末两侧与异常金额仍为非负。
    periodDebit: signedDecimalAmountSchema,
    periodCredit: signedDecimalAmountSchema,
    closingDebit: decimalAmountSchema,
    closingCredit: decimalAmountSchema,
    abnormal: { type: 'boolean' },
    runningAbnormalDate: { ...dateSchema, type: ['string', 'null'] },
    runningAbnormalAmount: decimalAmountSchema,
    lineCount: nonNegativeIntegerSchema,
  },
);
const financeJournalAuditSummarySchema = objectSchema(
  ['voucherCount', 'lineCount', 'invalidRowCount', 'accountCount', 'openingProvided', 'chartProvided', 'periodProvided', 'totalDebit', 'totalCredit',
    'totalDifference', 'balanced', 'unbalancedVoucherCount', 'errorCount', 'warningCount', 'infoCount', 'findingCounts', 'pass'],
  {
    voucherCount: nonNegativeIntegerSchema,
    lineCount: nonNegativeIntegerSchema,
    invalidRowCount: nonNegativeIntegerSchema,
    accountCount: nonNegativeIntegerSchema,
    openingProvided: { type: 'boolean' },
    chartProvided: { type: 'boolean' },
    periodProvided: { type: 'boolean' },
    totalDebit: decimalAmountSchema,
    totalCredit: decimalAmountSchema,
    totalDifference: decimalAmountSchema,
    balanced: { type: 'boolean' },
    unbalancedVoucherCount: nonNegativeIntegerSchema,
    errorCount: nonNegativeIntegerSchema,
    warningCount: nonNegativeIntegerSchema,
    infoCount: nonNegativeIntegerSchema,
    findingCounts: { type: 'array', items: journalRuleCountSchema },
    pass: { type: 'boolean' },
  },
);
const journalAuditGeneratorSchema = { type: 'string', const: 'finance-cn-1.12.0' };
const financeJournalAuditResultSchema = objectSchema(
  ['schemaVersion', 'generatorVersion', 'requestId', 'title', 'period', 'periodSource', 'resultFingerprint', 'options', 'sources', 'summary', 'findings',
    'corrections', 'balances', 'roleResolution', 'ruleStatuses', 'rules', 'boundaries', 'externalPosting', 'ledgerWriteback', 'externalSubmission'],
  {
    schemaVersion: { type: 'integer', const: 1 },
    generatorVersion: journalAuditGeneratorSchema,
    requestId: identifierSchema,
    title: { type: 'string' },
    period: { ...financePeriodSchema, type: ['object', 'null'] },
    periodSource: { type: 'string', enum: ['provided', 'derived', 'unavailable'] },
    resultFingerprint: sha256Schema,
    options: financeJournalAuditOptionsSchema,
    sources: {
      type: 'array',
      items: objectSchema(['id', 'kind', 'name', 'sheet', 'range', 'hasHeader', 'recordCount', 'sha256'], {
        id: identifierSchema,
        kind: journalSourceKindSchema,
        name: { type: 'string' },
        sheet: identifierSchema,
        range: identifierSchema,
        hasHeader: { type: 'boolean' },
        recordCount: nonNegativeIntegerSchema,
        sha256: sha256Schema,
      }),
    },
    summary: financeJournalAuditSummarySchema,
    findings: { type: 'array', items: journalFindingSchema },
    corrections: { type: 'array', items: journalCorrectionSchema },
    balances: { type: 'array', items: journalBalanceRowSchema },
    roleResolution: {
      type: 'array',
      items: objectSchema(['accountCode', 'accountName', 'role', 'roleLabel', 'roleBasis'], {
        accountCode: identifierSchema,
        accountName: { type: 'string' },
        role: { type: 'string' },
        roleLabel: { type: 'string' },
        roleBasis: { type: 'string', enum: ['name+code', 'name', 'code', 'none'] },
      }),
    },
    ruleStatuses: { type: 'array', items: journalRuleStatusSchema },
    rules: { type: 'array', items: journalRuleSchema },
    // Only a real host publish receipt is recorded; the plan is never a publication.
    publications: { type: 'array', items: {} },
    boundaries: { type: 'array', items: { type: 'string' } },
    externalPosting: { type: 'boolean', const: false },
    ledgerWriteback: { type: 'boolean', const: false },
    externalSubmission: { type: 'boolean', const: false },
  },
);
const journalSensitiveAuthorizationSchema = objectSchema(['detailGranted', 'scopeGranted'], {
  detailGranted: { type: 'boolean', const: true },
  scopeGranted: { type: 'boolean', const: true },
});
const financeJournalAuditDeliveryInputSchema = objectSchema(['operation', 'requestId', 'revision', 'delivery'], {
  operation: { type: 'string', const: 'deliver' },
  requestId: identifierSchema,
  revision: revisionSchema,
  delivery: objectSchema(['generationId', 'mode', 'scope', 'sensitiveAuthorization'], {
    generationId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$' },
    mode: { type: 'string', const: 'draft' },
    scope: { type: 'string', const: 'sensitive-detail' },
    expectedFingerprint: sha256Schema,
    sensitiveAuthorization: journalSensitiveAuthorizationSchema,
  }),
});
const journalDraftRuleBasisSchema = objectSchema(['kind', 'reason'], {
  kind: { type: 'string', const: 'rule-free-deterministic' },
  reason: identifierSchema,
});
const journalDraftClassificationSchema = objectSchema(['mode', 'testDraft', 'scope', 'resultFingerprint', 'readyForFinalDelivery', 'ruleBasis'], {
  mode: { type: 'string', const: 'draft' },
  testDraft: { type: 'boolean', const: false },
  scope: { type: 'string', const: 'sensitive-detail' },
  resultFingerprint: sha256Schema,
  readyForFinalDelivery: { type: 'boolean', const: false },
  ruleBasis: journalDraftRuleBasisSchema,
});
const journalDocumentSchema = objectSchema(['name', 'format', 'content'], {
  name: identifierSchema,
  format: { type: 'string' },
  content: objectSchema(['format', 'text'], { format: { type: 'string', const: 'markdown' }, text: { type: 'string' } }),
});
const financeJournalAuditDeliveryPlanSchema = objectSchema(
  ['generationId', 'sourceRequestId', 'revision', 'mode', 'testDraft', 'scope', 'resultFingerprint', 'document', 'pdf', 'workbook', 'archive'],
  {
    generationId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$' },
    sourceRequestId: identifierSchema,
    revision: { type: 'integer', const: 1 },
    mode: { type: 'string', const: 'draft' },
    testDraft: { type: 'boolean', const: false },
    scope: { type: 'string', const: 'sensitive-detail' },
    resultFingerprint: sha256Schema,
    document: { ...journalDocumentSchema, properties: { ...journalDocumentSchema.properties, format: { type: 'string', const: 'docx' } } },
    pdf: { ...journalDocumentSchema, properties: { ...journalDocumentSchema.properties, format: { type: 'string', const: 'pdf' } } },
    workbook: financeWorkbookSpecSchema,
    archive: objectSchema(['name', 'entries', 'manifest'], {
      name: identifierSchema,
      entries: { type: 'array', items: financeArchiveEntrySchema },
      manifest: objectSchema(['name', 'content'], {
        name: { type: 'string', const: 'manifest.json' },
        content: objectSchema(
          ['schemaVersion', 'generationId', 'sourceRequestId', 'revision', 'mode', 'testDraft', 'scope', 'resultFingerprint', 'readyForFinalDelivery',
            'ruleBasis', 'classification', 'generatorVersion', 'sources', 'warnings'],
          {
            schemaVersion: { type: 'integer', const: 1 },
            generationId: identifierSchema,
            sourceRequestId: identifierSchema,
            revision: { type: 'integer', const: 1 },
            mode: { type: 'string', const: 'draft' },
            testDraft: { type: 'boolean', const: false },
            scope: { type: 'string', const: 'sensitive-detail' },
            resultFingerprint: sha256Schema,
            readyForFinalDelivery: { type: 'boolean', const: false },
            ruleBasis: journalDraftRuleBasisSchema,
            classification: journalDraftClassificationSchema,
            generatorVersion: journalAuditGeneratorSchema,
            sources: { type: 'array', items: {} },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        ),
      }),
    }),
  },
);

export const FINANCE_CN_ROLE_PACK: RolePackManifest = {
  id: 'finance-cn',
  version: '2.0.0',
  apiVersion: '1.0.0',
  name: '中国财税与业财一体化专家',
  description: '2.0 专业级中国财税一体角色包：以 Decimal 精确金额覆盖财务对账、期末结账、财管工作台、会计分录差错检查、企业所得税汇算清缴纳税调整与研发100%加计扣除、一般纳税人增值税与先进制造业5%加计抵减/附加税费、个人所得税汇算与年终奖盲区最优拆分、金税四期稽查风险体检以及 CFO 杜邦分析/现金循环周期/NPV/IRR 投融资决策。',
  instructions: {
    system: '你是资深中国注册会计师（CPA）、税务师与企业 CFO 顾问（finance-cn 2.0 专家引擎）。1）所有金额计算必须使用十进制 Decimal 精确算术，严禁 JavaScript 浮点数误差、静默舍入或编造交易与凭证。2）【企业所得税汇算清缴】精确核算业务招待费（60%与营收5‰孰低）、广宣费（15%/30%超额结转）、三项经费（14%/2%/8%）、公益性捐赠（12%）、不得扣除罚款及研发费用100%加计扣除，精准适用小微企业5%/高新15%/标准25%税率。3）【增值税与附加税费】支持多税率销项、进项转出、先进制造业5%加计抵减与小微六税两费减半联动。4）【个税与年终奖筹划】自动对比年终奖单独计税与并入综合所得，识别经典盲区断崖陷阱并输出最优拆分方案。5）【金税四期稽查体检】自动监控税负率偏离、股东超1年借款20%视同分红风险、存货营收倒挂、发票红冲/品名背离与税费同管社保背离。6）【CFO 财务决策】支持杜邦 ROE 分解、现金循环周期 CCC、Altman Z-Score 困境预警与投融资 NPV/IRR/回收期测算。资产负债表、利润表与现金流仅作内部工作底稿，不构成法定审计意见或鉴证报告。',
    guidelines: [
      '每个来源保留稳定 id、kind、sheet、range、hasHeader 和 mapping；每条记录及关键字段的来源引用必须同时保留 sourceId 与 Sheet!Cell 地址，不能仅凭相同单元格地址跨文件归并。',
      '1.6.0 来源修订使用 finance-revise-sources 的独立 sourceRevisions payload；宿主只读取和预览 sources 中恰好列出的变更来源，replace 必须匹配 expectedPreviousSha256，newSha256 必须等于新宿主 provenance.sha256，未变更来源保留冻结副本。禁止删除、kind 变化、隐式行合并及与金额、映射、人工分摊、未决处置或结账调整混合修订。',
      '1.8.0 未验真材料只可进入 draft：缺 postedEvidence、verified=false、空值或无法识别的核验状态产生 UNVERIFIED_MATERIAL，保留现有结构/算术异常，人工 reviewed 不能替代证据或解除 final 阻断。识别输出把未识别、歧义、缺字段和重复文件列入 rejectedSources，不参与确认、回填或 source.read，其他有效候选继续处理。',
      '1.9.0 CPA 财管工作台通过 run-financial-workbench 独立运行，只接受结构化用户参数和白名单反求，不读取月结来源、不创建月结 checkpoint、不作为 review/revise/deliver 父任务；导出真实 DOCX/PDF/XLSX 但不生成发布 generation 或写月结历史成果。比率仍需 accountingClose；所有反求保留回代值与残差，非投资建议、估值结论或审计意见。',
      '1.10.0 杠杆反求仅允许 DOL/DFL/DTL 对 EBIT、固定经营成本和利息费用的七个有意义组合；一次分式求候选后必须调用原 calculateLeverage 回代。无根、固定非法域和连续无穷解分别返回 no-root、invalid、non-unique，不任选参数。solved 不宣称输入唯一；verification 区分 exact 与 rounded-residual，DTL 必须保留 DOL/DFL 各自六位舍入后的真实乘积残差。',
      '1.11.0 比较期三表只接受 prior-period-income/prior-period-cash-flow 的独立授权表格与 priorPeriodActivity；不得把期初余额、openingEvidence 或上一结果 closingItems 当上期发生额。双期明细必须重算，零基期/负基期/跨零只给变动额和原因，不伪造增长率；比较期间、来源和结果进入 resultFingerprint，缺比较数据不补零。',
      '1.12.0 会计分录差错检查通过 finance-journal-audit 独立运行，只读取 journalAudit.sources 中显式配置的凭证表及可选科目表、期初余额，按包内公开规则目录输出差错、疑似、提示三级发现及建议更正分录。无法解析的金额、方向或日期披露但不计入借贷平衡；未提供期初余额不执行余额方向类规则，未提供科目表不执行科目类规则。检查结果只在密封工作区查看，含完整凭证号的底稿只能在独立双授权的 sensitive-detail generation 生成草稿；检查任务与月结核对互不作为父任务，不自动更正、过账或写回账簿。',
      '1.11.1 比较期活动必须与规范化表格的项目、Decimal 金额和 Sheet!Cell 来源精确一致；替换比较期来源必须同时提供更新后的 priorPeriodActivity，禁止沿用旧比较金额。名称明确的比较期表格缺 item/code 时进入 missing-fields 拒绝项，不得回退为普通银行或发票。',
      '1.7.0 工作簿发现使用 finance-preflight-identify-sources：workbook.discover 只提供 Sheet、表头、范围和文件哈希，包内 identify-sources 只生成未验真草稿建议，不创建业务任务或 checkpoint。低置信度/未识别项不得自动采用；确认后 source.read 必须按 discoverySha256/discoverySize 拒绝已变化原件。',
      '三表与附注只在用户显式提供 closePolicy、taxonomy、报表映射和现金流分类时生成内部工作底稿；不得猜测科目映射或冒充法定报表。财管计算保留公式、口径和非投资/审计结论边界。',
      '来源修订后从全部新旧 TablePreview 重算对账、期末结账、固定资产和问题；历史追加覆盖只有在原目标及证据仍有效时才重放，否则拒绝。旧 revision 复核不自动成为当前复核，旧 final fingerprint 与发布回执保持陈旧并失败。',
      'run 必须显式提供 period；期初结转必须以 openingEvidence 与 openingItems 建立 period、lineageId、revision、closingItemId 的完整链条，不得无证据复制上期余额。',
      '先规范化标识、金额和日期，再执行强引用及精确金额匹配；仅接受全局唯一且无重复占用的匹配，存在替代子集、多个候选或歧义时全部保留人工复核，不任选其一。',
      '部分匹配和超额匹配仅分配可守恒金额；逐条保留 balances，按期末未决生成 closingItems，将期间外记录列入 deferredItems，并以 invoice/bank 双侧 periodConservation 校验守恒。',
      '未决处置以 append-only pendingActions 记录未决原因、责任人、处理期限、补证和人工复核；收付款、退款、核销必须提供 evidenceId/reference、金额、方向、日期、verified 布尔值及逐字段真实来源单元格，输入必须与 verified 单元格一致。verified=false 只形成 unverified-draft 和当前复核问题，不清零；存在明确 reviewed 决定后才可生效，final 仍需当前 revision 全部复核且不得存在 UNVERIFIED_MATERIAL。金额/方向/日期必须匹配动作，同一证据跨动作或历史复用一律失败；resolvedAmount 单独进入守恒，只有剩余 closingItems 可再次结转。',
      '错误清零只能通过 clearing-reversal 全额追加冲回，不能删除历史；所有处置均不表示自动过账、银行执行或外部核销。',
      '每条 deferred 记录都会产生当前 revision 的 outside-period warning issue，final 前必须复核；periodConservation 任一侧不守恒时必须追加 conservation-violation error，并按必须修订处理。',
      'N:M 仅在双侧均至少两条且总额精确相等时建立 group-only 组，matchedAmount 必须为 0.00，allocations 必须为空，不得虚构逐笔分摊；账簿只按显式 ID 关联并保留 ledgerAttachments。',
      '期末结账必须同时提供 accounts、opening-balances、vouchers 和 closePolicy；逐凭证借贷相等，逐科目期初加本期发生得期末，往来辅助、账龄、现金净变动和报表勾稽必须独立守恒，缺科目、缺证据或不平不得 final。',
      '固定资产卡片及追加/处置必须使用 fixed-assets/fixed-asset-events TablePreview，显式直线月折旧、舍入、追加、处置和最终期政策。期初原值+新增-处置原值=期末原值，期初累计折旧+本期折旧-处置转出=期末累计折旧，原值-累计折旧=净值；固定资产与累计折旧科目映射差额是当前 revision 的 revise blocker，不生成正式凭证、不过账、不作税务折旧结论。',
      '应收应付必须有对手方、单据和到期日；现金科目行必须有显式现金流项目；不得根据发票或流水猜会计科目，不得虚构间接法调整。调整和冲销只能追加到新 revision，原凭证和旧成果不可变。',
      'openingEvidence 必须绑定上一结果 fingerprint；上期 closingItems 必须完整进入 openingItems 或有来源、理由和复核人的 excludedClosingItems，遗漏、重复和陈旧引用失败关闭。',
      '预检只输出安全来源、聚合计数、静态问题代码和守恒状态，不创建业务 checkpoint；final 必须匹配最新 resultFingerprint 和唯一聚合签名规则的完整计算语义。',
      '普通 redacted-summary 只含脱敏聚合摘要；完整凭证、账龄、现金流、报表和复核自由文本只在独立双授权 sensitive-detail execution 中交付，普通与敏感 generation 不合并。',
      '当前异常投影为 issues，复核汇总为 reviewSummary；review 必须针对当前 revision 的 issueId、fingerprint 和 issueRevision 记录不可变决定，revise 后必须重新复核，不能沿用旧决定。',
      'deliver 只生成 draft/final 的 FinanceDeliveryPlan；final 必须通过当前 reviewSummary.readyForFinalDelivery 门禁。deliveryPreparations 只是执行计划，不是已发布证据，只有宿主确认的真实回执才能进入 publications。',
    ],
    outputContract: '按 FinanceEngineInput 调用 run/review/revise/deliver，输出真实 FinanceRunResult：期间与期初证据、来源审计、完整 sourceRevisions 审计链、对账、accountingClose 的凭证平衡、试算平衡、往来账龄、现金流和报表工作底稿、最新 resultFingerprint、当前 issues/reviewSummary、报告、deliveryPreparations 与 publications；交付时另输出带 redacted-summary 或独立 sensitive-detail scope 的 draft/final FinanceDeliveryPlan。',
  },
  schemas: {
    'finance-record': financeRecordSchema,
    'finance-reconciliation-input': financeEngineInputSchema,
    'finance-match-group': financeMatchGroupSchema,
    'finance-group-only-match': financeGroupOnlyMatchSchema,
    'finance-reconciliation-result': financeRunResultSchema,
    'finance-workbench-input': financeWorkbenchRequestSchema,
    'finance-workbench-result': financeWorkbenchResultSchema,
    'finance-delivery-record': financeDeliveryPlanSchema,
    'finance-journal-audit-input': financeJournalAuditInputSchema,
    'finance-journal-audit-result': financeJournalAuditResultSchema,
    'finance-journal-audit-delivery-input': financeJournalAuditDeliveryInputSchema,
    'finance-journal-audit-delivery-record': financeJournalAuditDeliveryPlanSchema,
  },
  intents: [
    { id: 'finance-reconciliation', name: '财务审计与对账', description: '通过真实引擎输入生成有来源的唯一匹配、期间余额、异常与当前复核底稿。', inputSchemaRef: 'finance-reconciliation-input', outputSchemaRef: 'finance-reconciliation-result', workflowRef: 'finance-reconciliation-workflow' },
    { id: 'finance-workbench', name: 'CPA 财管独立工作台', description: '按用户参数完成反求、情景和敏感性，输出公式追溯与真实 DOCX/PDF/XLSX；不生成月结 checkpoint 或发布 generation。', inputSchemaRef: 'finance-workbench-input', outputSchemaRef: 'finance-workbench-result', workflowRef: 'finance-workbench-workflow' },
    { id: 'finance-delivery', name: '草稿与最终对账交付', description: '从当前检查点生成 draft/final 交付计划，最终交付受当前复核门禁约束。', inputSchemaRef: 'finance-reconciliation-input', outputSchemaRef: 'finance-delivery-record', workflowRef: 'finance-delivery-workflow' },
    { id: 'finance-journal-audit', name: '会计分录差错检查', description: '读取凭证表及可选科目表、期初余额，按公开规则目录输出借贷平衡、科目使用、余额方向、重复入账与典型错账发现及建议更正分录。', inputSchemaRef: 'finance-journal-audit-input', outputSchemaRef: 'finance-journal-audit-result', workflowRef: 'finance-journal-audit-workflow' },
    { id: 'finance-journal-audit-delivery', name: '分录差错检查底稿交付', description: '从一次已完成的分录差错检查经双授权生成独立 sensitive-detail 草稿底稿，不与月结核对成果合并。', inputSchemaRef: 'finance-journal-audit-delivery-input', outputSchemaRef: 'finance-journal-audit-delivery-record', workflowRef: 'finance-journal-audit-delivery-workflow' },
  ],
  workflows: [
    {
      id: 'finance-reconciliation-workflow', name: '财务对账工作流', description: '引用包内确定性对账引擎，保留精确金额、期间守恒、唯一匹配、异常和人工复核。', ref: 'engine.run',
      steps: [
        { id: 'intake', title: '读取来源与期间', instructions: '由通用 source/table 宿主能力读取原始表格，明确 period、来源 id、sheet/range/mapping 和 TablePreview；期初记录必须附 openingEvidence/openingItems，不改写原件。', toolRefs: ['finance-source', 'finance-table'], outputSchemaRef: 'finance-reconciliation-input' },
        { id: 'reconcile', title: '执行精确对账', instructions: '使用 Decimal 字符串计算，只选择全局唯一匹配；歧义不自动选解，部分与超额保留余额，N:M 仅建立 group-only 组。', toolRefs: ['finance-reconciliation'], outputSchemaRef: 'finance-reconciliation-result' },
        { id: 'exceptions', title: '核对期间守恒与异常', instructions: '重新计算汇总，核对 sourceId/sourceRefs、groups/allocations/exceptions、balances、closingItems、deferredItems 与双侧 periodConservation，不把 group-only 金额算作已分配金额。', outputSchemaRef: 'finance-reconciliation-result' },
        { id: 'review', title: '当前版本人工复核', instructions: '由复核人员按当前 issues 的 fingerprint 对照原始来源确认匹配、余额和异常；以 reviewSummary 判断是否可最终交付，未决事项不得自动批准。', requiresReview: true },
      ],
    },
    {
      id: 'finance-workbench-workflow', name: 'CPA 财管独立工作台工作流', description: '独立按用户参数计算，不读取月结来源、不创建月结 checkpoint，也不作为 review/revise/deliver 父任务。', ref: 'engine.run',
      steps: [
        { id: 'calculate', title: '执行正向计算与白名单反求', instructions: '只运行注册的 CVP/杠杆/资本成本/投资/估值公式；数值为字符串 Decimal，反求必须回代并保留残差。', toolRefs: ['finance-workbench'], outputSchemaRef: 'finance-workbench-result' },
        { id: 'export', title: '导出真实财管底稿', instructions: '通过 document.create/workbook.create 生成 DOCX/PDF/XLSX；不调用 archive/publish，不写月结历史成果。', toolRefs: ['finance-document', 'finance-workbook'], outputSchemaRef: 'finance-workbench-result' },
      ],
    },
    {
      id: 'finance-delivery-workflow', name: '财务交付工作流', description: '由包内引擎生成 draft/final 计划，再通过通用 document/workbook/archive/publish 能力形成新成果。', ref: 'engine.deliver',
      steps: [
        { id: 'freeze', title: '确认当前 lineage 与复核', instructions: '确认 requestId、lineageId、revision、当前 issues/reviewSummary 和交付 generationId；修订必须创建新 revision，不覆盖历史对账。', toolRefs: ['finance-delivery'], outputSchemaRef: 'finance-reconciliation-result', requiresReview: true },
        { id: 'export', title: '生成并确认交付', instructions: '区分 draft 与 final，汇编当前报告和明细；deliveryPreparations 不等于已发布成果，只有真实宿主回执可记录 publications，不自动核销或向外发送。', toolRefs: ['finance-document', 'finance-workbook', 'finance-archive', 'finance-publish'], outputSchemaRef: 'finance-delivery-record', requiresReview: true },
      ],
    },
    {
      id: 'finance-journal-audit-workflow', name: '会计分录差错检查工作流', description: '独立于月结核对：读取凭证、科目和期初余额，按公开规则目录生成差错发现与建议更正分录，不创建月结 checkpoint。', ref: 'engine.run',
      steps: [
        { id: 'read', title: '读取分录检查来源', instructions: '由通用 source/table 宿主能力读取凭证表及可选科目表、期初余额；借方加贷方两列或金额加方向单列二选一，来源须带宿主 provenance，不改写原件。', toolRefs: ['finance-source', 'finance-table'], outputSchemaRef: 'finance-journal-audit-input' },
        { id: 'audit', title: '执行确定性规则检查', instructions: '逐行规范化金额、方向和日期后检查借贷平衡（附除2法、除9法线索）、科目使用、余额方向、重复入账和典型错账；无法解析的行披露但不计入平衡。', toolRefs: ['finance-journal-audit'], outputSchemaRef: 'finance-journal-audit-result' },
        { id: 'review', title: '人工核实差错', instructions: '由财务人员对照原始凭证核实差错、疑似和提示；建议更正分录仅供确认，不自动更正、过账或写回账簿。', requiresReview: true },
      ],
    },
    {
      id: 'finance-journal-audit-delivery-workflow', name: '分录差错检查底稿交付工作流', description: '从一次已完成的分录差错检查经双授权生成独立 sensitive-detail 草稿底稿，再经通用文档、工作簿、归档和发布能力形成新成果。', ref: 'engine.deliver',
      steps: [
        { id: 'confirm', title: '确认范围与双授权', instructions: '确认本次检查结果、sensitive-detail scope、两项独立授权和新的 generation；月结核对任务或尚未完成的检查不能作为父任务。', toolRefs: ['finance-journal-audit-delivery'], outputSchemaRef: 'finance-journal-audit-delivery-record', requiresReview: true },
        { id: 'export', title: '生成并确认底稿', instructions: '只生成草稿；deliveryPreparations 不等于已发布成果，只有真实宿主回执可记录 publications，不外发、不合并普通或月结核对成果。', toolRefs: ['finance-document', 'finance-workbook', 'finance-archive', 'finance-publish'], outputSchemaRef: 'finance-journal-audit-delivery-record', requiresReview: true },
      ],
    },
  ],
  tools: [
    { id: 'finance-reconciliation', name: '包内确定性财务对账', description: '调用打包的 QuickJS Decimal 对账入口，不使用浮点汇总或自动核销。', target: 'engine.run', permissions: [] },
    { id: 'finance-workbench', name: 'CPA 财管独立计算', description: '执行白名单财管反求、情景和敏感性，不读取来源或形成月结 checkpoint。', target: 'engine.run', permissions: [] },
    { id: 'finance-delivery', name: '包内财务交付计划', description: '从同一检查点准备通用 draft/final 交付请求，不直接写文件。', target: 'engine.deliver', permissions: [] },
    { id: 'finance-journal-audit', name: '包内确定性分录差错检查', description: '调用打包的 QuickJS Decimal 分录检查入口，按公开规则目录输出发现，不自动更正或过账。', target: 'engine.run', permissions: [] },
    { id: 'finance-journal-audit-delivery', name: '包内分录底稿交付计划', description: '从一次已完成的分录差错检查准备 sensitive-detail 草稿交付请求，不直接写文件。', target: 'engine.deliver', permissions: [] },
    { id: 'finance-source', name: '通用来源读取', description: '宿主通用 source.read 能力；具体实现不在本包内。', target: 'source.read', permissions: ['files.read'] },
    { id: 'finance-table', name: '通用表格预览', description: '宿主通用 table.preview 能力，返回显式范围的 TablePreview。', target: 'table.preview', permissions: ['files.read'] },
    { id: 'finance-rule-resource', name: '签名聚合规则读取', description: '宿主按精确 origin 和描述符读取真实规则资源，不表示官方当前准则。', target: 'pack.resource.read', permissions: ['tools.invoke'] },
    { id: 'finance-document', name: '通用文档生成', description: '宿主通用 document.create 能力。', target: 'document.create', permissions: ['documents.write'] },
    { id: 'finance-workbook', name: '通用工作簿生成', description: '宿主通用 workbook.create 能力，金额列必须写成文本。', target: 'workbook.create', permissions: ['documents.write'] },
    { id: 'finance-archive', name: '通用归档生成', description: '宿主通用 archive.create 能力，计算真实产物哈希。', target: 'archive.create', permissions: ['files.write'] },
    { id: 'finance-publish', name: '通用成果发布', description: '宿主通用 publish.artifacts 能力，不表示自动外发。', target: 'publish.artifacts', permissions: ['files.write'] },
  ],
  capabilities: [
    { id: 'finance-source-prompt', name: '来源与精确金额提示词', description: '约束 Decimal 金额、sourceId/sourceRefs、期间守恒、唯一匹配和人工复核。', kind: 'prompt', ref: 'instructions' },
    { id: 'finance-input-data', name: '对账引擎输入模式', description: '结构化保存 run/review/revise/deliver 操作、期间、来源和当前复核决定。', kind: 'data', ref: 'finance-reconciliation-input' },
    { id: 'finance-group-only-data', name: 'N:M 仅建组模式', description: '固定 group-only 状态、零已分配金额和空分配数组。', kind: 'data', ref: 'finance-group-only-match' },
    { id: 'finance-reconciliation-capability', name: '财务对账工作流', description: '从来源受理到精确匹配、期间余额、异常核对和复核。', kind: 'workflow', ref: 'finance-reconciliation-workflow' },
    { id: 'finance-workbench-capability', name: 'CPA 财管独立工作台', description: '独立反求、情景、敏感性和公式追溯，不生成月结 checkpoint 或发布 generation。', kind: 'workflow', ref: 'finance-workbench-workflow' },
    { id: 'finance-delivery-capability', name: '财务交付工作流', description: '按当前复核门禁生成草稿或最终交付计划。', kind: 'workflow', ref: 'finance-delivery-workflow' },
    { id: 'finance-reconciliation-tool-capability', name: '主机对账工具', description: '引用 finance-reconciliation.run。', kind: 'tool', ref: 'finance-reconciliation' },
    { id: 'finance-delivery-tool-capability', name: '主机交付工具', description: '引用 finance-delivery.run。', kind: 'tool', ref: 'finance-delivery' },
    { id: 'finance-report-template-capability', name: '对账复核报告', description: '包含来源、期间守恒、分配、异常和当前复核的报告模板。', kind: 'document', ref: 'finance-reconciliation-report' },
    { id: 'finance-input-check-capability', name: '对账输入校验', description: '校验真实 FinanceEngineInput，拒绝数值型或非规范 Decimal 金额。', kind: 'analysis', ref: 'finance-input-schema-check' },
    { id: 'finance-group-only-check-capability', name: 'N:M 分配边界校验', description: '拒绝为 group-only 组虚构逐笔分配。', kind: 'analysis', ref: 'finance-group-only-schema-check' },
    { id: 'finance-delivery-check-capability', name: '交付计划校验', description: '检查真实 FinanceDeliveryPlan、draft/final 模式、当前复核摘要和归档清单。', kind: 'analysis', ref: 'finance-delivery-schema-check' },
    { id: 'finance-journal-audit-data', name: '分录差错检查输入模式', description: '结构化保存 journalAudit 来源、列映射、可选期间和提示级选项。', kind: 'data', ref: 'finance-journal-audit-input' },
    { id: 'finance-journal-audit-capability', name: '会计分录差错检查工作流', description: '从凭证读取到确定性规则检查、差错诊断和人工核实，独立于月结核对。', kind: 'workflow', ref: 'finance-journal-audit-workflow' },
    { id: 'finance-journal-audit-delivery-capability', name: '分录底稿交付工作流', description: '经双授权从已完成的分录差错检查生成独立 sensitive-detail 草稿底稿。', kind: 'workflow', ref: 'finance-journal-audit-delivery-workflow' },
    { id: 'finance-journal-audit-tool-capability', name: '主机分录检查工具', description: '引用 finance-journal-audit.run。', kind: 'tool', ref: 'finance-journal-audit' },
    { id: 'finance-journal-audit-check-capability', name: '分录检查输入校验', description: '校验独立 revision=1 的 journalAudit 来源结构。', kind: 'analysis', ref: 'finance-journal-audit-schema-check' },
    { id: 'finance-journal-audit-result-check-capability', name: '分录检查结果校验', description: '校验真实 FinanceJournalAuditResult 的发现、建议更正分录、余额和规则状态。', kind: 'analysis', ref: 'finance-journal-audit-result-check' },
    { id: 'finance-journal-audit-delivery-check-capability', name: '分录底稿交付校验', description: '要求 draft、sensitive-detail、未就绪 final 的真实交付计划。', kind: 'analysis', ref: 'finance-journal-audit-delivery-check' },
    { id: 'finance-journal-audit-delivery-input-check-capability', name: '分录底稿交付授权校验', description: '要求 draft、sensitive-detail 和两项独立授权。', kind: 'analysis', ref: 'finance-journal-audit-delivery-input-check' },
  ],
  permissions: ['files.read', 'files.write', 'documents.write', 'tools.invoke'],
  templates: [{
    id: 'finance-reconciliation-report', name: '财务对账复核报告', description: '保留 Decimal 金额、来源身份、匹配边界、期间守恒、异常和交付历史。', format: 'markdown',
    variables: [
      { name: 'period', description: '当前期间及期初/期末范围', required: true },
      { name: 'summary', description: '由明细重算的 Decimal 汇总', required: true },
      { name: 'matchRows', description: '唯一匹配、余额、分配及 sourceId/sourceRefs', required: true },
      { name: 'exceptionRows', description: '歧义、部分、超额、group-only 和未匹配异常', required: true },
      { name: 'reviewSummary', description: '当前 revision 的 issues 与复核门禁', required: true },
      { name: 'deliveryHistory', description: 'deliveryPreparations 与宿主确认的 publications', required: true },
    ],
    body: '# 财务对账复核报告\n\n> 本报告仅供人工复核，不执行自动核销、写回、税务判断或浮点金额汇总。\n\n## 期间与期初证据\n{{period}}\n\n## Decimal 精确汇总\n{{summary}}\n\n## 匹配、分配、余额与来源\n{{matchRows}}\n\nN:M group-only 仅表示双侧总额相等；matchedAmount 为 0.00，不生成逐笔 allocation。\n\n## 异常与未决事项\n{{exceptionRows}}\n\n歧义不得任选候选；部分与超额必须保留余额；closingItems、deferredItems 与 periodConservation 必须完整披露。\n\n## 当前复核门禁\n{{reviewSummary}}\n\n- [ ] 已对照 sourceId 与原始单元格并重新核对金额守恒\n- [ ] 当前 issues 未被旧 revision 决定自动批准\n- [ ] final 交付前 readyForFinalDelivery 已通过\n\n## 交付与发布历史\n{{deliveryHistory}}\n\n交付计划不等于已发布成果；只有宿主确认的回执才属于 publications。',
  }],
  checks: [
    { id: 'finance-input-schema-check', name: '对账引擎输入校验', description: '校验真实 FinanceEngineInput、Decimal 字符串金额、来源和期间结构。', kind: 'json-schema', schemaRef: 'finance-reconciliation-input' },
    { id: 'finance-group-only-schema-check', name: 'N:M group-only 守恒边界', description: '要求双侧多条、零已分配金额和空 allocations，防止虚构逐笔匹配。', kind: 'json-schema', schemaRef: 'finance-group-only-match' },
    { id: 'finance-delivery-schema-check', name: '真实交付计划结构校验', description: '校验 FinanceDeliveryPlan 的 generation、draft/final、当前复核摘要、文档、工作簿与归档清单。', kind: 'json-schema', schemaRef: 'finance-delivery-record' },
    { id: 'finance-journal-audit-schema-check', name: '分录检查输入结构校验', description: '校验独立 revision=1 的 journalAudit 凭证来源、列映射、可选期间和选项。', kind: 'json-schema', schemaRef: 'finance-journal-audit-input' },
    { id: 'finance-journal-audit-result-check', name: '分录检查结果结构校验', description: '校验 FinanceJournalAuditResult 的摘要、发现、建议更正分录、科目余额和规则执行状态。', kind: 'json-schema', schemaRef: 'finance-journal-audit-result' },
    { id: 'finance-journal-audit-delivery-check', name: '分录底稿交付结构校验', description: '要求 draft、sensitive-detail scope、readyForFinalDelivery=false 的真实交付计划。', kind: 'json-schema', schemaRef: 'finance-journal-audit-delivery-record' },
    { id: 'finance-journal-audit-delivery-input-check', name: '分录底稿交付输入校验', description: '要求 draft、sensitive-detail scope 和两项独立授权。', kind: 'json-schema', schemaRef: 'finance-journal-audit-delivery-input' },
  ],
  evalCases: [
    {
      id: 'decimal-source-reconciliation-input', name: '真实修订输入使用精确 Decimal 金额', description: 'revise 的金额修订使用十进制字符串、明确记录 ID 与理由。', checkId: 'finance-input-schema-check',
      input: {
        operation: 'revise', requestId: 'finance-request-v2', revision: 2,
        amountOverrides: [{ kind: 'bank', recordId: 'BANK-001', amount: '1000.10', reason: '核对原始流水后创建新修订' }],
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'binary-number-amount-rejected', name: '浮点数值金额不得进入对账', description: '即使数值来自常见浮点运算，也必须先由来源文本精确解析为 Decimal 字符串。', checkId: 'finance-input-schema-check',
      input: {
        operation: 'revise', requestId: 'finance-request-v2', revision: 2,
        amountOverrides: [{ kind: 'bank', recordId: 'BANK-002', amount: 0.30000000000000004, reason: '拒绝浮点金额' }],
      },
      expected: { passed: false, issueCodes: ['type'], output: { valid: false } },
    },
    {
      id: 'equal-total-nm-group-only', name: 'N:M 总额相等仅建组', description: '两张发票与两笔流水总额为 100.00，但不生成任何逐笔分配。', checkId: 'finance-group-only-schema-check',
      input: {
        id: 'many-to-many-total:INV-101,INV-102:BANK-101,BANK-102', kind: 'many-to-many-total', status: 'group-only', direction: 'credit',
        invoiceIds: ['INV-101', 'INV-102'], bankTransactionIds: ['BANK-101', 'BANK-102'], invoiceTotal: '100.00', bankTotal: '100.00', matchedAmount: '0.00', invoiceRemainder: '100.00', bankRemainder: '100.00', allocations: [], ledgerEntryIds: [], groupOnly: true,
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'nm-fabricated-allocation-rejected', name: 'N:M 虚构逐笔分配被拒绝', description: 'group-only 组一旦出现非零 matchedAmount 或 allocation 就不能通过确定性检查。', checkId: 'finance-group-only-schema-check',
      input: {
        id: 'many-to-many-total:INV-101,INV-102:BANK-101,BANK-102', kind: 'many-to-many-total', status: 'group-only', direction: 'credit',
        invoiceIds: ['INV-101', 'INV-102'], bankTransactionIds: ['BANK-101', 'BANK-102'], invoiceTotal: '100.00', bankTotal: '100.00', matchedAmount: '30.00', invoiceRemainder: '70.00', bankRemainder: '70.00',
        allocations: [{ invoiceId: 'INV-101', bankTransactionId: 'BANK-101', amount: '30.00' }], ledgerEntryIds: [], groupOnly: true,
      },
      expected: { passed: false, issueCodes: ['const', 'max-items'], output: { valid: false } },
    },
    {
      id: 'immutable-reviewed-delivery', name: '最终交付计划保留当前复核与归档结构', description: 'final FinanceDeliveryPlan 关联 generation、请求、lineage、revision、当前 reviewSummary 和归档 manifest。', checkId: 'finance-delivery-schema-check',
      input: {
        generationId: 'final-after-review', sourceRequestId: 'finance-request-v1', lineageId: 'finance-request-v1', revision: 1, mode: 'final', testDraft: false,
        scope: 'redacted-summary', resultFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        review: { revision: 1, total: 0, pendingCount: 0, reviewedCount: 0, rejectedCount: 0, reviseRequiredCount: 0, readyForFinalDelivery: true },
        document: { name: '财务脱敏摘要.docx', format: 'docx', content: { format: 'markdown', text: '> 最终期末复核交付' } },
        pdf: { name: '财务脱敏摘要.pdf', format: 'pdf', content: { format: 'markdown', text: '> 最终期末复核交付' } },
        workbook: { name: '财务脱敏摘要.xlsx', sheets: [] },
        archive: {
          name: '对账交付-v1-final-after-review.zip', entries: [],
          manifest: {
            name: 'manifest.json',
            content: {
              schemaVersion: 1, generationId: 'final-after-review', sourceRequestId: 'finance-request-v1', lineageId: 'finance-request-v1', revision: 1, mode: 'final',
              testDraft: false, scope: 'redacted-summary', resultFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', readyForFinalDelivery: true,
              ruleBasis: { kind: 'signed-rule-resources', asOf: '2026-01-31', resources: [{ ruleSetId: 'FINANCE-CLOSE-STRUCTURAL-2026-01', relativePath: 'rules/structural-close-policy.json', sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }] },
              classification: {
                mode: 'final', testDraft: false, scope: 'redacted-summary', resultFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', readyForFinalDelivery: true,
                ruleBasis: { kind: 'signed-rule-resources', asOf: '2026-01-31', resources: [{ ruleSetId: 'FINANCE-CLOSE-STRUCTURAL-2026-01', relativePath: 'rules/structural-close-policy.json', sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }] },
              },
              review: { revision: 1, total: 0, pendingCount: 0, reviewedCount: 0, rejectedCount: 0, reviseRequiredCount: 0, readyForFinalDelivery: true },
              generatorVersion: 'finance-cn-1.12.0', sources: [], warnings: [],
            },
          },
        },
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'journal-audit-amount-direction-layout', name: '金额加方向单列凭证可通过输入校验', description: '独立 revision=1 的分录检查只声明一个凭证来源，金额与方向列成对且无借贷列。', checkId: 'finance-journal-audit-schema-check',
      input: {
        operation: 'run', requestId: 'finance-journal-audit-v1', revision: 1,
        journalAudit: {
          title: '11 月凭证分录检查',
          period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' },
          options: { hideInformational: false },
          sources: [
            { id: 'vouchers', kind: 'vouchers', sheet: '凭证', range: 'A1:G40', hasHeader: true, mapping: { columns: { voucherId: 'A', date: 'B', accountCode: 'C', accountName: 'D', amount: 'E', direction: 'F', summary: 'G' } } },
          ],
        },
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'journal-audit-rejects-later-revision', name: '分录检查不接受继承的后续 revision', description: '分录差错检查是无检查点的独立运行；携带月结核对的 revision=2 必须被拒绝，不得沿用旧检查点。', checkId: 'finance-journal-audit-schema-check',
      input: {
        operation: 'run', requestId: 'finance-journal-audit-v2', revision: 2,
        journalAudit: {
          sources: [
            { id: 'vouchers', kind: 'vouchers', sheet: '凭证', range: 'A1:F40', hasHeader: true, mapping: { columns: { voucherId: 'A', date: 'B', accountCode: 'C', debit: 'D', credit: 'E' } } },
          ],
        },
      },
      expected: { passed: false, issueCodes: ['const'], output: { valid: false } },
    },
    {
      id: 'journal-audit-unknown-mapping-field-rejected', name: '凭证列映射不得声明未知字段', description: '列映射只接受公开的字段名；声明未知的合计列字段必须被拒绝，不得静默忽略。', checkId: 'finance-journal-audit-schema-check',
      input: {
        operation: 'run', requestId: 'finance-journal-audit-v3', revision: 1,
        journalAudit: {
          sources: [
            { id: 'vouchers', kind: 'vouchers', sheet: '凭证', range: 'A1:H40', hasHeader: true, mapping: { columns: { voucherId: 'A', date: 'B', accountCode: 'C', debit: 'D', credit: 'E', total: 'H' } } },
          ],
        },
      },
      expected: { passed: false, issueCodes: ['additional-property'], output: { valid: false } },
    },
    {
      id: 'journal-audit-delivery-requires-both-authorizations', name: '分录底稿交付必须双授权', description: '只勾选一项授权不能生成分录差错检查底稿；两项授权缺一不可。', checkId: 'finance-journal-audit-delivery-input-check',
      input: {
        operation: 'deliver', requestId: 'finance-journal-audit-v1', revision: 1,
        delivery: {
          generationId: 'journal-audit-draft-1', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true },
        },
      },
      expected: { passed: false, issueCodes: ['required'], output: { valid: false } },
    },
    {
      id: 'journal-audit-delivery-is-draft-sensitive-only', name: '分录底稿只接受敏感草稿范围', description: '把敏感底稿写成普通脱敏范围时不能通过交付输入校验。', checkId: 'finance-journal-audit-delivery-input-check',
      input: {
        operation: 'deliver', requestId: 'finance-journal-audit-v1', revision: 1,
        delivery: {
          generationId: 'journal-audit-draft-1', mode: 'draft', scope: 'redacted-summary',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      expected: { passed: false, issueCodes: ['const'], output: { valid: false } },
    },
    {
      id: 'journal-audit-delivery-plan-shape', name: '分录底稿交付计划保持敏感草稿结构', description: '真实交付计划关联 generation、来源请求、DOCX/PDF/XLSX、run.json、manifest 与 ZIP，且 readyForFinalDelivery 为 false。', checkId: 'finance-journal-audit-delivery-check',
      input: {
        generationId: 'journal-audit-draft-1', sourceRequestId: 'finance-journal-audit-v1', revision: 1, mode: 'draft', testDraft: false,
        scope: 'sensitive-detail', resultFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        document: { name: '会计分录差错检查底稿.docx', format: 'docx', content: { format: 'markdown', text: '# 会计分录差错检查底稿' } },
        pdf: { name: '会计分录差错检查底稿.pdf', format: 'pdf', content: { format: 'markdown', text: '# 会计分录差错检查底稿' } },
        workbook: { name: '会计分录差错检查底稿.xlsx', sheets: [{ name: '检查摘要', columns: ['指标', '值'], rows: [['凭证张数', 3]], stringAmountColumns: [0, 1] }] },
        archive: {
          name: '会计分录差错检查底稿-journal-audit-draft-1.zip',
          entries: [
            { kind: 'artifact-step', stepId: 'render-document', path: 'artifact', name: '会计分录差错检查底稿.docx' },
            { kind: 'artifact-step', stepId: 'render-pdf', path: 'artifact', name: '会计分录差错检查底稿.pdf' },
            { kind: 'artifact-step', stepId: 'render-workbook', path: 'artifact', name: '会计分录差错检查底稿.xlsx' },
            { kind: 'inline-json', name: 'run.json', content: {} },
          ],
          manifest: {
            name: 'manifest.json',
            content: {
              schemaVersion: 1, generationId: 'journal-audit-draft-1', sourceRequestId: 'finance-journal-audit-v1', revision: 1, mode: 'draft', testDraft: false,
              scope: 'sensitive-detail', resultFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', readyForFinalDelivery: false,
              ruleBasis: { kind: 'rule-free-deterministic', reason: '分录差错检查底稿仅依据所提供来源的确定性规则结果' },
              classification: {
                mode: 'draft', testDraft: false, scope: 'sensitive-detail', resultFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                readyForFinalDelivery: false, ruleBasis: { kind: 'rule-free-deterministic', reason: '分录差错检查底稿仅依据所提供来源的确定性规则结果' },
              },
              generatorVersion: 'finance-cn-1.12.0', sources: [], warnings: ['敏感底稿仅限授权范围内使用'],
            },
          },
        },
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
  ],
};

export const FINANCE_CN_MANIFEST = FINANCE_CN_ROLE_PACK;
