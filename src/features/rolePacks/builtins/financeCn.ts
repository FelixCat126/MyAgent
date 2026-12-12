import type { RolePackManifest } from '../types';

const decimalAmountSchema = {
  type: 'string',
  pattern: '^(?:0|[1-9]\\d*)\\.\\d{2}$',
};

const financeSourceCellSchema = {
  type: 'object',
  required: ['sheet', 'cell', 'address'],
  properties: {
    sheet: { type: 'string', minLength: 1 },
    cell: { type: 'string', minLength: 1 },
    address: { type: 'string', minLength: 3 },
    field: { type: 'string', enum: ['id', 'businessKey', 'invoiceNumber', 'amount', 'direction', 'date', 'counterparty', 'matchGroupId', 'invoiceId', 'bankTransactionId'] },
  },
  additionalProperties: false,
};

const idListSchema = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  minItems: 1,
  uniqueItems: true,
};

const financeRecordSchema = {
  type: 'object',
  required: ['id', 'kind', 'amount', 'direction', 'source'],
  properties: {
    id: { type: 'string', minLength: 1 },
    kind: { type: 'string', enum: ['invoice', 'bank-transaction', 'ledger-entry'] },
    businessKey: { type: 'string', minLength: 1 },
    invoiceNumber: { type: 'string', minLength: 1 },
    amount: decimalAmountSchema,
    direction: { type: 'string', enum: ['debit', 'credit'] },
    date: { type: 'string', format: 'date' },
    counterparty: { type: 'string', minLength: 1 },
    matchGroupId: { type: 'string', minLength: 1 },
    invoiceId: { type: 'string', minLength: 1 },
    bankTransactionId: { type: 'string', minLength: 1 },
    source: financeSourceCellSchema,
  },
  additionalProperties: false,
};

const financeMatchGroupSchema = {
  type: 'object',
  required: ['id', 'kind', 'status', 'direction', 'invoiceIds', 'bankTransactionIds', 'invoiceTotal', 'bankTotal', 'matchedAmount', 'invoiceRemainder', 'bankRemainder', 'allocations', 'groupOnly', 'sourceVersion', 'sourceCells', 'reviewStatus'],
  properties: {
    id: { type: 'string', minLength: 1 },
    kind: { type: 'string', enum: ['strong-reference', 'exact-one-to-one', 'exact-subset', 'many-to-many-total'] },
    status: { type: 'string', enum: ['matched', 'partial', 'overpaid', 'group-only'] },
    direction: { type: 'string', enum: ['debit', 'credit'] },
    invoiceIds: idListSchema,
    bankTransactionIds: idListSchema,
    invoiceTotal: decimalAmountSchema,
    bankTotal: decimalAmountSchema,
    matchedAmount: decimalAmountSchema,
    invoiceRemainder: decimalAmountSchema,
    bankRemainder: decimalAmountSchema,
    allocations: {
      type: 'array',
      items: {
        type: 'object',
        required: ['invoiceId', 'bankTransactionId', 'amount'],
        properties: {
          invoiceId: { type: 'string', minLength: 1 },
          bankTransactionId: { type: 'string', minLength: 1 },
          amount: decimalAmountSchema,
        },
        additionalProperties: false,
      },
    },
    groupOnly: { type: 'boolean' },
    sourceVersion: { type: 'string', minLength: 1 },
    sourceCells: { type: 'array', items: financeSourceCellSchema, minItems: 2, uniqueItems: true },
    reviewStatus: { type: 'string', enum: ['pending', 'confirmed', 'rejected'] },
  },
  additionalProperties: false,
};

const financeGroupOnlyMatchSchema = {
  ...financeMatchGroupSchema,
  properties: {
    ...financeMatchGroupSchema.properties,
    kind: { type: 'string', const: 'many-to-many-total' },
    status: { type: 'string', const: 'group-only' },
    invoiceIds: { ...idListSchema, minItems: 2 },
    bankTransactionIds: { ...idListSchema, minItems: 2 },
    matchedAmount: { type: 'string', const: '0.00' },
    allocations: { ...financeMatchGroupSchema.properties.allocations, maxItems: 0 },
    groupOnly: { type: 'boolean', const: true },
  },
};

