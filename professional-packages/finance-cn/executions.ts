import type { PackExecutionDeclaration, PackExecutionStep } from "./pack-types";

// Preserve the existing engine-output reference without widening the shared pack contract.
type FinanceExecutionDeclaration = Omit<PackExecutionDeclaration, "steps"> & {
  steps: Array<Omit<PackExecutionStep, "input"> & {
    input: PackExecutionStep["input"] | { kind: "reference"; source: "engine"; path: string };
  }>;
};

function deliveryExecution(id: "finance-deliver" | "finance-deliver-sensitive"): FinanceExecutionDeclaration {
  const sensitive = id === "finance-deliver-sensitive";
  return {
    id,
    operation: "deliver",
    purpose: "delivery",
    deliveryScope: sensitive ? "sensitive" : "ordinary",
    steps: [
      {
        id: "confirm-delivery-scope",
        title: sensitive ? "独立确认敏感结账底稿范围、双重授权和当前 revision" : "确认当前 revision、普通脱敏摘要和不外发边界",
        kind: "review",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "delivery-approval",
        requiresReview: true
      },
      {
        id: "read-delivery-rule-resource",
        title: "宿主按唯一聚合描述符读取并验证真实签名规则；draft 无 basis 时不读取",
        kind: "capability",
        capabilityId: "pack.resource.read",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "rule-resource"
      },
      {
        id: "prepare-delivery",
        title: "校验最新 fingerprint、完整规则语义和交付 scope 后只生成计划",
        kind: "engine",
        operation: "deliver",
        input: { kind: "step", stepId: "read-delivery-rule-resource", path: "$" },
        outputKey: "prepared"
      },
      {
        id: "render-document",
        title: "通过通用文档能力生成说明",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "prepare-delivery", path: "delivery.document" },
        outputKey: "document"
      },
      {
        id: "render-pdf",
        title: "通过通用文档能力生成隔离 PDF",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "prepare-delivery", path: "delivery.pdf" },
        outputKey: "pdf"
      },
      {
        id: "render-workbook",
        title: "通过通用工作簿能力生成文本金额工作簿",
        kind: "capability",
        capabilityId: "workbook.create",
        input: { kind: "step", stepId: "prepare-delivery", path: "delivery.workbook" },
        outputKey: "workbook"
      },
      {
        id: "create-archive",
        title: sensitive ? "在独立敏感上下文创建结账底稿 ZIP" : "创建仅含脱敏摘要的普通 ZIP",
        kind: "capability",
        capabilityId: "archive.create",
        input: { kind: "step", stepId: "prepare-delivery", path: "delivery.archive" },
        outputKey: "archive"
      },
      {
        id: "publish-artifacts",
        title: "按 scope 不可变发布新 generation，不合并普通与敏感成果",
        kind: "capability",
        capabilityId: "publish.artifacts",
        input: { kind: "step", stepId: "create-archive", path: "$" },
        outputKey: "published"
      },
      {
        id: "record-publication",
        title: "将真实发布回执写入历史成果，不以计划冒充文件",
        kind: "engine",
        operation: "deliver",
        input: { kind: "step", stepId: "publish-artifacts", path: "$" },
        outputKey: "recorded"
      }
    ]
  };
}

