import type { PackUiControl, PackUiView, PackWorkspaceDeclaration } from "./pack-types";

// JSON controls and their nested array fields are local to this declaration; do not widen shared pack contracts here.
type FinanceUiControl =
  | Exclude<PackUiControl, { kind: "array" }>
  | { kind: "json"; id: string; label: string; path: string; required?: boolean }
  | { kind: "array"; id: string; label: string; path: string; itemFields: FinanceUiControl[]; minItems?: number; maxItems?: number };

type FinanceWorkspaceDeclaration = Omit<PackWorkspaceDeclaration, "views"> & {
  views: Array<Omit<PackUiView, "controls"> & { controls: FinanceUiControl[] }>;
};

export const FINANCE_CN_WORKSPACE: FinanceWorkspaceDeclaration = {
  schemaVersion: 1,
  sourceDiscovery: {
    executionId: "finance-preflight-identify-sources",
    sourceControlId: "source-files",
    targetPath: "sources"
  },
  views: [
    {
      id: "source-configuration",
      label: "对账与期末结账来源",
      description: "配置期间、发票、银行流水和明细账；需要期末结账时同时提供科目、期初和已附过账证据的凭证。所有 XLSX/CSV 一次多选显式授权，宿主读取完整表格，引擎不打开文件。固定方向与方向列必须二选一。",
      controls: [
        {
          kind: "text",
          id: "request-id",
          label: "请求 ID",
          path: "requestId",
          required: true,
          placeholder: "由宿主生成的唯一请求 ID"
        },
        {
          kind: "text",
          id: "task-title",
          label: "任务名称",
          path: "title",
          required: false,
          placeholder: "财务对账"
        },
        {
          kind: "number",
          id: "source-revision",
          label: "修订号",
          path: "revision",
          required: true
        },
        {
          kind: "text",
          id: "period-id",
          label: "期间 ID",
          path: "period.id",
          required: true,
          placeholder: "2026-01"
        },
        {
          kind: "date",
          id: "period-start",
          label: "期间开始日期",
          path: "period.start",
          required: true
        },
        {
          kind: "date",
          id: "period-end",
          label: "期间结束日期",
          path: "period.end",
          required: true
        },
        {
          kind: "source-picker",
          id: "source-files",
          label: "XLSX/CSV 来源文件",
          path: "sourceFiles",
          accept: [
            "xlsx",
            "csv"
          ],
          multiple: true
        },
        {
          kind: "array",
          id: "finance-sources",
          label: "发票 / 银行流水 / 明细账",
          path: "sources",
          minItems: 3,
          maxItems: 30,
          itemFields: [
            {
              kind: "source-picker",
              id: "source-path",
              label: "授权来源文件（同一工作簿可用于多张表）",
              path: "path",
              accept: [
                "xlsx",
                "csv"
              ],
              multiple: false
            },
            {
              kind: "text",
              id: "source-id",
              label: "来源 ID",
              path: "id",
              required: true,
              placeholder: "invoice-source"
            },
            {
              kind: "select",
              id: "source-kind",
              label: "来源类型",
              path: "kind",
              required: true,
              options: [
                {
                  value: "invoice",
                  label: "发票"
                },
                {
                  value: "bank",
                  label: "银行流水"
                },
                {
                  value: "ledger",
                  label: "明细账"
                },
                {
                  value: "accounts",
                  label: "会计科目表"
                },
                {
                  value: "opening-balances",
                  label: "科目期初余额"
                },
                {
                  value: "vouchers",
                  label: "已过账凭证行"
                },
                {
                  value: "fixed-assets",
                  label: "固定资产卡片"
                },
                {
                  value: "fixed-asset-events",
                  label: "固定资产追加/处置"
                },
                {
                  value: "prior-period-income",
                  label: "比较期损益（权威上期发生额）"
                },
                {
                  value: "prior-period-cash-flow",
                  label: "比较期现金流（权威上期发生额）"
                }
              ]
            },
            {
              kind: "text",
              id: "source-sheet",
              label: "Sheet",
              path: "sheet",
              required: true,
              placeholder: "Sheet1；CSV 填 CSV"
            },
            {
              kind: "text",
              id: "source-range",
              label: "A1 范围",
              path: "range",
              required: true,
              placeholder: "A1:H1000"
            },
            {
              kind: "checkbox",
              id: "source-header",
              label: "首行为表头",
              path: "hasHeader",
              required: true
            },
            {
              kind: "text",
              id: "mapping-id",
              label: "记录 ID 列",
              path: "mapping.columns.id",
              required: false,
              placeholder: "A"
            },
            {
              kind: "text",
              id: "mapping-invoice-number",
              label: "发票号 / 强引用列",
              path: "mapping.columns.invoiceNumber",
              required: false,
              placeholder: "B"
            },
            {
              kind: "text",
              id: "mapping-amount",
              label: "金额文本列",
              path: "mapping.columns.amount",
              required: false,
              placeholder: "C"
            },
            {
              kind: "text",
              id: "mapping-item",
              label: "比较期损益项目列",
              path: "mapping.columns.item",
              required: false,
              placeholder: "A"
            },
            {
              kind: "text",
              id: "mapping-code",
              label: "比较期现金流项目代码列",
              path: "mapping.columns.code",
              required: false,
              placeholder: "A"
            },
            {
              kind: "text",
              id: "mapping-direction",
              label: "方向列（与固定方向二选一）",
              path: "mapping.columns.direction",
              required: false,
              placeholder: "D"
            },
            {
              kind: "select",
              id: "mapping-fixed-direction",
              label: "固定方向（与方向列二选一）",
              path: "mapping.direction",
              required: false,
              options: [
                {
                  value: "unset",
                  label: "未设置（使用方向列）"
                },
                {
                  value: "debit",
                  label: "借 / 支出"
                },
                {
                  value: "credit",
                  label: "贷 / 收入"
                }
              ]
            },
            {
              kind: "text",
              id: "mapping-date",
              label: "日期列",
              path: "mapping.columns.date",
              required: false,
              placeholder: "E"
            },
            {
              kind: "text",
              id: "mapping-counterparty",
              label: "对方单位列",
              path: "mapping.columns.counterparty",
              required: false,
              placeholder: "F"
            },
            {
              kind: "text",
              id: "mapping-business-key",
              label: "业务键列",
              path: "mapping.columns.businessKey",
              required: false,
              placeholder: "G"
            },
            {
              kind: "text",
              id: "mapping-group",
              label: "账簿匹配组 ID 列",
              path: "mapping.columns.matchGroupId",
              required: false,
              placeholder: "H"
            },
            {
              kind: "text",
              id: "mapping-invoice-id",
              label: "账簿发票记录 ID 列",
              path: "mapping.columns.invoiceId",
              required: false,
              placeholder: "I"
            },
            {
              kind: "text",
              id: "mapping-bank-id",
              label: "账簿银行流水 ID 列",
              path: "mapping.columns.bankTransactionId",
              required: false,
              placeholder: "J"
            },
            ...[
              ["mapping-account-code", "科目代码列", "accountCode"],
              ["mapping-account-name", "科目名称列", "accountName"],
              ["mapping-account-category", "科目类别列", "accountCategory"],
              ["mapping-normal-direction", "正常余额方向列", "normalDirection"],
              ["mapping-auxiliary", "辅助核算类型列", "auxiliary"],
              ["mapping-debit", "借方金额文本列", "debit"],
              ["mapping-credit", "贷方金额文本列", "credit"],
              ["mapping-voucher-id", "凭证 ID 列", "voucherId"],
              ["mapping-line-id", "凭证行 ID 列", "lineId"],
              ["mapping-document-id", "往来单据 ID 列", "documentId"],
              ["mapping-due-on", "往来到期日列", "dueOn"],
              ["mapping-cash-flow", "现金流项目列", "cashFlowItem"],
              ["mapping-posted-evidence", "过账证据列", "postedEvidence"],
              ["mapping-verified", "已核验列（true/false/已核验/未核验）", "verified"],
              ["mapping-asset-id", "固定资产 ID 列", "assetId"],
              ["mapping-event-id", "追加/处置记录 ID 列", "eventId"],
              ["mapping-event-kind", "追加/处置类型列", "eventKind"],
              ["mapping-original-cost", "期初原值文本列", "originalCost"],
              ["mapping-residual-value", "残值文本列", "residualValue"],
              ["mapping-in-service-month", "启用月 YYYY-MM 列", "inServiceMonth"],
              ["mapping-useful-life", "折旧年限文本列", "usefulLifeYears"],
              ["mapping-opening-accumulated", "期初累计折旧文本列", "openingAccumulatedDepreciation"],
              ["mapping-opening-net", "期初净值文本列", "openingNetBookValue"],
              ["mapping-addition-amount", "本期新增文本列", "additionAmount"],
              ["mapping-disposal-cost", "处置原值文本列", "disposalCost"],
              ["mapping-disposal-accumulated", "累计折旧转出文本列", "disposalAccumulatedDepreciation"],
              ["mapping-disposal-proceeds", "处置收入文本列", "disposalProceeds"],
              ["mapping-depreciation-method", "显式折旧方法列", "depreciationMethod"],
              ["mapping-depreciation-rounding", "显式舍入政策列", "depreciationRounding"],
              ["mapping-addition-convention", "新增折旧约定列", "additionConvention"],
              ["mapping-disposal-convention", "处置折旧约定列", "disposalConvention"],
              ["mapping-final-period-convention", "最终期约定列", "finalPeriodConvention"],
              ["mapping-fixed-account", "固定资产科目列", "fixedAssetAccountCode"],
              ["mapping-accumulated-account", "累计折旧科目列", "accumulatedDepreciationAccountCode"]
            ].map(([id, label, field]) => ({
              kind: "text" as const,
              id,
              label,
              path: `mapping.columns.${field}`,
              required: false
            }))
          ]
        },
        {
          kind: "qa",
          id: "preflight-summary",
          label: "受理预检聚合摘要（无业务 checkpoint）",
          path: "output.preflight.counts"
        },
        {
          kind: "qa",
          id: "preflight-conservation",
          label: "预检守恒状态",
          path: "output.preflight.conservation"
        },
        {
          kind: "result-table",
          id: "preflight-issues",
          label: "静态问题代码计数",
          path: "output.preflight.issueCounts",
          columns: [
            { key: "preflight-issue-code", label: "问题代码", path: "code" },
            { key: "preflight-issue-count", label: "数量", path: "count" }
          ]
        },
        {
          kind: "result-table",
          id: "preflight-sources",
          label: "已读取安全来源概况",
          path: "output.preflight.sources",
          columns: [
            { key: "preflight-source-id", label: "来源 ID", path: "id" },
            { key: "preflight-source-kind", label: "类型", path: "kind" },
            { key: "preflight-source-records", label: "规范化记录数", path: "recordCount" }
          ]
        }
      ]
    },
    {
      id: "opening-carryforward",
      label: "期初未决结转",
      description: "openingEvidence 必须绑定上一结果 fingerprint 和完整 closingItems；每个期末项必须进入 openingItems 或附理由、来源和复核人的 excludedClosingItems，遗漏、重复、陈旧 revision 或金额篡改均失败。引擎不自动验真外部结论。",
      controls: [
        {
          kind: "json",
          id: "opening-evidence",
          label: "上期期末定位与期末清单（openingEvidence）",
          path: "openingEvidence"
        },
        {
          kind: "json",
          id: "opening-items",
          label: "期初未决业务记录与结转链（openingItems）",
          path: "openingItems"
        }
      ]
    },
    {
      id: "accounting-close",
      label: "期末结账与报表底稿",
      description: "科目、期初和凭证齐全时执行借贷、试算、往来账龄、直接法现金流和报表勾稽。只生成内部工作底稿，不自动猜科目、过账、写回或形成审计结论。",
      controls: [
        {
          kind: "json",
          id: "close-policy",
          label: "结账口径与报表映射（closePolicy）",
          path: "closePolicy"
        },
        {
          kind: "json",
          id: "prior-period-activity",
          label: "比较期损益与现金流（priorPeriodActivity：独立授权表格、期间、逐项上期发生额与来源）",
          path: "priorPeriodActivity"
        },
        {
          kind: "json",
          id: "financial-management",
          label: "财管计算参数（financialManagement：比率ratios、本量利cvp、杠杆leverage、资本成本capitalCost、投资investment、估值valuation）",
          path: "financialManagement"
        },
        {
          kind: "json",
          id: "close-adjustments",
          label: "不可变结账调整或精确冲销（closeAdjustments）",
          path: "closeAdjustments"
        },
        {
          kind: "qa",
          id: "result-fingerprint",
          label: "当前权威结果 fingerprint",
          path: "output.result.resultFingerprint"
        },
        {
          kind: "qa",
          id: "comparison-status",
          label: "比较期类型、状态与期间（缺失不是零）",
          path: "output.result.accountingClose.comparison"
        },
        {
          kind: "qa",
          id: "close-trial-conservation",
          label: "试算平衡守恒",
          path: "output.result.accountingClose.trialBalanceConservation"
        },
        {
          kind: "result-table",
          id: "financial-ratios",
          label: "财务比率（CPA 财管，含公式与口径，非审计结论）",
          path: "output.result.financialManagement.ratios",
          columns: [
            { key: "ratio-label", label: "名称", path: "label" },
            { key: "ratio-formula", label: "公式", path: "formula" },
            { key: "ratio-value", label: "值", path: "value" },
            { key: "ratio-basis", label: "口径", path: "basis" }
          ]
        },
        {
          kind: "result-table",
          id: "close-trial-balance",
          label: "逐科目试算平衡",
          path: "output.result.accountingClose.trialBalance",
          columns: [
            { key: "trial-account", label: "科目", path: "accountCode" },
            { key: "trial-opening-debit", label: "期初借方", path: "openingDebit" },
            { key: "trial-opening-credit", label: "期初贷方", path: "openingCredit" },
            { key: "trial-period-debit", label: "本期借方", path: "periodDebit" },
            { key: "trial-period-credit", label: "本期贷方", path: "periodCredit" },
            { key: "trial-closing-debit", label: "期末借方", path: "closingDebit" },
            { key: "trial-closing-credit", label: "期末贷方", path: "closingCredit" },
            { key: "trial-conserved", label: "守恒", path: "conserved" }
          ]
        },
        {
          kind: "result-table",
          id: "close-aging",
          label: "应收应付账龄汇总",
          path: "output.result.accountingClose.agingBuckets",
          columns: [
            { key: "aging-type", label: "类型", path: "auxiliary" },
            { key: "aging-bucket", label: "区间", path: "bucketIndex" },
            { key: "aging-amount", label: "余额", path: "amount" },
            { key: "aging-direction", label: "方向", path: "direction" },
            { key: "aging-count", label: "项目数", path: "itemCount" }
          ]
        },
        {
          kind: "result-table",
          id: "close-cash-flows",
          label: "直接法现金流",
          path: "output.result.accountingClose.cashFlows",
          columns: [
            { key: "cash-code", label: "项目代码", path: "code" },
            { key: "cash-label", label: "项目", path: "label" },
            { key: "cash-inflow", label: "流入", path: "inflow" },
            { key: "cash-outflow", label: "流出", path: "outflow" },
            { key: "cash-net", label: "净额", path: "net" }
          ]
        },
        {
          kind: "qa",
          id: "close-cash-conservation",
          label: "现金净变动桥接",
          path: "output.result.accountingClose.cashConservation"
        },
        {
          kind: "qa",
          id: "balance-sheet-conservation",
          label: "资产负债表勾稽（资产、负债及权益、差额、本期损益）",
          path: "output.result.accountingClose.balanceSheetWorkpaper"
        },
        {
          kind: "qa",
          id: "income-statement-conservation",
          label: "利润表勾稽（收入、费用、利润）",
          path: "output.result.accountingClose.incomeStatementWorkpaper"
        },
        {
          kind: "result-table",
          id: "balance-sheet-workpaper",
          label: "资产负债表工作底稿（非正式报表）",
          path: "output.result.accountingClose.balanceSheetWorkpaper.items",
          columns: [
            { key: "bs-item", label: "项目", path: "item" },
            { key: "bs-group", label: "分组", path: "group" },
            { key: "bs-accounts", label: "科目", path: "accountCodes" },
            { key: "bs-earnings", label: "本期损益", path: "currentEarnings" },
            { key: "bs-amount", label: "底稿金额", path: "amount" }
          ]
        },
        {
          kind: "result-table",
          id: "income-statement-workpaper",
          label: "利润表工作底稿（非正式报表）",
          path: "output.result.accountingClose.incomeStatementWorkpaper.items",
          columns: [
            { key: "is-item", label: "项目", path: "item" },
            { key: "is-group", label: "分组", path: "group" },
            { key: "is-accounts", label: "科目", path: "accountCodes" },
            { key: "is-amount", label: "底稿金额", path: "amount" }
          ]
        },
        {
          kind: "result-table",
          id: "fixed-asset-workpaper",
          label: "固定资产折旧—处置底稿",
          path: "output.result.accountingClose.fixedAssets.assets",
          columns: [
            { key: "fixed-asset-id", label: "资产 ID", path: "assetId" },
            { key: "fixed-asset-opening-cost", label: "期初原值", path: "openingCost" },
            { key: "fixed-asset-addition", label: "本期新增", path: "currentPeriodAdditions" },
            { key: "fixed-asset-disposal", label: "处置原值", path: "disposalCost" },
            { key: "fixed-asset-closing-cost", label: "期末原值", path: "closingCost" },
            { key: "fixed-asset-depreciation", label: "本期折旧", path: "currentPeriodDepreciation" },
            { key: "fixed-asset-closing-accumulated", label: "期末累计折旧", path: "closingAccumulatedDepreciation" },
            { key: "fixed-asset-closing-net", label: "期末净值", path: "closingNetBookValue" },
            { key: "fixed-asset-disposal-difference", label: "处置模型差额", path: "disposalModelDifference" }
          ]
        },
        {
          kind: "result-table",
          id: "fixed-asset-ledger-reconciliation",
          label: "固定资产与累计折旧总账勾稽",
          path: "output.result.accountingClose.fixedAssets.accountReconciliations",
          columns: [
            { key: "fixed-ledger-kind", label: "类型", path: "kind" },
            { key: "fixed-ledger-account", label: "科目", path: "accountCode" },
            { key: "fixed-ledger-card", label: "卡片期末", path: "calculatedClosing" },
            { key: "fixed-ledger-balance", label: "总账方向余额", path: "ledgerBalance" },
            { key: "fixed-ledger-difference", label: "差额", path: "difference" },
            { key: "fixed-ledger-conserved", label: "守恒", path: "conserved" }
          ]
        }
      ]
    },
    {
      id: "reconciliation-results",
      label: "对账结果",
      description: "汇总、期间守恒、余额、匹配、来源和异常均由纯引擎重算；金额保持 Decimal 字符串。delivery.mode 默认空白，必须显式选择 draft 或 final；final 门禁由引擎执行。",
      controls: [
        {
          kind: "qa",
          id: "result-summary",
          label: "对账汇总",
          path: "output.result.reconciliation.summary"
        },
        {
          kind: "qa",
          id: "result-period",
          label: "当前期间",
          path: "output.result.reconciliation.period"
        },
        {
          kind: "qa",
          id: "result-period-conservation",
          label: "期间守恒（期初 + 本期新增 - 有效分摊 - 已处置清零 = 期末未决）",
          path: "output.result.reconciliation.periodConservation"
        },
        {
          kind: "result-table",
          id: "result-balances",
          label: "记录余额",
          path: "output.result.reconciliation.balances",
          columns: [
            { key: "balance-kind", label: "记录类型", path: "kind" },
            { key: "balance-record", label: "记录 ID", path: "recordId" },
            { key: "balance-origin", label: "来源期间", path: "origin" },
            { key: "balance-available", label: "可用金额", path: "availableAmount" },
            { key: "balance-allocated", label: "累计有效分摊", path: "allocatedAmount" },
            { key: "balance-remaining", label: "剩余金额", path: "remainingAmount" },
            { key: "balance-source", label: "来源单元格", path: "source.address" }
          ]
        },
        {
          kind: "result-table",
          id: "result-closing-items",
          label: "期末未决",
          path: "output.result.reconciliation.closingItems",
          columns: [
            { key: "closing-id", label: "期末项目 ID", path: "id" },
            { key: "closing-kind", label: "记录类型", path: "kind" },
            { key: "closing-record", label: "记录 ID", path: "recordId" },
            { key: "closing-origin", label: "来源期间", path: "origin" },
            { key: "closing-status", label: "未决状态", path: "status" },
            { key: "closing-amount", label: "期末余额", path: "amount" },
            { key: "closing-source", label: "来源单元格", path: "source.address" }
          ]
        },
        {
          kind: "result-table",
          id: "result-deferred-items",
          label: "期间外记录（不参与本期分摊）",
          path: "output.result.reconciliation.deferredItems",
          columns: [
            { key: "deferred-kind", label: "记录类型", path: "kind" },
            { key: "deferred-record", label: "记录 ID", path: "recordId" },
            { key: "deferred-date", label: "日期", path: "date" },
            { key: "deferred-amount", label: "金额", path: "amount" },
            { key: "deferred-reason", label: "原因", path: "reason" },
            { key: "deferred-source", label: "来源单元格", path: "source.address" }
          ]
        },
        {
          kind: "review-list",
          id: "result-current-issues",
          label: "当前问题（只读）",
          path: "output.result.issues"
        },
        {
          kind: "qa",
          id: "result-review-summary",
          label: "当前复核汇总（只读）",
          path: "output.result.reviewSummary"
        },
        {
          kind: "select",
          id: "delivery-mode",
          label: "交付模式（默认空白，请选择）",
          path: "delivery.mode",
          required: true,
          options: [
            { value: "draft", label: "草稿（保留未决状态）" },
            { value: "final", label: "最终交付（由引擎执行完整门禁）" }
          ]
        },
        {
          kind: "select",
          id: "delivery-scope",
          label: "普通交付范围",
          path: "delivery.scope",
          required: true,
          options: [{ value: "redacted-summary", label: "脱敏聚合摘要（不含敏感明细）" }]
        },
        {
          kind: "text",
          id: "delivery-expected-fingerprint",
          label: "final 最新结果 fingerprint",
          path: "expectedFingerprint",
          required: false
        },
        {
          kind: "json",
          id: "delivery-rule-basis",
          label: "final 唯一聚合签名规则描述符",
          path: "ruleResourceBasis",
          required: false
        },
        {
          kind: "result-table",
          id: "result-groups",
          label: "匹配组",
          path: "output.result.reconciliation.groups",
          columns: [
            {
              key: "group-id",
              label: "匹配组 ID",
              path: "id"
            },
            {
              key: "group-kind",
              label: "类型",
              path: "kind"
            },
            {
              key: "group-status",
              label: "状态",
              path: "status"
            },
            {
              key: "group-total",
              label: "发票总额",
              path: "invoiceTotal"
            },
            {
              key: "group-matched",
              label: "已分摊",
              path: "matchedAmount"
            }
          ]
        },
        {
          kind: "result-table",
          id: "result-allocations",
          label: "逐笔分摊",
          path: "output.result.reconciliation.allocations",
          columns: [
            {
              key: "allocation-invoice",
              label: "发票 ID",
              path: "invoiceId"
            },
            {
              key: "allocation-bank",
              label: "流水 ID",
              path: "bankTransactionId"
            },
            {
              key: "allocation-amount",
              label: "金额",
              path: "amount"
            }
          ]
        },
        {
          kind: "result-table",
          id: "result-sources",
          label: "来源快照与映射",
          path: "output.result.sources",
          columns: [
            {
              key: "audit-id",
              label: "来源 ID",
              path: "id"
            },
            {
              key: "audit-kind",
              label: "类型",
              path: "kind"
            },
            {
              key: "audit-sheet",
              label: "Sheet",
              path: "sheet"
            },
            {
              key: "audit-range",
              label: "范围",
              path: "range"
            },
            {
              key: "audit-count",
              label: "有效记录数",
              path: "recordCount"
            }
          ]
        },
        {
          kind: "result-table",
          id: "result-source-revisions",
          label: "完整来源修订审计链",
          path: "output.result.sourceRevisions",
          columns: [
            { key: "source-revision-number", label: "revision", path: "revision" },
            { key: "source-revision-operation", label: "操作", path: "operation" },
            { key: "source-revision-id", label: "来源ID", path: "sourceId" },
            { key: "source-revision-previous", label: "原SHA-256", path: "expectedPreviousSha256" },
            { key: "source-revision-new", label: "新SHA-256", path: "newSha256" },
            { key: "source-revision-reviewer", label: "复核人", path: "reviewer" },
            { key: "source-revision-reviewed-at", label: "复核时间", path: "reviewedAt" },
            { key: "source-revision-reason", label: "理由", path: "reason" }
          ]
        },
        {
          kind: "review-list",
          id: "result-exceptions",
          label: "异常",
          path: "output.result.reconciliation.exceptions"
        },
        {
          kind: "artifact-list",
          id: "result-publications",
          label: "当前版本历史成果",
          path: "output.result.publications"
        }
      ]
    },
    {
      id: "human-review",
      label: "人工复核",
      description: "只处理当前 revision 的 issues；issueId、fingerprint、issueRevision 和 decidedAt 由宿主隐藏并派生。复核决定追加保存，不自动批准未决事项。",
      controls: [
        {
          kind: "review-list",
          id: "review-list",
          label: "当前待复核问题",
          path: "output.result.issues"
        },
        {
          kind: "array",
          id: "review-decisions",
          label: "当前问题复核决定",
          path: "decisions",
          minItems: 1,
          itemFields: [
            {
              kind: "text",
              id: "decision-issue-id",
              label: "问题 ID（宿主隐藏并派生）",
              path: "issueId",
              required: true
            },
            {
              kind: "text",
              id: "decision-fingerprint",
              label: "问题指纹（宿主隐藏并派生）",
              path: "fingerprint",
              required: true
            },
            {
              kind: "number",
              id: "decision-issue-revision",
              label: "问题 revision（宿主隐藏并派生）",
              path: "issueRevision",
              required: true
            },
            {
              kind: "number",
              id: "decision-decided-at",
              label: "决定时间戳（宿主隐藏并派生）",
              path: "decidedAt",
              required: true
            },
            {
              kind: "select",
              id: "decision-value",
              label: "复核决定",
              path: "decision",
              required: true,
              options: [
                { value: "reviewed", label: "确认已审阅" },
                { value: "rejected", label: "驳回候选" }
              ]
            },
            {
              kind: "text",
              id: "decision-reviewer",
              label: "复核人",
              path: "reviewer",
              required: true
            },
            {
              kind: "textarea",
              id: "decision-reason",
              label: "复核理由",
              path: "reason",
              required: true
            }
          ]
        },
        {
          kind: "result-table",
          id: "review-history",
          label: "已记录决定",
          path: "output.result.reviewDecisions",
          columns: [
            {
              key: "decision-exception",
              label: "异常 ID",
              path: "exceptionId"
            },
            {
              key: "decision-value",
              label: "决定",
              path: "decision"
            },
            {
              key: "decision-reviewer",
              label: "复核人",
              path: "reviewer"
            },
            {
              key: "decision-reason",
              label: "理由",
              path: "reason"
            },
            {
              key: "decision-revision",
              label: "revision",
              path: "revision"
            }
          ]
        }
      ]
    },
    {
      id: "manual-revision",
      label: "人工分摊与修订",
      description: "基于当前检查点创建下一 revision；可追加人工分摊、金额修订和来源映射修订。相同分摊组 ID 可组成 1:N 或 N:1，N:M 不得虚构逐笔分摊。",
      controls: [
        {
          kind: "text",
          id: "revision-request-id",
          label: "新请求 ID",
          path: "requestId",
          required: true
        },
        {
          kind: "number",
          id: "revision-number",
          label: "下一 revision",
          path: "revision",
          required: true
        },
        {
          kind: "array",
          id: "manual-allocations",
          label: "人工分摊",
          path: "manualAllocations",
          minItems: 0,
          maxItems: 2000,
          itemFields: [
            {
              kind: "text",
              id: "manual-group",
              label: "分摊组 ID",
              path: "groupId",
              required: true
            },
            {
              kind: "text",
              id: "manual-invoice",
              label: "发票记录 ID",
              path: "invoiceId",
              required: true
            },
            {
              kind: "text",
              id: "manual-bank",
              label: "银行流水记录 ID",
              path: "bankTransactionId",
              required: true
            },
            {
              kind: "text",
              id: "manual-amount",
              label: "分摊金额（CNY 文本）",
              path: "amount",
              required: true,
              placeholder: "1000.00"
            },
            {
              kind: "textarea",
              id: "manual-reason",
              label: "分摊理由",
              path: "reason",
              required: true
            }
          ]
        },
        {
          kind: "array",
          id: "amount-overrides",
          label: "金额修订",
          path: "amountOverrides",
          minItems: 0,
          maxItems: 2000,
          itemFields: [
            {
              kind: "select",
              id: "override-kind",
              label: "记录类型",
              path: "kind",
              required: true,
              options: [
                {
                  value: "invoice",
                  label: "发票"
                },
                {
                  value: "bank",
                  label: "银行流水"
                },
                {
                  value: "ledger",
                  label: "明细账"
                }
              ]
            },
            {
              kind: "text",
              id: "override-record",
              label: "记录 ID",
              path: "recordId",
              required: true
            },
            {
              kind: "text",
              id: "override-amount",
              label: "修订金额（CNY 文本）",
              path: "amount",
              required: true
            },
            {
              kind: "textarea",
              id: "override-reason",
              label: "修订理由",
              path: "reason",
              required: true
            }
          ]
        },
        {
          kind: "array",
          id: "mapping-overrides",
          label: "来源映射修订",
          path: "mappingOverrides",
          minItems: 0,
          maxItems: 2000,
          itemFields: [
            {
              kind: "text",
              id: "mapping-override-source",
              label: "来源 ID",
              path: "sourceId",
              required: true
            },
            {
              kind: "json",
              id: "mapping-override-mapping",
              label: "完整来源映射 JSON",
              path: "mapping",
              required: true
            },
            {
              kind: "textarea",
              id: "mapping-override-reason",
              label: "映射修订理由",
              path: "reason",
              required: true
            }
          ]
        }
      ]
    },
    {
      id: "source-revision",
      label: "授权来源新增或替换",
      description: "专用 finance-revise-sources execution：宿主只 source.read/table.preview 下列变更 sources，sourceRevisions 逐项绑定 add/replace、原哈希、新宿主哈希和人工复核。未列来源沿用冻结 TablePreview；不删除、不改变 kind、不隐式合并行，也不能混用其他修订 payload。",
      controls: [
        { kind: "text", id: "source-revision-request-id", label: "新请求 ID", path: "requestId", required: true },
        { kind: "number", id: "source-revision-next-number", label: "下一 revision", path: "revision", required: true },
        {
          kind: "array",
          id: "source-revision-descriptors",
          label: "仅变更来源的完整配置（表格和provenance由宿主派生）",
          path: "sources",
          minItems: 1,
          maxItems: 30,
          itemFields: [
            {
              kind: "source-picker", id: "source-revision-path", label: "新授权来源文件", path: "path",
              accept: ["xlsx", "csv"], multiple: false
            },
            { kind: "text", id: "source-revision-source-id", label: "来源 ID", path: "id", required: true },
            {
              kind: "select", id: "source-revision-source-kind", label: "来源类型（replace 不得改变）", path: "kind", required: true,
              options: [
                { value: "invoice", label: "发票" }, { value: "bank", label: "银行流水" }, { value: "ledger", label: "明细账" },
                { value: "accounts", label: "会计科目表" }, { value: "opening-balances", label: "科目期初余额" },
                { value: "vouchers", label: "已过账凭证行" }, { value: "fixed-assets", label: "固定资产卡片" },
                { value: "fixed-asset-events", label: "固定资产追加/处置" },
                { value: "prior-period-income", label: "比较期损益（权威上期发生额）" },
                { value: "prior-period-cash-flow", label: "比较期现金流（权威上期发生额）" }
              ]
            },
            { kind: "text", id: "source-revision-sheet", label: "Sheet", path: "sheet", required: true },
            { kind: "text", id: "source-revision-range", label: "完整 A1 范围", path: "range", required: true },
            { kind: "checkbox", id: "source-revision-header", label: "首行为表头", path: "hasHeader", required: true },
            { kind: "json", id: "source-revision-mapping", label: "完整列映射 JSON", path: "mapping", required: true }
          ]
        },
        {
          kind: "array",
          id: "source-revision-bindings",
          label: "来源修订哈希与人工复核绑定",
          path: "sourceRevisions",
          minItems: 0,
          maxItems: 30,
          itemFields: [
            {
              kind: "select", id: "source-revision-operation", label: "操作", path: "operation", required: true,
              options: [{ value: "add", label: "新增来源" }, { value: "replace", label: "完整替换来源" }]
            },
            { kind: "text", id: "source-revision-binding-id", label: "来源 ID", path: "sourceId", required: true },
            {
              kind: "text", id: "source-revision-previous-sha", label: "原SHA-256（replace 必填，add 禁止）",
              path: "expectedPreviousSha256", required: false
            },
            { kind: "text", id: "source-revision-new-sha", label: "新宿主 provenance SHA-256", path: "newSha256", required: true },
            { kind: "textarea", id: "source-revision-reason", label: "来源修订理由", path: "reason", required: true },
            { kind: "text", id: "source-revision-reviewer", label: "复核人", path: "reviewer", required: true },
            { kind: "text", id: "source-revision-reviewed-at", label: "带时区 ISO 复核时间", path: "reviewedAt", required: true }
          ]
        }
      ]
    },
    {
      id: "pending-resolution",
      label: "未决处置",
      description: "每次处置独立创建 revision。补证/跟进金额为 0.00；收付款、退款和核销只记录用户证据，不执行银行或账务写回；错误清零必须追加全额冲回。",
      controls: [
        { kind: "text", id: "pending-request-id", label: "新请求 ID", path: "requestId", required: true },
        { kind: "number", id: "pending-revision-number", label: "下一 revision", path: "revision", required: true },
        {
          kind: "array", id: "pending-actions", label: "追加未决处理记录", path: "pendingActions", minItems: 0, maxItems: 2000,
          itemFields: [
            { kind: "text", id: "pending-action-id", label: "处理记录 ID", path: "id", required: true },
            { kind: "text", id: "pending-closing-item-id", label: "期末未决项 ID", path: "closingItemId", required: true },
            {
              kind: "select", id: "pending-action-kind", label: "处理类型", path: "kind", required: true,
              options: [
                { value: "follow-up", label: "跟进（金额 0.00）" }, { value: "supplement-evidence", label: "补证（金额 0.00）" },
                { value: "receipt", label: "收款清零" }, { value: "payment", label: "付款清零" },
                { value: "refund", label: "退款清零" }, { value: "write-off", label: "人工核销（不过账）" },
                { value: "clearing-reversal", label: "全额冲回原清零" }
              ]
            },
            { kind: "text", id: "pending-action-amount", label: "处理金额（CNY 文本）", path: "amount", required: true },
            {
              kind: "select", id: "pending-reason", label: "未决原因", path: "pendingReason", required: true,
              options: [
                { value: "missing-invoice", label: "缺少发票" }, { value: "missing-payment", label: "缺少收付款" },
                { value: "missing-evidence", label: "缺少证据" }, { value: "partial-match", label: "部分匹配" },
                { value: "excess-payment", label: "超额收付款" }, { value: "group-only", label: "N:M 待分配" },
                { value: "amount-difference", label: "金额差异" }, { value: "counterparty-review", label: "对手方待核对" },
                { value: "other", label: "其他" }
              ]
            },
            { kind: "text", id: "pending-owner-id", label: "责任人 ID（最小化标识）", path: "ownerId", required: true },
            { kind: "date", id: "pending-due-on", label: "处理期限", path: "dueOn", required: true },
            { kind: "date", id: "pending-action-on", label: "实际处理日期", path: "actionOn", required: true },
            { kind: "textarea", id: "pending-note", label: "处理依据与说明", path: "note", required: true },
            { kind: "text", id: "pending-reviewer", label: "人工复核人", path: "reviewer", required: true },
            { kind: "text", id: "pending-reviewed-at", label: "带时区 ISO 复核时间", path: "reviewedAt", required: true },
            { kind: "text", id: "pending-source-id", label: "已授权来源 ID", path: "source.sourceId", required: true },
            { kind: "text", id: "pending-source-sheet", label: "来源 Sheet", path: "source.sheet", required: true },
            { kind: "text", id: "pending-source-cell", label: "来源单元格（如 A3）", path: "source.cell", required: true },
            { kind: "text", id: "pending-source-address", label: "完整地址（Sheet!Cell）", path: "source.address", required: true },
            { kind: "json", id: "pending-evidence", label: "清零结构化证据（evidenceId/reference/金额/方向/日期/verified 与逐字段真实单元格）", path: "evidence", required: false },
            { kind: "text", id: "pending-reverses-id", label: "原清零记录 ID（仅冲回）", path: "reversesActionId" }
          ]
        },
        {
          kind: "result-table", id: "pending-states", label: "当前未决、账龄与清零状态", path: "output.result.reconciliation.pendingResolution.states",
          columns: [
            { key: "pending-state-id", label: "期末项 ID", path: "closingItemId" },
            { key: "pending-state-reason", label: "原因", path: "pendingReason" },
            { key: "pending-state-owner", label: "责任人", path: "ownerId" },
            { key: "pending-state-due", label: "期限", path: "dueOn" },
            { key: "pending-state-age", label: "账龄天数", path: "ageDays" },
            { key: "pending-state-cleared", label: "已清零", path: "clearedAmount" },
            { key: "pending-state-remaining", label: "剩余", path: "remainingAmount" },
            { key: "pending-state-status", label: "状态", path: "status" }
          ]
        },
        {
          kind: "result-table", id: "pending-action-history", label: "不可变处理链", path: "output.result.reconciliation.pendingResolution.actions",
          columns: [
            { key: "pending-history-id", label: "处理 ID", path: "id" },
            { key: "pending-history-revision", label: "revision", path: "revision" },
            { key: "pending-history-kind", label: "类型", path: "kind" },
            { key: "pending-history-amount", label: "金额", path: "amount" },
            { key: "pending-history-clearing-status", label: "清零状态", path: "clearingStatus" },
            { key: "pending-history-source", label: "来源", path: "source.address" },
            { key: "pending-history-reversed", label: "被冲回记录", path: "reversedByActionId" }
          ]
        }
      ]
    },
    {
      id: "sensitive-delivery",
      label: "独立敏感底稿交付",
      description: "完整凭证、往来、现金流、报表和复核自由文本只在独立 execution 中生成。两个授权必须分别明确确认；敏感 generation 与普通 generation 不合并，不导出共享计算原表。",
      controls: [
        {
          kind: "select",
          id: "sensitive-delivery-mode",
          label: "敏感交付模式",
          path: "delivery.mode",
          required: true,
          options: [
            { value: "draft", label: "敏感草稿" },
            { value: "final", label: "敏感 final（完整门禁）" }
          ]
        },
        {
          kind: "select",
          id: "sensitive-delivery-scope",
          label: "敏感交付范围",
          path: "delivery.scope",
          required: true,
          options: [{ value: "sensitive-detail", label: "完整敏感结账底稿" }]
        },
        {
          kind: "text",
          id: "sensitive-expected-fingerprint",
          label: "final 最新结果 fingerprint",
          path: "expectedFingerprint",
          required: false
        },
        {
          kind: "json",
          id: "sensitive-rule-basis",
          label: "final 唯一聚合签名规则描述符",
          path: "ruleResourceBasis",
          required: false
        },
        {
          kind: "checkbox",
          id: "sensitive-detail-granted",
          label: "明确授权本次生成完整敏感结账底稿",
          path: "delivery.sensitiveAuthorization.detailGranted",
          required: true
        },
        {
          kind: "checkbox",
          id: "sensitive-scope-granted",
          label: "明确授权敏感成果写入独立 generation 和发布范围",
          path: "delivery.sensitiveAuthorization.scopeGranted",
          required: true
        },
        {
          kind: "artifact-list",
          id: "sensitive-published-artifacts",
          label: "独立敏感发布成果",
          path: "output.published.artifacts"
        }
      ]
    },
    {
      id: "financial-workbench",
      label: "CPA 财管工作台",
      description: "只按显式用户参数运行 CVP、杠杆、资本成本、投资和估值；支持白名单反求、情景与敏感性。独立运行，不读取月结来源、不生成月结 checkpoint 或发布 generation。比率仍需完整月结底稿。",
      controls: [
        {
          kind: "select",
          id: "workbench-calculator",
          label: "计算器",
          path: "workbench.calculator",
          required: true,
          options: [
            { value: "cvp", label: "本量利 CVP" },
            { value: "leverage", label: "杠杆 DOL/DFL/DTL" },
            { value: "capital-cost", label: "资本成本 CAPM/WACC" },
            { value: "investment", label: "投资 NPV/IRR/回收期" },
            { value: "valuation", label: "估值与可持续增长" }
          ]
        },
        {
          kind: "json",
          id: "workbench-input",
          label: "该计算器完整输入（数值均为字符串）",
          path: "workbench.input",
          required: true
        },
        {
          kind: "json",
          id: "workbench-solve",
          label: "白名单反求（output/target/parameter，可选）",
          path: "workbench.solve",
          required: false
        },
        {
          kind: "json",
          id: "workbench-scenarios",
          label: "情景覆盖（id/label/overrides 数组，可选）",
          path: "workbench.scenarios",
          required: false
        },
        {
          kind: "json",
          id: "workbench-sensitivity",
          label: "敏感性（parameter/values/output，可选）",
          path: "workbench.sensitivity",
          required: false
        },
        {
          kind: "qa",
          id: "workbench-primary-output",
          label: "主输出指标",
          path: "output.workbench.primaryOutput"
        },
        {
          kind: "qa",
          id: "workbench-primary-value",
          label: "主输出值",
          path: "output.workbench.primaryValue"
        },
        {
          kind: "qa",
          id: "workbench-solve-status",
          label: "反求状态（solved 才采用，残差另行展示）",
          path: "output.workbench.solve.status"
        },
        {
          kind: "qa",
          id: "workbench-solve-detail",
          label: "反求解、回代、残差与验证详情",
          path: "output.workbench.solve"
        },
        {
          kind: "qa",
          id: "workbench-warnings",
          label: "边界警告",
          path: "output.workbench.warnings"
        },
        {
          kind: "result-table",
          id: "workbench-trace",
          label: "公式与中间值追溯",
          path: "output.workbench.trace",
          columns: [
            { key: "trace-node", label: "节点", path: "nodeId" },
            { key: "trace-expression", label: "公式", path: "expression" },
            { key: "trace-inputs", label: "输入", path: "inputs" },
            { key: "trace-value", label: "值", path: "value" }
          ]
        },
        {
          kind: "result-table",
          id: "workbench-scenarios-result",
          label: "情景比较",
          path: "output.workbench.scenarioRows",
          columns: [
            { key: "scenario-id", label: "ID", path: "id" },
            { key: "scenario-label", label: "情景", path: "label" },
            { key: "scenario-value", label: "值", path: "value" },
            { key: "scenario-delta", label: "相对基准差额", path: "delta" },
            { key: "scenario-status", label: "状态", path: "status" }
          ]
        },
        {
          kind: "result-table",
          id: "workbench-sensitivity-result",
          label: "敏感性分析",
          path: "output.workbench.sensitivityRows",
          columns: [
            { key: "sensitivity-id", label: "取值点", path: "id" },
            { key: "sensitivity-input", label: "实际输入", path: "inputs" },
            { key: "sensitivity-value", label: "值", path: "value" },
            { key: "sensitivity-delta", label: "相对基准差额", path: "delta" },
            { key: "sensitivity-status", label: "状态", path: "status" }
          ]
        },
        {
          kind: "artifact-list",
          id: "workbench-document",
          label: "真实 DOCX 计算底稿",
          path: "output.document"
        },
        {
          kind: "artifact-list",
          id: "workbench-pdf",
          label: "真实 PDF 计算底稿",
          path: "output.pdf"
        },
        {
          kind: "artifact-list",
          id: "workbench-workbook",
          label: "真实 XLSX 计算底稿",
          path: "output.workbook"
        }
      ]
    },
    {
      id: "journal-audit",
      label: "会计分录差错检查",
      description: "读取凭证表（借方加贷方两列，或金额加方向单列），可选科目表和期初余额，按包内公开的规则目录检查借贷平衡、科目使用、余额方向、重复入账和典型错账。级别含义：差错为确定违反簿记规则，疑似需人工核实，提示需职业判断。结果只在本工作区查看；含完整凭证号的底稿必须在“分录底稿交付”中经双授权独立生成。检查不自动更正、过账或写回账簿。",
      controls: [
        {
          kind: "text",
          id: "journal-audit-title",
          label: "检查名称",
          path: "journalAudit.title",
          required: false,
          placeholder: "会计分录差错检查"
        },
        {
          kind: "text",
          id: "journal-audit-period-id",
          label: "检查期间 ID（三项期间都留空时取凭证日期范围）",
          path: "journalAudit.period.id",
          required: false,
          placeholder: "2026-11"
        },
        {
          kind: "date",
          id: "journal-audit-period-start",
          label: "期间开始日期",
          path: "journalAudit.period.start",
          required: false
        },
        {
          kind: "date",
          id: "journal-audit-period-end",
          label: "期间结束日期",
          path: "journalAudit.period.end",
          required: false
        },
        {
          kind: "checkbox",
          id: "journal-audit-hide-informational",
          label: "只保留差错与疑似（隐藏提示级发现）",
          path: "journalAudit.options.hideInformational",
          required: false
        },
        {
          kind: "array",
          id: "journal-audit-sources",
          label: "凭证 / 科目表 / 期初余额",
          path: "journalAudit.sources",
          minItems: 1,
          maxItems: 3,
          itemFields: [
            {
              kind: "source-picker",
              id: "journal-audit-source-path",
              label: "授权来源文件（同一工作簿可用于多张表）",
              path: "path",
              accept: ["xlsx", "csv"],
              multiple: false
            },
            {
              kind: "text",
              id: "journal-audit-source-id",
              label: "来源 ID",
              path: "id",
              required: true,
              placeholder: "vouchers"
            },
            {
              kind: "select",
              id: "journal-audit-source-kind",
              label: "来源类型（必须且只能有一个凭证来源）",
              path: "kind",
              required: true,
              options: [
                { value: "vouchers", label: "记账凭证 / 分录序时账" },
                { value: "accounts", label: "会计科目表（可选）" },
                { value: "opening-balances", label: "期初余额（可选，提供后执行余额方向检查）" }
              ]
            },
            { kind: "text", id: "journal-audit-source-sheet", label: "Sheet", path: "sheet", required: true },
            { kind: "text", id: "journal-audit-source-range", label: "完整 A1 范围", path: "range", required: true, placeholder: "A1:H30" },
            { kind: "checkbox", id: "journal-audit-source-header", label: "首行为表头", path: "hasHeader", required: true },
            { kind: "text", id: "journal-audit-mapping-voucher", label: "凭证号列（凭证来源必填）", path: "mapping.voucherId", required: false, placeholder: "A" },
            { kind: "text", id: "journal-audit-mapping-line", label: "行号列（可选，缺省按出现顺序编号）", path: "mapping.lineId", required: false, placeholder: "B" },
            { kind: "text", id: "journal-audit-mapping-date", label: "日期列（凭证来源必填）", path: "mapping.date", required: false, placeholder: "C" },
            { kind: "text", id: "journal-audit-mapping-code", label: "科目编码列（各类型来源均必填）", path: "mapping.accountCode", required: false, placeholder: "D" },
            { kind: "text", id: "journal-audit-mapping-name", label: "科目名称列（科目表必填，凭证可选）", path: "mapping.accountName", required: false, placeholder: "E" },
            { kind: "text", id: "journal-audit-mapping-debit", label: "借方金额列（与贷方列成对）", path: "mapping.debit", required: false, placeholder: "F" },
            { kind: "text", id: "journal-audit-mapping-credit", label: "贷方金额列（与借方列成对）", path: "mapping.credit", required: false, placeholder: "G" },
            { kind: "text", id: "journal-audit-mapping-amount", label: "金额列（与方向列成对，不与借贷列混用）", path: "mapping.amount", required: false, placeholder: "H" },
            { kind: "text", id: "journal-audit-mapping-direction", label: "方向列（借或贷，与金额列成对）", path: "mapping.direction", required: false, placeholder: "I" },
            { kind: "text", id: "journal-audit-mapping-summary", label: "摘要列（可选）", path: "mapping.summary", required: false },
            { kind: "text", id: "journal-audit-mapping-counterparty", label: "往来单位列（可选）", path: "mapping.counterparty", required: false },
            { kind: "text", id: "journal-audit-mapping-document", label: "单据号列（可选）", path: "mapping.documentId", required: false },
            { kind: "text", id: "journal-audit-mapping-category", label: "科目类别列（科目表可选）", path: "mapping.accountCategory", required: false },
            { kind: "text", id: "journal-audit-mapping-normal", label: "正常余额方向列（科目表可选）", path: "mapping.normalDirection", required: false }
          ]
        },
        {
          kind: "qa",
          id: "journal-audit-summary",
          label: "检查汇总",
          path: "output.audited.audit.summary"
        },
        {
          kind: "result-table",
          id: "journal-audit-counts",
          label: "差错汇总（按规则）",
          path: "output.audited.audit.summary.findingCounts",
          columns: [
            { key: "count-rule", label: "规则", path: "ruleId" },
            { key: "count-severity", label: "级别", path: "severityLabel" },
            { key: "count-title", label: "问题", path: "title" },
            { key: "count-total", label: "数量", path: "count" }
          ]
        },
        {
          kind: "result-table",
          id: "journal-audit-findings",
          label: "差错清单",
          path: "output.audited.audit.findings",
          columns: [
            { key: "finding-subject", label: "对象", path: "subject" },
            { key: "finding-severity", label: "级别", path: "severityLabel" },
            { key: "finding-category", label: "类型", path: "categoryLabel" },
            { key: "finding-rule", label: "规则", path: "ruleId" },
            { key: "finding-title", label: "问题", path: "title" },
            { key: "finding-date", label: "日期", path: "date" },
            { key: "finding-amount", label: "金额", path: "amount" },
            { key: "finding-message", label: "说明", path: "message" },
            { key: "finding-suggestion", label: "建议", path: "suggestion" }
          ]
        },
        {
          kind: "result-table",
          id: "journal-audit-corrections",
          label: "建议更正分录（需人工确认，不自动过账）",
          path: "output.audited.audit.corrections",
          columns: [
            { key: "correction-finding", label: "对应发现编号", path: "findingId" },
            { key: "correction-kind", label: "类型", path: "kind" },
            { key: "correction-note", label: "说明", path: "note" },
            { key: "correction-text", label: "建议分录", path: "text" }
          ]
        },
        {
          kind: "result-table",
          id: "journal-audit-balances",
          label: "科目余额（期间内发生额与期末余额）",
          path: "output.audited.audit.balances",
          columns: [
            { key: "balance-code", label: "科目编码", path: "accountCode" },
            { key: "balance-name", label: "科目名称", path: "accountName" },
            { key: "balance-category", label: "类别", path: "category" },
            { key: "balance-direction", label: "正常方向", path: "normalDirection" },
            { key: "balance-opening-debit", label: "期初借方", path: "openingDebit" },
            { key: "balance-opening-credit", label: "期初贷方", path: "openingCredit" },
            { key: "balance-period-debit", label: "本期借方", path: "periodDebit" },
            { key: "balance-period-credit", label: "本期贷方", path: "periodCredit" },
            { key: "balance-closing-debit", label: "期末借方", path: "closingDebit" },
            { key: "balance-closing-credit", label: "期末贷方", path: "closingCredit" },
            { key: "balance-abnormal", label: "方向异常", path: "abnormal" },
            { key: "balance-running-date", label: "期间内首次异常日期", path: "runningAbnormalDate" },
            { key: "balance-lines", label: "分录行数", path: "lineCount" }
          ]
        },
        {
          kind: "result-table",
          id: "journal-audit-roles",
          label: "科目角色解析依据",
          path: "output.audited.audit.roleResolution",
          columns: [
            { key: "role-code", label: "科目编码", path: "accountCode" },
            { key: "role-name", label: "科目名称", path: "accountName" },
            { key: "role-label", label: "语义角色", path: "roleLabel" },
            { key: "role-basis", label: "解析依据", path: "roleBasis" }
          ]
        },
        {
          kind: "result-table",
          id: "journal-audit-rule-statuses",
          label: "规则执行状态（未执行的规则及原因）",
          path: "output.audited.audit.ruleStatuses",
          columns: [
            { key: "status-rule", label: "规则", path: "ruleId" },
            { key: "status-state", label: "状态", path: "status" },
            { key: "status-reason", label: "原因", path: "reason" }
          ]
        },
        {
          kind: "qa",
          id: "journal-audit-boundaries",
          label: "边界说明",
          path: "output.audited.audit.boundaries"
        }
      ]
    },
    {
      id: "journal-audit-delivery",
      label: "分录底稿交付",
      description: "完整差错清单含凭证号、科目、金额和来源单元格，属于敏感明细。只能在一次分录差错检查完成后，经两次独立明确授权，在独立 generation 生成草稿底稿；不与月结核对成果合并，不外发，不提供 final。",
      controls: [
        {
          kind: "select",
          id: "journal-audit-delivery-mode",
          label: "分录底稿交付模式",
          path: "delivery.mode",
          required: true,
          options: [{ value: "draft", label: "分录差错检查草稿底稿" }]
        },
        {
          kind: "select",
          id: "journal-audit-delivery-scope",
          label: "分录底稿交付范围",
          path: "delivery.scope",
          required: true,
          options: [{ value: "sensitive-detail", label: "完整分录差错检查底稿（敏感明细）" }]
        },
        {
          kind: "checkbox",
          id: "journal-audit-detail-granted",
          label: "明确授权生成含完整凭证号、科目和金额的分录差错检查底稿",
          path: "delivery.sensitiveAuthorization.detailGranted",
          required: true
        },
        {
          kind: "checkbox",
          id: "journal-audit-scope-granted",
          label: "明确授权将分录差错底稿写入独立 generation 的敏感发布范围",
          path: "delivery.sensitiveAuthorization.scopeGranted",
          required: true
        },
        {
          kind: "artifact-list",
          id: "journal-audit-published-artifacts",
          label: "已发布的分录差错检查底稿",
          path: "output.published.artifacts"
        },
        {
          kind: "qa",
          id: "journal-audit-delivered-summary",
          label: "本次交付对应的检查汇总",
          path: "output.audited.audit.summary"
        },
        {
          kind: "artifact-list",
          id: "journal-audit-publications",
          label: "本次检查的历史成果（仅真实发布回执）",
          path: "output.audited.audit.publications"
        }
      ]
    },
    {
      id: "delivery-history",
      label: "历史成果",
      description: "deliveryPreparations 只是待执行计划；只有 publications 或 publish.artifacts 的宿主成功结果才是已生成成果。",
      controls: [
        {
          kind: "artifact-list",
          id: "published-artifacts",
          label: "本次已发布成果",
          path: "output.published.artifacts"
        },
        {
          kind: "artifact-list",
          id: "checkpoint-publications",
          label: "检查点历史成果",
          path: "checkpoint.publications"
        },
        {
          kind: "result-table",
          id: "delivery-plans",
          label: "交付计划历史（非发布凭证）",
          path: "checkpoint.deliveryPreparations",
          columns: [
            {
              key: "plan-generation",
              label: "generationId",
              path: "generationId"
            },
            {
              key: "plan-lineage",
              label: "lineageId",
              path: "lineageId"
            },
            {
              key: "plan-revision",
              label: "revision",
              path: "revision"
            }
          ]
        }
      ]
    }
  ],
  actions: [
    {
      id: "finance-preflight-action",
      executionId: "finance-preflight",
      label: "受理预检（不生成成果）",
      operation: "run",
      viewId: "source-configuration"
    },
    {
      id: "run-financial-workbench",
      executionId: "finance-workbench-preflight",
      label: "计算并导出财管底稿",
      operation: "run",
      viewId: "financial-workbench"
    },
    {
      id: "run-reconciliation",
      executionId: "finance-run",
      label: "开始对账",
      operation: "run",
      viewId: "source-configuration"
    },
    {
      id: "submit-review",
      label: "提交复核",
      operation: "review",
      executionId: "finance-review",
      viewId: "human-review",
      requiresConfirmation: true,
      confirmationLabel: "复核决定将追加到当前 revision，确认提交？"
    },
    {
      id: "create-revision",
      executionId: "finance-revise",
      label: "创建修订",
      operation: "revise",
      viewId: "manual-revision",
      requiresConfirmation: true,
      confirmationLabel: "将创建新 revision，历史版本保持不变。"
    },
    {
      id: "create-close-revision",
      executionId: "finance-revise",
      label: "追加结账调整或冲销",
      operation: "revise",
      viewId: "accounting-close",
      requiresConfirmation: true,
      confirmationLabel: "调整只追加到新 revision，不修改原凭证、旧结果或正式账簿。"
    },
    {
      id: "create-pending-revision",
      executionId: "finance-revise",
      label: "追加未决处置",
      operation: "revise",
      viewId: "pending-resolution",
      requiresConfirmation: true,
      confirmationLabel: "将追加有来源和人工复核的处理记录并创建新 revision；不执行过账或银行操作。"
    },
    {
      id: "create-source-revision",
      executionId: "finance-revise-sources",
      label: "新增或完整替换授权来源",
      operation: "revise",
      viewId: "source-revision",
      requiresConfirmation: true,
      confirmationLabel: "只读取列明的变更来源并创建排他的来源 revision；旧检查点和成果不变，当前问题必须重新复核。"
    },
    {
      id: "deliver-results",
      executionId: "finance-deliver",
      label: "生成普通脱敏交付包",
      operation: "deliver",
      viewId: "reconciliation-results",
      requiresConfirmation: true,
      confirmationLabel: "仅生成脱敏聚合成果，不包含敏感明细，不自动核销或向外发送。"
    },
    {
      id: "deliver-sensitive-results",
      executionId: "finance-deliver-sensitive",
      label: "独立生成敏感结账底稿",
      operation: "deliver",
      viewId: "sensitive-delivery",
      requiresConfirmation: true,
      confirmationLabel: "确认双授权并在独立 generation 生成敏感底稿；不合并普通成果、不外发。"
    },
    {
      id: "audit-journal-entries",
      executionId: "finance-journal-audit",
      label: "检查会计分录差错",
      operation: "run",
      viewId: "journal-audit",
      requiresConfirmation: true,
      confirmationLabel: "将读取所选凭证表及可选的科目表、期初余额，并在本工作区生成差错清单；不修改原文件，不自动更正或过账。"
    },
    {
      id: "deliver-journal-audit",
      executionId: "finance-journal-audit-deliver",
      label: "独立生成分录差错检查底稿",
      operation: "deliver",
      viewId: "journal-audit-delivery",
      requiresConfirmation: true,
      confirmationLabel: "确认双授权并在独立 generation 生成分录差错检查底稿；不与月结核对成果合并、不外发。"
    }
  ]
};