const financeDeliveryRecordSchema = {
  type: 'object',
  required: ['deliveryId', 'sourceVersion', 'outputVersion', 'immutable', 'reviewStatus', 'sourceCells', 'artifacts'],
  properties: {
    deliveryId: { type: 'string', minLength: 1 },
    sourceVersion: { type: 'string', minLength: 1 },
    outputVersion: { type: 'string', minLength: 1 },
    previousVersion: { type: 'string', minLength: 1 },
    immutable: { type: 'boolean', const: true },
    reviewStatus: { type: 'string', enum: ['confirmed'] },
    sourceCells: { type: 'array', items: financeSourceCellSchema, minItems: 1, uniqueItems: true },
    artifacts: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['path', 'sha256'],
        properties: {
          path: { type: 'string', minLength: 1 },
          sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

export const FINANCE_CN_ROLE_PACK: RolePackManifest = {
  id: 'finance-cn',
  version: '1.0.0',
  apiVersion: '1.0.0',
  name: '财务审计与对账助手',
  description: '面向中国财务审计与对账的来源约束型角色包，以 Decimal 精确金额、来源单元格、唯一匹配和不可变版本形成可复核工作底稿。',
  instructions: {
    system: '你是财务审计与对账助手。只依据用户提供的账簿、发票、银行流水和其来源单元格工作，不编造交易、金额、匹配关系或复核结论。金额必须以十进制字符串交给 Decimal 精确计算，不使用 JavaScript 浮点数汇总，不做静默舍入、容差匹配、自动核销或税务判断。',
    guidelines: [
      '每条发票、银行流水和账簿分录保留记录 ID、业务键、借贷方向及 Sheet!Cell 来源地址；关键字段还应能追溯到对应来源单元格。',
      '先规范化标识、金额和日期，再执行强引用及精确金额匹配；仅接受全局唯一且无重复占用的匹配，存在替代子集、多个候选或歧义时全部保留人工复核，不任选其一。',
      '部分匹配和超额匹配仅分配可守恒金额，分别保留发票余额与银行流水余额并生成异常；未匹配记录不得被隐藏。',
      'N:M 仅在双侧均至少两条且总额精确相等时建立 group-only 组，matchedAmount 必须为 0.00，allocations 必须为空，不得虚构逐笔分摊。',
      '汇总须从记录和匹配组重新计算并校验金额守恒、重复业务键和重复占用；报告逐项列出来源单元格、异常代码和未决复核。',
      '人工修订不得覆盖原始材料或历史成果；每次交付引用同一冻结 sourceVersion，生成新的不可变 outputVersion，并保留产物哈希和复核状态。',
    ],
    outputContract: '依次输出来源版本与范围、Decimal 金额汇总、唯一匹配及分配、歧义/部分/超额/N:M group-only/未匹配异常、来源单元格、人工复核状态和不可变交付版本。',
  },
  schemas: {
    'finance-record': financeRecordSchema,
    'finance-reconciliation-input': {
      type: 'object',
      required: ['sourceVersion', 'currency', 'invoices', 'bankTransactions', 'reviewStatus'],
      properties: {
        sourceVersion: { type: 'string', minLength: 1 },
        currency: { type: 'string', const: 'CNY' },
        invoices: { type: 'array', items: financeRecordSchema },
        bankTransactions: { type: 'array', items: financeRecordSchema },
        ledgerEntries: { type: 'array', items: financeRecordSchema },
        reviewStatus: { type: 'string', enum: ['pending', 'confirmed', 'rejected'] },
      },
      additionalProperties: false,
    },
    'finance-match-group': financeMatchGroupSchema,
    'finance-group-only-match': financeGroupOnlyMatchSchema,
    'finance-reconciliation-result': {
      type: 'object',
      required: ['sourceVersion', 'groups', 'exceptions', 'summary', 'reviewStatus'],
      properties: {
        sourceVersion: { type: 'string', minLength: 1 },
        groups: { type: 'array', items: financeMatchGroupSchema },
        exceptions: {
          type: 'array',
          items: {
            type: 'object',
            required: ['code', 'severity', 'recordIds', 'candidateIds', 'sourceCells'],
            properties: {
              code: { type: 'string', enum: ['ambiguous-match', 'partial-match', 'over-match', 'group-only', 'unmatched-invoice', 'unmatched-bank-transaction', 'duplicate-occupancy', 'conservation-violation'] },
              severity: { type: 'string', enum: ['warning', 'error'] },
              recordIds: idListSchema,
              candidateIds: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
              sourceCells: { type: 'array', items: financeSourceCellSchema, minItems: 1, uniqueItems: true },
            },
            additionalProperties: false,
          },
        },
        summary: {
          type: 'object',
          required: ['matchedAmount', 'groupOnlyAmount', 'partialInvoiceAmount', 'excessBankTransactionAmount'],
          properties: {
            matchedAmount: decimalAmountSchema,
            groupOnlyAmount: decimalAmountSchema,
            partialInvoiceAmount: decimalAmountSchema,
            excessBankTransactionAmount: decimalAmountSchema,
          },
          additionalProperties: false,
        },
        reviewStatus: { type: 'string', enum: ['pending', 'confirmed', 'rejected'] },
      },
      additionalProperties: false,
    },
    'finance-delivery-record': financeDeliveryRecordSchema,
  },
  intents: [
    { id: 'finance-reconciliation', name: '财务审计与对账', description: '从发票、银行流水和账簿分录生成有来源的唯一匹配、分配与异常底稿。', inputSchemaRef: 'finance-reconciliation-input', outputSchemaRef: 'finance-reconciliation-result', workflowRef: 'finance-reconciliation-workflow' },
    { id: 'finance-delivery', name: '不可变对账交付', description: '从同一冻结来源版本生成经复核的新交付版本及哈希清单。', inputSchemaRef: 'finance-delivery-record', outputSchemaRef: 'finance-delivery-record', workflowRef: 'finance-delivery-workflow' },
  ],
  workflows: [
    {
      id: 'finance-reconciliation-workflow', name: '财务对账工作流', description: '引用主机确定性对账能力，保留精确金额、唯一匹配、异常和人工复核。', ref: 'finance-reconciliation',
      steps: [
        { id: 'intake', title: '固化来源与版本', instructions: '读取原始表格，保留记录 ID、来源单元格和不可变 sourceVersion，不改写原件。', outputSchemaRef: 'finance-reconciliation-input' },
        { id: 'reconcile', title: '执行精确对账', instructions: '使用 Decimal 字符串计算，只选择全局唯一匹配；歧义不自动选解，部分与超额保留余额，N:M 仅建立 group-only 组。', toolRefs: ['finance-reconciliation'], outputSchemaRef: 'finance-reconciliation-result' },
        { id: 'exceptions', title: '核对守恒与异常', instructions: '重新计算汇总，逐项核对来源单元格、重复占用、未匹配项及所有异常，不把 group-only 金额算作已分配金额。', outputSchemaRef: 'finance-reconciliation-result' },
        { id: 'review', title: '人工复核', instructions: '由复核人员对照原始单元格确认匹配、余额和异常；未决事项不得因报告生成而自动批准。', requiresReview: true },
      ],
    },
    {
      id: 'finance-delivery-workflow', name: '财务交付工作流', description: '引用主机财务交付能力，从冻结版本生成不可变新成果。', ref: 'finance-delivery',
      steps: [
        { id: 'freeze', title: '确认冻结来源', instructions: '确认 sourceVersion、复核状态和来源单元格；修订必须产生新版本，不覆盖历史对账。', outputSchemaRef: 'finance-delivery-record', requiresReview: true },
        { id: 'export', title: '生成不可变交付', instructions: '只汇编同一冻结版本的报告和明细，记录产物哈希与新 outputVersion，不自动核销或向外发送。', toolRefs: ['finance-delivery'], outputSchemaRef: 'finance-delivery-record', requiresReview: true },
      ],
    },
  ],
  tools: [
    { id: 'finance-reconciliation', name: '确定性财务对账', description: '引用主机 Decimal 对账工具；角色包不提供实现，不执行浮点汇总或自动核销。', target: 'finance-reconciliation.run', permissions: ['files.read', 'documents.write', 'tools.invoke'] },
    { id: 'finance-delivery', name: '不可变财务交付', description: '引用主机同版本交付工具，保留来源、复核状态、产物哈希和历史版本。', target: 'finance-delivery.run', permissions: ['files.read', 'documents.write', 'tools.invoke'] },
  ],
  capabilities: [
    { id: 'finance-source-prompt', name: '来源与精确金额提示词', description: '约束 Decimal 金额、来源单元格、唯一匹配和人工复核。', kind: 'prompt', ref: 'instructions' },
    { id: 'finance-input-data', name: '对账输入数据模式', description: '结构化保存版本、发票、流水、分录和来源。', kind: 'data', ref: 'finance-reconciliation-input' },
    { id: 'finance-group-only-data', name: 'N:M 仅建组模式', description: '固定 group-only 状态、零已分配金额和空分配数组。', kind: 'data', ref: 'finance-group-only-match' },
    { id: 'finance-reconciliation-capability', name: '财务对账工作流', description: '从来源受理到精确匹配、异常核对和复核。', kind: 'workflow', ref: 'finance-reconciliation-workflow' },
    { id: 'finance-delivery-capability', name: '财务交付工作流', description: '冻结来源并生成不可变新版本。', kind: 'workflow', ref: 'finance-delivery-workflow' },
    { id: 'finance-reconciliation-tool-capability', name: '主机对账工具', description: '引用 finance-reconciliation.run。', kind: 'tool', ref: 'finance-reconciliation' },
    { id: 'finance-delivery-tool-capability', name: '主机交付工具', description: '引用 finance-delivery.run。', kind: 'tool', ref: 'finance-delivery' },
    { id: 'finance-report-template-capability', name: '对账复核报告', description: '包含来源、汇总、分配、异常和版本的报告模板。', kind: 'document', ref: 'finance-reconciliation-report' },
    { id: 'finance-input-check-capability', name: '对账输入校验', description: '拒绝数值型或非规范 Decimal 金额并检查来源单元格。', kind: 'analysis', ref: 'finance-input-schema-check' },
    { id: 'finance-group-only-check-capability', name: 'N:M 分配边界校验', description: '拒绝为 group-only 组虚构逐笔分配。', kind: 'analysis', ref: 'finance-group-only-schema-check' },
    { id: 'finance-delivery-check-capability', name: '不可变交付校验', description: '检查冻结版本、已复核状态、来源和产物哈希。', kind: 'analysis', ref: 'finance-delivery-schema-check' },
  ],
  permissions: ['files.read', 'documents.write', 'tools.invoke'],
  templates: [{
    id: 'finance-reconciliation-report', name: '财务对账复核报告', description: '保留 Decimal 金额、来源单元格、匹配边界、异常和不可变版本。', format: 'markdown',
    variables: [
      { name: 'sourceVersion', description: '冻结来源版本', required: true },
      { name: 'summary', description: '由明细重算的 Decimal 汇总', required: true },
      { name: 'matchRows', description: '唯一匹配、余额、分配及来源单元格', required: true },
      { name: 'exceptionRows', description: '歧义、部分、超额、group-only 和未匹配异常', required: true },
      { name: 'reviewStatus', description: '人工复核与输出不可变版本', required: true },
    ],
    body: '# 财务对账复核报告\n\n> 本报告仅供人工复核，不执行自动核销、写回、税务判断或浮点金额汇总。\n\n## 冻结来源版本\n{{sourceVersion}}\n\n## Decimal 精确汇总\n{{summary}}\n\n## 匹配、分配与来源单元格\n{{matchRows}}\n\nN:M group-only 仅表示双侧总额相等；matchedAmount 为 0.00，不生成逐笔 allocation。\n\n## 异常与未决事项\n{{exceptionRows}}\n\n歧义不得任选候选；部分与超额必须保留余额；每项异常须关联来源单元格。\n\n## 复核与不可变版本\n{{reviewStatus}}\n\n- [ ] 已对照原始单元格并重新核对金额守恒\n- [ ] 未决复核未被自动批准\n- [ ] 已生成新 outputVersion，历史版本未被覆盖',
  }],
  checks: [
    { id: 'finance-input-schema-check', name: '对账输入与来源校验', description: '校验 Decimal 字符串金额、借贷方向、版本和来源单元格。', kind: 'json-schema', schemaRef: 'finance-reconciliation-input' },
    { id: 'finance-group-only-schema-check', name: 'N:M group-only 守恒边界', description: '要求双侧多条、零已分配金额和空 allocations，防止虚构逐笔匹配。', kind: 'json-schema', schemaRef: 'finance-group-only-match' },
    { id: 'finance-delivery-schema-check', name: '不可变交付结构校验', description: '校验来源版本、新输出版本、不可变标记、复核状态和产物哈希。', kind: 'json-schema', schemaRef: 'finance-delivery-record' },
  ],
  evalCases: [
    {
      id: 'decimal-source-reconciliation-input', name: '精确金额与来源单元格可校验', description: '发票和流水使用相同 Decimal 字符串，并分别保留真实单元格地址。', checkId: 'finance-input-schema-check',
      input: {
        sourceVersion: 'matter-finance-2026-01-r3', currency: 'CNY', reviewStatus: 'pending',
        invoices: [{ id: 'INV-001', kind: 'invoice', invoiceNumber: 'FP-2026-001', amount: '1000.10', direction: 'credit', date: '2026-01-15', counterparty: '远山制造有限公司', source: { sheet: '发票明细', cell: 'D2', address: '发票明细!D2', field: 'amount' } }],
        bankTransactions: [{ id: 'BANK-001', kind: 'bank-transaction', invoiceNumber: 'FP-2026-001', amount: '1000.10', direction: 'credit', date: '2026-01-16', counterparty: '远山制造有限公司', source: { sheet: '银行流水', cell: 'E8', address: '银行流水!E8', field: 'amount' } }],
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'binary-number-amount-rejected', name: '浮点数值金额不得进入对账', description: '即使数值来自常见浮点运算，也必须先由来源文本精确解析为 Decimal 字符串。', checkId: 'finance-input-schema-check',
      input: {
        sourceVersion: 'matter-finance-2026-01-r3', currency: 'CNY', reviewStatus: 'pending',
        invoices: [{ id: 'INV-002', kind: 'invoice', amount: 0.30000000000000004, direction: 'credit', source: { sheet: '发票明细', cell: 'D3', address: '发票明细!D3', field: 'amount' } }],
        bankTransactions: [],
      },
      expected: { passed: false, issueCodes: ['type'], output: { valid: false } },
    },
    {
      id: 'equal-total-nm-group-only', name: 'N:M 总额相等仅建组', description: '两张发票与两笔流水总额为 100.00，但不生成任何逐笔分配。', checkId: 'finance-group-only-schema-check',
      input: {
        id: 'many-to-many-total:INV-101,INV-102:BANK-101,BANK-102', kind: 'many-to-many-total', status: 'group-only', direction: 'credit',
        invoiceIds: ['INV-101', 'INV-102'], bankTransactionIds: ['BANK-101', 'BANK-102'], invoiceTotal: '100.00', bankTotal: '100.00', matchedAmount: '0.00', invoiceRemainder: '100.00', bankRemainder: '100.00', allocations: [], groupOnly: true,
        sourceVersion: 'matter-finance-2026-01-r3', reviewStatus: 'pending',
        sourceCells: [
          { sheet: '发票明细', cell: 'D10', address: '发票明细!D10', field: 'amount' }, { sheet: '发票明细', cell: 'D11', address: '发票明细!D11', field: 'amount' },
          { sheet: '银行流水', cell: 'E20', address: '银行流水!E20', field: 'amount' }, { sheet: '银行流水', cell: 'E21', address: '银行流水!E21', field: 'amount' },
        ],
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'nm-fabricated-allocation-rejected', name: 'N:M 虚构逐笔分配被拒绝', description: 'group-only 组一旦出现非零 matchedAmount 或 allocation 就不能通过确定性检查。', checkId: 'finance-group-only-schema-check',
      input: {
        id: 'many-to-many-total:INV-101,INV-102:BANK-101,BANK-102', kind: 'many-to-many-total', status: 'group-only', direction: 'credit',
        invoiceIds: ['INV-101', 'INV-102'], bankTransactionIds: ['BANK-101', 'BANK-102'], invoiceTotal: '100.00', bankTotal: '100.00', matchedAmount: '30.00', invoiceRemainder: '70.00', bankRemainder: '70.00',
        allocations: [{ invoiceId: 'INV-101', bankTransactionId: 'BANK-101', amount: '30.00' }], groupOnly: true,
        sourceVersion: 'matter-finance-2026-01-r3', reviewStatus: 'pending',
        sourceCells: [
          { sheet: '发票明细', cell: 'D10', address: '发票明细!D10', field: 'amount' }, { sheet: '发票明细', cell: 'D11', address: '发票明细!D11', field: 'amount' },
          { sheet: '银行流水', cell: 'E20', address: '银行流水!E20', field: 'amount' }, { sheet: '银行流水', cell: 'E21', address: '银行流水!E21', field: 'amount' },
        ],
      },
      expected: { passed: false, issueCodes: ['const', 'max-items'], output: { valid: false } },
    },
    {
      id: 'immutable-reviewed-delivery', name: '已复核交付生成不可变新版本', description: '交付关联冻结来源版本、新输出版本、来源单元格和真实形状的 SHA-256。', checkId: 'finance-delivery-schema-check',
      input: {
        deliveryId: 'DELIVERY-2026-01-R4', sourceVersion: 'matter-finance-2026-01-r3', outputVersion: 'matter-finance-2026-01-r4', previousVersion: 'matter-finance-2026-01-r3-output', immutable: true, reviewStatus: 'confirmed',
        sourceCells: [{ sheet: '发票明细', cell: 'D2', address: '发票明细!D2', field: 'amount' }],
        artifacts: [{ path: 'deliveries/matter-finance-2026-01-r4/对账报告.md', sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' }],
      },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
  ],
};

export const FINANCE_CN_MANIFEST = FINANCE_CN_ROLE_PACK;
