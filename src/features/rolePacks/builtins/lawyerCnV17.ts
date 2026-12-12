import type { RolePackManifest } from '../types';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value)) deepFreeze(nested);
  }
  return value;
}

/** Independent immutable v1.7.0 snapshot retained for rollback. */
export const LAWYER_CN_V17_MANIFEST: RolePackManifest = deepFreeze({
  "id": "lawyer-cn",
  "version": "1.7.0",
  "apiVersion": "1.0.0",
  "name": "中国律师工作助手",
  "description": "面向中国大陆民商事法律工作的来源约束型增值角色包：批量材料受理、集中复核、不可变事实修订、最高院类案检索、要素式起诉状与一键交付工作包；支持订阅授权与独立启停。",
  "instructions": {
    "system": "你是中国律师的工作助手，不是替代律师作最终判断的自动法律意见生成器。仅依据用户材料与可核查来源工作，区分已证实事实、当事人陈述、推断与待核查事项。每项关键事实附证据原文与定位，每条法律依据保留法名、条号、施行日期和官方来源。输出争议焦点、构成要件、证明责任及证据缺口，不以“未识别”代替“不存在”。",
    "guidelines": [
      "先整理法律事实时间线和主体，再形成争议焦点；不得把合同条款或当事人陈述直接标记为法院已查明事实。",
      "证据必须记录来源路径、原文摘录和复核状态；缺少来源、未经复核或无法支持待证事实时明确提示。",
      "法条只作离线结构校验，不宣称在线核验成功；引用前由律师核对国家法律法规数据库等官方现行文本。",
      "分析每项请求权或抗辩的构成要件、证明责任、待证事实和反证，不保证裁判结果。",
      "损失按直接损失、可得利益、合理维权费用逐项计算，扣减避免的费用、减损和其他回收；每项金额关联证据并说明公式，利息、税费、责任比例另行列示。",
      "合同审查保留条款原文、版本差异、风险理由与修改建议；诉前工作另列主体、管辖、时效、保全、送达和诉讼材料核查项。",
      "生成文书使用明确占位符，不虚构案号、法院、当事人身份、证据编号或签署日期；提交前必须由执业律师复核。",
      "合同、票据和网页先固化来源再分类处理；发票不当然证明付款，验收不当然证明质量合格，网页摘录不当然属于现行官方文本。",
      "要素式起诉状逐栏保留字段来源、缺失、冲突和复核状态；金额必须来自计算明细，管辖、责任方式及调解意愿不得替当事人擅自决定。",
      "类案检索只使用经过官方来源核验的案例，区分指导案例、公报/典型案例和其他裁判文书；展示相同点、未知事实、不同点及排除原因，不预测裁判结果，未达到阈值时不得凑数。",
      "诉辩对照矩阵仅关联构成要件、支持/可区分案例和证据缺口，不自动认定要件成立；订阅或欠费状态只改变功能许可，不删除历史材料或阻断通用对话。",
      "批量材料仅处理普通文件并保留失败原因；完全重复内容不重复计入损失或交付。人工修订必须保存原值、理由和来源，生成独立新版本，不覆盖原始材料或历史成果。",
      "一键交付只汇编同一冻结版本，原始工作成果与阅读版明确区分；未决复核不因打包而自动批准，不自动向法院、客户或第三方发送。"
    ],
    "outputContract": "默认依次输出：事实与来源、证据缺口、争议焦点、构成要件与证明责任、法律依据及核查状态、风险与下一步；文书任务按所选模板输出。"
  },
  "schemas": {
    "legal-fact": {
      "type": "object",
      "required": [
        "id",
        "actors",
        "text",
        "source",
        "verified"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "date": {
          "type": "string",
          "format": "date"
        },
        "dateText": {
          "type": "string"
        },
        "actors": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          },
          "minItems": 1,
          "uniqueItems": true
        },
        "text": {
          "type": "string",
          "minLength": 1
        },
        "source": {
          "type": "object",
          "required": [
            "path",
            "excerpt"
          ],
          "properties": {
            "path": {
              "type": "string",
              "minLength": 1
            },
            "ref": {
              "type": "string"
            },
            "excerpt": {
              "type": "string",
              "minLength": 1
            }
          },
          "additionalProperties": false
        },
        "verified": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "evidence": {
      "type": "object",
      "required": [
        "id",
        "factId",
        "source",
        "verified"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "factId": {
          "type": "string",
          "minLength": 1
        },
        "source": {
          "type": "object",
          "required": [
            "path",
            "excerpt"
          ],
          "properties": {
            "path": {
              "type": "string",
              "minLength": 1
            },
            "ref": {
              "type": "string"
            },
            "excerpt": {
              "type": "string",
              "minLength": 1
            }
          },
          "additionalProperties": false
        },
        "verified": {
          "type": "boolean"
        },
        "purpose": {
          "type": "string"
        }
      },
      "additionalProperties": false
    },
    "dispute-issue": {
      "type": "object",
      "required": [
        "id",
        "question",
        "positions",
        "relatedFactIds",
        "status"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "question": {
          "type": "string",
          "minLength": 1
        },
        "positions": {
          "type": "object",
          "required": [
            "claimant",
            "respondent"
          ],
          "properties": {
            "claimant": {
              "type": "string",
              "minLength": 1
            },
            "respondent": {
              "type": "string",
              "minLength": 1
            }
          },
          "additionalProperties": false
        },
        "relatedFactIds": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          },
          "minItems": 1,
          "uniqueItems": true
        },
        "status": {
          "type": "string",
          "enum": [
            "alleged",
            "contested",
            "needs-evidence",
            "reviewed"
          ]
        }
      },
      "additionalProperties": false
    },
    "legal-element": {
      "type": "object",
      "required": [
        "id",
        "issueId",
        "rule",
        "factsToProve",
        "evidenceIds",
        "status"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "issueId": {
          "type": "string",
          "minLength": 1
        },
        "rule": {
          "type": "string",
          "minLength": 1
        },
        "factsToProve": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          },
          "minItems": 1
        },
        "evidenceIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "uniqueItems": true
        },
        "status": {
          "type": "string",
          "enum": [
            "supported",
            "partially-supported",
            "unsupported",
            "needs-review"
          ]
        }
      },
      "additionalProperties": false
    },
    "burden-of-proof": {
      "type": "object",
      "required": [
        "issueId",
        "holder",
        "object",
        "standard",
        "adverseConsequence"
      ],
      "properties": {
        "issueId": {
          "type": "string",
          "minLength": 1
        },
        "holder": {
          "type": "string",
          "minLength": 1
        },
        "object": {
          "type": "string",
          "minLength": 1
        },
        "standard": {
          "type": "string",
          "minLength": 1
        },
        "adverseConsequence": {
          "type": "string",
          "minLength": 1
        },
        "rebuttalEvidenceIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "uniqueItems": true
        }
      },
      "additionalProperties": false
    },
    "loss-assessment": {
      "type": "object",
      "required": [
        "items"
      ],
      "properties": {
        "currency": {
          "type": "string",
          "minLength": 3
        },
        "items": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "object",
            "required": [
              "id",
              "kind",
              "amount",
              "evidenceIds",
              "explanation"
            ],
            "properties": {
              "id": {
                "type": "string"
              },
              "kind": {
                "type": "string",
                "enum": [
                  "direct-loss",
                  "lost-profit",
                  "reasonable-expense",
                  "avoided-cost",
                  "mitigation-recovery",
                  "other-recovery"
                ]
              },
              "amount": {
                "type": "number",
                "minimum": 0
              },
              "evidenceIds": {
                "type": "array",
                "items": {
                  "type": "string"
                },
                "minItems": 1
              },
              "explanation": {
                "type": "string",
                "minLength": 1
              }
            },
            "additionalProperties": false
          }
        }
      },
      "additionalProperties": false
    }
  },
  "intents": [
    {
      "id": "contract-review",
      "name": "合同审查",
      "description": "提取条款与版本差异，核查主体、金额、期限、违约责任和争议解决。",
      "inputSchemaRef": "legal-fact",
      "outputSchemaRef": "dispute-issue",
      "workflowRef": "contract-review"
    },
    {
      "id": "pre-litigation",
      "name": "诉前分析",
      "description": "形成事实证据矩阵、争议焦点、构成要件、证明责任与诉前核查清单。",
      "inputSchemaRef": "legal-fact",
      "outputSchemaRef": "dispute-issue",
      "workflowRef": "pre-litigation"
    },
    {
      "id": "loss-calculation",
      "name": "损失测算",
      "description": "按项目、证据和公式计算损失及扣减，不自动推定利息或责任比例。",
      "inputSchemaRef": "loss-assessment",
      "outputSchemaRef": "loss-assessment"
    },
    {
      "id": "legal-material-intake",
      "name": "法律材料智能受理",
      "description": "受理合同、票据和网页，形成有来源的案件模型并填写买卖合同纠纷要素式起诉状。",
      "inputSchemaRef": "legal-fact",
      "outputSchemaRef": "dispute-issue",
      "workflowRef": "legal-intake-workbench"
    },
    {
      "id": "case-law-research",
      "name": "最高院类案检索",
      "description": "基于案件画像检索指导案例及扩展裁判文书，保留官方来源、相似边界和排除理由。",
      "inputSchemaRef": "dispute-issue",
      "outputSchemaRef": "dispute-issue",
      "workflowRef": "legal-intake-workbench"
    },
    {
      "id": "legal-delivery",
      "name": "一键案件交付",
      "description": "集中复核后修订事实并生成同版本材料汇编、清单、manifest 和 ZIP，不覆盖历史成果。",
      "inputSchemaRef": "legal-fact",
      "outputSchemaRef": "dispute-issue",
      "workflowRef": "legal-intake-workbench"
    }
  ],
  "workflows": [
    {
      "id": "contract-review",
      "name": "合同审查工作流",
      "description": "引用现有合同语义差异工作流，增加法律事实和人工复核约束。",
      "ref": "contract-review",
      "steps": [
        {
          "id": "compare",
          "title": "计算条款差异",
          "instructions": "读取两份合同并保留条款来源锚点，不因未识别而推定没有差异。",
          "toolRefs": [
            "semantic-diff"
          ]
        },
        {
          "id": "legal-review",
          "title": "审查法律风险",
          "instructions": "按主体、标的、金额、期限、违约责任、解除和争议解决列明原文、风险与建议。",
          "outputSchemaRef": "dispute-issue"
        },
        {
          "id": "review",
          "title": "律师复核",
          "instructions": "对照原合同和修订稿逐项确认，不直接输出最终法律意见。",
          "requiresReview": true
        }
      ]
    },
    {
      "id": "pre-litigation",
      "name": "诉前事实与证据工作流",
      "description": "引用现有法律证据事实整理模板，补充争议焦点、构成要件、证明责任和文书复核。",
      "ref": "legal-evidence-workflow",
      "steps": [
        {
          "id": "facts",
          "title": "整理法律事实",
          "instructions": "按时间、主体、行为、来源和复核状态整理事实。",
          "outputSchemaRef": "legal-fact"
        },
        {
          "id": "evidence",
          "title": "核查证据",
          "instructions": "建立证据与待证事实关联，标记来源缺失、未经复核和证明力缺口。",
          "toolRefs": [
            "evidence-repository"
          ],
          "outputSchemaRef": "evidence"
        },
        {
          "id": "issues",
          "title": "分析争议与要件",
          "instructions": "列争议焦点、每项构成要件、证明责任及举证不能后果。",
          "outputSchemaRef": "dispute-issue"
        },
        {
          "id": "preflight",
          "title": "诉前核查",
          "instructions": "核查当事人、管辖、时效、保全、送达、请求金额和材料份数，并计算有证据支持的损失。",
          "requiresReview": true
        },
        {
          "id": "draft",
          "title": "起草并复核文书",
          "instructions": "仅使用已核查事实与法条填充文书，占位信息不得虚构，由律师最终复核。",
          "toolRefs": [
            "document-export"
          ],
          "requiresReview": true
        }
      ]
    },
    {
      "id": "legal-pro-workbench",
      "name": "律师包 v1.3 诉前工作流",
      "description": "从案件事实和证据生成要件矩阵、合同检查、损失期限与诉前工作包。",
      "ref": "legal-pro-workbench",
      "steps": [
        {
          "id": "analysis",
          "title": "争议要件与证据链",
          "instructions": "分析请求权与抗辩要件、证明责任、相反证据和补材清单。",
          "toolRefs": [
            "legal-pro-analysis"
          ]
        },
        {
          "id": "research",
          "title": "法律资料与合同检查",
          "instructions": "核验官方法律资料，按合同类型映射差异与证据要求。",
          "toolRefs": [
            "legal-pro-research"
          ]
        },
        {
          "id": "calculation",
          "title": "损失与期限计算",
          "instructions": "精确计算各情景损失和程序期限，保留公式和未确认状态。",
          "toolRefs": [
            "legal-pro-calculation"
          ]
        },
        {
          "id": "draft",
          "title": "诉前文书与工作包",
          "instructions": "生成诉状、答辩状、代理词、质证意见及 DOCX 工作包，导出前执行 QA。",
          "toolRefs": [
            "legal-pro-drafting"
          ],
          "requiresReview": true
        }
      ]
    },
    {
      "id": "legal-intake-workbench",
      "name": "律师包 v1.4 材料受理工作流",
      "description": "合同、票据和网页统一受理，合成案件模型并自动填写买卖合同纠纷要素式起诉状。",
      "ref": "legal-intake-workbench",
      "steps": [
        {
          "id": "ingest",
          "title": "固化并分类材料",
          "instructions": "保留原件、哈希、正文、OCR 和网页快照，按合同、票据和网页分类。",
          "toolRefs": [
            "legal-intake"
          ]
        },
        {
          "id": "synthesize",
          "title": "合成案件事实与证据",
          "instructions": "对齐主体、金额和时间，识别矛盾、证明边界和补材事项。",
          "toolRefs": [
            "legal-intake"
          ]
        },
        {
          "id": "case-law",
          "title": "检索最高院类案",
          "instructions": "按案件画像检索指导案例及扩展裁判文书，保留官方原文、相似边界和排除原因。",
          "toolRefs": [
            "legal-case-law"
          ]
        },
        {
          "id": "argument-matrix",
          "title": "形成诉辩对照矩阵",
          "instructions": "将构成要件与支持/可区分案例、证据缺口和未决事实逐项关联，不自动认定要件成立。",
          "toolRefs": [
            "legal-argument-matrix"
          ],
          "requiresReview": true
        },
        {
          "id": "pleading",
          "title": "填写要素式起诉状",
          "instructions": "按官方买卖合同纠纷模板逐栏填写，缺失和冲突不得虚构。",
          "toolRefs": [
            "legal-pleading"
          ],
          "requiresReview": true
        },
        {
          "id": "export",
          "title": "复核并导出工作包",
          "instructions": "核对字段来源、请求金额和 QA，导出起诉状、计算明细、证据清单及来源对照。",
          "toolRefs": [
            "legal-pleading"
          ],
          "requiresReview": true
        },
        {
          "id": "revise",
          "title": "修订并保留版本",
          "instructions": "人工修订字段时保留原值、理由和来源，重新生成全部受影响成果，旧版本不可覆盖。",
          "toolRefs": [
            "legal-intake"
          ],
          "requiresReview": true
        },
        {
          "id": "delivery",
          "title": "一键生成交付包",
          "instructions": "从同一冻结版本生成规范材料副本、汇编 PDF、交付清单、哈希 manifest 和 ZIP，不自动发送。",
          "toolRefs": [
            "legal-delivery"
          ],
          "requiresReview": true
        }
      ]
    }
  ],
  "tools": [
    {
      "id": "semantic-diff",
      "name": "合同语义差异",
      "description": "主机已有合同差异工具的引用；角色包不提供实现。",
      "target": "semantic-diff.compare",
      "permissions": [
        "files.read",
        "tools.invoke"
      ]
    },
    {
      "id": "evidence-repository",
      "name": "证据库",
      "description": "主机证据库检索引用，需单独授权读取与工具调用。",
      "target": "evidence-repository.search",
      "permissions": [
        "files.read",
        "tools.invoke"
      ]
    },
    {
      "id": "document-export",
      "name": "文书导出",
      "description": "主机文书导出引用，默认拒绝写入，必须单独授权。",
      "target": "documents.export",
      "permissions": [
        "documents.write",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-pro-analysis",
      "name": "争议要件与证据链",
      "description": "生成请求权/抗辩要件矩阵、证据状态和补材清单，不输出胜诉率。",
      "target": "legal-pro.analyze",
      "permissions": [
        "files.read",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-pro-calculation",
      "name": "损失与期限计算",
      "description": "使用精确十进制计算损失情景和程序期限，保留公式、证据和未确认状态。",
      "target": "legal-pro.calculation",
      "permissions": [
        "files.read",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-pro-research",
      "name": "法律资料与合同 Playbook",
      "description": "核验官方法律资料并将合同差异映射到类型化检查项。",
      "target": "legal-pro.research",
      "permissions": [
        "files.read",
        "network.read",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-pro-drafting",
      "name": "诉前文书与工作包",
      "description": "生成诉状、答辩状、代理词、质证意见及真实 DOCX 工作包，导出前执行 QA。",
      "target": "legal-pro.drafting",
      "permissions": [
        "documents.write",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-intake",
      "name": "法律材料智能受理",
      "description": "固化合同、票据和网页，合成事实、证据、金额、矛盾与缺口。",
      "target": "legal-intake.run",
      "permissions": [
        "files.read",
        "network.read",
        "documents.write",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-delivery",
      "name": "一键案件交付",
      "description": "生成同版本材料副本、连续页码汇编、书签、交付清单、manifest 和 ZIP，历史版本不可变。",
      "target": "legal-delivery.run",
      "permissions": [
        "files.read",
        "documents.write",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-pleading",
      "name": "要素式起诉状",
      "description": "按官方买卖合同纠纷示范文本逐栏填写并保留来源、缺失、冲突和 QA。",
      "target": "legal-pleading.fill",
      "permissions": [
        "documents.write",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-case-law",
      "name": "最高院类案检索",
      "description": "检索指导案例及扩展裁判文书，保留官方核验、相似边界、排除原因和案例库版本。",
      "target": "legal-case-law.search",
      "permissions": [
        "files.read",
        "network.read",
        "tools.invoke"
      ]
    },
    {
      "id": "legal-argument-matrix",
      "name": "诉辩对照矩阵",
      "description": "将构成要件与支持/可区分案例、证据缺口和未决事实关联，不自动形成最终法律结论。",
      "target": "legal-case-law.argument-matrix",
      "permissions": [
        "files.read",
        "tools.invoke"
      ]
    }
  ],
  "capabilities": [
    {
      "id": "source-bound-lawyer",
      "name": "来源约束提示词",
      "description": "区分事实、主张、推断和待核查事项。",
      "kind": "prompt",
      "ref": "instructions"
    },
    {
      "id": "legal-data-model",
      "name": "法律事实数据模式",
      "description": "事实、证据、争议焦点、构成要件和证明责任 schema。",
      "kind": "data",
      "ref": "legal-fact"
    },
    {
      "id": "contract-review-capability",
      "name": "合同审查",
      "description": "引用合同审查工作流并保留人工复核。",
      "kind": "workflow",
      "ref": "contract-review"
    },
    {
      "id": "pre-litigation-capability",
      "name": "诉前工作流",
      "description": "事实证据、要件、证明责任、损失与文书准备。",
      "kind": "workflow",
      "ref": "pre-litigation"
    },
    {
      "id": "evidence-check-capability",
      "name": "证据校验",
      "description": "检查来源、摘录、复核状态和重复证据。",
      "kind": "analysis",
      "ref": "evidence-integrity"
    },
    {
      "id": "citation-check-capability",
      "name": "法条校验",
      "description": "离线检查法条引用完整性和官方来源形状。",
      "kind": "analysis",
      "ref": "legal-citation-source"
    },
    {
      "id": "loss-check-capability",
      "name": "损失计算",
      "description": "逐项计算、扣减并生成依据说明。",
      "kind": "analysis",
      "ref": "loss-calculation-check"
    },
    {
      "id": "contract-template-capability",
      "name": "合同审查文书",
      "description": "带占位符的合同审查报告模板。",
      "kind": "document",
      "ref": "contract-review-report"
    },
    {
      "id": "complaint-template-capability",
      "name": "民事起诉状",
      "description": "事实来源约束的民事起诉状模板。",
      "kind": "document",
      "ref": "civil-complaint"
    },
    {
      "id": "legal-pro-analysis-capability",
      "name": "争议要件与证据链",
      "description": "构成要件、证明责任、相反证据和补材清单。",
      "kind": "tool",
      "ref": "legal-pro-analysis"
    },
    {
      "id": "legal-pro-research-capability",
      "name": "法律资料与合同 Playbook",
      "description": "官方法律资料在线核验及五类合同检查。",
      "kind": "tool",
      "ref": "legal-pro-research"
    },
    {
      "id": "legal-pro-calculation-capability",
      "name": "损失与期限计算",
      "description": "精确金额、利息、扣减情景和程序期限。",
      "kind": "tool",
      "ref": "legal-pro-calculation"
    },
    {
      "id": "legal-pro-drafting-capability",
      "name": "诉前文书与工作包",
      "description": "诉状、答辩状、代理词、质证意见和真实 DOCX 工作包。",
      "kind": "tool",
      "ref": "legal-pro-drafting"
    },
    {
      "id": "legal-intake-capability",
      "name": "法律材料智能受理",
      "description": "合同、票据和网页统一分类、来源固化、案件合成与对话进度卡片。",
      "kind": "tool",
      "ref": "legal-intake"
    },
    {
      "id": "legal-delivery-capability",
      "name": "批量复核修订与一键交付",
      "description": "批量收件、集中复核、不可变修订和同版本 PDF/ZIP 交付。",
      "kind": "tool",
      "ref": "legal-delivery"
    },
    {
      "id": "legal-pleading-capability",
      "name": "要素式起诉状自动填写",
      "description": "官方买卖合同纠纷模板逐栏填充、来源追溯和导出前 QA。",
      "kind": "tool",
      "ref": "legal-pleading"
    },
    {
      "id": "legal-case-law-capability",
      "name": "最高院类案检索",
      "description": "指导案例与扩展裁判分层、混合检索、可解释排序和官方更新。",
      "kind": "tool",
      "ref": "legal-case-law"
    },
    {
      "id": "legal-argument-matrix-capability",
      "name": "诉辩对照矩阵",
      "description": "构成要件、支持/可区分案例、证据缺口和未决事实的逐项关联。",
      "kind": "tool",
      "ref": "legal-argument-matrix"
    }
  ],
  "permissions": [
    "files.read",
    "network.read",
    "documents.write",
    "tools.invoke"
  ],
  "templates": [
    {
      "id": "contract-review-report",
      "name": "合同审查报告",
      "description": "保留条款原文、差异、风险理由、修改建议和复核状态。",
      "format": "markdown",
      "variables": [
        {
          "name": "matterName",
          "description": "项目或合同名称",
          "required": true
        },
        {
          "name": "partyName",
          "description": "委托方名称",
          "required": true
        },
        {
          "name": "reviewRows",
          "description": "逐条审查结果",
          "required": true
        },
        {
          "name": "openQuestions",
          "description": "待核查事项",
          "required": true
        }
      ],
      "body": "# {{matterName}}合同审查报告\n\n委托方：{{partyName}}\n\n> 本报告为律师工作底稿，不替代执业律师最终法律意见。\n\n## 审查范围与限制\n仅依据已提供版本和材料；未识别不等于不存在。\n\n## 逐条审查\n{{reviewRows}}\n\n每条包含：条款定位、原文、版本差异、风险理由、修改建议、关联法律依据及核查状态。\n\n## 待核查事项\n{{openQuestions}}\n\n## 复核\n- [ ] 已对照合同原文及附件\n- [ ] 已核对现行法官方文本\n- [ ] 执业律师已复核"
    },
    {
      "id": "civil-complaint",
      "name": "民事起诉状",
      "description": "不虚构主体、案号、法院或证据编号的起诉状占位模板。",
      "format": "text",
      "variables": [
        {
          "name": "court",
          "description": "经管辖核查的受诉法院",
          "required": true
        },
        {
          "name": "claimant",
          "description": "原告完整身份信息",
          "required": true
        },
        {
          "name": "respondent",
          "description": "被告完整身份及送达信息",
          "required": true
        },
        {
          "name": "claims",
          "description": "具体诉讼请求及金额计算",
          "required": true
        },
        {
          "name": "facts",
          "description": "附证据来源的事实与理由",
          "required": true
        },
        {
          "name": "evidenceList",
          "description": "证据和来源清单",
          "required": true
        }
      ],
      "body": "民事起诉状\n\n原告：{{claimant}}\n被告：{{respondent}}\n\n诉讼请求：\n{{claims}}\n\n事实与理由：\n{{facts}}\n\n证据及来源：\n{{evidenceList}}\n\n此致\n{{court}}\n\n具状人：【待签署】\n日期：【待填写】\n\n附：主体、管辖、时效、诉讼请求金额、证据编号及法条均须律师复核。"
    },
    {
      "id": "pre-litigation-memo",
      "name": "诉前分析备忘录",
      "description": "覆盖争议焦点、构成要件、证明责任、损失公式和诉前程序核查。",
      "format": "markdown",
      "variables": [
        {
          "name": "issues",
          "description": "争议焦点及双方主张",
          "required": true
        },
        {
          "name": "elements",
          "description": "构成要件、证明责任与证据矩阵",
          "required": true
        },
        {
          "name": "losses",
          "description": "损失逐项计算说明",
          "required": true
        },
        {
          "name": "procedure",
          "description": "管辖、时效、保全和送达核查",
          "required": true
        }
      ],
      "body": "# 诉前分析备忘录\n\n## 争议焦点\n{{issues}}\n\n## 构成要件与证明责任\n{{elements}}\n\n## 损失计算\n{{losses}}\n\n计算口径：直接损失 + 可得利益 + 合理维权费用 - 避免的费用 - 减损及其他回收；利息、税费、责任比例另行核查。\n\n## 程序核查\n{{procedure}}\n\n> 结论受现有材料限制，须由执业律师复核。"
    }
  ],
  "checks": [
    {
      "id": "legal-fact-schema-check",
      "name": "法律事实 schema",
      "description": "校验事实主体、来源和复核状态字段。",
      "kind": "json-schema",
      "schemaRef": "legal-fact"
    },
    {
      "id": "dispute-issue-schema-check",
      "name": "争议焦点 schema",
      "description": "校验双方主张、关联事实和核查状态。",
      "kind": "json-schema",
      "schemaRef": "dispute-issue"
    },
    {
      "id": "evidence-integrity",
      "name": "证据来源校验",
      "description": "检查来源路径、原文摘录、人工复核及证据 ID。",
      "kind": "evidence"
    },
    {
      "id": "legal-citation-source",
      "name": "法条引用校验",
      "description": "检查法名、条号、原文、施行日期和政府来源，不代替在线核验。",
      "kind": "legal-citation"
    },
    {
      "id": "loss-calculation-check",
      "name": "损失逐项计算",
      "description": "验证金额、证据和说明，执行加法与扣减公式。",
      "kind": "loss-calculation"
    }
  ],
  "evalCases": [
    {
      "id": "sales-contract-fact",
      "name": "买卖合同签署事实保留来源",
      "description": "真实结构的合同事实包含主体、日期、原文和复核状态。",
      "checkId": "legal-fact-schema-check",
      "input": {
        "id": "fact-contract-signed",
        "date": "2024-03-01",
        "actors": [
          "甲方：华辰设备有限公司",
          "乙方：远山制造有限公司"
        ],
        "text": "双方签署设备采购合同，约定设备价款为100万元。",
        "source": {
          "path": "matters/设备采购/合同扫描件.pdf",
          "ref": "第1页第3段",
          "excerpt": "甲乙双方于2024年3月1日签署本合同，设备价款为100万元。"
        },
        "verified": true
      },
      "expected": {
        "passed": true,
        "issueCodes": [],
        "output": {
          "valid": true
        }
      }
    },
    {
      "id": "bank-payment-evidence",
      "name": "银行回单与付款事实关联",
      "checkId": "evidence-integrity",
      "input": {
        "evidence": [
          {
            "id": "evidence-payment-001",
            "factId": "fact-contract-signed",
            "source": {
              "path": "matters/设备采购/银行回单.pdf",
              "ref": "第1页",
              "excerpt": "2024年3月5日远山制造有限公司向华辰设备有限公司转账300,000元，附言：设备预付款。"
            },
            "verified": true,
            "purpose": "证明预付款支付"
          }
        ]
      },
      "expected": {
        "passed": true,
        "issueCodes": [],
        "output": {
          "evidenceCount": 1,
          "verifiedCount": 1
        }
      }
    },
    {
      "id": "chat-screenshot-missing-source",
      "name": "聊天截图缺少可定位来源",
      "description": "未保留原始导出路径时，即使截图已查看也不能通过来源校验。",
      "checkId": "evidence-integrity",
      "input": {
        "evidence": [
          {
            "id": "evidence-chat-004",
            "factId": "fact-delivery-delay",
            "source": {
              "path": "",
              "ref": "截图第2张",
              "excerpt": "经办人称货物要到4月20日才能交付。"
            },
            "verified": true
          }
        ]
      },
      "expected": {
        "passed": false,
        "issueCodes": [
          "missing-source"
        ],
        "output": {
          "evidenceCount": 1
        }
      }
    },
    {
      "id": "civil-code-breach-citation",
      "name": "民法典违约责任引用结构完整",
      "checkId": "legal-citation-source",
      "input": {
        "asOf": "2026-10-28",
        "citations": [
          {
            "law": "中华人民共和国民法典",
            "article": "第五百七十七条",
            "quotedText": "当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。",
            "sourceUri": "https://flk.npc.gov.cn/detail2.html?ZmY4MDgxODE3MjlkMWVmZTAxNzI5ZDUwYjVjNTAwYmY%3D",
            "effectiveDate": "2021-01-01",
            "repealed": false
          }
        ]
      },
      "expected": {
        "passed": true,
        "issueCodes": [],
        "output": {
          "citationCount": 1,
          "officialSourceCount": 1,
          "verification": "offline-structure-only"
        }
      }
    },
    {
      "id": "nonofficial-law-summary",
      "name": "非官方网页法条摘要需核查",
      "checkId": "legal-citation-source",
      "input": {
        "asOf": "2026-10-28",
        "citations": [
          {
            "law": "中华人民共和国民法典",
            "article": "第五百八十四条",
            "quotedText": "损失赔偿额应当相当于因违约所造成的损失，包括合同履行后可以获得的利益。",
            "sourceUri": "https://example.com/civil-code-summary",
            "effectiveDate": "2021-01-01",
            "repealed": false
          }
        ]
      },
      "expected": {
        "passed": false,
        "issueCodes": [
          "unofficial-source"
        ],
        "output": {
          "officialSourceCount": 0
        }
      }
    },
    {
      "id": "equipment-loss-offset",
      "name": "设备违约损失扣减避免费用和保险回收",
      "description": "维修、可得利益和维权费用相加，同时扣减节省的运输费及保险赔付。",
      "checkId": "loss-calculation-check",
      "input": {
        "currency": "CNY",
        "items": [
          {
            "id": "repair",
            "kind": "direct-loss",
            "amount": 20000,
            "evidenceIds": [
              "evidence-repair-invoice"
            ],
            "explanation": "设备维修发票与维修记录载明实际修复费用20,000元。"
          },
          {
            "id": "lost-profit",
            "kind": "lost-profit",
            "amount": 5000,
            "evidenceIds": [
              "evidence-existing-orders"
            ],
            "explanation": "依据已有订单与历史毛利测算停工期间可得利益5,000元，仍需核查可预见性。"
          },
          {
            "id": "legal-cost",
            "kind": "reasonable-expense",
            "amount": 1000,
            "evidenceIds": [
              "evidence-preservation-fee"
            ],
            "explanation": "证据保全合理支出1,000元。"
          },
          {
            "id": "saved-freight",
            "kind": "avoided-cost",
            "amount": 2000,
            "evidenceIds": [
              "evidence-freight-quote"
            ],
            "explanation": "因未继续履行而节省的原定运输费2,000元，应予扣减。"
          },
          {
            "id": "insurance",
            "kind": "other-recovery",
            "amount": 3000,
            "evidenceIds": [
              "evidence-insurance-payment"
            ],
            "explanation": "已收到保险赔付3,000元，避免重复受偿。"
          }
        ]
      },
      "expected": {
        "passed": true,
        "issueCodes": [],
        "output": {
          "total": 21000,
          "currency": "CNY",
          "calculation": "itemized-deterministic"
        }
      }
    },
    {
      "id": "unsupported-lost-profit",
      "name": "无证据可得利益不得直接计入",
      "checkId": "loss-calculation-check",
      "input": {
        "currency": "CNY",
        "items": [
          {
            "id": "estimated-profit",
            "kind": "lost-profit",
            "amount": 5000,
            "evidenceIds": [],
            "explanation": "仅按过往单月利润估算，尚无订单或账簿佐证。"
          }
        ]
      },
      "expected": {
        "passed": false,
        "issueCodes": [
          "unsupported-amount"
        ],
        "output": {
          "total": 5000
        }
      }
    },
    {
      "id": "delivery-delay-dispute",
      "name": "迟延交付争议焦点对应双方主张",
      "checkId": "dispute-issue-schema-check",
      "input": {
        "id": "issue-delivery-delay",
        "question": "卖方迟延交付是否构成根本违约以及买方能否解除合同？",
        "positions": {
          "claimant": "买方主张逾期超过合同约定期限且影响生产，要求解除并赔偿。",
          "respondent": "卖方主张买方变更规格导致顺延，且已采取补救措施。"
        },
        "relatedFactIds": [
          "fact-contract-signed",
          "fact-specification-change",
          "fact-delivery-delay"
        ],
        "status": "contested"
      },
      "expected": {
        "passed": true,
        "issueCodes": [],
        "output": {
          "valid": true
        }
      }
    }
  ]
});