export const FINANCE_CN_EXECUTIONS: FinanceExecutionDeclaration[] = [
  {
    id: "finance-preflight-identify-sources",
    operation: "run",
    purpose: "preflight",
    steps: [
      {
        id: "discover-workbooks",
        title: "只读枚举授权工作簿的 Sheet、表头、范围和文件哈希",
        kind: "capability",
        capabilityId: "workbook.discover",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "discovered"
      },
      {
        id: "identify-sources",
        title: "由签名财务引擎生成未验真来源类型与列映射建议",
        kind: "engine",
        operation: "run",
        input: { kind: "step", stepId: "discover-workbooks", path: "$" },
        outputKey: "identified"
      }
    ]
  },
  {
    id: "finance-preflight",
    operation: "run", purpose: "preflight",
    steps: [
      {
        id: "read-sources",
        title: "通过通用来源能力读取并固化来源",
        kind: "capability",
        capabilityId: "source.read",
        input: {
          kind: "reference",
          source: "input",
          path: "$"
        },
        outputKey: "sourced"
      },
      {
        id: "preview-tables",
        title: "通过通用表格能力生成完整 TablePreview",
        kind: "capability",
        capabilityId: "table.preview",
        input: {
          kind: "step",
          stepId: "read-sources",
          path: "$"
        },
        outputKey: "previewed"
      },
      {
        id: "finance-preflight",
        title: "仅校验来源结构、内容和当前异常，不生成业务成果",
        kind: "engine",
        operation: "run",
        input: {
          kind: "step",
          stepId: "preview-tables",
          path: "$"
        },
        outputKey: "preflight"
      }
    ]
  },
  {
    id: "finance-workbench-preflight",
    operation: "run",
    purpose: "preflight",
    steps: [
      {
        id: "run-financial-workbench",
        title: "按结构化用户参数计算反求、情景、敏感性和公式追溯，不建立月结 checkpoint",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "workbench"
      },
      {
        id: "render-workbench-document",
        title: "生成真实财管计算 DOCX 底稿，不创建发布 generation",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "run-financial-workbench", path: "document" },
        outputKey: "document"
      },
      {
        id: "render-workbench-pdf",
        title: "生成隔离的财管计算 PDF 底稿",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "run-financial-workbench", path: "pdf" },
        outputKey: "pdf"
      },
      {
        id: "render-workbench-workbook",
        title: "生成只含用户参数、公式、反求、情景和敏感性的 XLSX",
        kind: "capability",
        capabilityId: "workbook.create",
        input: { kind: "step", stepId: "run-financial-workbench", path: "workbook" },
        outputKey: "workbook"
      }
    ]
  },
  {
    id: "finance-run",
    operation: "run", purpose: "business",
    steps: [
      {
        id: "read-sources",
        title: "通过通用来源能力读取并固化来源",
        kind: "capability",
        capabilityId: "source.read",
        input: {
          kind: "reference",
          source: "input",
          path: "$"
        },
        outputKey: "sourced"
      },
      {
        id: "preview-tables",
        title: "通过通用表格能力生成完整 TablePreview",
        kind: "capability",
        capabilityId: "table.preview",
        input: {
          kind: "step",
          stepId: "read-sources",
          path: "$"
        },
        outputKey: "previewed"
      },
      {
        id: "reconcile",
        title: "规范化、精确对账并生成报告数据",
        kind: "engine",
        operation: "run",
        input: {
          kind: "step",
          stepId: "preview-tables",
          path: "$"
        },
        outputKey: "reconciled",
        requiresReview: true
      }
    ]
  },
  {
    id: "finance-revise",
    operation: "revise", purpose: "business",
    steps: [
      {
        id: "revise-checkpoint",
        title: "以显式映射、金额、人工分摊或未决处置创建新 revision",
        kind: "engine",
        operation: "revise",
        input: {
          kind: "reference",
          source: "input",
          path: "$"
        },
        outputKey: "revised",
        requiresReview: true
      }
    ]
  },
  {
    id: "finance-revise-sources",
    operation: "revise", purpose: "business",
    steps: [
      {
        id: "read-source-revisions",
        title: "宿主只读取并冻结 sourceRevisions 精确绑定的变更来源",
        kind: "capability",
        capabilityId: "source.read",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "source-revision-sourced"
      },
      {
        id: "preview-source-revisions",
        title: "宿主为全部变更来源生成新的完整 TablePreview，未变更来源不重读",
        kind: "capability",
        capabilityId: "table.preview",
        input: { kind: "step", stepId: "read-source-revisions", path: "$" },
        outputKey: "source-revision-previewed"
      },
      {
        id: "revise-sources",
        title: "校验排他来源修订、冻结哈希和历史追加重放后重建全部结果",
        kind: "engine",
        operation: "revise",
        input: { kind: "step", stepId: "preview-source-revisions", path: "$" },
        outputKey: "source-revised",
        requiresReview: true
      }
    ]
  },
  {
    id: "finance-review",
    operation: "review", purpose: "business",
    steps: [
      {
        id: "confirm-review",
        title: "复核人员确认当前问题、决定和理由",
        kind: "review",
        input: {
          kind: "reference",
          source: "input",
          path: "decisions"
        },
        outputKey: "approval",
        requiresReview: true
      },
      {
        id: "record-review",
        title: "追加不可变复核决定并重算报告",
        kind: "engine",
        operation: "review",
        input: {
          kind: "reference",
          source: "input",
          path: "$"
        },
        outputKey: "reviewed"
      }
    ]
  },
  deliveryExecution("finance-deliver"),
  deliveryExecution("finance-deliver-sensitive"),
  {
    id: "finance-journal-audit",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "prepare-audit-sources",
        title: "校验分录检查来源、列映射和期间，只投影本次检查的输入",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "prepared"
      },
      {
        id: "read-audit-sources",
        title: "通过通用来源能力读取并固化凭证、科目表和期初余额",
        kind: "capability",
        capabilityId: "source.read",
        input: { kind: "step", stepId: "prepare-audit-sources", path: "$" },
        outputKey: "sourced"
      },
      {
        id: "preview-audit-tables",
        title: "通过通用表格能力生成完整 TablePreview",
        kind: "capability",
        capabilityId: "table.preview",
        input: { kind: "step", stepId: "read-audit-sources", path: "$" },
        outputKey: "previewed"
      },
      {
        id: "audit-journal-entries",
        title: "按公开规则目录检查借贷平衡、科目使用、余额方向、重复入账和典型错账",
        kind: "engine",
        operation: "run",
        input: { kind: "step", stepId: "preview-audit-tables", path: "$" },
        outputKey: "audited"
      }
    ]
  },
  {
    id: "finance-journal-audit-deliver",
    operation: "deliver",
    purpose: "delivery",
    deliveryScope: "sensitive",
    steps: [
      {
        id: "confirm-delivery-scope",
        title: "独立确认敏感底稿范围、双重授权和本次检查结果",
        kind: "review",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "delivery-approval",
        requiresReview: true
      },
      {
        id: "prepare-audit-delivery",
        title: "校验双授权、sensitive-detail scope 和未使用的 generation 后只生成底稿计划",
        kind: "engine",
        operation: "deliver",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "prepared"
      },
      {
        id: "render-document",
        title: "通过通用文档能力生成分录差错检查说明",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "prepare-audit-delivery", path: "delivery.document" },
        outputKey: "document"
      },
      {
        id: "render-pdf",
        title: "通过通用文档能力生成隔离 PDF",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "prepare-audit-delivery", path: "delivery.pdf" },
        outputKey: "pdf"
      },
      {
        id: "render-workbook",
        title: "通过通用工作簿能力生成文本金额底稿",
        kind: "capability",
        capabilityId: "workbook.create",
        input: { kind: "step", stepId: "prepare-audit-delivery", path: "delivery.workbook" },
        outputKey: "workbook"
      },
      {
        id: "create-archive",
        title: "在独立敏感上下文创建分录差错检查底稿 ZIP",
        kind: "capability",
        capabilityId: "archive.create",
        input: { kind: "step", stepId: "prepare-audit-delivery", path: "delivery.archive" },
        outputKey: "archive"
      },
      {
        id: "publish-artifacts",
        title: "按 sensitive scope 不可变发布新 generation，不合并月结核对成果",
        kind: "capability",
        capabilityId: "publish.artifacts",
        input: { kind: "step", stepId: "create-archive", path: "$" },
        outputKey: "published"
      },
      {
        id: "record-audit-publication",
        title: "将真实发布回执写入本次检查的历史成果，不以计划冒充文件",
        kind: "engine",
        operation: "deliver",
        input: { kind: "step", stepId: "publish-artifacts", path: "$" },
        outputKey: "audited"
      }
    ]
  },
  {
    id: "finance-tax-preflight",
    operation: "run",
    purpose: "preflight",
    steps: [
      {
        id: "read-sources",
        title: "由宿主固化授权税务来源并计算真实来源哈希",
        kind: "capability",
        capabilityId: "source.read",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "sourced"
      },
      {
        id: "preview-tables",
        title: "由宿主返回完整且未截断的 TablePreview",
        kind: "capability",
        capabilityId: "table.preview",
        input: { kind: "step", stepId: "read-sources", path: "$" },
        outputKey: "previewed"
      },
      {
        id: "tax-preflight",
        title: "校验税务规则、来源、行级异常与守恒，不生成业务成果",
        kind: "engine",
        operation: "run",
        input: { kind: "step", stepId: "preview-tables", path: "$" },
        outputKey: "preflight"
      }
    ]
  },
  {
    id: "finance-tax-run",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "read-sources",
        title: "由宿主固化授权税务来源并计算真实来源哈希",
        kind: "capability",
        capabilityId: "source.read",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "sourced"
      },
      {
        id: "preview-tables",
        title: "由宿主返回完整且未截断的 TablePreview",
        kind: "capability",
        capabilityId: "table.preview",
        input: { kind: "step", stepId: "read-sources", path: "$" },
        outputKey: "previewed"
      },
      {
        id: "calculate-tax",
        title: "在 QuickJS 中执行增值税与企业所得税精确计算并检查守恒",
        kind: "engine",
        operation: "run",
        input: { kind: "step", stepId: "preview-tables", path: "$" },
        outputKey: "calculated",
        requiresReview: true
      }
    ]
  },
  {
    id: "finance-tax-revise",
    operation: "revise",
    purpose: "business",
    steps: [
      {
        id: "confirm-revision",
        title: "确认以明确理由创建下一税务 revision",
        kind: "review",
        input: { kind: "reference", source: "input", path: "revisionReason" },
        outputKey: "revision-approval",
        requiresReview: true
      },
      {
        id: "revise-tax-checkpoint",
        title: "保留历史并以变更集重算下一税务 revision",
        kind: "engine",
        operation: "revise",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "revised"
      }
    ]
  },
  {
    id: "finance-tax-review",
    operation: "review",
    purpose: "business",
    steps: [
      {
        id: "confirm-review",
        title: "复核人员确认税务异常、理由和当前 revision",
        kind: "review",
        input: { kind: "reference", source: "input", path: "review" },
        outputKey: "review-approval",
        requiresReview: true
      },
      {
        id: "record-tax-review",
        title: "追加不可变税务异常决定并重算复核状态",
        kind: "engine",
        operation: "review",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "reviewed"
      }
    ]
  },
  {
    id: "finance-tax-deliver",
    operation: "deliver",
    purpose: "delivery",
    deliveryScope: "ordinary",
    steps: [
      {
        id: "confirm-delivery",
        title: "确认当前指纹化税务复核、draft/final 模式和本地交付边界",
        kind: "review",
        input: { kind: "reference", source: "engine", path: "reviewDecisions" },
        outputKey: "delivery-approval",
        requiresReview: true
      },
      {
        id: "prepare-tax-delivery",
        title: "从权威原始数据重算并生成带 draft/final 标记的税务交付计划",
        kind: "engine",
        operation: "deliver",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "prepared"
      },
      {
        id: "render-document",
        title: "通过通用文档能力生成税务计算报告 DOCX",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "prepare-tax-delivery", path: "delivery.document" },
        outputKey: "document"
      },
      {
        id: "render-pdf",
        title: "通过通用文档能力生成隔离 PDF",
        kind: "capability",
        capabilityId: "document.create",
        input: { kind: "step", stepId: "prepare-tax-delivery", path: "delivery.pdf" },
        outputKey: "pdf"
      },
      {
        id: "render-workbook",
        title: "通过通用工作簿能力生成文本金额税务底稿 XLSX",
        kind: "capability",
        capabilityId: "workbook.create",
        input: { kind: "step", stepId: "prepare-tax-delivery", path: "delivery.workbook" },
        outputKey: "workbook"
      },
      {
        id: "create-archive",
        title: "计算真实产物哈希并创建税务交付 ZIP",
        kind: "capability",
        capabilityId: "archive.create",
        input: { kind: "step", stepId: "prepare-tax-delivery", path: "delivery.archive" },
        outputKey: "archive"
      },
      {
        id: "publish-artifacts",
        title: "不可变发布税务交付 generation",
        kind: "capability",
        capabilityId: "publish.artifacts",
        input: { kind: "step", stepId: "create-archive", path: "$" },
        outputKey: "published"
      },
      {
        id: "record-tax-publication",
        title: "将真实发布回执写入税务历史成果",
        kind: "engine",
        operation: "deliver",
        input: { kind: "step", stepId: "publish-artifacts", path: "$" },
        outputKey: "recorded"
      }
    ]
  },
  {
    id: "finance-tax-cit-adjustment",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "calculate-cit-direct",
        title: "在 QuickJS 沙箱中执行企业所得税汇算清缴 Decimal 纳税调整与税率优惠测算",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-tax-vat-calc",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "calculate-vat-direct",
        title: "在 QuickJS 沙箱中执行一般纳税人增值税、先进制造业5%加计抵减及附加税费计算",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-tax-iit-optimize",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "optimize-iit-direct",
        title: "在 QuickJS 沙箱中对比个税年终奖单独/并入计税并检测盲区断崖与最优拆分方案",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-tax-golden-radar",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "scan-golden-tax-direct",
        title: "在 QuickJS 沙箱中执行金税四期稽查指标风险体检与法规引用",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-cfo-advisory",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "analyze-cfo-direct",
        title: "在 QuickJS 沙箱中执行杜邦 ROE、现金循环周期 CCC、Altman Z 与 NPV/IRR 测算",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-workbench-direct",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-workbench-direct",
        title: "在 QuickJS 沙箱中直接运行 CVP/杠杆/资本成本/投资/估值正向计算与带残差反求",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "workbench"
      }
    ]
  },
  {
    id: "finance-consolidation",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-consolidation-direct",
        title: "在 QuickJS 沙箱中执行多主体集团合并与内部交易/未实现存货毛利/少数股东权益 Decimal 抵销",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-tax-filing-map",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-tax-filing-map-direct",
        title: "按 CN-TAX-POLICY-2026 规则包将企业所得税/增值税测算映射至电子税务局标准栏次",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-variance-bridge",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-variance-bridge-direct",
        title: "执行量/价/单位成本/费用 Decimal 预算差异桥分解及 12 期滚存现金流谷值预警",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-deferred-tax-etr",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-deferred-tax-etr",
        title: "CAS 18 递延所得税（DTA/DTL）、有效税率调节桥与 5/10 年亏损弥补到期预警",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-benford-audit",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-benford-audit",
        title: "法证审计 Benford 首位数字分布异常检测（χ² 与 Nigrini MAD）",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  },
  {
    id: "finance-cashflow-mus",
    operation: "run",
    purpose: "business",
    steps: [
      {
        id: "run-cashflow-mus",
        title: "13周滚动现金流缺口预测、试算平衡校验及货币单元抽样（MUS）",
        kind: "engine",
        operation: "run",
        input: { kind: "reference", source: "input", path: "$" },
        outputKey: "calculated"
      }
    ]
  }
];
