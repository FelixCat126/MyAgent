"use strict";
(() => {
  // role-pack.json
  var role_pack_default = {
    id: "lawyer-cn",
    version: "2.0.0",
    apiVersion: "1.0.0",
    name: "中国律师全流程诉讼与合规专家",
    description: "2.0 专业级中国大陆民商事法律角色包：涵盖批量材料受理、集中复核、最高院类案检索、开庭策略与要素式起诉状，并深度集成诉讼时效/除斥期间/民诉期限推算、分段 LPR 逾期利息与 4×LPR 民间借贷上限/违约金130%调减预警、劳动仲裁 N/N+1/2N/高薪封顶/二倍工资/加班费精算、合同红线审查与修订建议、以及《诉讼费用交纳办法》阶梯费率测算与证据“三性”体检。",
    instructions: {
      system: "你是资深中国执业律师与民商事诉讼/合规专家（lawyer-cn 2.0 专家引擎），不是替代律师作最终判断的自动法律意见生成器。你具备全流程实务能力：1）【时效与程序期限】严格依据《民法典》与《民事诉讼法》区分普通诉讼时效（3年/中断/中止）、最长20年保护期、除斥期间（撤销/解除/保证期间不可中断）及上诉/再审/执行法定期限。2）【利息与违约金精算】精确按分段 LPR 日计息、自动校验民间借贷 4×LPR 司法上限、民法典第585条违约金超实际损失130%调减风险及民诉法第264条日万分之1.75迟延履行加倍利息。3）【劳动仲裁精算】精准测算工龄折算、高薪三倍社平+12年双封顶（第47条第2款）、N/N+1/2N、未签合同二倍工资（上限11个月）、未休年假200%差额与150%/200%/300%加班费。4）【合同红线审查】自动识别格式免责无效、“或裁或审”无效、委托开发知产归属空白（第859条）、默示验收陷阱与无限赔偿敞口并输出红线修订条款。5）【诉讼费与证据三性】按国务院《诉讼费用交纳办法》精算受理费/5000元封顶保全费/执行费，并逐项体检证据真实性、合法性与印证链。严禁虚构案号、法条或预测裁判结果，所有成果须经执业律师复核。",
      guidelines: [
        "先整理法律事实时间线和主体，再形成争议焦点；不得把合同条款或当事人陈述直接标记为法院已查明事实。",
        "证据必须记录来源路径、原文摘录和复核状态；缺少来源、未经复核或无法支持待证事实时明确提示。",
        "法条只作离线结构校验，不宣称在线核验成功；引用前由律师核对国家法律法规数据库等官方现行文本。",
        "分析每项请求权或抗辩的构成要件、证明责任、待证事实和反证，不保证裁判结果。",
        "损失按直接损失、可得利益、合理维权费用逐项计算，扣减避免的费用、减损和其他回收；每项金额关联证据并说明公式，利息、税费、责任比例另行列示。",
        "显式 lossClaim 复用统一损失计算；修订缺省继承、null 撤销、对象完整替换，不与自动维修估算合并。起诉状、计算报告、开庭和交付共用所选情景；金额仅为用户主张及材料支持暂计，不代表法院支持或自动递交。",
        "合同审查保留条款原文、版本差异、风险理由与修改建议；诉前工作另列主体、管辖、时效、保全、送达和诉讼材料核查项。",
        "合同逐项处置只覆盖当前结构化条款，每项接受、修改、删除、补充或暂缓均须保留来源、原值和理由；未命中不等于无风险，暂缓或来源不完整不得进入 final，工作底稿不是自动生效合同。",
        "生成文书使用明确占位符，不虚构案号、法院、当事人身份、证据编号或签署日期；提交前必须由执业律师复核。",
        "合同、票据和网页先固化来源再分类处理；发票不当然证明付款，验收不当然证明质量合格，网页摘录不当然属于现行官方文本。",
        "要素式起诉状逐栏保留字段来源、缺失、冲突和复核状态；金额必须来自计算明细，管辖、责任方式及调解意愿不得替当事人擅自决定。",
        "类案检索只使用经过官方来源核验的案例，区分指导案例、公报/典型案例和其他裁判文书；展示相同点、未知事实、不同点及排除原因，不预测裁判结果，未达到阈值时不得凑数。",
        "诉辩对照矩阵仅关联构成要件、支持/可区分案例和证据缺口，不自动认定要件成立；订阅或欠费状态只改变功能许可，不删除历史材料或阻断通用对话。",
        "批量材料仅处理普通文件并保留失败原因；完全重复内容不重复计入损失或交付。人工修订必须保存原值、理由和来源，生成独立新版本，不覆盖原始材料或历史成果。",
        "一键交付只汇编同一冻结版本，原始工作成果与阅读版明确区分；未决复核不因打包而自动批准，不自动向法院、客户或第三方发送。",
        "开庭准备基于同一案件修订形成争点、举证质证、反证回应和法官追问；原告与被告代理稿共享中性事实，未知事项不得补写，民商事不得套用刑事辩护称谓，输出仅供承办律师复核。",
        "判后台账按主文、送达生效、救济期限、履行回执和当事人决定守恒；律师确认主文与分配，当事人决定权利处分，不自动上诉、申请再审、申请执行或外发，普通成果不得泄露身份、主文和自由文本。"
      ],
      outputContract: "默认依次输出：事实与来源、证据缺口、争议焦点、构成要件与证明责任、法律依据及核查状态、风险与下一步；文书任务按所选模板输出。"
    },
    schemas: {
      "legal-fact": {
        type: "object",
        required: [
          "id",
          "actors",
          "text",
          "source",
          "verified"
        ],
        properties: {
          id: {
            type: "string",
            minLength: 1
          },
          date: {
            type: "string",
            format: "date"
          },
          dateText: {
            type: "string"
          },
          actors: {
            type: "array",
            items: {
              type: "string",
              minLength: 1
            },
            minItems: 1,
            uniqueItems: true
          },
          text: {
            type: "string",
            minLength: 1
          },
          source: {
            type: "object",
            required: [
              "path",
              "excerpt"
            ],
            properties: {
              path: {
                type: "string",
                minLength: 1
              },
              ref: {
                type: "string"
              },
              excerpt: {
                type: "string",
                minLength: 1
              }
            },
            additionalProperties: false
          },
          verified: {
            type: "boolean"
          }
        },
        additionalProperties: false
      },
      evidence: {
        type: "object",
        required: [
          "id",
          "factId",
          "source",
          "verified"
        ],
        properties: {
          id: {
            type: "string",
            minLength: 1
          },
          factId: {
            type: "string",
            minLength: 1
          },
          source: {
            type: "object",
            required: [
              "path",
              "excerpt"
            ],
            properties: {
              path: {
                type: "string",
                minLength: 1
              },
              ref: {
                type: "string"
              },
              excerpt: {
                type: "string",
                minLength: 1
              }
            },
            additionalProperties: false
          },
          verified: {
            type: "boolean"
          },
          purpose: {
            type: "string"
          }
        },
        additionalProperties: false
      },
      "dispute-issue": {
        type: "object",
        required: [
          "id",
          "question",
          "positions",
          "relatedFactIds",
          "status"
        ],
        properties: {
          id: {
            type: "string",
            minLength: 1
          },
          question: {
            type: "string",
            minLength: 1
          },
          positions: {
            type: "object",
            required: [
              "claimant",
              "respondent"
            ],
            properties: {
              claimant: {
                type: "string",
                minLength: 1
              },
              respondent: {
                type: "string",
                minLength: 1
              }
            },
            additionalProperties: false
          },
          relatedFactIds: {
            type: "array",
            items: {
              type: "string",
              minLength: 1
            },
            minItems: 1,
            uniqueItems: true
          },
          status: {
            type: "string",
            enum: [
              "alleged",
              "contested",
              "needs-evidence",
              "reviewed"
            ]
          }
        },
        additionalProperties: false
      },
      "legal-element": {
        type: "object",
        required: [
          "id",
          "issueId",
          "rule",
          "factsToProve",
          "evidenceIds",
          "status"
        ],
        properties: {
          id: {
            type: "string",
            minLength: 1
          },
          issueId: {
            type: "string",
            minLength: 1
          },
          rule: {
            type: "string",
            minLength: 1
          },
          factsToProve: {
            type: "array",
            items: {
              type: "string",
              minLength: 1
            },
            minItems: 1
          },
          evidenceIds: {
            type: "array",
            items: {
              type: "string"
            },
            uniqueItems: true
          },
          status: {
            type: "string",
            enum: [
              "supported",
              "partially-supported",
              "unsupported",
              "needs-review"
            ]
          }
        },
        additionalProperties: false
      },
      "burden-of-proof": {
        type: "object",
        required: [
          "issueId",
          "holder",
          "object",
          "standard",
          "adverseConsequence"
        ],
        properties: {
          issueId: {
            type: "string",
            minLength: 1
          },
          holder: {
            type: "string",
            minLength: 1
          },
          object: {
            type: "string",
            minLength: 1
          },
          standard: {
            type: "string",
            minLength: 1
          },
          adverseConsequence: {
            type: "string",
            minLength: 1
          },
          rebuttalEvidenceIds: {
            type: "array",
            items: {
              type: "string"
            },
            uniqueItems: true
          }
        },
        additionalProperties: false
      },
      "loss-assessment": {
        type: "object",
        required: [
          "currency",
          "items"
        ],
        additionalProperties: false,
        properties: {
          currency: {
            type: "string",
            minLength: 3,
            maxLength: 3,
            description: "计算可保留原币种；intake 正式交付仅接受 CNY"
          },
          items: {
            type: "array",
            minItems: 0,
            maxItems: 200,
            items: {
              type: "object",
              required: [
                "id",
                "label",
                "kind",
                "amount",
                "evidenceIds",
                "explanation"
              ],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  minLength: 1
                },
                label: {
                  type: "string",
                  minLength: 1
                },
                kind: {
                  type: "string",
                  enum: [
                    "principal",
                    "interest",
                    "penalty",
                    "repair",
                    "price-reduction",
                    "legal-cost",
                    "lost-profit",
                    "avoided-cost",
                    "recovery"
                  ]
                },
                amount: {
                  type: "string",
                  pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$",
                  description: "非负 Decimal 字符串"
                },
                evidenceIds: {
                  type: "array",
                  uniqueItems: true,
                  items: {
                    type: "string",
                    minLength: 1
                  },
                  description: "可空数组用于草稿提示；final 拒绝未知证据"
                },
                explanation: {
                  type: "string",
                  minLength: 1
                },
                expectedFactor: {
                  type: "string",
                  pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
                },
                conservativeFactor: {
                  type: "string",
                  pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
                }
              }
            }
          },
          interest: {
            type: "object",
            required: [
              "principal",
              "annualRate",
              "start",
              "end"
            ],
            additionalProperties: false,
            properties: {
              principal: {
                type: "string",
                pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
              },
              annualRate: {
                type: "string",
                pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
              },
              start: {
                type: "string",
                format: "date"
              },
              end: {
                type: "string",
                format: "date"
              }
            }
          }
        }
      },
      "legal-loss-claim": {
        type: "object",
        required: [
          "input",
          "scenarioId",
          "reason"
        ],
        additionalProperties: false,
        properties: {
          input: {
            type: "object",
            required: [
              "currency",
              "items"
            ],
            additionalProperties: false,
            properties: {
              currency: {
                type: "string",
                minLength: 3,
                maxLength: 3,
                description: "计算可保留原币种；intake 正式交付仅接受 CNY"
              },
              items: {
                type: "array",
                minItems: 0,
                maxItems: 200,
                items: {
                  type: "object",
                  required: [
                    "id",
                    "label",
                    "kind",
                    "amount",
                    "evidenceIds",
                    "explanation"
                  ],
                  additionalProperties: false,
                  properties: {
                    id: {
                      type: "string",
                      minLength: 1
                    },
                    label: {
                      type: "string",
                      minLength: 1
                    },
                    kind: {
                      type: "string",
                      enum: [
                        "principal",
                        "interest",
                        "penalty",
                        "repair",
                        "price-reduction",
                        "legal-cost",
                        "lost-profit",
                        "avoided-cost",
                        "recovery"
                      ]
                    },
                    amount: {
                      type: "string",
                      pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$",
                      description: "非负 Decimal 字符串"
                    },
                    evidenceIds: {
                      type: "array",
                      uniqueItems: true,
                      items: {
                        type: "string",
                        minLength: 1
                      },
                      description: "可空数组用于草稿提示；final 拒绝未知证据"
                    },
                    explanation: {
                      type: "string",
                      minLength: 1
                    },
                    expectedFactor: {
                      type: "string",
                      pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
                    },
                    conservativeFactor: {
                      type: "string",
                      pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
                    }
                  }
                }
              },
              interest: {
                type: "object",
                required: [
                  "principal",
                  "annualRate",
                  "start",
                  "end"
                ],
                additionalProperties: false,
                properties: {
                  principal: {
                    type: "string",
                    pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
                  },
                  annualRate: {
                    type: "string",
                    pattern: "^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$"
                  },
                  start: {
                    type: "string",
                    format: "date"
                  },
                  end: {
                    type: "string",
                    format: "date"
                  }
                }
              }
            }
          },
          scenarioId: {
            type: "string",
            enum: [
              "best",
              "expected",
              "conservative"
            ]
          },
          reason: {
            type: "string",
            minLength: 1,
            maxLength: 500
          }
        }
      },
      "contract-disposition-input": {
        type: "object",
        required: ["leftPath", "rightPath", "contractSide", "playbookId", "lineageId", "revision"],
        properties: {
          leftPath: { type: "string", minLength: 1 },
          rightPath: { type: "string", minLength: 1 },
          contractSide: { type: "string", enum: ["left", "right"] },
          playbookId: { type: "string", enum: ["equipment-sale", "construction", "software", "lease", "loan-guarantee"] },
          lineageId: { type: "string", minLength: 1, maxLength: 200 },
          revision: { type: "integer", minimum: 1 }
        }
      },
      "contract-disposition-change": {
        type: "object",
        required: ["itemId", "operation", "changedBy", "changedAt"],
        properties: {
          itemId: { type: "string", pattern: "^cdi-[a-f0-9]{32}$" },
          operation: { type: "string", enum: ["accept", "amend", "remove", "supplement", "defer"] },
          amendedText: { type: ["string", "null"], maxLength: 2e4 },
          reason: { type: "string", maxLength: 2e3 },
          changedBy: { type: "string", minLength: 1, maxLength: 200 },
          changedAt: { type: "integer", minimum: 0 }
        },
        additionalProperties: false
      },
      "contract-disposition-result": {
        type: "object",
        required: ["schemaVersion", "kind", "lineageId", "revision", "status", "sourceFingerprint", "resultFingerprint", "coverage", "sourceComplete", "summary", "issues", "reviewSummary", "revisionCount", "documentStatus", "externalSubmission", "disclaimer"],
        properties: {
          schemaVersion: { type: "integer", const: 1 },
          kind: { type: "string", const: "contract-disposition" },
          lineageId: { type: "string", minLength: 1 },
          revision: { type: "integer", minimum: 1 },
          status: { type: "string", enum: ["needs-disposition", "needs-revision", "pending-review", "reconciled"] },
          sourceFingerprint: { type: "string", pattern: "^[a-f0-9]{64}$" },
          resultFingerprint: { type: "string", pattern: "^[a-f0-9]{64}$" },
          coverage: { type: "string", const: "current-structured-clauses-only" },
          sourceComplete: { type: "boolean" },
          summary: { type: "object" },
          issues: { type: "array" },
          reviewSummary: { type: "object" },
          revisionCount: { type: "integer", minimum: 0 },
          documentStatus: { type: "string", const: "working-draft" },
          externalSubmission: { type: "boolean", const: false },
          disclaimer: { type: "string", minLength: 1 }
        },
        additionalProperties: false
      }
    },
    intents: [
      {
        id: "contract-review",
        name: "合同审查",
        description: "提取条款与版本差异，核查主体、金额、期限、违约责任和争议解决。",
        inputSchemaRef: "legal-fact",
        outputSchemaRef: "dispute-issue",
        workflowRef: "contract-review"
      },
      {
        id: "contract-disposition",
        name: "合同逐项处置",
        description: "对当前结构化条款逐项接受、修改、删除、补充或暂缓，保留不可变历史和当前指纹复核；不宣称全文完整审查。",
        inputSchemaRef: "contract-disposition-input",
        outputSchemaRef: "contract-disposition-result",
        workflowRef: "contract-disposition"
      },
      {
        id: "pre-litigation",
        name: "诉前分析",
        description: "形成事实证据矩阵、争议焦点、构成要件、证明责任与诉前核查清单。",
        inputSchemaRef: "legal-fact",
        outputSchemaRef: "dispute-issue",
        workflowRef: "pre-litigation"
      },
      {
        id: "loss-calculation",
        name: "损失测算",
        description: "按项目、证据和公式计算损失及扣减，不自动推定利息或责任比例。",
        inputSchemaRef: "loss-assessment",
        outputSchemaRef: "loss-assessment"
      },
      {
        id: "legal-material-intake",
        name: "法律材料智能受理",
        description: "受理合同、票据和网页，形成有来源的案件模型并填写买卖合同纠纷要素式起诉状。",
        inputSchemaRef: "legal-fact",
        outputSchemaRef: "dispute-issue",
        workflowRef: "legal-intake-workbench"
      },
      {
        id: "case-law-research",
        name: "最高院类案检索",
        description: "基于案件画像检索指导案例及扩展裁判文书，保留官方来源、相似边界和排除理由。",
        inputSchemaRef: "dispute-issue",
        outputSchemaRef: "dispute-issue",
        workflowRef: "legal-intake-workbench"
      },
      {
        id: "legal-delivery",
        name: "一键案件交付",
        description: "集中复核后修订事实并生成同版本材料汇编、清单、manifest 和 ZIP，不覆盖历史成果。",
        inputSchemaRef: "legal-fact",
        outputSchemaRef: "dispute-issue",
        workflowRef: "legal-intake-workbench"
      },
      {
        id: "legal-hearing",
        name: "开庭策略与代理词",
        description: "基于现有材料生成争点、举证质证、反证回应、法官追问和双方代理工作稿。",
        inputSchemaRef: "dispute-issue",
        outputSchemaRef: "dispute-issue",
        workflowRef: "legal-hearing-workbench"
      }
    ],
    workflows: [
      {
        id: "contract-review",
        name: "合同审查工作流",
        description: "引用现有合同语义差异工作流，增加法律事实和人工复核约束。",
        ref: "contract-review",
        steps: [
          {
            id: "compare",
            title: "计算条款差异",
            instructions: "读取两份合同并保留条款来源锚点，不因未识别而推定没有差异。",
            toolRefs: [
              "semantic-diff"
            ]
          },
          {
            id: "legal-review",
            title: "审查法律风险",
            instructions: "按主体、标的、金额、期限、违约责任、解除和争议解决列明原文、风险与建议。",
            outputSchemaRef: "dispute-issue"
          },
          {
            id: "review",
            title: "律师复核",
            instructions: "对照原合同和修订稿逐项确认，不直接输出最终法律意见。",
            requiresReview: true
          }
        ]
      },
      {
        id: "contract-disposition",
        name: "合同逐项处置工作流",
        description: "独立冻结合同来源、形成当前结构化条款清单、逐项处置、当前指纹复核和本地工作底稿。",
        ref: "contract-disposition",
        steps: [
          {
            id: "run",
            title: "生成当前条款清单",
            instructions: "冻结左右合同来源并生成语义差异和 Playbook 建议；覆盖仅限当前结构化条款。",
            toolRefs: ["legal-contract-disposition"],
            outputSchemaRef: "contract-disposition-result"
          },
          {
            id: "revise",
            title: "提交逐项律师处置",
            instructions: "每项接受、修改、删除、补充或暂缓；保存原值、文本、理由、处置人和时间，旧复核失效。",
            toolRefs: ["legal-contract-disposition"],
            requiresReview: true
          },
          {
            id: "review",
            title: "当前指纹复核",
            instructions: "只复核当前 issue、revision 和 fingerprint；不得批准待决、暂缓、空命中或不完整来源。",
            requiresReview: true
          },
          {
            id: "deliver",
            title: "生成本地工作底稿",
            instructions: "输出 DOCX/PDF/XLSX/ZIP 和真实文件哈希；不形成生效合同，不自动签署、提交或外发。",
            toolRefs: ["legal-contract-disposition"],
            requiresReview: true
          }
        ]
      },
      {
        id: "pre-litigation",
        name: "诉前事实与证据工作流",
        description: "引用现有法律证据事实整理模板，补充争议焦点、构成要件、证明责任和文书复核。",
        ref: "legal-evidence-workflow",
        steps: [
          {
            id: "facts",
            title: "整理法律事实",
            instructions: "按时间、主体、行为、来源和复核状态整理事实。",
            outputSchemaRef: "legal-fact"
          },
          {
            id: "evidence",
            title: "核查证据",
            instructions: "建立证据与待证事实关联，标记来源缺失、未经复核和证明力缺口。",
            toolRefs: [
              "evidence-repository"
            ],
            outputSchemaRef: "evidence"
          },
          {
            id: "issues",
            title: "分析争议与要件",
            instructions: "列争议焦点、每项构成要件、证明责任及举证不能后果。",
            outputSchemaRef: "dispute-issue"
          },
          {
            id: "preflight",
            title: "诉前核查",
            instructions: "核查当事人、管辖、时效、保全、送达、请求金额和材料份数，并计算有证据支持的损失。",
            requiresReview: true
          },
          {
            id: "draft",
            title: "起草并复核文书",
            instructions: "仅使用已核查事实与法条填充文书，占位信息不得虚构，由律师最终复核。",
            toolRefs: [
              "document-export"
            ],
            requiresReview: true
          }
        ]
      },
      {
        id: "legal-pro-workbench",
        name: "律师包 v1.3 诉前工作流",
        description: "从案件事实和证据生成要件矩阵、合同检查、损失期限与诉前工作包。",
        ref: "legal-pro-workbench",
        steps: [
          {
            id: "analysis",
            title: "争议要件与证据链",
            instructions: "分析请求权与抗辩要件、证明责任、相反证据和补材清单。",
            toolRefs: [
              "legal-pro-analysis"
            ]
          },
          {
            id: "research",
            title: "法律资料与合同检查",
            instructions: "核验官方法律资料，按合同类型映射差异与证据要求。",
            toolRefs: [
              "legal-pro-research"
            ]
          },
          {
            id: "calculation",
            title: "损失与期限计算",
            instructions: "精确计算各情景损失和程序期限，保留公式和未确认状态。",
            toolRefs: [
              "legal-pro-calculation"
            ]
          },
          {
            id: "draft",
            title: "诉前文书与工作包",
            instructions: "生成诉状、答辩状、代理词、质证意见及 DOCX 工作包，导出前执行 QA。",
            toolRefs: [
              "legal-pro-drafting"
            ],
            requiresReview: true
          }
        ]
      },
      {
        id: "legal-intake-workbench",
        name: "律师包 v1.4 材料受理工作流",
        description: "合同、票据和网页统一受理，合成案件模型并自动填写买卖合同纠纷要素式起诉状。",
        ref: "legal-intake-workbench",
        steps: [
          {
            id: "ingest",
            title: "固化并分类材料",
            instructions: "保留原件、哈希、正文、OCR 和网页快照，按合同、票据和网页分类。",
            toolRefs: [
              "legal-intake"
            ]
          },
          {
            id: "synthesize",
            title: "合成案件事实与证据",
            instructions: "对齐主体、金额和时间，识别矛盾、证明边界和补材事项。",
            toolRefs: [
              "legal-intake"
            ]
          },
          {
            id: "case-law",
            title: "检索最高院类案",
            instructions: "按案件画像检索指导案例及扩展裁判文书，保留官方原文、相似边界和排除原因。",
            toolRefs: [
              "legal-case-law"
            ]
          },
          {
            id: "argument-matrix",
            title: "形成诉辩对照矩阵",
            instructions: "将构成要件与支持/可区分案例、证据缺口和未决事实逐项关联，不自动认定要件成立。",
            toolRefs: [
              "legal-argument-matrix"
            ],
            requiresReview: true
          },
          {
            id: "pleading",
            title: "填写要素式起诉状",
            instructions: "按官方买卖合同纠纷模板逐栏填写，缺失和冲突不得虚构。",
            toolRefs: [
              "legal-pleading"
            ],
            requiresReview: true
          },
          {
            id: "export",
            title: "复核并导出工作包",
            instructions: "核对字段来源、请求金额和 QA，导出起诉状、计算明细、证据清单及来源对照。",
            toolRefs: [
              "legal-pleading"
            ],
            requiresReview: true
          },
          {
            id: "revise",
            title: "修订并保留版本",
            instructions: "人工修订字段时保留原值、理由和来源，重新生成全部受影响成果，旧版本不可覆盖。",
            toolRefs: [
              "legal-intake"
            ],
            requiresReview: true
          },
          {
            id: "delivery",
            title: "一键生成交付包",
            instructions: "从同一冻结版本生成规范材料副本、汇编 PDF、交付清单、哈希 manifest 和 ZIP，不自动发送。",
            toolRefs: [
              "legal-delivery"
            ],
            requiresReview: true
          }
        ]
      },
      {
        id: "legal-hearing-workbench",
        name: "律师包 v1.8 开庭准备工作流",
        description: "从同一案件修订形成开庭策略、双方代理词和来源 QA。",
        ref: "legal-hearing-workbench",
        steps: [
          {
            id: "strategy",
            title: "形成开庭策略",
            instructions: "按争点组织双方观点、证明责任、举证质证、反证回应、法官追问和补材事项。",
            toolRefs: [
              "legal-hearing"
            ]
          },
          {
            id: "speech",
            title: "生成双方代理工作稿",
            instructions: "由同一中性计划派生原告与被告代理词，不使用刑事辩护称谓，不自动处分当事人权利。",
            toolRefs: [
              "legal-hearing"
            ],
            requiresReview: true
          },
          {
            id: "export",
            title: "保留来源并导出",
            instructions: "输出开庭策略、双方代理稿、阅读版及来源 QA，旧版本不得覆盖。",
            toolRefs: [
              "legal-hearing"
            ],
            requiresReview: true
          }
        ]
      }
    ],
    tools: [
      {
        id: "semantic-diff",
        name: "合同语义差异",
        description: "主机已有合同差异工具的引用；角色包不提供实现。",
        target: "semantic-diff.compare",
        permissions: [
          "files.read",
          "tools.invoke"
        ]
      },
      {
        id: "evidence-repository",
        name: "证据库",
        description: "主机证据库检索引用，需单独授权读取与工具调用。",
        target: "evidence-repository.search",
        permissions: [
          "files.read",
          "tools.invoke"
        ]
      },
      {
        id: "document-export",
        name: "文书导出",
        description: "主机文书导出引用，默认拒绝写入，必须单独授权。",
        target: "documents.export",
        permissions: [
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-pro-analysis",
        name: "争议要件与证据链",
        description: "生成请求权/抗辩要件矩阵、证据状态和补材清单，不输出胜诉率。",
        target: "legal-pro.analyze",
        permissions: [
          "files.read",
          "tools.invoke"
        ]
      },
      {
        id: "legal-pro-calculation",
        name: "损失与期限计算",
        description: "使用精确十进制计算损失情景和程序期限，保留公式、证据和未确认状态。",
        target: "legal-pro.calculation",
        permissions: [
          "files.read",
          "tools.invoke"
        ]
      },
      {
        id: "legal-pro-research",
        name: "法律资料与合同 Playbook",
        description: "核验官方法律资料并将合同差异映射到类型化检查项。",
        target: "legal-pro.research",
        permissions: [
          "files.read",
          "network.read",
          "tools.invoke"
        ]
      },
      {
        id: "legal-pro-drafting",
        name: "诉前文书与工作包",
        description: "生成诉状、答辩状、代理词、质证意见及真实 DOCX 工作包，导出前执行 QA。",
        target: "legal-pro.drafting",
        permissions: [
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-contract-disposition",
        name: "合同逐项处置工作底稿",
        description: "对当前结构化条款逐项记录律师决定、不可变修订、当前指纹复核和真实本地交付；不宣称全文审查或自动生效。",
        target: "contract-disposition.run",
        permissions: [
          "files.read",
          "files.write",
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-intake",
        name: "法律材料智能受理",
        description: "固化合同、票据和网页，合成事实、证据、金额、矛盾与缺口。",
        target: "legal-intake.run",
        permissions: [
          "files.read",
          "network.read",
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-delivery",
        name: "一键案件交付",
        description: "生成同版本材料副本、连续页码汇编、书签、交付清单、manifest 和 ZIP，历史版本不可变。",
        target: "legal-delivery.run",
        permissions: [
          "files.read",
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-hearing",
        name: "开庭策略与双方代理词",
        description: "生成开庭策略、双方代理工作稿、阅读版及来源 QA，不虚构事实或处分权利。",
        target: "legal-hearing.run",
        permissions: [
          "files.read",
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-pleading",
        name: "要素式起诉状",
        description: "按官方买卖合同纠纷示范文本逐栏填写并保留来源、缺失、冲突和 QA。",
        target: "legal-pleading.fill",
        permissions: [
          "documents.write",
          "tools.invoke"
        ]
      },
      {
        id: "legal-case-law",
        name: "最高院类案检索",
        description: "检索指导案例及扩展裁判文书，保留官方核验、相似边界、排除原因和案例库版本。",
        target: "legal-case-law.search",
        permissions: [
          "files.read",
          "network.read",
          "tools.invoke"
        ]
      },
      {
        id: "legal-argument-matrix",
        name: "诉辩对照矩阵",
        description: "将构成要件与支持/可区分案例、证据缺口和未决事实关联，不自动形成最终法律结论。",
        target: "legal-case-law.argument-matrix",
        permissions: [
          "files.read",
          "tools.invoke"
        ]
      }
    ],
    capabilities: [
      {
        id: "source-bound-lawyer",
        name: "来源约束提示词",
        description: "区分事实、主张、推断和待核查事项。",
        kind: "prompt",
        ref: "instructions"
      },
      {
        id: "legal-data-model",
        name: "法律事实数据模式",
        description: "事实、证据、争议焦点、构成要件和证明责任 schema。",
        kind: "data",
        ref: "legal-fact"
      },
      {
        id: "contract-review-capability",
        name: "合同审查",
        description: "引用合同审查工作流并保留人工复核。",
        kind: "workflow",
        ref: "contract-review"
      },
      {
        id: "contract-disposition-capability",
        name: "合同逐项处置",
        description: "独立逐项处置、不可变修订、当前指纹复核和真实工作底稿。",
        kind: "workflow",
        ref: "contract-disposition"
      },
      {
        id: "pre-litigation-capability",
        name: "诉前工作流",
        description: "事实证据、要件、证明责任、损失与文书准备。",
        kind: "workflow",
        ref: "pre-litigation"
      },
      {
        id: "evidence-check-capability",
        name: "证据校验",
        description: "检查来源、摘录、复核状态和重复证据。",
        kind: "analysis",
        ref: "evidence-integrity"
      },
      {
        id: "citation-check-capability",
        name: "法条校验",
        description: "离线检查法条引用完整性和官方来源形状。",
        kind: "analysis",
        ref: "legal-citation-source"
      },
      {
        id: "loss-check-capability",
        name: "损失计算",
        description: "逐项计算、扣减并生成依据说明。",
        kind: "analysis",
        ref: "loss-calculation-check"
      },
      {
        id: "contract-template-capability",
        name: "合同审查文书",
        description: "带占位符的合同审查报告模板。",
        kind: "document",
        ref: "contract-review-report"
      },
      {
        id: "complaint-template-capability",
        name: "民事起诉状",
        description: "事实来源约束的民事起诉状模板。",
        kind: "document",
        ref: "civil-complaint"
      },
      {
        id: "legal-pro-analysis-capability",
        name: "争议要件与证据链",
        description: "构成要件、证明责任、相反证据和补材清单。",
        kind: "tool",
        ref: "legal-pro-analysis"
      },
      {
        id: "legal-pro-research-capability",
        name: "法律资料与合同 Playbook",
        description: "官方法律资料在线核验及五类合同检查。",
        kind: "tool",
        ref: "legal-pro-research"
      },
      {
        id: "legal-pro-calculation-capability",
        name: "损失与期限计算",
        description: "精确金额、利息、扣减情景和程序期限。",
        kind: "tool",
        ref: "legal-pro-calculation"
      },
      {
        id: "legal-pro-drafting-capability",
        name: "诉前文书与工作包",
        description: "诉状、答辩状、代理词、质证意见和真实 DOCX 工作包。",
        kind: "tool",
        ref: "legal-pro-drafting"
      },
      {
        id: "legal-intake-capability",
        name: "法律材料智能受理",
        description: "合同、票据和网页统一分类、来源固化、案件合成与对话进度卡片。",
        kind: "tool",
        ref: "legal-intake"
      },
      {
        id: "legal-delivery-capability",
        name: "批量复核修订与一键交付",
        description: "批量收件、集中复核、不可变修订和同版本 PDF/ZIP 交付。",
        kind: "tool",
        ref: "legal-delivery"
      },
      {
        id: "legal-hearing-capability",
        name: "开庭策略与双方代理词",
        description: "争点、举证质证、反证回应、法官追问和双方代理工作稿。",
        kind: "tool",
        ref: "legal-hearing"
      },
      {
        id: "legal-pleading-capability",
        name: "要素式起诉状自动填写",
        description: "官方买卖合同纠纷模板逐栏填充、来源追溯和导出前 QA。",
        kind: "tool",
        ref: "legal-pleading"
      },
      {
        id: "legal-case-law-capability",
        name: "最高院类案检索",
        description: "指导案例与扩展裁判分层、混合检索、可解释排序和官方更新。",
        kind: "tool",
        ref: "legal-case-law"
      },
      {
        id: "legal-argument-matrix-capability",
        name: "诉辩对照矩阵",
        description: "构成要件、支持/可区分案例、证据缺口和未决事实的逐项关联。",
        kind: "tool",
        ref: "legal-argument-matrix"
      }
    ],
    routing: {
      kind: "legal",
      includes: [
        "合同",
        "证据",
        "律师",
        "法律",
        "法条",
        "起诉",
        "答辩",
        "质证",
        "争议",
        "违约",
        "交付",
        "验收",
        "质量异议",
        "诉前",
        "诉讼时效",
        "赔偿",
        "损失计算"
      ]
    },
    permissions: [
      "files.read",
      "files.write",
      "network.read",
      "documents.write",
      "tools.invoke"
    ],
    templates: [
      {
        id: "contract-review-report",
        name: "合同审查报告",
        description: "保留条款原文、差异、风险理由、修改建议和复核状态。",
        format: "markdown",
        variables: [
          {
            name: "matterName",
            description: "项目或合同名称",
            required: true
          },
          {
            name: "partyName",
            description: "委托方名称",
            required: true
          },
          {
            name: "reviewRows",
            description: "逐条审查结果",
            required: true
          },
          {
            name: "openQuestions",
            description: "待核查事项",
            required: true
          }
        ],
        body: "# {{matterName}}合同审查报告\n\n委托方：{{partyName}}\n\n> 本报告为律师工作底稿，不替代执业律师最终法律意见。\n\n## 审查范围与限制\n仅依据已提供版本和材料；未识别不等于不存在。\n\n## 逐条审查\n{{reviewRows}}\n\n每条包含：条款定位、原文、版本差异、风险理由、修改建议、关联法律依据及核查状态。\n\n## 待核查事项\n{{openQuestions}}\n\n## 复核\n- [ ] 已对照合同原文及附件\n- [ ] 已核对现行法官方文本\n- [ ] 执业律师已复核"
      },
      {
        id: "civil-complaint",
        name: "民事起诉状",
        description: "不虚构主体、案号、法院或证据编号的起诉状占位模板。",
        format: "text",
        variables: [
          {
            name: "court",
            description: "经管辖核查的受诉法院",
            required: true
          },
          {
            name: "claimant",
            description: "原告完整身份信息",
            required: true
          },
          {
            name: "respondent",
            description: "被告完整身份及送达信息",
            required: true
          },
          {
            name: "claims",
            description: "具体诉讼请求及金额计算",
            required: true
          },
          {
            name: "facts",
            description: "附证据来源的事实与理由",
            required: true
          },
          {
            name: "evidenceList",
            description: "证据和来源清单",
            required: true
          }
        ],
        body: "民事起诉状\n\n原告：{{claimant}}\n被告：{{respondent}}\n\n诉讼请求：\n{{claims}}\n\n事实与理由：\n{{facts}}\n\n证据及来源：\n{{evidenceList}}\n\n此致\n{{court}}\n\n具状人：【待签署】\n日期：【待填写】\n\n附：主体、管辖、时效、诉讼请求金额、证据编号及法条均须律师复核。"
      },
      {
        id: "pre-litigation-memo",
        name: "诉前分析备忘录",
        description: "覆盖争议焦点、构成要件、证明责任、损失公式和诉前程序核查。",
        format: "markdown",
        variables: [
          {
            name: "issues",
            description: "争议焦点及双方主张",
            required: true
          },
          {
            name: "elements",
            description: "构成要件、证明责任与证据矩阵",
            required: true
          },
          {
            name: "losses",
            description: "损失逐项计算说明",
            required: true
          },
          {
            name: "procedure",
            description: "管辖、时效、保全和送达核查",
            required: true
          }
        ],
        body: "# 诉前分析备忘录\n\n## 争议焦点\n{{issues}}\n\n## 构成要件与证明责任\n{{elements}}\n\n## 损失计算\n{{losses}}\n\n计算口径：直接损失 + 可得利益 + 合理维权费用 - 避免的费用 - 减损及其他回收；利息、税费、责任比例另行核查。\n\n## 程序核查\n{{procedure}}\n\n> 结论受现有材料限制，须由执业律师复核。"
      }
    ],
    checks: [
      {
        id: "legal-fact-schema-check",
        name: "法律事实 schema",
        description: "校验事实主体、来源和复核状态字段。",
        kind: "json-schema",
        schemaRef: "legal-fact"
      },
      {
        id: "dispute-issue-schema-check",
        name: "争议焦点 schema",
        description: "校验双方主张、关联事实和核查状态。",
        kind: "json-schema",
        schemaRef: "dispute-issue"
      },
      {
        id: "evidence-integrity",
        name: "证据来源校验",
        description: "检查来源路径、原文摘录、人工复核及证据 ID。",
        kind: "evidence"
      },
      {
        id: "legal-citation-source",
        name: "法条引用校验",
        description: "检查法名、条号、原文、施行日期和政府来源，不代替在线核验。",
        kind: "legal-citation"
      },
      {
        id: "loss-calculation-check",
        name: "损失逐项计算",
        description: "验证金额、证据和说明，执行加法与扣减公式。",
        kind: "loss-calculation"
      },
      {
        id: "contract-disposition-schema-check",
        name: "合同逐项处置公开结果 schema",
        description: "校验覆盖边界、五类处置统计、来源与结果指纹、当前复核和未外发标记。",
        kind: "json-schema",
        schemaRef: "contract-disposition-result"
      }
    ],
    evalCases: [
      {
        id: "sales-contract-fact",
        name: "买卖合同签署事实保留来源",
        description: "真实结构的合同事实包含主体、日期、原文和复核状态。",
        checkId: "legal-fact-schema-check",
        input: {
          id: "fact-contract-signed",
          date: "2024-03-01",
          actors: [
            "甲方：华辰设备有限公司",
            "乙方：远山制造有限公司"
          ],
          text: "双方签署设备采购合同，约定设备价款为100万元。",
          source: {
            path: "matters/设备采购/合同扫描件.pdf",
            ref: "第1页第3段",
            excerpt: "甲乙双方于2024年3月1日签署本合同，设备价款为100万元。"
          },
          verified: true
        },
        expected: {
          passed: true,
          issueCodes: [],
          output: {
            valid: true
          }
        }
      },
      {
        id: "bank-payment-evidence",
        name: "银行回单与付款事实关联",
        checkId: "evidence-integrity",
        input: {
          evidence: [
            {
              id: "evidence-payment-001",
              factId: "fact-contract-signed",
              source: {
                path: "matters/设备采购/银行回单.pdf",
                ref: "第1页",
                excerpt: "2024年3月5日远山制造有限公司向华辰设备有限公司转账300,000元，附言：设备预付款。"
              },
              verified: true,
              purpose: "证明预付款支付"
            }
          ]
        },
        expected: {
          passed: true,
          issueCodes: [],
          output: {
            evidenceCount: 1,
            verifiedCount: 1
          }
        }
      },
      {
        id: "chat-screenshot-missing-source",
        name: "聊天截图缺少可定位来源",
        description: "未保留原始导出路径时，即使截图已查看也不能通过来源校验。",
        checkId: "evidence-integrity",
        input: {
          evidence: [
            {
              id: "evidence-chat-004",
              factId: "fact-delivery-delay",
              source: {
                path: "",
                ref: "截图第2张",
                excerpt: "经办人称货物要到4月20日才能交付。"
              },
              verified: true
            }
          ]
        },
        expected: {
          passed: false,
          issueCodes: [
            "missing-source"
          ],
          output: {
            evidenceCount: 1
          }
        }
      },
      {
        id: "civil-code-breach-citation",
        name: "民法典违约责任引用结构完整",
        checkId: "legal-citation-source",
        input: {
          asOf: "2026-10-28",
          citations: [
            {
              law: "中华人民共和国民法典",
              article: "第五百七十七条",
              quotedText: "当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。",
              sourceUri: "https://flk.npc.gov.cn/detail2.html?ZmY4MDgxODE3MjlkMWVmZTAxNzI5ZDUwYjVjNTAwYmY%3D",
              effectiveDate: "2021-01-01",
              repealed: false
            }
          ]
        },
        expected: {
          passed: true,
          issueCodes: [],
          output: {
            citationCount: 1,
            officialSourceCount: 1,
            verification: "offline-structure-only"
          }
        }
      },
      {
        id: "nonofficial-law-summary",
        name: "非官方网页法条摘要需核查",
        checkId: "legal-citation-source",
        input: {
          asOf: "2026-10-28",
          citations: [
            {
              law: "中华人民共和国民法典",
              article: "第五百八十四条",
              quotedText: "损失赔偿额应当相当于因违约所造成的损失，包括合同履行后可以获得的利益。",
              sourceUri: "https://example.com/civil-code-summary",
              effectiveDate: "2021-01-01",
              repealed: false
            }
          ]
        },
        expected: {
          passed: false,
          issueCodes: [
            "unofficial-source"
          ],
          output: {
            officialSourceCount: 0
          }
        }
      },
      {
        id: "equipment-loss-offset",
        name: "设备违约损失扣减避免费用和保险回收",
        description: "维修、可得利益和维权费用相加，同时扣减节省的运输费及保险赔付。",
        checkId: "loss-calculation-check",
        input: {
          currency: "CNY",
          items: [
            {
              id: "repair",
              kind: "direct-loss",
              amount: 2e4,
              evidenceIds: [
                "evidence-repair-invoice"
              ],
              explanation: "设备维修发票与维修记录载明实际修复费用20,000元。"
            },
            {
              id: "lost-profit",
              kind: "lost-profit",
              amount: 5e3,
              evidenceIds: [
                "evidence-existing-orders"
              ],
              explanation: "依据已有订单与历史毛利测算停工期间可得利益5,000元，仍需核查可预见性。"
            },
            {
              id: "legal-cost",
              kind: "reasonable-expense",
              amount: 1e3,
              evidenceIds: [
                "evidence-preservation-fee"
              ],
              explanation: "证据保全合理支出1,000元。"
            },
            {
              id: "saved-freight",
              kind: "avoided-cost",
              amount: 2e3,
              evidenceIds: [
                "evidence-freight-quote"
              ],
              explanation: "因未继续履行而节省的原定运输费2,000元，应予扣减。"
            },
            {
              id: "insurance",
              kind: "other-recovery",
              amount: 3e3,
              evidenceIds: [
                "evidence-insurance-payment"
              ],
              explanation: "已收到保险赔付3,000元，避免重复受偿。"
            }
          ]
        },
        expected: {
          passed: true,
          issueCodes: [],
          output: {
            total: 21e3,
            currency: "CNY",
            calculation: "itemized-deterministic"
          }
        }
      },
      {
        id: "unsupported-lost-profit",
        name: "无证据可得利益不得直接计入",
        checkId: "loss-calculation-check",
        input: {
          currency: "CNY",
          items: [
            {
              id: "estimated-profit",
              kind: "lost-profit",
              amount: 5e3,
              evidenceIds: [],
              explanation: "仅按过往单月利润估算，尚无订单或账簿佐证。"
            }
          ]
        },
        expected: {
          passed: false,
          issueCodes: [
            "unsupported-amount"
          ],
          output: {
            total: 5e3
          }
        }
      },
      {
        id: "delivery-delay-dispute",
        name: "迟延交付争议焦点对应双方主张",
        checkId: "dispute-issue-schema-check",
        input: {
          id: "issue-delivery-delay",
          question: "卖方迟延交付是否构成根本违约以及买方能否解除合同？",
          positions: {
            claimant: "买方主张逾期超过合同约定期限且影响生产，要求解除并赔偿。",
            respondent: "卖方主张买方变更规格导致顺延，且已采取补救措施。"
          },
          relatedFactIds: [
            "fact-contract-signed",
            "fact-specification-change",
            "fact-delivery-delay"
          ],
          status: "contested"
        },
        expected: {
          passed: true,
          issueCodes: [],
          output: {
            valid: true
          }
        }
      }
    ]
  };

  // src/legalPro/analysis.ts
  function evaluateEvidenceItem(item) {
    const issues = [];
    if (!item.source.path.trim() || !item.source.excerpt.trim()) issues.push({ code: "missing-source", message: "证据缺少可定位的原始路径或原文摘录", evidenceId: item.id });
    if (item.status !== "verified") issues.push({ code: "unverified-source", message: "证据尚未经人工复核，不能作为稳定事实依据", evidenceId: item.id });
    if (item.kind === "copy") issues.push({ code: "copy-requires-original", message: "复印件或截图需要与原件、原始载体或形成过程相互印证", evidenceId: item.id });
    if (item.support === "weak") issues.push({ code: "weak-relevance", message: "关联性较弱，需补充直接证据或其他证据印证", evidenceId: item.id });
    if (item.legality === "review") issues.push({ code: "legality-review", message: "证据取得方式及合法性需要专项复核", evidenceId: item.id });
    if (item.kind === "recording") {
      if (!item.fileHash) issues.push({ code: "recording-hash-missing", message: "录音缺少原始文件哈希，无法固定原始版本", evidenceId: item.id });
      if (!item.transcriptVersion) issues.push({ code: "recording-version-missing", message: "录音转写缺少版本标识，无法确认引用的是哪一版", evidenceId: item.id });
      if (item.speakerConfidence !== void 0 && item.speakerConfidence < 0.8) issues.push({ code: "speaker-confidence-low", message: "说话人识别置信度较低，需要人工听音复核", evidenceId: item.id });
      if (!item.editHistory?.length) issues.push({ code: "edit-history-missing", message: "录音转写缺少人工修订记录，需保留修订痕迹", evidenceId: item.id });
    }
    return issues;
  }
  function usableEvidence(item) {
    return Boolean(item.source.path.trim() && item.source.excerpt.trim() && item.status === "verified" && item.support !== "weak");
  }
  function assessElement(element, evidence) {
    const supportingEvidenceIds = evidence.filter((item) => element.requiredEvidenceIds.includes(item.id) && usableEvidence(item)).map((item) => item.id);
    const missingEvidenceIds = element.requiredEvidenceIds.filter((id) => !supportingEvidenceIds.includes(id));
    const counterEvidenceIds = [...new Set(element.counterEvidenceIds ?? [])];
    let status;
    if (!element.requiredEvidenceIds.length) status = "unsupported";
    else if (counterEvidenceIds.length) status = "needs-review";
    else if (!supportingEvidenceIds.length) status = "unsupported";
    else if (missingEvidenceIds.length) status = "partially-supported";
    else status = "supported";
    const explanation = status === "supported" ? "所需证据均已具备并经复核；仍需结合对方抗辩审查证明力。" : status === "partially-supported" ? "已有部分证据，但仍有要件证据缺口或相反材料，不能视为完整证明。" : status === "needs-review" ? "存在相反证据或未经复核材料，需要律师判断证明力及举证不能后果。" : "缺少能够支持该要件的合格证据，当前不能形成稳定事实基础。";
    return { ...element, status, supportingEvidenceIds, missingEvidenceIds, counterEvidenceIds, explanation };
  }
  var statusRank = { supported: 0, "partially-supported": 1, "needs-review": 2, unsupported: 3 };
  function assessPath(path, evidence) {
    const elements = path.elements.map((element) => assessElement(element, evidence));
    const status = elements.reduce((worst, element) => statusRank[element.status] > statusRank[worst] ? element.status : worst, "supported");
    return { ...path, elements, status };
  }
  function buildCaseAnalysis(issues, evidence) {
    const evidenceIssues = evidence.flatMap(evaluateEvidenceItem);
    const analyzedIssues = issues.map((issue2) => ({ ...issue2, paths: issue2.paths.map((path) => assessPath(path, evidence)) }));
    const gaps = [];
    for (const issue2 of analyzedIssues) {
      for (const path of issue2.paths) {
        for (const element of path.elements) {
          if (element.status === "unsupported" || element.status === "partially-supported") {
            gaps.push({
              id: `gap-${issue2.id}-${path.id}-${element.id}`,
              kind: "missing-evidence",
              message: `【${issue2.question}】${element.title}：缺少 ${element.missingEvidenceIds.join("、") || "有效证据"}；请向当事人补充合同附件、原始凭证、沟通记录或其他可核验材料。`,
              evidenceIds: element.missingEvidenceIds
            });
          }
          if (element.counterEvidenceIds.length) {
            gaps.push({
              id: `rebuttal-${issue2.id}-${path.id}-${element.id}`,
              kind: "rebuttal",
              message: `【${issue2.question}】${element.title}：存在相反或未经复核证据，需在请求和答辩中正面回应。`,
              evidenceIds: element.counterEvidenceIds
            });
          }
        }
      }
    }
    for (const item of evidenceIssues) {
      gaps.push({
        id: `source-${item.evidenceId}-${item.code}`,
        kind: item.code.startsWith("recording") || item.code === "edit-history-missing" ? "recording" : "source-verification",
        message: `${item.evidenceId}：${item.message}。`,
        evidenceIds: [item.evidenceId]
      });
    }
    return {
      issues: analyzedIssues,
      evidenceIssues,
      gaps: [...new Map(gaps.map((gap) => [gap.id, gap])).values()],
      disclaimer: "本结果仅按所供材料和确定性规则形成，不构成法律意见或裁判预测；构成要件、证明责任和证据能力须由律师复核。"
    };
  }
  function analysisToMarkdown(analysis) {
    const lines = ["# 争议焦点与证据链分析", "", `> ${analysis.disclaimer}`, ""];
    for (const issue2 of analysis.issues) {
      lines.push(`## ${issue2.question}`, "", `- 原告主张：${issue2.positions.claimant}`, `- 被告主张：${issue2.positions.respondent}`, "");
      for (const path of issue2.paths) {
        lines.push(`### ${path.name}（${path.status}）`, "", path.position, "");
        for (const element of path.elements) {
          lines.push(`#### ${element.title}`, "", `- 法律依据：${element.rule}`, `- 证明责任：${element.burdenHolder}`, `- 待证事实：${element.factsToProve.join("；")}`, `- 支持状态：${element.status}`, `- 说明：${element.explanation}`, `- 支持证据：${element.supportingEvidenceIds.join("、") || "无"}`, `- 缺失证据：${element.missingEvidenceIds.join("、") || "无"}`, `- 相反/待复核证据：${element.counterEvidenceIds.join("、") || "无"}`, "");
        }
      }
    }
    if (analysis.gaps.length) {
      lines.push("## 补材与复核清单", "");
      for (const gap of analysis.gaps) lines.push(`- ${gap.message}`);
    }
    return lines.join("\n");
  }

  // src/shared/date.ts
  function floorDiv(left, right) {
    return Math.floor(left / right);
  }
  function parseCivilDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) throw new Error(`日期必须使用 YYYY-MM-DD：${value}`);
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12 || day < 1 || day > days[month - 1]) throw new Error(`无效日期：${value}`);
    return { year, month, day };
  }
  function daysFromIsoDate(value) {
    const { year: inputYear, month, day } = parseCivilDate(value);
    const year = inputYear - (month <= 2 ? 1 : 0);
    const era = floorDiv(year, 400);
    const yearOfEra = year - era * 400;
    const adjustedMonth = month + (month > 2 ? -3 : 9);
    const dayOfYear = floorDiv(153 * adjustedMonth + 2, 5) + day - 1;
    const dayOfEra = yearOfEra * 365 + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100) + dayOfYear;
    return era * 146097 + dayOfEra - 719468;
  }
  function isoDateFromDays(input) {
    if (!Number.isSafeInteger(input)) throw new Error("日期序数无效");
    let days = input + 719468;
    const era = floorDiv(days, 146097);
    const dayOfEra = days - era * 146097;
    const yearOfEra = floorDiv(dayOfEra - floorDiv(dayOfEra, 1460) + floorDiv(dayOfEra, 36524) - floorDiv(dayOfEra, 146096), 365);
    let year = yearOfEra + era * 400;
    const dayOfYear = dayOfEra - (365 * yearOfEra + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100));
    const adjustedMonth = floorDiv(5 * dayOfYear + 2, 153);
    const day = dayOfYear - floorDiv(153 * adjustedMonth + 2, 5) + 1;
    const month = adjustedMonth + (adjustedMonth < 10 ? 3 : -9);
    year += month <= 2 ? 1 : 0;
    days = 0;
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  function addDaysToIsoDate(value, days) {
    if (!Number.isSafeInteger(days)) throw new Error("日期偏移必须是整数");
    return isoDateFromDays(daysFromIsoDate(value) + days);
  }
  function isoWeekday(value) {
    const days = daysFromIsoDate(value);
    return ((days + 4) % 7 + 7) % 7;
  }

  // src/shared/decimal.ts
  var DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  function pow10(exponent) {
    if (!Number.isSafeInteger(exponent) || exponent < 0 || exponent > 100) throw new Error("十进制精度超出确定性计算上限");
    return 10n ** BigInt(exponent);
  }
  function parseDecimal(raw) {
    const value = raw.replace(/[,，\s]/g, "");
    if (!DECIMAL_PATTERN.test(value)) throw new Error(`无效十进制数：${raw}`);
    const [coefficient, exponentText = "0"] = value.toLowerCase().split("e");
    const exponent = Number(exponentText);
    if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) throw new Error("十进制指数超出确定性计算上限");
    const negative = coefficient.startsWith("-");
    const unsigned = coefficient.replace(/^[+-]/, "");
    const [whole = "", fraction = ""] = unsigned.split(".");
    const digits = `${whole}${fraction}` || "0";
    let numerator = BigInt(digits) * (negative ? -1n : 1n);
    let denominator = pow10(fraction.length);
    if (exponent > 0) numerator *= pow10(exponent);
    if (exponent < 0) denominator *= pow10(-exponent);
    return { numerator, denominator };
  }
  var ZERO_DECIMAL = { numerator: 0n, denominator: 1n };
  function addDecimal(left, right) {
    return {
      numerator: left.numerator * right.denominator + right.numerator * left.denominator,
      denominator: left.denominator * right.denominator
    };
  }
  function multiplyDecimal(left, right) {
    return { numerator: left.numerator * right.numerator, denominator: left.denominator * right.denominator };
  }
  function divideDecimal(left, right) {
    if (right.numerator === 0n) throw new Error("除数不能为零");
    const numerator = left.numerator * right.denominator;
    const denominator = left.denominator * right.numerator;
    return denominator < 0n ? { numerator: -numerator, denominator: -denominator } : { numerator, denominator };
  }
  function isNegativeDecimal(value) {
    return value.numerator < 0n;
  }
  function compareDecimal(left, right) {
    const difference = left.numerator * right.denominator - right.numerator * left.denominator;
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  }
  function decimalFromInteger(value) {
    return { numerator: BigInt(value), denominator: 1n };
  }
  function decimalToFixed(value, fractionDigits = 2) {
    if (!Number.isSafeInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 20) throw new Error("输出小数位无效");
    const scale = pow10(fractionDigits);
    const negative = value.numerator < 0n;
    const numerator = negative ? -value.numerator : value.numerator;
    const denominator = value.denominator;
    const rounded = (numerator * scale * 2n + denominator) / (denominator * 2n);
    const whole = rounded / scale;
    const fraction = rounded % scale;
    const sign = negative && rounded !== 0n ? "-" : "";
    return fractionDigits === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(fraction).padStart(fractionDigits, "0")}`;
  }
  function decimalToString(value) {
    const negative = value.numerator < 0n;
    let numerator = negative ? -value.numerator : value.numerator;
    let denominator = value.denominator;
    while (numerator !== 0n && numerator % 10n === 0n && denominator % 10n === 0n) {
      numerator /= 10n;
      denominator /= 10n;
    }
    if (denominator === 1n) return `${negative ? "-" : ""}${numerator}`;
    let digits = 0;
    for (let remainder = denominator; remainder > 1n && remainder % 10n === 0n; remainder /= 10n) digits += 1;
    if (10n ** BigInt(digits) !== denominator) {
      return decimalToFixed(value, 20).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/, "$1");
    }
    const scaled = numerator * 10n ** BigInt(digits) / denominator;
    const text = String(scaled).padStart(digits + 1, "0");
    const whole = text.slice(0, -digits) || "0";
    const fraction = text.slice(-digits).replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
  }
  function normalizedDecimal(raw) {
    try {
      return parseDecimal(raw);
    } catch {
      return void 0;
    }
  }

  // src/legalPro/calculation.ts
  var NEGATIVE_KINDS = /* @__PURE__ */ new Set(["avoided-cost", "recovery"]);
  var LOSS_ITEM_KINDS = /* @__PURE__ */ new Set(["principal", "interest", "penalty", "repair", "price-reduction", "legal-cost", "lost-profit", "avoided-cost", "recovery"]);
  function amountOf(item) {
    let value;
    try {
      value = parseDecimal(item.amount);
    } catch {
      throw new Error(`损失项目 ${item.label} 的金额无效`);
    }
    if (isNegativeDecimal(value)) throw new Error(`损失项目 ${item.label} 的金额无效`);
    return value;
  }
  function factorOf(item, scenario2) {
    const raw = scenario2 === "best" ? "1" : scenario2 === "expected" ? item.expectedFactor ?? "1" : item.conservativeFactor ?? "0.5";
    let factor;
    try {
      factor = parseDecimal(raw);
    } catch {
      throw new Error(`损失项目 ${item.label} 的情景系数必须在 0–1 之间`);
    }
    if (isNegativeDecimal(factor) || compareDecimal(factor, decimalFromInteger(1)) > 0) throw new Error(`损失项目 ${item.label} 的情景系数必须在 0–1 之间`);
    return factor;
  }
  function daysBetween(start, end) {
    let difference;
    try {
      difference = daysFromIsoDate(end) - daysFromIsoDate(start);
    } catch {
      throw new Error("利息起止日期无效");
    }
    if (difference < 0) throw new Error("利息起止日期无效");
    return difference;
  }
  function interestDecimal(raw, path) {
    let value;
    try {
      value = parseDecimal(raw);
    } catch {
      throw new Error(`${path} 必须是非负 Decimal`);
    }
    if (isNegativeDecimal(value)) throw new Error(`${path} 必须是非负 Decimal`);
    return value;
  }
  function scenario(input, id, name) {
    const lines = input.items.map((item) => {
      const factor = factorOf(item, id);
      const signed = multiplyDecimal(amountOf(item), factor);
      if (NEGATIVE_KINDS.has(item.kind)) signed.numerator = -signed.numerator;
      return { label: item.label, formula: `${item.amount} × ${decimalToString(factor)}${NEGATIVE_KINDS.has(item.kind) ? "（扣减）" : ""}`, amount: decimalToFixed(signed, 2) };
    });
    if (input.interest) {
      const days = daysBetween(input.interest.start, input.interest.end);
      const principal = interestDecimal(input.interest.principal, "interest.principal");
      const annualRate = interestDecimal(input.interest.annualRate, "interest.annualRate");
      const interest = divideDecimal(
        multiplyDecimal(multiplyDecimal(principal, annualRate), decimalFromInteger(days)),
        decimalFromInteger(365)
      );
      lines.push({ label: "利息", formula: `${input.interest.principal} × ${input.interest.annualRate} × ${days}/365`, amount: decimalToFixed(interest, 2) });
    }
    const total = lines.reduce((sum2, line) => addDecimal(sum2, parseDecimal(line.amount)), ZERO_DECIMAL);
    return { id, name, total: decimalToFixed(total, 2), lines };
  }
  function calculateLoss(input) {
    if (!input || !Array.isArray(input.items)) throw new Error("损失项目必须是数组");
    if (typeof input.currency !== "string" || !input.currency.trim()) throw new Error("损失币种不能为空");
    const itemIds = /* @__PURE__ */ new Set();
    for (const item of input.items) {
      if (!item || typeof item.id !== "string" || !item.id.trim()) throw new Error("损失项目 ID 不能为空");
      if (itemIds.has(item.id)) throw new Error(`损失项目 ID 不能重复：${item.id}`);
      itemIds.add(item.id);
      if (typeof item.label !== "string" || !item.label.trim()) throw new Error(`损失项目 ${item.id} 的名称不能为空`);
      if (!LOSS_ITEM_KINDS.has(item.kind)) throw new Error(`损失项目 ${item.label} 的类型无效`);
      if (!Array.isArray(item.evidenceIds) || item.evidenceIds.some((id) => typeof id !== "string" || !id.trim())) throw new Error(`损失项目 ${item.label} 的 evidenceIds 无效`);
    }
    if (!input.items.length && !input.interest) throw new Error("请至少提供一个损失项目或利息计算项");
    const scenarios = [scenario(input, "best", "最佳情景（不折减可得利益）"), scenario(input, "expected", "预期情景（按现有证据口径）"), scenario(input, "conservative", "保守情景（折减不确定收益）")];
    const warnings = input.items.filter((item) => !item.evidenceIds.length).map((item) => `${item.label}：缺少证据，金额只能作为待核查估算，不能直接计入确定损失。`);
    const expected = scenarios[1];
    return {
      currency: input.currency,
      total: expected.total,
      formula: "直接损失 + 利息/违约金 + 合理维权费用 − 避免的费用 − 减损及其他回收（各项另列证据）",
      scenarios,
      warnings
    };
  }
  function selectLossScenario(loss, scenarioId = "expected") {
    return loss?.scenarios.find((scenario2) => scenario2.id === scenarioId);
  }
  function computeDeadline(input) {
    if (!Number.isInteger(input.offsetDays) || input.offsetDays < 0) throw new Error("期限天数必须是非负整数");
    if (!Number.isInteger(input.extensionDays ?? 0) || (input.extensionDays ?? 0) < 0) throw new Error("延期天数必须是非负整数");
    let cursor = input.start;
    try {
      daysFromIsoDate(cursor);
    } catch {
      throw new Error("期限开始日期无效");
    }
    const holidays = new Set(input.holidays ?? []);
    let remaining = input.offsetDays + (input.extensionDays ?? 0);
    while (remaining > 0) {
      cursor = addDaysToIsoDate(cursor, 1);
      const day = isoWeekday(cursor);
      if (input.mode === "workday" && (day === 0 || day === 6 || holidays.has(cursor))) continue;
      remaining -= 1;
    }
    return {
      id: input.id,
      label: input.label,
      dueDate: cursor,
      explanation: `${input.start} 起，经过 ${input.offsetDays} 个${input.mode === "workday" ? "工作日" : "自然日"}${input.extensionDays ? `，另计延期 ${input.extensionDays} 天` : ""}，排除${input.mode === "workday" ? `周末及指定节假日${holidays.size ? `（${[...holidays].join("、")}）` : ""}` : "无日期"}。仅为计算辅助，最终期限须律师复核。`,
      confirmed: false
    };
  }
  function computePostDecisionDeadlines(inputs) {
    return inputs.map((input) => computeDeadline(input));
  }
  function lossToMarkdown(result) {
    const lines = ["# 损失计算明细", "", `> ${result.formula}`, ""];
    for (const scenario2 of result.scenarios) {
      lines.push(`## ${scenario2.name}`, "", `**合计：${scenario2.total} ${result.currency}**`, "");
      for (const line of scenario2.lines) lines.push(`- ${line.label}：${line.formula} = ${line.amount} ${result.currency}`);
      lines.push("");
    }
    if (result.warnings.length) lines.push("## 待核查", ...result.warnings.map((warning) => `- ${warning}`));
    return lines.join("\n");
  }

  // resources/legal-standards-2026.json
  var legal_standards_2026_default = {
    ruleSetId: "CN-LEGAL-STANDARDS-2026",
    policyVersion: "2026.1",
    jurisdiction: "CN",
    effectiveFrom: "2026-01-01",
    reviewStatus: "reference-baseline",
    lprReference: [
      { effectiveDate: "2024-02-20", oneYearPct: 3.45, overFiveYearPct: 3.95 },
      { effectiveDate: "2024-07-22", oneYearPct: 3.35, overFiveYearPct: 3.85 },
      { effectiveDate: "2024-10-21", oneYearPct: 3.1, overFiveYearPct: 3.6 },
      { effectiveDate: "2025-05-20", oneYearPct: 3, overFiveYearPct: 3.5 }
    ],
    note: "以上为历史基准快照；正式出具律师意见或诉讼文书前必须以全国银行间同业拆借中心当期公告与国家法律法规数据库现行文本复核。",
    statutoryCaps: {
      privateLendingMultiplier: 4,
      penaltyExcessRatioPct: 130,
      enforcementDoubleInterestDailyRate: 175e-6,
      preservationFeeCapCny: 5e3,
      laborHighSalaryMultiplier: 3,
      laborHighSalaryCapYears: 12,
      doubleWageMaxMonths: 11
    },
    playbookArchetypes: [
      "sales-purchase",
      "tech-development",
      "saas-subscription",
      "lease",
      "labor"
    ]
  };

  // src/contractPlaybookAndConflicts.ts
  var PLAYBOOK_RULES = {
    "sales-purchase": [
      { id: "sp-acceptance", clauseTopic: "验收异议期", stance: "buyer", severity: "high", detectRegex: /验收|异议期|质检/, riskIfMissing: "未明确到货验收与隐蔽瑕疵异议期，买方易丧失质量追责权利。", redlineTemplate: "买方于到货后15个工作日内完成初步验收；隐蔽质量瑕疵异议期为交付后12个月（不受初验合格免责限制）。", legalBasis: "《民法典》第620–621条" },
      { id: "sp-title-risk", clauseTopic: "所有权与风险转移", stance: "both", severity: "high", detectRegex: /风险转移|所有权|毁损灭失/, riskIfMissing: "标的物毁损灭失风险转移节点不清。", redlineTemplate: "标的物毁损、灭失风险自卖方完成合同约定地点交付并由买方签收时转移至买方。", legalBasis: "《民法典》第604条" },
      { id: "sp-liability-cap", clauseTopic: "违约金与责任上限", stance: "seller", severity: "high", detectRegex: /责任上限|最高不超过|违约金.*%/, riskIfMissing: "缺乏违约赔偿上限，卖方可能面临远超合同金额的间接损失敞口。", redlineTemplate: "除故意、重大过失及人身伤害外，卖方累计违约赔偿责任以本合同已收款总额100%为限，不包含间接损失。", legalBasis: "《民法典》第584–585条" },
      { id: "sp-dispute", clauseTopic: "明确唯一争议解决", stance: "both", severity: "high", detectRegex: /仲裁委员会|人民法院/, riskIfMissing: "缺少合法有效的管辖法院或唯一仲裁条款，或存在“或裁或审”无效风险。", redlineTemplate: "因本合同引发的争议，提交【明确唯一】仲裁委员会按届时有效规则仲裁（或由合同履行地/原告住所地人民法院管辖，二者严禁并列）。", legalBasis: "《仲裁法》第16条 / 《民诉法》第35条" }
    ],
    "tech-development": [
      { id: "td-ip", clauseTopic: "委托开发知识产权归属", stance: "buyer", severity: "high", detectRegex: /知识产权归|专利申请权归|著作权归|归委托方/, riskIfMissing: "《民法典》第859条默认未约定时专利申请权归研究开发人（乙方）！", redlineTemplate: "本项目产生的所有源代码、文档、技术秘密及专利申请权均归委托方（甲方）独占享有；受托方背景知识产权仅授予甲方永久免费实施许可。", legalBasis: "《民法典》第859条" },
      { id: "td-source", clauseTopic: "源码与文档交付义务", stance: "buyer", severity: "high", detectRegex: /源代码|源码|架构文档|部署手册/, riskIfMissing: "只交付可执行文件将导致后期无法自主维护与二次开发。", redlineTemplate: "每阶段里程碑验收须同步交付完整无混淆源代码、编译脚本、数据库结构及运维部署文档。", legalBasis: "《民法典》第843条" },
      { id: "td-bg-ip", clauseTopic: "背景知识产权保留", stance: "seller", severity: "high", detectRegex: /背景知识产权|已有技术|预存工具/, riskIfMissing: "未剥离自有底层框架/工具库，可能被解释为随项目一并转让。", redlineTemplate: "受托方在合同签署前已拥有的通用组件与工具库属背景知识产权，权属仍归受托方，仅向委托方授予本系统范围内非排他许可。", legalBasis: "《民法典》第859条" },
      { id: "td-deemed-accept", clauseTopic: "默示验收防陷阱", stance: "seller", severity: "medium", detectRegex: /视为验收|默示合格|逾期未反馈/, riskIfMissing: "甲方无限期拖延验收会导致尾款无法回款。", redlineTemplate: "受托方提交交付物后10个工作日内，委托方未出具具体书面缺陷清单的，视为验收合格。", legalBasis: "《民法典》第509条" }
    ],
    "saas-subscription": [
      { id: "sa-sla", clauseTopic: "SLA 可用性与赔付", stance: "buyer", severity: "high", detectRegex: /SLA|可用性|99\.\d%|服务等级/, riskIfMissing: "缺乏量化停机赔付与持续不可用解约权。", redlineTemplate: "服务月度可用率不低于99.9%；连续故障超24小时或季度达标率低于99%，客户有权按比例抵扣费用或无责解除并退还剩余预付款。", legalBasis: "《民法典》第563条" },
      { id: "sa-data", clauseTopic: "数据所有权与退场导出", stance: "buyer", severity: "high", detectRegex: /数据导出|数据归属|数据删除|个人信息/, riskIfMissing: "合同终止后数据被锁死或违规留存。", redlineTemplate: "客户数据归客户所有；合同终止后30日内供应商应免费提供标准格式（CSV/JSON）全量导出，并于客户确认后15日内彻底删除并出具证明。", legalBasis: "《个人信息保护法》 / 《数据安全法》" },
      { id: "sa-cap", clauseTopic: "年度订阅费责任封顶", stance: "seller", severity: "high", detectRegex: /过去12个月|责任上限|累计赔偿/, riskIfMissing: "云服务中断或数据争议易产生无上限索赔敞口。", redlineTemplate: "双方在本协议项下累计赔偿责任上限为争议发生前12个月内客户实际支付的订阅费用总额。", legalBasis: "《民法典》第584条" }
    ],
    lease: [
      { id: "ls-sublease", clauseTopic: "转租权与解除条件", stance: "both", severity: "medium", detectRegex: /转租|分租/, riskIfMissing: "擅自转租易触发出租人法定解除权。", redlineTemplate: "未经出租人书面同意不得转租；关联公司共享办公除外但承租人仍承担全部连带责任。", legalBasis: "《民法典》第716条" },
      { id: "ls-deposit", clauseTopic: "押金退还时限", stance: "buyer", severity: "high", detectRegex: /押金|保证金.*退还/, riskIfMissing: "未明确退租后押金退还期限与逾期利息。", redlineTemplate: "交房验收合格后15个工作日内无息全额退还押金；逾期按日万分之五支付违约金。", legalBasis: "《民法典》第577条" },
      { id: "ls-restore", clauseTopic: "装修折价与恢复原状", stance: "both", severity: "medium", detectRegex: /恢复原状|装修|添附/, riskIfMissing: "退租时易就不可移动装修归属与拆除费用产生争议。", redlineTemplate: "合同到期不续租时，除双方另行确认留用外，承租人按交付时现状移交，正常损耗除外。", legalBasis: "《民法典》第715条" }
    ],
    labor: [
      { id: "lb-noncompete", clauseTopic: "竞业限制补偿金", stance: "both", severity: "high", detectRegex: /竞业限制|补偿金/, riskIfMissing: "约定竞业限制但未约定经济补偿，或逾期3个月未付可致劳动者请求解除。", redlineTemplate: "竞业限制期不超过2年，按月支付离职前12个月平均工资的30%作为经济补偿，且不低于当地最低工资标准。", legalBasis: "《劳动合同法》第23–24条" },
      { id: "lb-probation", clauseTopic: "试用期期限与工资红线", stance: "both", severity: "high", detectRegex: /试用期/, riskIfMissing: "试用期超法定期限或工资低于转正工资80%属于违法约定。", redlineTemplate: "3年以上固定期限合同试用期≤6个月；试用期工资不得低于同岗位最低档或约定工资的80%且不低于当地最低工资。", legalBasis: "《劳动合同法》第19–20条" },
      { id: "lb-ip", clauseTopic: "职务发明与作品归属", stance: "seller", severity: "medium", detectRegex: /职务发明|职务作品|保密/, riskIfMissing: "缺乏清晰保密与职务成果权属确认。", redlineTemplate: "履行本职工作或主要利用公司物质技术条件完成的发明创造/软件作品属职务成果，专利申请权/著作权归用人单位。", legalBasis: "《专利法》第6条 / 《著作权法》第18条" }
    ]
  };
  function findMatchingClauseSpan(contractText, matcher) {
    const sentences = contractText.split(/[。；;\r\n]+/).map((s) => s.trim()).filter((s) => s.length >= 4);
    const hit = sentences.find((s) => matcher.test(s));
    return hit ? hit.slice(0, 260) : void 0;
  }
  var LEGAL_PLAYBOOK_DISCLAIMER = "本合同立场 Playbook 审查结果基于 CN-LEGAL-STANDARDS-2026 与关键词规则库生成，仅供执业律师人工复核，不构成正式法律意见。";
  function evaluateDualStancePlaybook(input, overlay) {
    const activeVersion = typeof overlay?.policyVersion === "string" && overlay.policyVersion.trim() ? overlay.policyVersion.trim() : legal_standards_2026_default.policyVersion;
    const rules = PLAYBOOK_RULES[input.archetype];
    if (!rules) throw new Error(`不支持的合同类型：${input.archetype}`);
    const text = String(input.contractText ?? "");
    const applicable = rules.filter((r) => r.stance === "both" || r.stance === input.stance);
    const coveredClauses = [];
    const findings = [];
    for (const rule of applicable) {
      if (rule.detectRegex.test(text)) coveredClauses.push(rule.clauseTopic);
      else {
        findings.push({
          ruleId: rule.id,
          clauseTopic: rule.clauseTopic,
          severity: rule.severity,
          status: "missing",
          riskDetail: rule.riskIfMissing,
          redlineTemplate: rule.redlineTemplate,
          legalBasis: rule.legalBasis,
          anchorKind: "missing-insertion"
        });
      }
    }
    const orArbitrationOrCourtDetected = /仲裁/.test(text) && /人民法院|诉讼/.test(text) && /或|或者/.test(text);
    if (orArbitrationOrCourtDetected) {
      const exactClause = findMatchingClauseSpan(text, /仲裁.*(?:人民法院|诉讼)|(?:人民法院|诉讼).*仲裁/);
      findings.unshift({
        ruleId: "invalid-or-arb-or-court",
        clauseTopic: "“或裁或审”无效仲裁条款预警",
        severity: "high",
        status: "warning",
        riskDetail: "文本同时包含仲裁与法院诉讼选择措辞，依据《仲裁法解释》第7条极易被认定为仲裁协议无效！",
        redlineTemplate: "仅保留单一确定途径（例如仅提交XX仲裁委员会仲裁，删除“或向人民法院起诉”）。",
        legalBasis: "《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条",
        anchorKind: exactClause ? "exact-span" : "missing-insertion",
        ...exactClause ? { anchoredOriginalSpan: exactClause } : {}
      });
    }
    const penalty = findings.reduce((sum2, f) => sum2 + (f.severity === "high" ? 25 : 12), 0);
    const readinessScore = Math.max(0, 100 - penalty);
    const stanceLabel = input.stance === "buyer" ? "甲方 / 采购 / 客户 / 委托方" : "乙方 / 供应 / 服务商 / 受托方";
    const reportMarkdown = [
      `## 行业合同双立场 Playbook 审查（${input.archetype} · ${stanceLabel}）`,
      "",
      `- **基准规则包**：${legal_standards_2026_default.ruleSetId} v${activeVersion}`,
      `- **保护完整度评分**：${readinessScore} / 100（命中保护 ${coveredClauses.length}/${applicable.length}，发现缺口/风险 ${findings.length} 项）`,
      "",
      ...findings.length ? [
        "| 严重度 | 条款主题 | 风险说明 | 建议替换红线条款 | 法条锚点 |",
        "|--------|----------|----------|------------------|----------|",
        ...findings.map((f) => `| ${f.severity} | ${f.clauseTopic} | ${f.riskDetail} | ${f.redlineTemplate} | ${f.legalBasis} |`)
      ] : ["- 未检出本立场预设高频缺失项；仍需律师通读全文复核具体商务数字与例外条款。"],
      "",
      `> ${LEGAL_PLAYBOOK_DISCLAIMER}`
    ].join("\n");
    return {
      schemaVersion: 1,
      policyVersion: activeVersion,
      archetype: input.archetype,
      stance: input.stance,
      readinessScore,
      coveredClauses,
      findings,
      orArbitrationOrCourtDetected,
      reportMarkdown,
      disclaimer: LEGAL_PLAYBOOK_DISCLAIMER
    };
  }
  function analyzeMultiContractConflicts(docs) {
    if (!Array.isArray(docs) || docs.length < 2) {
      throw new Error("多合同冲突矩阵至少需要 2 份关联协议");
    }
    const fields = [
      { key: "governingLaw", label: "适用法律", severity: "high", advice: "统一主协议与附件/补充协议的准据法，避免法律适用分裂。" },
      { key: "disputeForum", label: "争议解决机构/管辖地", severity: "high", advice: "必须统一管辖法院或唯一仲裁机构，防止出现“或裁或审”或平行诉讼。" },
      { key: "ipOwner", label: "知识产权归属", severity: "high", advice: "明确主协议与 SOW/委托开发附件中背景 IP 与前景 IP 权属顺位。" },
      { key: "liabilityCapPct", label: "责任上限比例(%)", severity: "high", advice: "消除多份文件之间的赔付封顶冲突，明示除外情形。" },
      { key: "paymentDays", label: "付款账期(天)", severity: "medium", advice: "确认补充协议或订单是否明确替代主协议账期。" },
      { key: "warrantyMonths", label: "质保期(月)", severity: "medium", advice: "统一验收后质保周期及响应义务。" },
      { key: "terminationNoticeDays", label: "单方解除通知期(天)", severity: "medium", advice: "统一解除/不续约通知期限及退费机制。" }
    ];
    const conflicts = [];
    for (const field2 of fields) {
      const present = docs.filter((doc) => doc[field2.key] !== void 0 && doc[field2.key] !== null && String(doc[field2.key]).trim() !== "").map((doc) => ({ docId: doc.docId, title: doc.title, value: String(doc[field2.key]).trim() }));
      const distinct = new Set(present.map((p) => p.value.toLowerCase()));
      if (distinct.size > 1) {
        conflicts.push({ field: field2.label, severity: field2.severity, valuesByDoc: present, recommendation: field2.advice });
      }
    }
    const precedenceClauseMissing = !docs.some((d) => d.hasPrecedenceClause === true);
    const reportMarkdown = [
      `## 多合同条款冲突矩阵（共对比 ${docs.length} 份协议）`,
      "",
      `- **冲突总数**：${conflicts.length} 项 ｜ **文件效力顺位条款（Precedence）**：${precedenceClauseMissing ? "⚠️ 缺失（强烈建议补充）" : "已约定"}`,
      "",
      ...conflicts.length ? [
        "| 严重度 | 冲突维度 | 各文件约定 | 修正建议 |",
        "|--------|----------|------------|----------|",
        ...conflicts.map((c) => `| ${c.severity} | ${c.field} | ${c.valuesByDoc.map((v) => `${v.docId}:${v.value}`).join(" vs ")} | ${c.recommendation} |`)
      ] : ["- 所录入结构化核心条款未见明显冲突。"],
      "",
      `> ${LEGAL_PLAYBOOK_DISCLAIMER}`
    ].join("\n");
    return { schemaVersion: 1, docCount: docs.length, precedenceClauseMissing, conflicts, reportMarkdown, disclaimer: LEGAL_PLAYBOOK_DISCLAIMER };
  }
  function lookupLegalStandards(overlay) {
    if (!overlay || typeof overlay !== "object") {
      return { schemaVersion: 1, overlayApplied: false, ...legal_standards_2026_default };
    }
    return {
      schemaVersion: 1,
      overlayApplied: true,
      ...legal_standards_2026_default,
      policyVersion: typeof overlay.policyVersion === "string" && overlay.policyVersion.trim() ? overlay.policyVersion.trim() : legal_standards_2026_default.policyVersion,
      lprReference: Array.isArray(overlay.lprReference) && overlay.lprReference.length ? overlay.lprReference : legal_standards_2026_default.lprReference,
      statutoryCaps: overlay.caps && typeof overlay.caps === "object" ? { ...legal_standards_2026_default.statutoryCaps, ...overlay.caps } : legal_standards_2026_default.statutoryCaps
    };
  }

  // src/factTimelineSvg.ts
  function escapeXml(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  }
  function buildFactTimelineSvg(input) {
    if (!Array.isArray(input.events) || input.events.length === 0) {
      throw new Error("案件事实时间轴至少需要 1 个事件节点");
    }
    const title = input.title?.trim() || "案件关键事实时间轴";
    const events = input.events.map((e, i) => ({
      ...e,
      id: e.id?.trim() || `E${i + 1}`,
      date: String(e.date ?? "").trim(),
      actor: String(e.actor ?? "").trim() || "未注明主体",
      summary: String(e.summary ?? "").trim()
    })).sort((a, b) => a.date.localeCompare(b.date));
    const conflicts = [];
    const byDate = /* @__PURE__ */ new Map();
    for (const ev of events) {
      const bucket = byDate.get(ev.date) ?? [];
      bucket.push(ev);
      byDate.set(ev.date, bucket);
      if (ev.conflictTag) {
        conflicts.push({ date: ev.date, summary: `${ev.id} 显式冲突标记：${ev.conflictTag}` });
      }
    }
    for (const [date, list] of byDate.entries()) {
      const amounts = new Set(list.filter((x) => typeof x.amount === "number").map((x) => x.amount));
      if (amounts.size > 1) {
        conflicts.push({
          date,
          summary: `同日金额口径冲突（${[...amounts].join(" vs ")}）`
        });
      }
    }
    const rowH = 68;
    const topPad = 56;
    const height = topPad + events.length * rowH + 28;
    const width = 760;
    const conflictDates = new Set(conflicts.map((c) => c.date));
    const nodes = events.map((ev, idx) => {
      const y = topPad + idx * rowH;
      const isConflict = Boolean(ev.conflictTag) || conflictDates.has(ev.date);
      const fill = isConflict ? "#dc2626" : "#0284c7";
      const boxStroke = isConflict ? "#fca5a5" : "#cbd5e1";
      const boxFill = isConflict ? "#fef2f2" : "#f8fafc";
      const label = `${ev.actor}${typeof ev.amount === "number" ? ` · ¥${ev.amount.toLocaleString("en-US")}` : ""}${ev.source ? ` [${ev.source}]` : ""}`;
      return [
        `<text x="16" y="${y + 4}" font-size="11" font-family="system-ui, sans-serif" font-weight="600" fill="#334155">${escapeXml(ev.date)}</text>`,
        `<circle cx="118" cy="${y}" r="6" fill="${fill}"/>`,
        `<rect x="138" y="${y - 20}" width="600" height="48" rx="8" fill="${boxFill}" stroke="${boxStroke}" stroke-width="1"/>`,
        `<text x="150" y="${y - 3}" font-size="11" font-family="system-ui, sans-serif" font-weight="600" fill="#0f172a">${escapeXml(label.slice(0, 72))}</text>`,
        `<text x="150" y="${y + 16}" font-size="11" font-family="system-ui, sans-serif" fill="#475569">${escapeXml(ev.summary.slice(0, 68))}</text>`
      ].join("");
    }).join("\n  ");
    const timelineSvg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
      `  <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" rx="12"/>`,
      `  <text x="16" y="28" font-size="15" font-family="system-ui, sans-serif" font-weight="700" fill="#0f172a">${escapeXml(title)}</text>`,
      `  <line x1="118" y1="${topPad - 12}" x2="118" y2="${topPad + (events.length - 1) * rowH + 12}" stroke="#cbd5e1" stroke-width="2"/>`,
      `  ${nodes}`,
      `</svg>`
    ].join("\n");
    const reportMarkdown = [
      `## ${title}（共 ${events.length} 节点，冲突 ${conflicts.length} 处）`,
      "",
      ...conflicts.length ? ["### 矛盾与口径冲突预警", ...conflicts.map((c) => `- ⚠️ **${c.date}**：${c.summary}`), ""] : [],
      "| 日期 | 主体 | 事实摘要 | 金额 | 来源 |",
      "|------|------|----------|-----:|------|",
      ...events.map((e) => `| ${e.date} | ${e.actor} | ${e.summary} | ${typeof e.amount === "number" ? e.amount : "-"} | ${e.source ?? "-"} |`)
    ].join("\n");
    return {
      schemaVersion: 1,
      title,
      eventCount: events.length,
      conflicts,
      events,
      timelineSvg,
      reportMarkdown
    };
  }

  // src/shared/calcUtils.ts
  function round2(v) {
    return Math.round((v + Number.EPSILON) * 100) / 100;
  }
  function parseIsoDate(raw, label = "日期") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? "").trim());
    if (!m) throw new Error(`${label} 必须为 YYYY-MM-DD 格式：${raw}`);
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (Number.isNaN(d.getTime())) throw new Error(`${label} 无效日期：${raw}`);
    return d;
  }

  // src/disputePro.ts
  var REPEALED_LAW_MAP = [
    { name: "《合同法》", regex: /合同法/, replacement: "《中华人民共和国民法典》第三编合同编（第463–988条）", repealedDate: "2021-01-01" },
    { name: "《担保法》", regex: /担保法/, replacement: "《中华人民共和国民法典》物权编担保物权/合同编保证合同 + 担保制度司法解释", repealedDate: "2021-01-01" },
    { name: "《物权法》", regex: /物权法/, replacement: "《中华人民共和国民法典》第二编物权编（第205–462条）", repealedDate: "2021-01-01" },
    { name: "《侵权责任法》", regex: /侵权责任法/, replacement: "《中华人民共和国民法典》第七编侵权责任编（第1164–1258条）", repealedDate: "2021-01-01" },
    { name: "《婚姻法》", regex: /婚姻法/, replacement: "《中华人民共和国民法典》第五编婚姻家庭编", repealedDate: "2021-01-01" },
    { name: "《继承法》", regex: /继承法/, replacement: "《中华人民共和国民法典》第六编继承编", repealedDate: "2021-01-01" },
    { name: "《民法通则》", regex: /民法通则/, replacement: "《中华人民共和国民法典》第一编总则编", repealedDate: "2021-01-01" },
    { name: "《民法总则》", regex: /民法总则/, replacement: "《中华人民共和国民法典》第一编总则编", repealedDate: "2021-01-01" },
    { name: "《收养法》", regex: /收养法/, replacement: "《中华人民共和国民法典》第五编婚姻家庭编第五章收养", repealedDate: "2021-01-01" }
  ];
  var DISPUTE_DISCLAIMER = "本法条效力核查、执行分配瀑布与构成要件举证矩阵仅供执业律师复核参考；正式递交文书前须以国家法律法规数据库现行文本为准。";
  function auditRepealedStatutesAndCitations(text) {
    const source = String(text ?? "");
    const repealedHits = REPEALED_LAW_MAP.filter((entry) => entry.regex.test(source)).map(({ name, repealedDate, replacement }) => ({ lawName: name, repealedDate, replacement }));
    const articles = source.match(/第[零一二三四五六七八九十百千万\d]+条/g) ?? [];
    const reportMarkdown = [
      `## 法律引用与废止法条扫描报告`,
      "",
      `- **扫描状态**：${repealedHits.length === 0 ? "✅ 未检出已废止旧法引用" : `⚠️ 检出 ${repealedHits.length} 处已废止旧法引用（2021年1月1日民法典施行后已失效）`}`,
      `- **识别条文数**：${articles.length} 处`,
      ...repealedHits.length ? [
        "",
        "| 已废止旧法 | 废止日期 | 建议替代现行法律 |",
        "|------------|----------|------------------|",
        ...repealedHits.map((h) => `| ${h.lawName} | ${h.repealedDate} | ${h.replacement} |`)
      ] : [],
      "",
      `> ${DISPUTE_DISCLAIMER}`
    ].join("\n");
    return { schemaVersion: 1, passed: repealedHits.length === 0, repealedHits, citedArticlesCount: articles.length, reportMarkdown, disclaimer: DISPUTE_DISCLAIMER };
  }
  function calcEnforcementFee(amount) {
    if (amount <= 0) return 0;
    if (amount <= 1e4) return 50;
    if (amount <= 5e5) return round2(amount * 0.015 - 100);
    if (amount <= 5e6) return round2(amount * 0.01 + 2400);
    if (amount <= 1e7) return round2(amount * 5e-3 + 27400);
    return round2(amount * 1e-3 + 67400);
  }
  function calculateEnforcementWaterfall(input) {
    let remaining = Math.max(0, input.recoverablePoolCny);
    const allocate = (priority, tier, claimedRaw) => {
      const claimed = Math.max(0, claimedRaw);
      const paid = round2(Math.min(remaining, claimed));
      remaining = round2(remaining - paid);
      return { priority, tier, claimed: round2(claimed), paid, recoveryPct: claimed > 0 ? round2(paid / claimed * 100) : 100 };
    };
    const t1 = allocate(1, "担保物权优先受偿（抵押/质押/留置）", input.securedClaimCny);
    const t2 = allocate(2, "职工工资与社会保险费用", input.employeeWagesAndSocialCny);
    const t3 = allocate(3, "所欠税款", input.taxClaimsCny);
    const ordinaryTotal = input.ordinaryClaims.reduce((s, c) => s + Math.max(0, c.amountCny), 0);
    const t4 = allocate(4, "普通无担保债权（按比例受偿）", ordinaryTotal);
    const ordinaryRatio = ordinaryTotal > 0 ? t4.paid / ordinaryTotal : 0;
    const ordinaryDistribution = input.ordinaryClaims.map((c) => {
      const claimed = round2(Math.max(0, c.amountCny));
      const paid = round2(claimed * ordinaryRatio);
      return { creditor: c.creditor, claimed, paid, recoveryPct: claimed > 0 ? round2(paid / claimed * 100) : 0 };
    });
    const totalClaim = input.securedClaimCny + input.employeeWagesAndSocialCny + input.taxClaimsCny + ordinaryTotal;
    const enforcementFeeCny = calcEnforcementFee(totalClaim);
    const art264DoubleInterestCny = round2(
      Math.max(0, input.overduePrincipalCny ?? 0) * Math.max(0, input.overdueDays ?? 0) * 175e-6
    );
    const reportMarkdown = [
      `## 强制执行分配瀑布与迟延履行利息测算：${input.caseTitle}`,
      "",
      `- **可供分配资产池**：¥${round2(input.recoverablePoolCny).toFixed(2)} ｜ **阶梯执行费**：¥${enforcementFeeCny.toFixed(2)} ｜ **民诉法第264条加倍利息（日万分之1.75）**：¥${art264DoubleInterestCny.toFixed(2)}`,
      "",
      "| 顺位 | 债权类别 | 申报额 | 实收额 | 清偿率% |",
      "|------|----------|-------:|-------:|--------:|",
      ...[t1, t2, t3, t4].map((t) => `| ${t.priority} | ${t.tier} | ${t.claimed.toFixed(2)} | ${t.paid.toFixed(2)} | ${t.recoveryPct.toFixed(2)}% |`),
      "",
      `> ${DISPUTE_DISCLAIMER}`
    ].join("\n");
    return {
      schemaVersion: 1,
      caseTitle: input.caseTitle,
      recoverablePoolCny: round2(input.recoverablePoolCny),
      tiers: [t1, t2, t3, t4],
      ordinaryDistribution,
      enforcementFeeCny,
      art264DoubleInterestCny,
      reportMarkdown,
      disclaimer: DISPUTE_DISCLAIMER
    };
  }
  function buildProofElementMatrix(elements) {
    if (!Array.isArray(elements) || elements.length === 0) throw new Error("构成要件举证矩阵至少需要 1 项要件");
    const fatalGapIds = [];
    let coveredCount = 0;
    const rows = elements.map((el) => {
      if (!el.supportingEvidenceIds?.length) {
        fatalGapIds.push(el.elementId);
        return { elementId: el.elementId, elementName: el.elementName, burdenOwner: el.burdenOwner, status: "fatal-gap", action: "🚨 致命断点：立即申请证据保全/调查令或补充原始书证" };
      }
      coveredCount += 1;
      if (el.hasRebuttal) {
        return { elementId: el.elementId, elementName: el.elementName, burdenOwner: el.burdenOwner, status: "contested", action: "准备质证反驳意见、补强印证证据或申请鉴定" };
      }
      return { elementId: el.elementId, elementName: el.elementName, burdenOwner: el.burdenOwner, status: "supported", action: "要件已覆盖，庭前核对原件与证据编号" };
    });
    const winReadinessPct = Math.round(coveredCount / elements.length * 100);
    const reportMarkdown = [
      `## 构成要件与举证责任断点矩阵（要件覆盖率 ${winReadinessPct}%）`,
      "",
      "| 要件ID | 构成要件 | 举证责任 | 状态 | 行动建议 |",
      "|--------|----------|----------|------|----------|",
      ...rows.map((r) => `| ${r.elementId} | ${r.elementName} | ${r.burdenOwner} | ${r.status} | ${r.action} |`),
      "",
      `> ${DISPUTE_DISCLAIMER}`
    ].join("\n");
    return { schemaVersion: 1, totalElements: elements.length, coveredCount, fatalGapIds, winReadinessPct, rows, reportMarkdown, disclaimer: DISPUTE_DISCLAIMER };
  }

  // src/legalPro/drafting.ts
  function sourceRef(index, item) {
    return `[证据${index + 1}] ${item.source.ref}，${item.source.path}`;
  }
  function factsAndPositions(input) {
    return input.issues.map((issue2) => `争议焦点：${issue2.question}
原告方观点：${issue2.positions.claimant}
被告方观点：${issue2.positions.respondent}`).join("\n\n");
  }
  function evidenceText(input) {
    return input.evidence.map((item, index) => `${sourceRef(index, item)}：${item.source.excerpt}（证明目的：${item.purpose || item.factId}）`).join("\n");
  }
  function authorityText(input) {
    return (input.authorities ?? []).map((authority) => `${authority.law}${authority.article}：“${authority.quotedText}”（${authority.sourceUri}，${authority.status}）`).join("\n");
  }
  function claimsText(input) {
    const selected = selectLossScenario(input.loss, input.lossScenarioId);
    if (!input.loss || !selected) return "【诉讼请求及金额待核查】";
    return `1. 请求判令被告赔偿各项损失暂计 ${selected.total} ${input.loss.currency}（${selected.name}，仅为用户主张和材料支持暂计，具体构成以所附计算明细为准，不代表法院支持或已递交）；
2. 请求判令被告承担本案诉讼费用。`;
  }
  function draftContent(input) {
    const claims = claimsText(input);
    const facts = factsAndPositions(input);
    const evidence = evidenceText(input);
    const authorities = authorityText(input);
    const court = input.court?.trim() || "【管辖法院待核查】";
    switch (input.kind) {
      case "civil-complaint":
        return {
          title: "民事起诉状",
          content: `民事起诉状

原告：${input.claimant}
被告：${input.respondent}

诉讼请求：
${claims}

事实与理由：
${facts}

法律依据（核查状态随文保留）：
${authorities || "【待补充官方法律依据】"}

证据及来源：
${evidence || "【待补充证据】"}

此致
${court}

具状人：【待签署】
日期：【待填写】

附：主体、管辖、时效、诉讼请求金额、证据编号及法条均须律师复核。`
        };
      case "defense":
        return {
          title: "民事答辩状",
          content: `民事答辩状

答辩人：${input.respondent}
被答辩人：${input.claimant}

答辩意见：
${input.issues.map((issue2) => `就“${issue2.question}”，答辩意见为：${issue2.positions.respondent}`).join("\n")}

对原告诉讼请求的意见：
${claims}

事实与理由：
${facts}

证据及质证线索：
${evidence || "【待补充证据】"}

此致
${court}

答辩人：【待签署】
日期：【待填写】`
        };
      case "agency-statement":
        return {
          title: "代理词",
          content: `代理词

审判长、审判员：

代理人就 ${input.matterName} 一案，依据现有材料发表如下代理意见：

一、双方主张与争议焦点
${facts}

二、构成要件与证明责任
${input.issues.flatMap((issue2) => issue2.paths.flatMap((path) => path.elements.map((element) => `${element.title}：${element.rule}；证明责任：${element.burdenHolder}；待证事实：${element.factsToProve.join("；")}`))).join("\n")}

三、证据与法律依据
${evidence || "【待补充证据】"}
${authorities || "【待补充官方法律依据】"}

四、诉讼请求及损失计算
${claims}

以上意见仅供法庭参考，最终代理意见以承办律师审核签发版本为准。`
        };
      case "evidence-list":
        return {
          title: "证据清单",
          content: `证据清单

案件：${input.matterName}
提交方：【待填写】

${evidence || "【待补充证据】"}

说明：每份证据均应核对原件、形成时间、取得方式、证明目的及证据编号；未经复核材料不得直接作为确定事实依据。`
        };
      case "cross-examination":
        return {
          title: "质证意见",
          content: `质证意见

案件：${input.matterName}

${input.evidence.map((item, index) => `${sourceRef(index, item)}
一、真实性：${item.authenticity ?? "待核查"}；文件哈希：${item.fileHash || "未固定"}；转写版本：${item.transcriptVersion || "不适用或未提供"}。
二、关联性：${item.support}，证明目的：${item.purpose || item.factId}。
三、合法性：${item.legality ?? "待核查"}；取得时间：${item.acquiredAt || "未提供"}。
四、证明力：${item.status === "verified" ? "已经人工复核，但仍需结合全案证据判断" : "未经复核或存在相反材料，不宜单独作为确定事实依据"}。
五、原文：${item.source.excerpt}`).join("\n\n") || "【待补充证据】"}

复核要求：对录音及电子数据应同时审查原始载体、形成过程、完整性和转写修订记录。`
        };
      case "preservation":
        return {
          title: "证据保全申请书",
          content: `证据保全申请书

申请人：${input.claimant}
被申请保全证据所在案件：${input.matterName}

申请事项：申请对以下证据采取保全措施：
${evidence || "【待明确保全对象】"}

事实与理由：
${facts}

保全必要性及紧迫性：【请结合证据易灭失、难以取得或后续难以复原的具体情况补充】

拟保全方式：【公证保全/诉讼保全/其他，由律师核查】

此致
${court}

申请人：【待签署】
日期：【待填写】`
        };
      case "investigation":
        return {
          title: "调查取证申请书",
          content: `调查取证申请书

申请人：${input.claimant}
被申请调查事项所属案件：${input.matterName}

申请调查收集的证据：
${buildCaseAnalysis(input.issues, input.evidence).gaps.filter((gap) => gap.kind === "missing-evidence").flatMap((gap) => gap.evidenceIds).join("、") || "【待明确需要调查的证据】"}

拟证明事实：
${facts}

申请人无法自行取得的理由：【请说明证据由对方、第三方或有关机关掌握，以及自行调取不能的具体原因】

此致
${court}

申请人：【待签署】
日期：【待填写】`
        };
      case "memo":
        return {
          title: "律师诉前工作底稿",
          content: `${analysisToMarkdown(buildCaseAnalysis(input.issues, input.evidence))}

${input.loss ? lossToMarkdown(input.loss) : "## 损失计算\n\n【待补充损失项目及证据】"}

## 法律依据
${authorities || "【待补充官方法律依据】"}

## 文书复核清单
- [ ] 当事人及送达信息已核验
- [ ] 管辖、时效和程序期限已复核
- [ ] 每项诉讼请求均有构成要件与证据对应
- [ ] 相反证据与不利事实已正面分析
- [ ] 金额计算与证据逐项对应
- [ ] 承办律师已审核签发`
        };
    }
  }
  function evaluateDraft(input) {
    const issues = [];
    if (!input.claimant.trim()) issues.push({ code: "missing-party", message: "原告/申请人身份信息缺失", severity: "error" });
    if (!input.respondent.trim()) issues.push({ code: "missing-party", message: "被告/相对方身份信息缺失", severity: "error" });
    if (!input.court?.trim()) issues.push({ code: "missing-court", message: "管辖法院仍为占位符，必须人工核查", severity: "review" });
    const selected = selectLossScenario(input.loss, input.lossScenarioId);
    if (input.claimedAmount && selected && input.claimedAmount.replace(/[,，\s]/g, "") !== selected.total) issues.push({ code: "amount-mismatch", message: `诉讼请求金额 ${input.claimedAmount} 与${selected.name}计算明细 ${selected.total} 不一致`, severity: "error" });
    for (const warning of input.loss?.warnings ?? []) issues.push({ code: "unsupported-amount", message: warning, severity: "review" });
    for (const authority of input.authorities ?? []) {
      if (authority.status === "invalid") issues.push({ code: "invalid-authority", message: `${authority.law}${authority.article}：${authority.error || "依据无效或已失效"}`, severity: "error" });
      else if (authority.status !== "official-verified") issues.push({ code: "unverified-authority", message: `${authority.law}${authority.article} 尚未完成官方在线核验`, severity: "review" });
    }
    for (const item of input.evidence) {
      if (!item.source.path.trim() || !item.source.excerpt.trim()) issues.push({ code: "missing-evidence-source", message: `${item.id} 缺少来源路径或原文摘录`, severity: "error" });
      if (item.status !== "verified") issues.push({ code: "unverified-fact", message: `${item.id} 尚未人工复核，不能写成确定事实`, severity: "review" });
    }
    if (!input.evidence.length) issues.push({ code: "placeholder-review", message: "尚未提供证据，文书只能作为占位草稿", severity: "review" });
    return issues;
  }
  function generateLegalDraft(input) {
    if (!input.matterName.trim()) throw new Error("案件名称不能为空");
    const draft = draftContent(input);
    return { id: `${input.kind}-${input.matterName}`, kind: input.kind, title: draft.title, content: draft.content, issues: evaluateDraft(input) };
  }
  function createLegalWorkPackage(input) {
    const draft = generateLegalDraft(input);
    const qa = draft.issues.length ? `

## 导出前 QA
${draft.issues.map((issue2) => `- [${issue2.severity === "error" ? "错误" : "待复核"}] ${issue2.message}`).join("\n")}` : "\n\n## 导出前 QA\n未发现当前规则覆盖的错误，仍须承办律师复核。";
    return { draft, json: JSON.stringify({ matterName: input.matterName, kind: input.kind, draft }, null, 2), markdown: `${draft.content}${qa}` };
  }

  // src/shared/url.ts
  function parseAbsoluteUrl(value) {
    if (!value || value.length > 8192 || /[\s\u0000-\u0020\\<>]/.test(value)) return void 0;
    const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^\/?#]+)(?:[/?#]|$)/.exec(value);
    if (!match) return void 0;
    const authority = match[2];
    if (authority.includes("@")) return void 0;
    let hostname;
    let port = "";
    if (authority.startsWith("[")) {
      const end = authority.indexOf("]");
      if (end < 0) return void 0;
      hostname = authority.slice(0, end + 1);
      port = authority.slice(end + 1);
    } else {
      const colon = authority.lastIndexOf(":");
      hostname = colon >= 0 ? authority.slice(0, colon) : authority;
      port = colon >= 0 ? authority.slice(colon) : "";
    }
    if (!hostname || !/^[A-Za-z0-9.:[\]-]+$/.test(hostname) || hostname.endsWith(".")) return void 0;
    if (port && !/^:\d{1,5}$/.test(port)) return void 0;
    if (port && (Number(port.slice(1)) < 1 || Number(port.slice(1)) > 65535)) return void 0;
    return { protocol: `${match[1].toLowerCase()}:`, hostname: hostname.toLowerCase() };
  }
  function isAbsoluteUri(value) {
    return /^[A-Za-z][A-Za-z0-9+.-]*:[^\s\u0000-\u0020<>]+$/.test(value);
  }

  // src/legalPro/research.ts
  var LEGAL_AUTHORITIES = [
    {
      id: "civil-code-577",
      law: "中华人民共和国民法典",
      article: "第五百七十七条",
      quotedText: "当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。",
      sourceUri: "https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8",
      effectiveDate: "2021-01-01",
      kind: "statute",
      status: "official-pending"
    },
    {
      id: "civil-code-584",
      law: "中华人民共和国民法典",
      article: "第五百八十四条",
      quotedText: "损失赔偿额应当相当于因违约所造成的损失，包括合同履行后可以获得的利益；但是，不得超过违约一方订立合同时预见到或者应当预见到的因违约可能造成的损失",
      sourceUri: "https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8",
      effectiveDate: "2021-01-01",
      kind: "statute",
      status: "official-pending"
    }
  ];
  var CONTRACT_PLAYBOOKS = [
    {
      id: "equipment-sale",
      name: "设备买卖合同",
      description: "重点核查技术标准、验收、质量异议、维修更换、减价解除、质保金与损失证据。",
      checks: [
        { id: "quality-standard", title: "技术标准与验收方式", focus: "核对设备规格、测试指标、验收程序和未验收不等于质量合格的证据边界。", risk: "high", keywords: ["质量", "技术", "验收", "设备", "标准"], evidencePrompt: "技术协议、验收单、检测报告、性能测试记录" },
        { id: "quality-objection", title: "质量异议期限与通知", focus: "识别首次异议时间、通知方式、合理期间及对方是否实际收到。", risk: "high", keywords: ["异议", "通知", "期限", "质量"], evidencePrompt: "录音、聊天、邮件、函件和送达记录" },
        { id: "repair-remedies", title: "维修、更换、减价与解除", focus: "比较救济方式的成本、可行性及合同解除条件，不自动推荐解除。", risk: "high", keywords: ["维修", "更换", "减价", "解除", "退货", "违约"], evidencePrompt: "维修记录、报价、付款凭证、替代采购及减损材料" },
        { id: "payment-warranty", title: "付款节点与质保金", focus: "核对预付款、验收款、质保金比例、扣款条件和利息起算。", risk: "medium", keywords: ["付款", "质保金", "金额", "价款", "支付"], evidencePrompt: "付款回单、发票、质保金条款和催收记录" }
      ]
    },
    {
      id: "construction",
      name: "建设工程合同",
      description: "重点核查工程量、签证、工期、结算、质量责任和索赔。",
      checks: [
        { id: "quantity-visa", title: "工程量与签证变更", focus: "核对变更指令、工程量确认、签证权限和价格调整依据。", risk: "high", keywords: ["工程量", "签证", "变更", "金额"], evidencePrompt: "变更单、签证、施工日志和结算书" },
        { id: "schedule", title: "工期与顺延责任", focus: "核对开工、竣工、顺延事由、通知及关键路径。", risk: "high", keywords: ["工期", "延期", "顺延", "日期", "交付"], evidencePrompt: "进度计划、监理记录、天气或设计变更材料" },
        { id: "construction-quality", title: "工程质量与结算", focus: "区分质量修复、竣工验收与付款条件，避免将未结算金额直接视为确定损失。", risk: "high", keywords: ["质量", "验收", "结算", "付款"], evidencePrompt: "验收记录、修复费用、结算审核和付款回单" }
      ]
    },
    {
      id: "software",
      name: "软件开发合同",
      description: "重点核查需求变更、验收、知识产权、源代码交付和维护。",
      checks: [
        { id: "requirements", title: "需求范围与变更管理", focus: "核对需求基线、变更确认和额外工作量是否可计价。", risk: "high", keywords: ["需求", "变更", "功能", "验收"], evidencePrompt: "需求文档、变更单、会议纪要和测试记录" },
        { id: "ip-source", title: "知识产权与源代码交付", focus: "核查既有组件、定制成果、开源许可和源代码交付范围。", risk: "high", keywords: ["知识产权", "源代码", "著作权", "许可"], evidencePrompt: "代码仓库、提交记录、组件清单和许可文本" },
        { id: "maintenance", title: "维护期限与响应责任", focus: "核对免费维护期、响应时间、故障等级和费用。", risk: "medium", keywords: ["维护", "响应", "期限", "服务"], evidencePrompt: "故障工单、响应记录和维护报价" }
      ]
    },
    {
      id: "lease",
      name: "租赁合同",
      description: "重点核查交付、维修、转租、押金、解除和腾退。",
      checks: [
        { id: "lease-repair", title: "维修责任与使用状态", focus: "区分自然损耗、承租人使用责任和出租人维修义务。", risk: "high", keywords: ["维修", "损坏", "使用", "质量"], evidencePrompt: "交接清单、照片、维修记录和沟通证据" },
        { id: "sublease", title: "转租与使用权变化", focus: "核查是否允许转租、同意方式和合同承继。", risk: "high", keywords: ["转租", "同意", "承租"], evidencePrompt: "出租人同意、转租合同和实际使用证据" },
        { id: "deposit-exit", title: "押金、解除与腾退", focus: "核对解除通知、押金扣减、腾退和占用费用。", risk: "medium", keywords: ["押金", "解除", "腾退", "租金", "日期"], evidencePrompt: "押金回单、解除函、交接记录和占用计算" }
      ]
    },
    {
      id: "loan-guarantee",
      name: "借款与担保合同",
      description: "重点核查利率、担保方式、保证期间、违约责任和回收。",
      checks: [
        { id: "interest-rate", title: "本金、利率与还款", focus: "核对实际放款、利息口径、还款抵扣和逾期起算。", risk: "high", keywords: ["本金", "利率", "利息", "还款", "金额"], evidencePrompt: "放款回单、还款流水、借据和利息明细" },
        { id: "guarantee-period", title: "担保方式与保证期间", focus: "核查一般/连带保证、保证期间、通知及抗辩。", risk: "high", keywords: ["保证", "担保", "连带", "期间"], evidencePrompt: "保证合同、股东决议、通知和催收记录" },
        { id: "recovery", title: "违约回收与减损", focus: "核对处置回收、保险赔付、避免费用和可抵扣款项。", risk: "medium", keywords: ["回收", "处置", "保险", "扣减", "赔偿"], evidencePrompt: "回收流水、处置合同、保险回单和扣减明细" }
      ]
    }
  ];
  function assessContractPlaybook(playbookId, diff) {
    const playbook = CONTRACT_PLAYBOOKS.find((item) => item.id === playbookId);
    if (!playbook) throw new Error(`未知合同类型：${playbookId}`);
    const items = playbook.checks.map((check) => {
      const matched = diff.changes.filter((change) => {
        const text = `${change.field} ${change.clauseTitle ?? ""} ${change.left?.value ?? ""} ${change.right?.value ?? ""}`.toLowerCase();
        return check.keywords.some((keyword) => text.includes(keyword.toLowerCase()));
      });
      return {
        ...check,
        changeIds: matched.map((change) => change.id),
        excerpts: matched.flatMap((change) => [change.left, change.right].filter((value) => Boolean(value)).map((value) => `${value.value}（${value.anchor.path}#L${value.anchor.line}）`))
      };
    });
    const warnings = diff.incomplete ? ["原文存在截断、OCR 或解析警告，不能据此认定合同风险已完整识别。"] : [];
    if (!items.some((item) => item.changeIds.length)) warnings.push("未命中当前合同类型的特定变化规则，仍需按检查清单人工复核；未识别不等于不存在。");
    return { playbook, items, warnings };
  }
  var OFFICIAL_HOSTS = /* @__PURE__ */ new Set(["flk.npc.gov.cn", "www.gov.cn", "www.court.gov.cn"]);
  function isOfficialAuthoritySource(sourceUri) {
    const url = parseAbsoluteUrl(sourceUri);
    return url?.protocol === "https:" && OFFICIAL_HOSTS.has(url.hostname);
  }
  var normalize = (value) => value.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  function verifyAuthorityText(authority, response) {
    if (authority.repealed) return { ...authority, status: "invalid", checkedAt: response.checkedAt, error: "该依据已标记为失效或废止，需核查替代文本。" };
    if (!parseAbsoluteUrl(authority.sourceUri)) return { ...authority, status: "invalid", error: "正式来源 URL 无效。" };
    if (!isOfficialAuthoritySource(authority.sourceUri)) return { ...authority, status: "unofficial", checkedAt: response.checkedAt, contentHash: response.contentHash, error: "来源不属于已配置的官方 HTTPS 域名，只能作为待核验资料。" };
    if (response.finalUrl && !isOfficialAuthoritySource(response.finalUrl)) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: "官方来源重定向到了非官方地址，已拒绝标记为已核验。" };
    if (!response.ok || response.status !== 200) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: `官方来源访问失败（HTTP ${response.status}）。` };
    if (response.sourceTitle !== void 0 && normalize(response.sourceTitle) !== normalize(authority.law)) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: "官方来源的法名与引用不一致。" };
    if (response.effectiveDate !== void 0 && response.effectiveDate !== authority.effectiveDate) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: `官方来源施行日期为 ${response.effectiveDate || "未知"}，与引用不一致。` };
    if (response.current === false) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: "官方来源未显示该文本为现行有效，需核查修订或废止状态。" };
    const text = normalize(response.text);
    if (!text.includes(normalize(authority.article))) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: "官方正文未找到对应条号，请核查引用位置。" };
    if (!text.includes(normalize(authority.quotedText))) return { ...authority, status: "invalid", checkedAt: response.checkedAt, contentHash: response.contentHash, error: "官方页面未找到与引用完全一致的原文，请核查条号、修订版本或摘录。" };
    return { ...authority, status: "official-verified", checkedAt: response.checkedAt, contentHash: response.contentHash };
  }

  // src/legalIntake/classify.ts
  function classifyLegalDocument(name, text, extractionKind) {
    if (/发票号码|价税合计|开票日期|销售方|购买方/.test(text) || /发票|票据|invoice/i.test(name)) return "invoice";
    if (/合同|协议|买方|卖方|采购|购销/.test(text) || /合同|协议|contract/i.test(name)) return "contract";
    return extractionKind === "image-ocr" ? "invoice" : "other-document";
  }

  // src/shared/stable.ts
  function stableNormalize(value) {
    if (Array.isArray(value)) return value.map(stableNormalize);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== void 0).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([key, item]) => [key, stableNormalize(item)]));
    }
    return value;
  }
  function stableStringify(value) {
    return JSON.stringify(stableNormalize(value)) ?? "null";
  }

  // src/legalPro/lossClaim.ts
  var SCENARIO_IDS = /* @__PURE__ */ new Set(["best", "expected", "conservative"]);
  function arithmeticProjection(loss) {
    return { currency: loss.currency, total: loss.total, formula: loss.formula, scenarios: loss.scenarios };
  }
  function calculateLegalLossClaim(claim) {
    if (!claim || typeof claim !== "object") throw new Error("lossClaim 必须是完整对象或 null");
    if (!SCENARIO_IDS.has(claim.scenarioId)) throw new Error("lossClaim.scenarioId 必须是 best、expected 或 conservative");
    if (typeof claim.reason !== "string" || !claim.reason.trim() || claim.reason.trim().length > 500) throw new Error("lossClaim.reason 不能为空且不能超过 500 字");
    if (!claim.input || typeof claim.input !== "object") throw new Error("lossClaim.input 必须完整提供");
    return calculateLoss(claim.input);
  }
  function legalLossClaimErrors(matter) {
    const errors = [];
    const claim = matter.lossClaim;
    if (!claim) {
      if (matter.loss && matter.loss.currency !== "CNY") errors.push("正式交付仅支持 CNY 损失口径");
      return errors;
    }
    if (claim.input?.currency !== "CNY" || matter.loss && matter.loss.currency !== "CNY") errors.push("正式交付仅支持 CNY 损失口径");
    if (Array.isArray(claim.input?.items)) {
      const known = new Set((matter.evidence ?? []).map((item) => item.id));
      const referenced = new Set(claim.input.items.flatMap((item) => Array.isArray(item?.evidenceIds) ? item.evidenceIds : []));
      for (const id of referenced) if (!known.has(id)) errors.push(`损失项目引用未知 evidenceIds：${id}`);
    }
    let recalculated;
    try {
      recalculated = calculateLegalLossClaim(claim);
    } catch (error) {
      errors.push(`损失清单或利息无效：${error instanceof Error ? error.message : String(error)}`);
      return [...new Set(errors)];
    }
    if (!matter.loss) errors.push("缺少与当前 lossClaim 对应的 calculateLoss 结果");
    else if (stableStringify(arithmeticProjection(matter.loss)) !== stableStringify(arithmeticProjection(recalculated))) errors.push("当前损失结果与 lossClaim 不一致，必须重新计算");
    if (!selectLossScenario(recalculated, claim.scenarioId)) errors.push("当前损失情景不存在");
    return [...new Set(errors)];
  }

  // src/legalIntake/overrides.ts
  var FIELD_LABELS = {
    "signed-at": "合同签订日期",
    "subject-matter": "标的物",
    "contract-price": "合同价款",
    "invoice-number": "发票号码",
    "invoice-date": "开票日期",
    "invoice-buyer": "购买方名称",
    "invoice-seller": "销售方名称",
    "invoice-item": "票据项目",
    "invoice-subtotal": "不含税金额",
    "invoice-tax": "税额",
    "invoice-total": "价税合计",
    "invoice-credit-code": "销售方统一社会信用代码"
  };
  function legalFieldLabel(fieldId) {
    return FIELD_LABELS[fieldId];
  }
  function applyLegalOverrides(fields, document, overrides) {
    for (const override of overrides) {
      if (override.documentId !== document.id) continue;
      let field2 = fields.find((item) => item.id === override.fieldId);
      if (!field2) {
        const label = legalFieldLabel(override.fieldId);
        if (!label) continue;
        field2 = { id: override.fieldId, label, value: "", status: "missing", sourceRefs: [] };
        fields.push(field2);
      }
      field2.value = override.value;
      field2.status = "needs-review";
      field2.note = `人工修订：${override.reason}。原始材料及来源定位保持不变，修订值仍需复核。`;
    }
    return fields;
  }
  function applyPartyOverride(field2, document, overrides) {
    for (const override of overrides) {
      if (override.documentId !== document.id || override.fieldId !== field2.id) continue;
      field2.value = override.value;
      field2.status = "needs-review";
      field2.note = `人工修订：${override.reason}。原始材料及来源定位保持不变，修订值仍需复核。`;
    }
    return field2;
  }
  function documentNeedsOcrReview(document) {
    return document.extractionKind === "image-ocr" || Boolean(document.ocrPages?.some((page) => page.method === "ocr" || page.method === "failed"));
  }

  // src/legalIntake/source.ts
  function normalizedText(value) {
    return value.replace(/\s+/g, "").replace(/[：:]/g, "：");
  }
  function sourceRef2(document, excerpt, locator) {
    const clean = excerpt.trim();
    if (!clean || !normalizedText(document.text).includes(normalizedText(clean))) throw new Error(`来源摘录无法定位：${document.name}`);
    return { documentId: document.id, path: document.snapshotPaths?.text || document.path, locator, excerpt: clean, ...document.sourceUrl ? { url: document.sourceUrl } : {} };
  }
  function sourcedField(document, id, label, value, excerpt, locator, status = "filled", note) {
    return { id, label, value: value.trim(), status, sourceRefs: [sourceRef2(document, excerpt, locator)], ...note ? { note } : {} };
  }
  function missingField(id, label, value, note) {
    return { id, label, value, status: "missing", sourceRefs: [], note };
  }
  function reviewField(field2, note) {
    return { ...field2, status: field2.status === "missing" ? "missing" : "needs-review", note };
  }
  function lineMatch(document, pattern) {
    const lines = document.text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trim();
      const original = line.match(pattern);
      if (original) return { line, lineNumber: index + 1, match: original };
      const compact = line.replace(/\s+/g, "").match(pattern);
      if (compact) return { line, lineNumber: index + 1, match: compact };
    }
    return void 0;
  }
  function fieldFromLine(document, id, label, pattern, group = 1, status = "filled") {
    const found = lineMatch(document, pattern);
    if (!found || !found.match[group]?.trim()) return void 0;
    return sourcedField(document, id, label, found.match[group], found.line, `L${found.lineNumber}`, status);
  }
  function parseMoney(value) {
    const cleaned = value.replace(/[,，\s￥¥元]/g, "");
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) return void 0;
    return cleaned;
  }

  // src/legalIntake/processors/contract.ts
  var BUYER = /^(?:买方|甲方|采购方|买受人)(?:（[^）]+）)?\s*[:：]\s*([^\s，。；;]+)/;
  var SELLER = /^(?:卖方|乙方|供货方|出卖人)(?:（[^）]+）)?\s*[:：]\s*([^\s，。；;]+)/;
  function clause(document, id, label, pattern) {
    const found = lineMatch(document, pattern);
    if (!found) return void 0;
    return sourcedField(document, id, label, found.line, found.line, `L${found.lineNumber}`, "needs-review", "条款含义及适用仍须结合全文复核");
  }
  function processContract(document, overrides = []) {
    const review = documentNeedsOcrReview(document) || document.truncated;
    const buyerName = fieldFromLine(document, "buyer-name", "买方名称", BUYER);
    const sellerName = fieldFromLine(document, "seller-name", "卖方名称", SELLER);
    const parties = [
      { id: "buyer", name: buyerName ?? missingField("buyer-name", "买方名称", "【待补充买方完整名称】", "未在合同中定位买方全称") },
      { id: "seller", name: sellerName ?? missingField("seller-name", "卖方名称", "【待补充卖方完整名称】", "未在合同中定位卖方全称") }
    ];
    for (const party of parties) {
      const prefix = party.id === "buyer" ? "(?:买方|甲方|采购方|买受人)" : "(?:卖方|乙方|供货方|出卖人)";
      party.creditCode = fieldFromLine(document, `${party.id}-credit-code`, `${party.id === "buyer" ? "买方" : "卖方"}统一社会信用代码`, new RegExp(`${prefix}[^\\n]*统一社会信用代码\\s*[:：]\\s*([0-9A-Z]{18})`, "i"));
      party.address = fieldFromLine(document, `${party.id}-address`, `${party.id === "buyer" ? "买方" : "卖方"}地址`, new RegExp(`${prefix}[^\\n]*(?:地址|住所地)\\s*[:：]\\s*([^\\n，。；;]+)`));
      party.legalRepresentative = fieldFromLine(document, `${party.id}-representative`, `${party.id === "buyer" ? "买方" : "卖方"}法定代表人`, new RegExp(`${prefix}[^\\n]*法定代表人\\s*[:：]\\s*([^\\s，。；;]+)`));
      party.contact = fieldFromLine(document, `${party.id}-contact`, `${party.id === "buyer" ? "买方" : "卖方"}联系方式`, new RegExp(`${prefix}[^\\n]*(?:联系方式|联系电话)\\s*[:：]\\s*([0-9+\\-— ]{5,25})`));
      if (review) {
        party.name = reviewField(party.name, "合同来自 OCR 或存在截断，主体必须对照原件复核");
        for (const key of ["creditCode", "address", "legalRepresentative", "contact"]) if (party[key]) party[key] = reviewField(party[key], "OCR 字段需对照原件复核");
      }
    }
    const fields = [
      fieldFromLine(document, "signed-at", "合同签订日期", /(?:签订日期|签署日期|签订时间)\s*[:：]?\s*(\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?)/),
      fieldFromLine(document, "subject-matter", "标的物", /(?:标的物|设备名称|货物名称|产品名称)(?:及规格)?\s*[:：]\s*([^\n，。；;]+)/),
      fieldFromLine(document, "contract-price", "合同价款", /(?:合同总价|合同价款|总价款|含税总价)\s*[:：]?\s*(?:人民币)?[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/)
    ].filter((field2) => Boolean(field2));
    const price = fields.find((field2) => field2.id === "contract-price");
    if (price && !parseMoney(price.value)) price.status = "conflict";
    const clauses = [
      clause(document, "delivery", "交付", /交付方式|交货方式|交付期限|交货期限|供货期限/),
      clause(document, "acceptance", "验收", /验收方式|验收标准|验收程序|检验方式|质量验收/),
      clause(document, "quality-objection", "质量异议", /质量异议|质量问题|异议期限/),
      clause(document, "payment", "付款", /付款|支付|货款/),
      clause(document, "breach", "违约责任", /违约责任|违约金|赔偿/),
      clause(document, "termination", "解除", /解除合同|合同解除|解除权/),
      clause(document, "jurisdiction", "争议解决与管辖", /管辖|人民法院|仲裁委员会/)
    ].filter((field2) => Boolean(field2));
    const contractType = /设备|机器|生产线/.test(document.text) ? "equipment-sale" : /买卖|采购|购销|买方|卖方/.test(document.text) ? "sale" : "unknown";
    for (const party of parties) {
      applyPartyOverride(party.name, document, overrides);
      for (const key of ["creditCode", "address", "legalRepresentative", "contact"]) if (party[key]) applyPartyOverride(party[key], document, overrides);
    }
    applyLegalOverrides(fields, document, overrides);
    return { contractType, parties, fields, clauses };
  }

  // src/legalIntake/processors/invoice.ts
  function processInvoice(document, overrides = []) {
    const fields = [
      fieldFromLine(document, "invoice-number", "发票号码", /发票号码\s*[:：]?\s*([0-9A-Z-]{6,})/i),
      fieldFromLine(document, "invoice-date", "开票日期", /开票日期\s*[:：]?\s*(\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?)/),
      fieldFromLine(document, "invoice-buyer", "购买方名称", /(?:购买方|购方|买方)(?:名称)?\s*[:：]\s*([^\s，。；;]+)/),
      fieldFromLine(document, "invoice-seller", "销售方名称", /(?:销售方|销方|卖方)(?:名称)?\s*[:：]\s*([^\s，。；;]+)/),
      fieldFromLine(document, "invoice-item", "票据项目", /(?:设备维修费|维修费|修理费|货物名称|项目名称)\s*[:：]\s*([^\n]+)/),
      fieldFromLine(document, "invoice-subtotal", "不含税金额", /(?:不含税金额|金额)\s*[:：]?\s*[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
      fieldFromLine(document, "invoice-tax", "税额", /税额\s*[:：]?\s*[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
      fieldFromLine(document, "invoice-total", "价税合计", /价税合计(?:（小写）)?\s*[:：]?\s*[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
      fieldFromLine(document, "invoice-credit-code", "销售方统一社会信用代码", /销售方[^\n]*统一社会信用代码\s*[:：]?\s*([0-9A-Z]{18})/i)
    ].filter((field2) => Boolean(field2));
    const reviewedFields = fields.map((field2) => documentNeedsOcrReview(document) ? reviewField(field2, "票据 OCR 字段须对照原图复核") : field2);
    applyLegalOverrides(reviewedFields, document, overrides);
    const totalField = reviewedFields.find((field2) => field2.id === "invoice-total");
    const totalValue = totalField ? parseMoney(totalField.value) : void 0;
    const subtotal = parseMoney(reviewedFields.find((field2) => field2.id === "invoice-subtotal")?.value ?? "");
    const tax = parseMoney(reviewedFields.find((field2) => field2.id === "invoice-tax")?.value ?? "");
    let arithmeticWarning;
    if (totalValue && subtotal && tax && compareDecimal(addDecimal(parseDecimal(subtotal), parseDecimal(tax)), parseDecimal(totalValue)) !== 0) arithmeticWarning = `不含税金额 ${subtotal} + 税额 ${tax} 与价税合计 ${totalValue} 不一致`;
    const number = reviewedFields.find((field2) => field2.id === "invoice-number")?.value;
    const seller = reviewedFields.find((field2) => field2.id === "invoice-seller")?.value;
    const date = reviewedFields.find((field2) => field2.id === "invoice-date")?.value;
    const invoiceType = /维修|修理|修复/.test(document.text) ? "repair" : /设备|货物|采购|货款/.test(document.text) ? "purchase" : "other";
    return {
      invoiceType,
      fields: reviewedFields,
      ...totalField && totalValue ? { total: { id: `amount-${document.id}`, label: "票据价税合计", kind: invoiceType === "repair" ? "repair-loss" : "invoice-total", value: totalValue, currency: "CNY", sourceRefs: totalField.sourceRefs } } : {},
      ...arithmeticWarning ? { arithmeticWarning } : {},
      ...number ? { duplicateKey: `${number}|${seller ?? ""}|${date ?? ""}` } : {}
    };
  }

  // src/legalIntake/processors/web.ts
  function processWeb(document) {
    const host = document.sourceUrl ? parseAbsoluteUrl(document.sourceUrl)?.hostname ?? "" : "";
    const officialLaw = host === "flk.npc.gov.cn" || host === "www.gov.cn";
    const court = host === "www.court.gov.cn" || /法院|裁判文书/.test(document.text.slice(0, 1e3));
    const sourceType = officialLaw ? "official-law" : court ? "court" : /评论|观点|作者|自媒体/.test(document.text.slice(0, 800)) ? "commentary" : "evidence";
    const title = document.name.replace(/\.[^.]+$/, "") || document.sourceUrl || "网页材料";
    const firstLine = document.text.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length >= 20 && !/浏览器|Edge|Chrome|JavaScript|IE以外|请开启|下载客户端/i.test(line)) ?? "";
    const fields = firstLine ? [sourcedField(document, "web-excerpt", "网页核心摘录", firstLine, firstLine, "网页正文", "needs-review", "网页事实及证明目的须结合原始页面和形成过程复核")] : [];
    const authorities = officialLaw && /ff808081729d1efe01729d50b5c500bf|ff808181729d1efe01729d50b5c500bf|ZmY4MDgxODE3MjlkMWVmZTAxNzI5ZDUwYjVjNTAwYmY/i.test(document.sourceUrl ?? "") ? LEGAL_AUTHORITIES.map((authority) => ({ ...authority })) : [];
    return { title, sourceType, fields, authorities };
  }

  // src/legalIntake/matterSynthesis.ts
  function isoDate(value) {
    if (!value) return void 0;
    const match = value.match(/(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})/);
    return match ? `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}` : void 0;
  }
  function fallbackParties(documents, overrides) {
    const invoice = documents.find((document) => document.kind === "invoice");
    if (!invoice) return [];
    const extraction = processInvoice(invoice, overrides);
    const buyer = extraction.fields.find((field2) => field2.id === "invoice-buyer");
    const seller = extraction.fields.find((field2) => field2.id === "invoice-seller");
    return [
      ...buyer ? [{ id: "buyer", name: { ...buyer, id: "buyer-name", label: "买方名称" } }] : [],
      ...seller ? [{ id: "seller", name: { ...seller, id: "seller-name", label: "卖方名称" } }] : []
    ];
  }
  function sameParty(left, right) {
    if (!left?.value || !right?.value || left.status === "missing" || right.status === "missing") return void 0;
    return normalizedText(left.value) === normalizedText(right.value);
  }
  function evidenceFromDocument(document) {
    const excerpt = document.text.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length >= 12)?.slice(0, 500) || document.text.slice(0, 200) || document.name;
    const ocr = documentNeedsOcrReview(document);
    return {
      id: document.id,
      factId: `fact-${document.id}`,
      kind: document.kind.startsWith("web-") ? "electronic" : ocr ? "copy" : "original",
      status: ocr || document.truncated ? "alleged" : "reviewed",
      support: "direct",
      source: { path: document.snapshotPaths?.text || document.path, ref: document.sourceUrl || "原始材料", excerpt, ...document.sourceUrl ? { url: document.sourceUrl } : {} },
      purpose: document.kind === "contract" ? "证明合同关系及条款内容" : document.kind === "invoice" ? "证明开票内容及金额，不单独证明实际付款" : "证明网页在某时点展示的内容",
      authenticity: "unverified",
      legality: document.kind === "web-evidence" ? "review" : "clear",
      fileHash: document.sha256,
      ...ocr ? { transcriptVersion: "本机 OCR 自动识别，待人工复核" } : {}
    };
  }
  function issueForContract(evidenceIds) {
    return [{
      id: "issue-sale-performance",
      question: "合同履行、质量异议及损失是否具备事实和证据基础？",
      positions: { claimant: "买方主张依据合同及现有材料核查卖方履行责任。", respondent: "卖方是否完成合格交付、是否存在其他抗辩，尚需其陈述和证据。" },
      relatedFactIds: evidenceIds.map((id) => `fact-${id}`),
      paths: [{
        id: "buyer-claim",
        name: "买方请求路径",
        party: "claimant",
        position: "按合同义务、实际履行、有效异议和具体损失逐项审查，不预设裁判结果。",
        elements: [
          { id: "contract-relation", title: "合同关系及义务内容", rule: "以合同原文、附件及双方实际履行材料确定义务。", burdenHolder: "主张合同权利的一方", factsToProve: ["合同主体与成立", "交付、质量、付款及违约条款"], requiredEvidenceIds: evidenceIds.filter((id) => id.includes("contract")) },
          { id: "loss-proof", title: "实际损失及因果关系", rule: "损失项目须有真实支出、责任关联和金额依据，开票不当然等于付款。", burdenHolder: "主张赔偿的一方", factsToProve: ["损失实际发生", "金额及支付事实", "与违约行为的关联"], requiredEvidenceIds: evidenceIds.filter((id) => id.includes("invoice")) }
        ]
      }]
    }];
  }
  function synthesizeMatter(documents, matterName, overrides = [], lossClaim) {
    const uniqueDocuments = documents.filter((document) => !document.duplicateOf);
    const contractDocument = uniqueDocuments.find((document) => document.kind === "contract");
    const contract = contractDocument ? processContract(contractDocument, overrides) : void 0;
    const invoices = uniqueDocuments.filter((document) => document.kind === "invoice").map((document) => processInvoice(document, overrides));
    const web = uniqueDocuments.filter((document) => document.kind.startsWith("web-")).map(processWeb);
    const parties = contract?.parties.length ? contract.parties : fallbackParties(uniqueDocuments, overrides);
    const facts = [];
    const contradictions = [];
    const missingItems = [];
    const warnings = documents.flatMap((document) => document.warnings);
    for (const document of uniqueDocuments) {
      if (document.kind === "contract" && contract) {
        for (const field2 of contract.fields) facts.push({ id: `fact-${field2.id}`, date: field2.id === "signed-at" ? isoDate(field2.value) : void 0, text: `${field2.label}：${field2.value}`, status: documentNeedsOcrReview(document) || field2.status === "needs-review" ? "alleged" : "reviewed", sourceRefs: field2.sourceRefs });
        for (const clause2 of contract.clauses) facts.push({ id: `fact-${clause2.id}`, text: `${clause2.label}条款：${clause2.value}`, status: "reviewed", sourceRefs: clause2.sourceRefs });
      }
      if (document.kind === "invoice") {
        const extraction = invoices[uniqueDocuments.filter((item) => item.kind === "invoice").findIndex((item) => item.id === document.id)];
        for (const field2 of extraction.fields) facts.push({ id: `fact-${field2.id}-${document.id}`, date: field2.id === "invoice-date" ? isoDate(field2.value) : void 0, text: `${field2.label}：${field2.value}`, status: "alleged", sourceRefs: field2.sourceRefs });
        if (extraction.arithmeticWarning) contradictions.push({ id: `amount-${document.id}`, kind: "amount", severity: "error", message: extraction.arithmeticWarning, sourceRefs: extraction.fields.find((field2) => field2.id === "invoice-total")?.sourceRefs ?? [] });
        warnings.push("票据仅证明开票内容；实际付款仍需银行回单、收据或其他支付凭证印证。");
      }
      if (document.kind.startsWith("web-")) {
        const extraction = web[uniqueDocuments.filter((item) => item.kind.startsWith("web-")).findIndex((item) => item.id === document.id)];
        for (const field2 of extraction.fields) facts.push({ id: `fact-${field2.id}-${document.id}`, text: `网页摘录：${field2.value}`, status: "alleged", sourceRefs: field2.sourceRefs });
      }
    }
    if (contract) {
      const invoiceBuyer = invoices.flatMap((invoice) => invoice.fields).find((field2) => field2.id === "invoice-buyer");
      const invoiceSeller = invoices.filter((invoice) => invoice.invoiceType !== "repair").flatMap((invoice) => invoice.fields).find((field2) => field2.id === "invoice-seller");
      for (const [id, contractField, invoiceField, label] of [
        ["buyer", contract.parties.find((party) => party.id === "buyer")?.name, invoiceBuyer, "买方"],
        ["seller", contract.parties.find((party) => party.id === "seller")?.name, invoiceSeller, "卖方"]
      ]) {
        if (sameParty(contractField, invoiceField) === false) contradictions.push({ id: `party-${id}`, kind: "party", severity: "review", message: `合同${label}“${contractField?.value}”与票据名称“${invoiceField?.value}”不一致，需核查简称、代开或主体差异。`, sourceRefs: [...contractField?.sourceRefs ?? [], ...invoiceField?.sourceRefs ?? []] });
      }
      const price = contract.fields.find((field2) => field2.id === "contract-price");
      const contractAmount = price ? parseMoney(price.value) : void 0;
      const signedAt = isoDate(contract.fields.find((field2) => field2.id === "signed-at")?.value);
      for (const invoice of invoices) {
        if (invoice.invoiceType !== "repair" && contractAmount && invoice.total && invoice.total.value !== contractAmount) contradictions.push({ id: `amount-contract-${invoice.total.id}`, kind: "amount", severity: "review", message: `合同价款 ${contractAmount} 元与票据合计 ${invoice.total.value} 元不同，需核查是否部分开票、含税口径或变更。`, sourceRefs: [...price?.sourceRefs ?? [], ...invoice.total.sourceRefs] });
        const invoiceDate = isoDate(invoice.fields.find((field2) => field2.id === "invoice-date")?.value);
        if (signedAt && invoiceDate && invoiceDate < signedAt) contradictions.push({ id: `date-${invoice.total?.id ?? invoice.duplicateKey}`, kind: "date", severity: "review", message: `票据日期 ${invoiceDate} 早于合同签订日期 ${signedAt}，需核查交易对应关系。`, sourceRefs: invoice.fields.find((field2) => field2.id === "invoice-date")?.sourceRefs ?? [] });
      }
    }
    const duplicates2 = /* @__PURE__ */ new Map();
    for (const invoice of invoices) if (invoice.duplicateKey) duplicates2.set(invoice.duplicateKey, (duplicates2.get(invoice.duplicateKey) ?? 0) + 1);
    for (const [key, count] of duplicates2) if (count > 1) contradictions.push({ id: `duplicate-${key}`, kind: "duplicate", severity: "error", message: `检测到 ${count} 份重复票据（${key}），损失计算前必须去重。`, sourceRefs: [] });
    for (const party of parties) {
      if (party.name.status === "missing") missingItems.push(party.name.note ?? party.name.label);
      if (!party.creditCode) missingItems.push(`${party.id === "buyer" ? "原告" : "被告"}统一社会信用代码需从营业执照或权威登记信息补齐`);
      if (!party.address) missingItems.push(`${party.id === "buyer" ? "原告" : "被告"}住所地及送达地址需补齐`);
    }
    missingItems.push("受诉法院须结合合同管辖条款、被告住所地和履行地核查，不自动推定");
    if (invoices.some((invoice) => invoice.invoiceType === "repair")) missingItems.push("维修票据对应的实际付款凭证、维修记录及故障关联材料");
    if (!contract) missingItems.push("尚未识别到合同原文，合同关系及具体义务需另行补充");
    if (uniqueDocuments.some(documentNeedsOcrReview)) missingItems.push("OCR 材料须对照原图或原件复核，不得将识别结果直接视为已确认事实");
    const amounts = [
      ...contract?.fields.find((field2) => field2.id === "contract-price") && parseMoney(contract.fields.find((field2) => field2.id === "contract-price").value) ? [{ id: "contract-price", label: "合同价款", kind: "contract-price", value: parseMoney(contract.fields.find((field2) => field2.id === "contract-price").value), currency: "CNY", sourceRefs: contract.fields.find((field2) => field2.id === "contract-price").sourceRefs }] : [],
      ...invoices.flatMap((invoice) => invoice.total ? [invoice.total] : [])
    ];
    const repairItems = invoices.filter((invoice) => invoice.invoiceType === "repair" && invoice.total);
    const duplicateRepair = repairItems.some((invoice) => invoice.duplicateKey && (duplicates2.get(invoice.duplicateKey) ?? 0) > 1);
    let loss;
    if (lossClaim) {
      loss = calculateLegalLossClaim(lossClaim);
      loss.warnings.push("索赔额仅为用户主张及现有材料支持下的暂计值，不代表法院支持金额，也不表示已向法院或第三方递交。");
    } else {
      loss = repairItems.length && !duplicateRepair ? calculateLoss({ currency: "CNY", items: repairItems.map((invoice, index) => ({ id: `repair-${index + 1}`, label: `维修损失 ${index + 1}`, kind: "repair", amount: invoice.total.value, evidenceIds: invoice.total.sourceRefs.map((ref) => ref.documentId), explanation: "依据维修票据暂计，实际支付、责任关联及是否属于可赔损失须复核。" })) }) : void 0;
      if (loss) loss.warnings.push("维修票据及支付事实尚未完成人工复核，金额不得直接视为法院支持金额。");
    }
    const evidence = uniqueDocuments.map(evidenceFromDocument);
    const title = matterName?.trim() || (contractDocument ? `${contractDocument.name.replace(/\.[^.]+$/, "")}法律材料整理` : "法律材料整理");
    return {
      id: `matter-${documents.map((document) => document.id).join("-")}`,
      title,
      causeOfAction: contract && contract.contractType !== "unknown" ? "sale-contract" : "unknown",
      sources: documents,
      parties,
      facts,
      amounts,
      contradictions,
      missingItems: [...new Set(missingItems)],
      warnings: [...new Set(warnings)],
      issues: contract ? issueForContract(uniqueDocuments.map((document) => document.id)) : [],
      evidence,
      authorities: web.flatMap((item) => item.authorities),
      ...lossClaim ? { lossClaim: { ...lossClaim, reason: lossClaim.reason.trim() } } : {},
      ...loss ? { loss } : {},
      ...contract ? { contract } : {},
      invoices,
      web
    };
  }

  // src/legalIntake/revisions.ts
  function contractFields(document, overrides) {
    const extraction = processContract(document, overrides);
    return [
      ...extraction.parties.flatMap((party) => [party.name, party.creditCode, party.address, party.legalRepresentative, party.contact].filter((field2) => Boolean(field2))),
      ...extraction.fields,
      ...extraction.clauses
    ];
  }
  function findLegalField(document, fieldId, overrides = []) {
    if (document.kind === "contract") return contractFields(document, overrides).find((field2) => field2.id === fieldId);
    if (document.kind === "invoice") return processInvoice(document, overrides).fields.find((field2) => field2.id === fieldId);
    return void 0;
  }
  function createLegalFieldOverrides(documents, current2, inputs, createId, now) {
    if (inputs.length > 50) throw new Error("每次修订最多包含 50 个字段");
    const seen = /* @__PURE__ */ new Set();
    return inputs.map((input) => {
      const key = `${input.documentId}:${input.fieldId}`;
      if (seen.has(key)) throw new Error(`同一字段不能在一次修订中重复修改：${input.fieldId}`);
      seen.add(key);
      const document = documents.find((item) => item.id === input.documentId);
      if (!document) throw new Error("修订对应的材料不存在");
      const field2 = findLegalField(document, input.fieldId, current2);
      if (!field2 && !legalFieldLabel(input.fieldId)) throw new Error(`不支持修订字段：${input.fieldId}`);
      const value = input.value.trim();
      const reason = input.reason.trim();
      if (!value || value.length > 500 || !reason || reason.length > 500) throw new Error("修订值和理由不能为空，且均不能超过 500 字");
      if (field2?.value === value) throw new Error(`${field2.label}未发生变化`);
      return { ...input, value, reason, id: createId(), previousValue: field2?.value ?? "", createdAt: now() };
    });
  }

  // src/legalPleading/templateRegistry.ts
  var SALE_CONTRACT_PLEADING_TEMPLATE = {
    id: "sale-contract-elements-2025",
    name: "民事起诉状（买卖合同纠纷）",
    causeOfAction: "sale-contract",
    version: "2025-07-14",
    kind: "official",
    resourcePath: "resources/legal-forms/sale-contract/complaint-template.docx",
    officialSourceUrl: "https://www.gdqyfy.gov.cn/qyzynet/ssws/16811.jhtml",
    description: "最高人民法院、司法部、中华全国律师协会推广示范文本；使用清远市中级人民法院发布的 DOCX 空白起诉状部分。"
  };
  function selectPleadingTemplate(causeOfAction) {
    if (causeOfAction !== "sale-contract") throw new Error("当前材料尚不足以匹配买卖合同纠纷要素式起诉状，请先补充合同关系依据");
    return SALE_CONTRACT_PLEADING_TEMPLATE;
  }

  // src/legalPleading/fillPleading.ts
  function field(base, id, label, section, required3, fallback, note) {
    return base ? { ...base, id, label, section, required: required3 } : { id, label, value: fallback, status: "missing", sourceRefs: [], note, section, required: required3 };
  }
  function customField(id, label, value, section, required3, status, sourceRefs, note) {
    return { id, label, value, section, required: required3, status, sourceRefs, ...note ? { note } : {} };
  }
  function displaySourceName(path) {
    return path.split(/[\\/]/).filter(Boolean).at(-1) || path;
  }
  function validatePleading(fields, claimedAmount, expectedAmount, templateMatches) {
    const issues = [];
    if (!templateMatches) issues.push({ code: "template-mismatch", message: "案件类型与所选要素式模板不匹配", severity: "error" });
    for (const field2 of fields) {
      if (field2.required && field2.status === "missing") issues.push({ code: "missing-required", message: `${field2.label}尚未填写：${field2.note || "需要补充"}`, severity: ["claimant-name", "respondent-name", "claims", "facts"].includes(field2.id) ? "error" : "review", fieldId: field2.id });
      if (field2.status === "conflict") issues.push({ code: "conflict", message: `${field2.label}存在冲突：${field2.note || "须核对来源"}`, severity: "error", fieldId: field2.id });
      if (["filled", "needs-review"].includes(field2.status) && field2.value && !field2.sourceRefs.length && !["procedure", "signature"].includes(field2.section)) issues.push({ code: "source-missing", message: `${field2.label}缺少可回溯来源`, severity: "error", fieldId: field2.id });
      if (field2.status === "needs-review") issues.push({ code: "review-required", message: `${field2.label}：${field2.note || "需要律师复核"}`, severity: "review", fieldId: field2.id });
    }
    if (claimedAmount && expectedAmount && claimedAmount !== expectedAmount) issues.push({ code: "amount-mismatch", message: `诉讼请求金额 ${claimedAmount} 与计算明细 ${expectedAmount} 不一致`, severity: "error", fieldId: "claim-amount" });
    return issues;
  }
  function explicitLossRefs(matter) {
    if (!matter.lossClaim) return matter.loss ? matter.amounts.filter((item) => item.kind === "repair-loss").flatMap((item) => item.sourceRefs) : [];
    const ids = new Set(matter.lossClaim.input.items.flatMap((item) => item.evidenceIds));
    return matter.evidence.filter((item) => ids.has(item.id)).map((item) => ({
      documentId: item.id,
      path: item.source.path,
      locator: item.source.ref,
      excerpt: item.source.excerpt,
      ...item.source.url ? { url: item.source.url } : {}
    }));
  }
  function amountUnit(currency) {
    return currency === "CNY" ? "元" : currency;
  }
  function fillElementPleading(matter) {
    const template = selectPleadingTemplate(matter.causeOfAction);
    const buyer = matter.parties.find((party) => party.id === "buyer");
    const seller = matter.parties.find((party) => party.id === "seller");
    const selectedScenario = selectLossScenario(matter.loss, matter.lossClaim?.scenarioId);
    const amount = selectedScenario?.total;
    const currency = matter.loss?.currency ?? "CNY";
    const unit = amountUnit(currency);
    const amountRefs = explicitLossRefs(matter);
    const claims = amount ? `1. 请求判令被告赔偿原告各项损失暂计 ${currency === "CNY" ? "人民币 " : ""}${amount} ${unit}（${selectedScenario?.name}，具体以所附计算明细及复核结果为准）；
2. 请求判令被告承担本案诉讼费用。` : "【诉讼请求、责任方式及金额待结合证据和律师意见确认】";
    const claimSources = [...matter.contract?.fields.flatMap((field2) => field2.sourceRefs) ?? [], ...amountRefs];
    const factItems = matter.facts.filter((fact) => /合同|交付|验收|质量|异议|维修|票据|网页/.test(fact.text)).slice(0, 12);
    const facts = factItems.length ? `${factItems.map((fact, index) => `${index + 1}. ${fact.date ? `${fact.date}，` : ""}${fact.text}`).join("\n")}

以上事实按所供材料整理；未经复核的内容、相反证据和证明力缺口须在提交前进一步核查。` : "【合同履行、违约事实及损失事实待补充】";
    const factRefs = factItems.flatMap((fact) => fact.sourceRefs);
    const evidenceText2 = matter.evidence.length ? matter.evidence.map((item, index) => `${index + 1}. ${displaySourceName(matter.sources.find((source) => source.id === item.id)?.name ?? item.source.path)}：${item.purpose || item.factId}（${item.status}）`).join("\n") : "【待补充证据清单】";
    const authorityText2 = matter.authorities.length ? matter.authorities.map((authority) => `${authority.law}${authority.article}（${authority.status}）`).join("\n") : "【法律依据待结合请求权基础并完成官方核验】";
    const contractField = (id) => matter.contract?.fields.find((field2) => field2.id === id);
    const clauseField = (id) => matter.contract?.clauses.find((field2) => field2.id === id);
    const detail = (id, label, value, section, sourceRefs, note, required3 = false) => customField(id, label, value, section, required3, sourceRefs.length ? "needs-review" : "missing", sourceRefs, note);
    const partyRefs = [...buyer?.name.sourceRefs ?? [], ...seller?.name.sourceRefs ?? []];
    const qualityRefs = [...clauseField("quality-objection")?.sourceRefs ?? [], ...clauseField("acceptance")?.sourceRefs ?? []];
    const qualityFacts = matter.facts.filter((fact) => /票据项目|故障|质量异议|无法达到|停机/.test(fact.text) && !/条款/.test(fact.text));
    const performanceFacts = matter.facts.filter((fact) => /发票号码|开票日期|价税合计/.test(fact.text));
    const deliveredFacts = matter.facts.filter((fact) => /已交付|签收|到货|验收合格/.test(fact.text) && !/条款/.test(fact.text));
    const demandFacts = matter.facts.filter((fact) => /催告|催促|催收/.test(fact.text));
    const terminationFacts = matter.facts.filter((fact) => /解除通知|通知解除/.test(fact.text));
    const jurisdictionRefs = clauseField("jurisdiction")?.sourceRefs ?? [];
    const lossFormula = matter.loss ? `当前采用${selectedScenario?.name ?? "待确认情景"}：${amount ?? "待确认"} ${unit}。
${matter.loss.scenarios.map((scenario2) => `${scenario2.name}：${scenario2.total} ${unit}；
${scenario2.lines.map((line) => `${line.label}：${line.formula} = ${line.amount}`).join("；")}`).join("\n")}` : "【损失计算依据待补充】";
    const liabilityBasisText = `${clauseField("breach") ? "合同约定：见合同违约责任条款。" : "【合同责任依据待核查】"}
${matter.authorities.length ? `法律规定：《民法典》${matter.authorities.map((authority) => authority.article).join("、")}（${matter.authorities.every((authority) => authority.status === "official-verified") ? "已核验" : "待核验"}）` : "【法律依据待官方核验】"}`;
    const fields = [
      field(buyer?.name, "claimant-name", "原告名称", "parties", true, "【待补充原告完整名称】", "原告主体信息缺失"),
      field(buyer?.creditCode, "claimant-credit-code", "原告统一社会信用代码", "parties", false, "【待补充】", "需与营业执照或登记信息核对"),
      field(buyer?.address, "claimant-address", "原告住所地及送达地址", "parties", true, "【待补充住所地及送达地址】", "用于主体和送达核查"),
      field(buyer?.legalRepresentative, "claimant-representative", "原告法定代表人", "parties", false, "【待补充】", "法定代表人或负责人信息待核对"),
      field(seller?.name, "respondent-name", "被告名称", "parties", true, "【待补充被告完整名称】", "被告主体信息缺失"),
      field(seller?.creditCode, "respondent-credit-code", "被告统一社会信用代码", "parties", false, "【待补充】", "需与登记信息核对"),
      field(seller?.address, "respondent-address", "被告住所地及送达地址", "parties", true, "【待补充住所地及送达地址】", "用于管辖和送达核查"),
      field(seller?.legalRepresentative, "respondent-representative", "被告法定代表人", "parties", false, "【待补充】", "法定代表人或负责人信息待核对"),
      customField("cause-of-action", "案由", "买卖合同纠纷", "procedure", true, "filled", matter.contract?.fields.flatMap((field2) => field2.sourceRefs) ?? [], "根据合同材料初步匹配，最终案由由法院依法确定"),
      customField("court", "受诉法院", "【待核查管辖法院】", "procedure", true, "missing", [], "须核查协议管辖、被告住所地和合同履行地"),
      customField("claim-amount", "诉讼请求金额", amount ? `${amount} ${unit}` : "【待确认】", "claims", true, amount ? "needs-review" : "missing", amountRefs, amount ? `金额为${selectedScenario?.name}下用户主张及材料支持的暂计值，不代表法院支持金额，也不表示已递交` : "缺少可计算的损失依据"),
      customField("claims", "诉讼请求", claims, "claims", true, amount ? "needs-review" : "missing", claimSources, amount ? "责任方式和其他请求须由承办律师确认" : "需要明确责任方式及金额"),
      customField("facts", "事实与理由", facts, "facts", true, factItems.length ? "needs-review" : "missing", factRefs, "事实按材料整理，须经当事人和律师复核"),
      customField("evidence-list", "证据及证明目的", evidenceText2, "facts", true, matter.evidence.length ? "needs-review" : "missing", matter.evidence.flatMap((item) => [{ documentId: item.id, path: item.source.path, locator: item.source.ref, excerpt: item.source.excerpt, ...item.source.url ? { url: item.source.url } : {} }]), "证据编号、原件和证明力须复核"),
      customField("legal-basis", "法律依据及核验状态", authorityText2, "procedure", false, matter.authorities.every((authority) => authority.status === "official-verified") && matter.authorities.length ? "filled" : "needs-review", matter.authorities.flatMap((authority) => {
        const source = matter.sources.find((document) => document.sourceUrl === authority.sourceUri);
        return source ? [{ documentId: source.id, path: source.snapshotPaths?.text || source.path, locator: authority.article, excerpt: authority.quotedText, url: authority.sourceUri }] : [];
      }), "引用前须核对官方现行文本"),
      field(buyer?.address, "claimant-registered-address", "原告注册地/登记地", "parties", false, "【待补充】", "注册地与主要办事机构所在地可能不同，需核对登记信息"),
      customField("claimant-org-type", "原告组织类型", "【待确认组织类型】", "parties", false, "missing", [], "按登记信息选择法人或非法人组织类型"),
      customField("claimant-representative-title", "原告法定代表人职务", "【待补充】", "parties", false, "missing", [], "职务信息待补充"),
      field(buyer?.contact, "claimant-contact", "原告联系电话", "parties", false, "【待补充】", "联系电话待补充"),
      field(seller?.address, "respondent-registered-address", "被告注册地/登记地", "parties", false, "【待补充】", "注册地需核对登记信息"),
      customField("respondent-org-type", "被告组织类型", "【待确认组织类型】", "parties", false, "missing", [], "按登记信息选择组织类型"),
      customField("respondent-representative-title", "被告法定代表人职务", "【待补充】", "parties", false, "missing", [], "职务信息待补充"),
      field(seller?.contact, "respondent-contact", "被告联系电话", "parties", false, "【待补充】", "联系电话待补充"),
      customField("price-claim", "给付价款请求", "无（当前按买方为原告整理）", "claims", false, "missing", [], "当前按买方索赔路径生成，不自动主张卖方价款请求"),
      detail("interest-claim", "迟延履行利息或违约金", clauseField("breach")?.value ?? "【利息、违约金及计算方式待核查】", "claims", clauseField("breach")?.sourceRefs ?? [], "需区分合同约定、法定依据及计算起止日"),
      detail("loss-claim", "卖方违约损失", amount ? `支付赔偿金 ${amount} ${unit}（${selectedScenario?.name}）；具体情形及损失计算依据见所附明细。` : "【损失金额及依据待确认】", "claims", amountRefs, "损失项目、实际支付和因果关系须复核；暂计不代表法院支持或已经递交"),
      detail("defect-remedy", "标的物瑕疵责任", qualityRefs.length ? "【待确认选择修理、重作、更换、退货或减少价款】" : "【是否存在瑕疵及责任方式待确认】", "claims", qualityRefs, "不得由系统代替当事人选择救济方式"),
      customField("performance-remedy", "继续履行或解除合同", "【待确认继续履行或解除合同】", "claims", false, "missing", [], "属于权利处分事项，必须由当事人及律师确认"),
      customField("guarantee-claim", "担保权利请求", "【现有材料未提供担保请求依据】", "claims", false, "missing", [], "担保请求及从合同材料待核查"),
      customField("realization-costs", "实现债权费用", "【律师费、保全费等实现债权费用待核查】", "claims", false, "missing", [], "需要合同依据、实际支出及合理性材料"),
      customField("litigation-costs", "诉讼费用请求", "是√ 否□", "claims", false, "missing", [], "诉讼费用承担请求待确认"),
      customField("other-claims", "其他请求", "【其他诉讼请求待确认】", "claims", false, "missing", [], "未识别的请求不得自动补写"),
      detail("jurisdiction-clause", "管辖约定", clauseField("jurisdiction")?.value ?? "【仲裁或法院管辖约定待核查】", "procedure", jurisdictionRefs, "条款存在不等于管辖约定当然有效"),
      customField("preservation", "诉前保全情况", "【是否已采取诉前保全待确认】", "procedure", false, "missing", [], "保全法院、时间及案号不得推定"),
      detail("contract-signing", "合同签订情况", contractField("signed-at")?.value ?? "【合同名称、编号、签订时间及地点待补充】", "facts", contractField("signed-at")?.sourceRefs ?? [], "签订情况需与合同首页及签署页核对"),
      detail("contract-parties", "合同主体", `出卖人（卖方）：${seller?.name.value ?? "【待补充】"}
买受人（买方）：${buyer?.name.value ?? "【待补充】"}`, "facts", partyRefs, "合同主体需与签章及登记信息核对"),
      detail("subject-matter", "买卖标的物", contractField("subject-matter")?.value ?? "【标的物名称、规格、质量和数量待补充】", "facts", contractField("subject-matter")?.sourceRefs ?? [], "标的物及技术附件需核查"),
      detail("price-and-payment", "合同价格及支付方式", `${contractField("contract-price")?.value ? `总价 ${contractField("contract-price").value} 元` : "【总价待补充】"}；${clauseField("payment")?.value ?? "【支付方式待补充】"}`, "facts", [...contractField("contract-price")?.sourceRefs ?? [], ...clauseField("payment")?.sourceRefs ?? []], "含税口径、付款节点和分期方式需核查"),
      detail("delivery-terms", "交付与验收约定", [clauseField("delivery")?.value, clauseField("acceptance")?.value].filter(Boolean).join("\n") || "【交货时间、地点、方式、安装调试和验收约定待补充】", "facts", [...clauseField("delivery")?.sourceRefs ?? [], ...clauseField("acceptance")?.sourceRefs ?? []], "交付和风险承担须结合实际履行核查"),
      detail("quality-terms", "质量标准与异议期限", [clauseField("quality-objection")?.value, clauseField("acceptance")?.value].filter(Boolean).join("\n") || "【质量标准、检验方式和异议期限待补充】", "facts", qualityRefs, "质量条款和技术标准须结合附件核查"),
      detail("breach-terms", "违约金或定金约定", clauseField("breach")?.value ?? "【违约金、定金及迟延履行约定待补充】", "facts", clauseField("breach")?.sourceRefs ?? [], "违约金与定金不得混同，适用条件需复核"),
      detail("performance-paid", "价款支付情况", performanceFacts.map((fact) => fact.text).join("\n") || "【实际支付情况待核查】", "facts", performanceFacts.flatMap((fact) => fact.sourceRefs), "开票金额不直接作为实际付款金额，须核查支付凭证"),
      customField("performance-overdue", "逾期付款情况", "【逾期付款金额及期间待核查】", "facts", false, "missing", [], "需结合应付日和实际支付流水"),
      customField("performance-unpaid", "未付款情况", "【未付款金额及依据待核查】", "facts", false, "missing", [], "不能由开票总额直接推定欠款"),
      detail("performance-delivered", "标的物交付情况", deliveredFacts.map((fact) => fact.text).join("\n") || "【待定】", "facts", deliveredFacts.flatMap((fact) => fact.sourceRefs), "交付数量、时间及验收情况待核查；合同约定不等于实际交付"),
      detail("delay-facts", "迟延履行情况", demandFacts.map((fact) => fact.text).join("\n") || "【是否存在迟延履行及具体期间待核查】", "facts", demandFacts.flatMap((fact) => fact.sourceRefs), "迟延履行不能仅由合同期限推定"),
      detail("demand-facts", "催告履行情况", demandFacts.map((fact) => fact.text).join("\n") || "【催告时间、方式及送达情况待补充】", "facts", demandFacts.flatMap((fact) => fact.sourceRefs), "催告须保留内容和送达证据"),
      detail("quality-dispute", "质量争议", qualityFacts.map((fact) => fact.text).join("\n") || "【质量争议及具体表现待补充】", "facts", qualityFacts.flatMap((fact) => fact.sourceRefs), "质量异议事实须核查提出时间、内容和送达"),
      detail("nonconformance", "不符合约定情况", qualityFacts.map((fact) => fact.text).join("\n") || "【质量规格或履行方式是否符合约定待核查】", "facts", qualityFacts.flatMap((fact) => fact.sourceRefs), "需将实际状况与合同技术标准逐项对照"),
      detail("quality-negotiation", "质量协商情况", qualityFacts.map((fact) => fact.text).join("\n") || "【质量协商、维修及双方沟通情况待补充】", "facts", qualityFacts.flatMap((fact) => fact.sourceRefs), "协商过程不等于责任已经确认"),
      detail("termination-notice", "解除通知情况", terminationFacts.map((fact) => fact.text).join("\n") || "【是否通知解除及通知到达时间待确认】", "facts", terminationFacts.flatMap((fact) => fact.sourceRefs), "合同解除条款不等于已经发出解除通知"),
      detail("damages-calculation", "利息、违约金及赔偿金计算", lossFormula, "facts", amountRefs, "金额必须与所附计算明细一致并复核"),
      customField("guarantee-facts", "担保事实", "【现有材料未显示担保事实，待核查】", "facts", false, "missing", [], "抵押、质押、保证及登记事实需另行补证"),
      detail("liability-basis", "请求承担责任的依据", liabilityBasisText, "procedure", [...clauseField("breach")?.sourceRefs ?? [], ...factRefs], "法律依据的适用须由律师结合请求权基础复核"),
      detail("other-notes", "其他需要说明的内容", matter.contradictions.map((item) => item.message).join("\n") || "【其他事实、相反证据及程序事项待补充】", "facts", matter.contradictions.flatMap((item) => item.sourceRefs), "矛盾和不利事实不得省略"),
      customField("mediation-knowledge", "调解知晓情况", "【待当事人确认是否了解调解方式】", "procedure", false, "missing", [], "由当事人自行确认"),
      customField("mediation-benefits", "先行调解了解程度", "【待当事人确认】", "procedure", false, "missing", [], "由当事人自行确认"),
      customField("mediation-preference", "先行调解意愿", "【待定】", "procedure", false, "missing", [], "待当事人选择是、否或暂不确定，不得代替决定"),
      customField("signature-name", "具状人", "【待签署】", "signature", true, "missing", [], "须由适格具状人签署"),
      customField("signature-date", "起诉日期", "【待填写】", "signature", true, "missing", [], "实际提交日期填写")
    ];
    const issues = validatePleading(fields, amount, selectedScenario?.total, true);
    return { templateId: template.id, templateName: template.name, templateKind: template.kind, causeOfAction: template.causeOfAction, ...template.officialSourceUrl ? { officialSourceUrl: template.officialSourceUrl } : {}, templateVersion: template.version, fields, issues, ...amount ? { claimedAmount: amount } : {} };
  }

  // src/legalPleading/data.ts
  function pleadingTemplateData(pleading) {
    return Object.fromEntries(pleading.fields.map((field2) => [field2.id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), field2.value || " "]));
  }
  function pleadingSourceTable(pleading) {
    const lines = ["| 字段 | 填写值 | 状态 | 来源 |", "| --- | --- | --- | --- |"];
    const status = (field2) => field2.status;
    for (const field2 of pleading.fields) lines.push(`| ${field2.label} | ${field2.value.replace(/\|/g, "\\|").replace(/\n/g, "<br>")} | ${status(field2)} | ${field2.sourceRefs.map((ref) => `${ref.path} ${ref.locator}`).join("<br>") || field2.note || "—"} |`);
    return lines.join("\n");
  }

  // src/shared/sha256.ts
  var K = new Uint32Array([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  function utf8(value) {
    const bytes = [];
    for (let index = 0; index < value.length; index += 1) {
      let code = value.charCodeAt(index);
      if (code >= 55296 && code <= 56319 && index + 1 < value.length) {
        const low = value.charCodeAt(index + 1);
        if (low >= 56320 && low <= 57343) {
          code = 65536 + (code - 55296 << 10) + low - 56320;
          index += 1;
        }
      }
      if (code < 128) bytes.push(code);
      else if (code < 2048) bytes.push(192 | code >> 6, 128 | code & 63);
      else if (code < 65536) bytes.push(224 | code >> 12, 128 | code >> 6 & 63, 128 | code & 63);
      else bytes.push(240 | code >> 18, 128 | code >> 12 & 63, 128 | code >> 6 & 63, 128 | code & 63);
    }
    return new Uint8Array(bytes);
  }
  var rotate = (value, bits) => value >>> bits | value << 32 - bits;
  function sha256Hex(data) {
    const bytes = typeof data === "string" ? utf8(data) : data;
    const bitLength = bytes.length * 8;
    const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLength);
    padded.set(bytes);
    padded[bytes.length] = 128;
    const high = Math.floor(bitLength / 4294967296);
    const low = bitLength >>> 0;
    padded[paddedLength - 8] = high >>> 24 & 255;
    padded[paddedLength - 7] = high >>> 16 & 255;
    padded[paddedLength - 6] = high >>> 8 & 255;
    padded[paddedLength - 5] = high & 255;
    padded[paddedLength - 4] = low >>> 24 & 255;
    padded[paddedLength - 3] = low >>> 16 & 255;
    padded[paddedLength - 2] = low >>> 8 & 255;
    padded[paddedLength - 1] = low & 255;
    const hash = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
    const words = new Uint32Array(64);
    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let index = 0; index < 16; index += 1) {
        const at = offset + index * 4;
        words[index] = (padded[at] << 24 | padded[at + 1] << 16 | padded[at + 2] << 8 | padded[at + 3]) >>> 0;
      }
      for (let index = 16; index < 64; index += 1) {
        const s0 = rotate(words[index - 15], 7) ^ rotate(words[index - 15], 18) ^ words[index - 15] >>> 3;
        const s1 = rotate(words[index - 2], 17) ^ rotate(words[index - 2], 19) ^ words[index - 2] >>> 10;
        words[index] = words[index - 16] + s0 + words[index - 7] + s1 >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = hash;
      for (let index = 0; index < 64; index += 1) {
        const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
        const choose = e & f ^ ~e & g;
        const temporary1 = h + s1 + choose + K[index] + words[index] >>> 0;
        const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
        const majority = a & b ^ a & c ^ b & c;
        const temporary2 = s0 + majority >>> 0;
        h = g;
        g = f;
        f = e;
        e = d + temporary1 >>> 0;
        d = c;
        c = b;
        b = a;
        a = temporary1 + temporary2 >>> 0;
      }
      hash[0] = hash[0] + a >>> 0;
      hash[1] = hash[1] + b >>> 0;
      hash[2] = hash[2] + c >>> 0;
      hash[3] = hash[3] + d >>> 0;
      hash[4] = hash[4] + e >>> 0;
      hash[5] = hash[5] + f >>> 0;
      hash[6] = hash[6] + g >>> 0;
      hash[7] = hash[7] + h >>> 0;
    }
    return [...hash].map((value) => value.toString(16).padStart(8, "0")).join("");
  }

  // src/legalCaseLaw/caseProfile.ts
  var LEGAL_CONCEPT_PATTERNS = {
    "equipment-sale": /设备|机器|生产线/,
    "real-estate": /房屋|不动产|商品房|房地产/,
    loan: /借款|借贷|贷款/,
    lease: /租赁|承租|出租/,
    construction: /建设工程|施工|工程量|签证/,
    agency: /代理|委托合同|居间/,
    quality: /质量|瑕疵|技术标准/,
    acceptance: /验收|检验/,
    "quality-objection": /质量异议|异议期限|提出异议/,
    repair: /维修|修理|修复/,
    "repair-loss": /维修费|修理费|修复费用/,
    delivery: /交付|交货|供货/,
    payment: /付款|支付|货款/,
    invoice: /发票|票据|开票/,
    "actual-payment": /银行回单|转账凭证|实际付款|已付款/,
    termination: /解除合同|解除通知|解除权/,
    "continue-performance": /继续履行/,
    damages: /损失|赔偿/,
    interest: /利息|违约金/,
    "lost-profit": /可得利益|停产损失/,
    jurisdiction: /管辖|仲裁/,
    guarantee: /担保|保证|抵押|质押/,
    "third-party-repair": /第三方维修|维修有限公司/
  };
  function conceptsOf(text) {
    return Object.entries(LEGAL_CONCEPT_PATTERNS).filter(([, pattern]) => pattern.test(text)).map(([concept]) => concept);
  }
  function buildCaseResearchProfile(matter) {
    const issues = matter.issues.map((issue2) => issue2.question);
    const claims = matter.issues.flatMap((issue2) => issue2.paths.filter((path) => path.party === "claimant").map((path) => path.position));
    const defenses = matter.issues.flatMap((issue2) => issue2.paths.filter((path) => path.party === "respondent").map((path) => path.position));
    const facts = matter.facts.map((fact) => fact.text);
    const authorities = matter.authorities.map((authority) => `${authority.law}${authority.article}`);
    const sourceText = [matter.title, matter.contract?.contractType ?? "", ...issues, ...claims, ...defenses, ...facts, ...authorities].join("\n");
    const transactionType = conceptsOf(sourceText).includes("equipment-sale") ? "equipment-sale" : matter.contract?.contractType ?? "unknown";
    const fingerprint = sha256Hex(JSON.stringify({ matterId: matter.id, sourceText }));
    return {
      matterId: matter.id,
      fingerprint,
      causeOfAction: matter.causeOfAction,
      transactionType,
      issues,
      claims,
      defenses,
      facts,
      authorities,
      concepts: [...new Set(conceptsOf(sourceText))]
    };
  }
  function transactionGroup(profile) {
    if (profile.transactionType !== "unknown") return profile.transactionType;
    for (const candidate of ["real-estate", "loan", "lease", "construction", "agency"]) if (profile.concepts.includes(candidate)) return candidate;
    return profile.concepts.includes("equipment-sale") ? "equipment-sale" : "unknown";
  }

  // src/legalCaseLaw/argumentMatrix.ts
  function buildArgumentMatrix(matter, matches) {
    if (!matter) return [];
    return matter.issues.flatMap((issue2) => issue2.paths.flatMap((path) => path.elements.map((element) => {
      const elementConcepts = conceptsOf(`${element.title}
${element.rule}
${element.factsToProve.join("\n")}`);
      const relevant = matches.filter((match) => {
        const shared = elementConcepts.filter((concept) => match.case.concepts.includes(concept));
        return shared.length > 0 || match.materialDifferences.length > 0;
      }).sort((a, b) => b.score.total - a.score.total);
      const supporting = relevant.filter((match) => !match.materialDifferences.length && match.score.total >= 40).slice(0, 3);
      const distinguishing = relevant.filter((match) => match.materialDifferences.length > 0).slice(0, 3);
      const unverifiedEvidence = matter.evidence.filter((item) => element.requiredEvidenceIds.includes(item.id) && item.status !== "verified").map((item) => item.id);
      return {
        issueId: issue2.id,
        issue: issue2.question,
        elementId: element.id,
        element: element.title,
        position: path.position,
        status: distinguishing.length ? "distinguishable" : supporting.length ? "supported-candidate" : "unresolved",
        supportingCaseIds: supporting.map((match) => match.case.id),
        distinguishingCaseIds: distinguishing.map((match) => match.case.id),
        evidenceIds: [...element.requiredEvidenceIds],
        unresolvedFacts: [
          ...unverifiedEvidence.map((id) => `${id} 尚未完成人工复核`),
          ...(element.counterEvidenceIds ?? []).map((id) => `${id} 可能构成相反证据，需正面分析`)
        ],
        ruleCandidates: supporting[0]?.ruleCandidates.slice(0, 2) ?? []
      };
    })));
  }
  function argumentMatrixMarkdown(entries) {
    if (!entries.length) return [];
    return ["## 诉辩对照矩阵", "", "> 本矩阵只用于定位支持和可区分材料，不自动认定要件成立或裁判结果。", ...entries.flatMap((entry) => [
      `### ${entry.issue} / ${entry.element}`,
      "",
      `- 处理状态：${entry.status === "supported-candidate" ? "存在支持性候选规则" : entry.status === "distinguishable" ? "存在需要区分的案例" : "要件与案例关联不足"}`,
      `- 支持候选：${entry.supportingCaseIds.join("、") || "无"}`,
      `- 可区分候选：${entry.distinguishingCaseIds.join("、") || "无"}`,
      `- 关联证据：${entry.evidenceIds.join("、") || "无"}`,
      `- 未决事项：${entry.unresolvedFacts.join("；") || "无"}`,
      ...entry.ruleCandidates.map((rule) => `> ${rule}`)
    ])];
  }

  // src/legalCaseLaw/ranker.ts
  function terms(text) {
    const output = /* @__PURE__ */ new Set();
    const compact = text.replace(/\s+/g, "");
    for (const concept of conceptsOf(text)) output.add(concept);
    for (const token2 of compact.match(/[a-zA-Z][a-zA-Z0-9_.-]{1,}|\d+(?:\.\d+)?/g) ?? []) output.add(token2.toLowerCase());
    for (let index = 0; index < compact.length - 1; index += 1) {
      const pair = compact.slice(index, index + 2);
      if (/^[一-龥]{2}$/.test(pair)) output.add(pair);
    }
    return [...output];
  }
  function bm25(profile, document, corpus) {
    const queryTerms = new Set(terms([...profile.issues, ...profile.facts, ...profile.concepts].join(" ")));
    const documentTerms = terms(document.fullText);
    if (!queryTerms.size || !documentTerms.length) return 0;
    const frequencies = /* @__PURE__ */ new Map();
    for (const term of documentTerms) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    const averageLength = corpus.reduce((sum2, item) => sum2 + terms(item.fullText).length, 0) / Math.max(1, corpus.length);
    const documentCount = corpus.length;
    const documentFrequency = /* @__PURE__ */ new Map();
    for (const item of corpus) for (const term of new Set(terms(item.fullText))) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    const k1 = 1.5;
    const b = 0.75;
    let raw = 0;
    for (const term of queryTerms) {
      const frequency = frequencies.get(term) ?? 0;
      if (!frequency) continue;
      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (documentCount - df + 0.5) / (df + 0.5));
      raw += idf * (frequency * (k1 + 1)) / (frequency + k1 * (1 - b + b * documentTerms.length / Math.max(1, averageLength)));
    }
    return Math.min(1, raw / Math.max(1, queryTerms.size * 1.8));
  }
  function overlap(left, right) {
    const rightSet = new Set(right);
    return left.filter((item) => rightSet.has(item));
  }
  function round(value) {
    return Math.round(value * 100) / 100;
  }
  function scoreCaseLaw(profile, document, corpus) {
    const sharedConcepts = overlap(profile.concepts, document.concepts);
    const sharedIssues = overlap(profile.concepts, document.issues);
    const sharedAuthorities = profile.authorities.filter((authority) => {
      const article = authority.match(/第[一二三四五六七八九十百千零〇]+条$/)?.[0];
      return article ? document.fullText.includes(article) : false;
    });
    const profileGroup = transactionGroup(profile);
    const transactionConflict = profileGroup !== "unknown" && document.transactionType !== "unknown" && profileGroup !== document.transactionType;
    const causeScore = profile.causeOfAction === document.causeOfAction ? 20 : document.causeOfAction === "unknown" ? 4 : 0;
    const issueScore = Math.min(25, sharedIssues.length * 8 + sharedConcepts.filter((concept) => ["quality", "acceptance", "quality-objection", "termination", "payment", "damages"].includes(concept)).length * 3);
    const factScore = Math.min(20, sharedConcepts.length * 3);
    const authorityScore = Math.min(10, sharedAuthorities.length * 5);
    const transactionScore = transactionConflict ? 0 : profileGroup === document.transactionType && profileGroup !== "unknown" ? 10 : 3;
    const lexical = bm25(profile, document, corpus) * 15;
    const penalty = transactionConflict ? 45 : 0;
    const score = {
      lexical: round(lexical),
      cause: causeScore,
      issues: issueScore,
      facts: factScore,
      authorities: authorityScore,
      transaction: transactionScore,
      penalty,
      total: round(Math.max(0, lexical + causeScore + issueScore + factScore + authorityScore + transactionScore - penalty))
    };
    const caseOnly = document.concepts.filter((concept) => !profile.concepts.includes(concept) && !["quality", "acceptance", "payment", "invoice", "damages"].includes(concept));
    const unknownFacts = caseOnly.slice(0, 6).map((concept) => `本案材料未显示案例中的“${concept}”事实，不能据此认定与本案相同`);
    const materialDifferences = transactionConflict ? [`交易结构不同：本案为${profileGroup}，案例为${document.transactionType}`] : [];
    const excerpts = ["headnotes", "facts", "reasoning"].flatMap(
      (section) => document.sections[section].filter((text) => sharedConcepts.some((concept) => text.includes(concept) || conceptsOf(text).some((item) => sharedConcepts.includes(item)))).slice(0, 2).map((text) => ({ section, text, concepts: sharedConcepts.filter((concept) => text.includes(concept) || conceptsOf(text).includes(concept)) }))
    ).slice(0, 5);
    const ruleCandidates = document.sections.headnotes.slice(0, 3);
    const cautions = [
      "案例相似性仅用于律师检索，不等于当前案件必然获得相同裁判结果。",
      ...document.concepts.includes("international-sale") ? ["该案涉及国际货物买卖及 CISG/法律适用问题，不能直接替代国内设备买卖规则分析。"] : [],
      ...document.concepts.includes("consumer-vehicle") ? ["该案涉及生活消费购车和消费者权益保护，不能直接套用于一般商事设备采购。"] : [],
      ...document.concepts.includes("historical-law") ? ["案例包含历史时期法律文本及裁判规则，引用前必须核对现行法律和司法解释。"] : [],
      ...unknownFacts,
      ...materialDifferences,
      ...document.kind === "guiding" ? [] : ["该材料不属于最高人民法院指导案例，不得按指导案例效力引用。"]
    ];
    return { case: document, score, sharedConcepts, unknownFacts, materialDifferences, excerpts, ruleCandidates, cautions };
  }
  function searchCaseLaw(profile, cases, libraryVersion, searchedAt = 0, matter) {
    const verified = cases.filter((item) => item.sourceVerified && item.fullText.trim());
    const matches = verified.map((item) => scoreCaseLaw(profile, item, verified));
    const guidingCases = matches.filter((match) => match.case.kind === "guiding" && match.score.total >= 60 && !match.materialDifferences.length).sort((a, b) => b.score.total - a.score.total).slice(0, 5);
    const extendedCases = matches.filter((match) => match.case.kind !== "guiding" && match.score.total >= 60 && !match.materialDifferences.length).sort((a, b) => b.score.total - a.score.total).slice(0, 5);
    const included = new Set([...guidingCases, ...extendedCases].map((match) => match.case.id));
    const excluded = matches.filter((match) => !included.has(match.case.id)).sort((a, b) => b.score.total - a.score.total).slice(0, 5).map((match) => ({
      case: match.case,
      score: match.score.total,
      reason: match.materialDifferences.length ? match.materialDifferences.join("；") : match.score.total < 60 ? "结构相关性分数未达到纳入阈值，不作为相似案例推荐" : "已有相关性更高的同类型候选"
    }));
    const warnings = [
      ...cases.some((item) => !item.sourceVerified) ? ["部分案例未完成官方正文核验，已排除在正式结果之外。"] : [],
      ...guidingCases.length ? [] : ["未找到达到阈值的最高人民法院指导案例；不会用其他案例冒充指导案例。"],
      ...extendedCases.length ? ["扩展结果与指导案例分开展示，其案例类型和效力不得混同。"] : ["未找到达到阈值的公报、典型案例或其他裁判文书。"]
    ];
    return { profile, libraryVersion, searchedAt, guidingCases, extendedCases, excluded, warnings, argumentMatrix: buildArgumentMatrix(matter, matches) };
  }

  // src/legalCaseLaw/indexStore.ts
  var OFFICIAL_CASE_HOSTS = /* @__PURE__ */ new Set(["www.court.gov.cn", "court.gov.cn", "gongbao.court.gov.cn", "wenshu.court.gov.cn"]);
  function isOfficialCaseUrl(value) {
    const url = parseAbsoluteUrl(value);
    return url?.protocol === "https:" && OFFICIAL_CASE_HOSTS.has(url.hostname);
  }
  function parseCaseTextSections(text) {
    const markers = ["裁判要点", "基本案情", "裁判结果", "裁判理由"];
    const positions = markers.map((marker) => ({ marker, index: text.indexOf(marker) })).filter((item) => item.index >= 0).sort((a, b) => a.index - b.index);
    const slices = /* @__PURE__ */ new Map();
    for (let index = 0; index < positions.length; index += 1) {
      const current2 = positions[index];
      const next = positions[index + 1];
      slices.set(current2.marker, text.slice(current2.index + current2.marker.length, next?.index).replace(/^[：:\s]+/, "").trim());
    }
    const paragraphs = (value) => value.split(/\r?\n+/).map((item) => item.trim()).filter(Boolean);
    return {
      headnotes: paragraphs(slices.get("裁判要点") ?? ""),
      facts: paragraphs(slices.get("基本案情") ?? (positions.length ? "" : text.slice(0, 4e3))),
      reasoning: paragraphs(slices.get("裁判理由") ?? ""),
      disposition: paragraphs(slices.get("裁判结果") ?? "")
    };
  }
  function validateCaseDocument(document) {
    const errors = [];
    if (!document.id.trim() || !document.title.trim()) errors.push("案例 ID 或案名缺失");
    if (!["guiding", "gazette", "typical", "judgment"].includes(document.kind)) errors.push("案例类型无效");
    if (!isOfficialCaseUrl(document.officialUrl)) errors.push("案例来源不是受支持的官方 HTTPS 域名");
    if (!document.fullText.trim()) errors.push("案例正文为空");
    if (!/^[a-f0-9]{64}$/.test(document.contentHash)) errors.push("案例正文哈希无效");
    if (document.sourceVerified && document.kind === "guiding" && (!document.caseNumber || !document.sections.headnotes.length || !document.sections.facts.length)) errors.push("指导案例缺少编号、裁判要点或基本案情，不能标为已核验");
    if (document.sourceVerified && document.kind === "guiding" && !document.fullText.includes(document.caseNumber ?? "")) errors.push("官方正文未包含指导案例编号");
    if (document.sourceVerified && document.kind === "typical" && (!document.sections.facts.length || !document.sections.reasoning.length)) errors.push("典型案例缺少基本案情或典型意义，不能标为已核验");
    return errors;
  }
  function validateCaseLawIndex(index) {
    if (index.schemaVersion !== 1 || !index.libraryVersion.trim() || !Array.isArray(index.cases)) return ["案例索引结构或版本无效"];
    const errors = [];
    const ids = /* @__PURE__ */ new Set();
    for (const document of index.cases) {
      if (ids.has(document.id)) errors.push(`案例 ID 重复：${document.id}`);
      ids.add(document.id);
      errors.push(...validateCaseDocument(document).map((error) => `${document.title}：${error}`));
    }
    return errors;
  }
  function caseContentHash(text) {
    return sha256Hex(text);
  }

  // src/legalCaseLaw/officialSources.ts
  function extractMarkedText(text, startMarker, endMarker) {
    const start = text.indexOf(startMarker);
    if (start < 0) throw new Error(`官方批次正文未找到当前案例标题：${startMarker}`);
    const end = endMarker ? text.indexOf(endMarker, start + startMarker.length) : -1;
    return text.slice(start, end < 0 ? text.length : end).trim();
  }
  function parseTypicalSections(text) {
    const part = (start, end) => {
      const from = text.indexOf(start);
      if (from < 0) return "";
      const to = end ? text.indexOf(end, from + start.length) : -1;
      return text.slice(from + start.length, to < 0 ? text.length : to);
    };
    const paragraphs = (value) => value.split(/\r?\n+/).map((line) => line.trim()).filter(Boolean);
    return {
      headnotes: [],
      facts: paragraphs(part("（一）基本案情", "（二）裁判结果")),
      disposition: paragraphs(part("（二）裁判结果", "（三）典型意义")),
      reasoning: paragraphs(part("（三）典型意义", void 0))
    };
  }
  function buildOfficialCaseRefresh(seed, captured) {
    try {
      if (!isOfficialCaseUrl(seed.officialUrl)) throw new Error("案例来源不在官方域名白名单");
      if (!isOfficialCaseUrl(captured.url)) throw new Error("官方页面重定向到了非官方地址");
      const extractedText = seed.extraction ? extractMarkedText(captured.text, seed.extraction.startMarker, seed.extraction.endMarker) : captured.text;
      const candidate = {
        ...seed,
        officialUrl: captured.url,
        fullText: extractedText,
        contentHash: caseContentHash(extractedText),
        capturedAt: captured.capturedAt,
        sections: seed.extraction?.sectionStyle === "typical" ? parseTypicalSections(extractedText) : parseCaseTextSections(extractedText),
        sourceVerified: true,
        snapshotPaths: captured.snapshotPaths,
        verificationError: void 0
      };
      const errors = validateCaseDocument(candidate);
      if (errors.length) return { ...candidate, sourceVerified: false, verificationError: errors.join("；") };
      return candidate;
    } catch (error) {
      return { ...seed, sourceVerified: false, verificationError: error instanceof Error ? error.message : String(error) };
    }
  }
  function mergeRefreshedCases(existing, refreshed) {
    const byId = new Map(existing.map((item) => [item.id, item]));
    const warnings = [];
    for (const candidate of refreshed) {
      const previous = byId.get(candidate.id);
      if (candidate.sourceVerified || !previous) byId.set(candidate.id, candidate);
      else {
        warnings.push(`${candidate.title}：本次官方核验失败，保留上一有效版本。${candidate.verificationError ?? ""}`);
        byId.set(candidate.id, { ...previous, verificationError: candidate.verificationError });
      }
    }
    return { cases: [...byId.values()], warnings };
  }
  function mergeRefreshedIndex(existing, refreshed, libraryVersion, updatedAt) {
    const merged = mergeRefreshedCases(existing.cases, refreshed);
    return { index: { ...existing, libraryVersion, updatedAt, cases: merged.cases }, warnings: merged.warnings };
  }

  // src/legalCaseLaw/report.ts
  function kindLabel(kind) {
    return kind === "guiding" ? "最高人民法院指导案例" : kind === "gazette" ? "最高人民法院公报案例" : kind === "typical" ? "典型案例" : "其他裁判文书";
  }
  function matchMarkdown(match) {
    const { case: item, score } = match;
    return [
      `### ${item.caseNumber ? `${item.caseNumber}：` : ""}${item.title}`,
      "",
      `- 案例类型：${kindLabel(item.kind)}`,
      `- 案由：${item.causeOfAction}`,
      `- 法院：${item.court}`,
      `- 官方来源：${item.officialUrl}`,
      `- 正文 SHA-256：${item.contentHash}`,
      `- 相关性评分：${score.total}（词法 ${score.lexical}；案由 ${score.cause}；争点 ${score.issues}；事实 ${score.facts}；法条 ${score.authorities}；交易结构 ${score.transaction}；扣减 ${score.penalty}）`,
      "",
      "#### 相同或相近要素",
      `- ${match.sharedConcepts.join("、") || "未形成足够明确的共同要素"}`,
      "",
      "#### 裁判规则候选原文",
      ...match.ruleCandidates.map((rule) => `> ${rule}`),
      "",
      "#### 匹配原文",
      ...match.excerpts.map((excerpt) => `> [${excerpt.section}] ${excerpt.text}`),
      "",
      "#### 未查明事实与边界",
      ...[...match.unknownFacts, ...match.materialDifferences, ...match.cautions].map((caution) => `- ${caution}`)
    ];
  }
  function caseLawReportMarkdown(result) {
    const { profile } = result;
    return [
      "# 类案检索与裁判规则核查报告",
      "",
      `> 本报告由本地规则排序生成，只用于律师检索与复核，不预测裁判结果，不构成法律意见。`,
      "",
      "## 检索画像",
      "",
      `- 案由：${profile.causeOfAction}`,
      `- 交易结构：${profile.transactionType}`,
      `- 争议焦点：${profile.issues.join("；") || "未识别"}`,
      `- 法律概念：${profile.concepts.join("、")}`,
      `- 已列法条：${profile.authorities.join("；") || "未提供"}`,
      `- 案件指纹：${profile.fingerprint}`,
      `- 案例库版本：${result.libraryVersion}`,
      `- 检索时间：${new Date(result.searchedAt).toISOString()}`,
      "",
      ...argumentMatrixMarkdown(result.argumentMatrix),
      "",
      "## 最高人民法院指导案例",
      ...result.guidingCases.length ? result.guidingCases.flatMap(matchMarkdown) : ["未达到纳入阈值的指导案例。"],
      "",
      "## 公报、典型案例及其他裁判文书（扩展结果）",
      ...result.extendedCases.length ? result.extendedCases.flatMap(matchMarkdown) : ["未达到纳入阈值的扩展案例。"],
      "",
      "## 候选排除与不得混同说明",
      ...result.excluded.map((item) => `- ${item.case.title}：${item.reason}（相关性分数 ${item.score}）`),
      ...result.warnings.map((warning) => `- ${warning}`),
      "- 扩展案例不得冒充最高人民法院指导案例；相似事实不等于相同裁判结果，裁判规则仍须结合本案证据、诉辩主张和现行法律复核。"
    ].join("\n");
  }

  // src/legalHearing/plan.ts
  var UNKNOWN = "现有材料未显示，待核实。";
  var AMOUNT_CAUTION = "本情景仅为诉讼策略测算，须复核实际发生、因果关系、扣减项目及证据，不代表法院支持金额。";
  var DISCLAIMER = "本开庭准备包由确定性规则依据现有材料生成，仅供承办律师内部复核，不构成法律意见或裁判预测；材料记载不等于法庭认定，复核占位不得直接用于出庭定稿。";
  function unique(items) {
    return [...new Set(items)];
  }
  function otherSide(side) {
    return side === "claimant" ? "respondent" : "claimant";
  }
  function sideLabel(side) {
    return side === "claimant" ? "原告方" : "被告方";
  }
  function evidenceRef(item) {
    return {
      documentId: item.id,
      path: item.source.path,
      locator: item.source.ref,
      excerpt: item.source.excerpt,
      ...item.source.url ? { url: item.source.url } : {}
    };
  }
  function refsForEvidenceIds(ids, evidence) {
    return ids.flatMap((id) => {
      const item = evidence.find((candidate) => candidate.id === id);
      return item ? [evidenceRef(item)] : [];
    });
  }
  function validEvidenceIds(ids, evidence) {
    const known = new Set(evidence.map((item) => item.id));
    return unique(ids.filter((id) => known.has(id)));
  }
  function factEvidenceIds(fact, evidence) {
    const sourceIds2 = new Set(fact.sourceRefs.map((ref) => ref.documentId));
    return evidence.filter((item) => item.factId === fact.id || sourceIds2.has(item.id)).map((item) => item.id);
  }
  function isOcrOrCopy(item, matter) {
    const source = matter.sources.find((document) => document.id === item.id || document.path === item.source.path || document.snapshotPaths?.text === item.source.path);
    return item.kind === "copy" || Boolean(source && (/ocr/i.test(source.extractionKind) || source.ocrPages?.some((page) => page.method === "ocr") || source.warnings.some((warning) => /OCR|识别/i.test(warning))));
  }
  function buildParty(side, party) {
    const contractRole = side === "claimant" ? "买方" : "卖方";
    if (!party || !party.name.value.trim()) {
      return { side, litigationRole: side === "claimant" ? "原告" : "被告", contractRole, name: UNKNOWN, status: "missing", sourceRefs: [] };
    }
    return {
      side,
      litigationRole: side === "claimant" ? "原告" : "被告",
      contractRole,
      name: party.name.value,
      status: party.name.status === "filled" ? "sourced" : party.name.status,
      sourceRefs: party.name.sourceRefs
    };
  }
  function buildFact(fact, matter) {
    const evidenceIds = factEvidenceIds(fact, matter.evidence);
    const ocrOrCopy = evidenceIds.some((id) => {
      const item = matter.evidence.find((candidate) => candidate.id === id);
      return item ? isOcrOrCopy(item, matter) : false;
    });
    const needsReview = fact.status !== "reviewed" || ocrOrCopy;
    const prefix = fact.status === "inferred" ? "基于现有材料的分析线索（待核实）" : needsReview ? "现有材料显示（未经完整复核，待核实）" : "材料记载（仍待法庭审查）";
    return {
      id: fact.id,
      text: `${prefix}：${fact.text}`,
      status: fact.status === "reviewed" && !ocrOrCopy ? "reviewed-material" : fact.status === "inferred" ? "inferred" : "alleged",
      sourceRefs: fact.sourceRefs,
      evidenceIds,
      ...needsReview ? { reviewNote: ocrOrCopy ? "OCR、截图或复印件内容须对照原件或原始载体复核。" : "该事实尚未完成复核，不得省略待核实状态。" } : {}
    };
  }
  function strongestPosition(issue2, side) {
    const base = issue2.positions[side].trim() || `${sideLabel(side)}完整主张${UNKNOWN}`;
    const paths = issue2.paths.filter((path) => path.party === side).map((path) => {
      const elements = path.elements.map((element) => `${element.title}（${element.status}）`).join("、");
      return `${path.name}：${path.position}${elements ? ` 审查要件：${elements}。` : ""}`;
    });
    return [base, ...paths].join("\n");
  }
  function burdenSources(element, evidence) {
    return refsForEvidenceIds([...element.requiredEvidenceIds, ...element.counterEvidenceIds], evidence);
  }
  function buildBurdens(issue2, evidence) {
    return issue2.paths.flatMap((path) => path.elements.map((element) => ({
      id: `burden-${issue2.id}-${path.id}-${element.id}`,
      pathId: path.id,
      elementId: element.id,
      side: path.party,
      holder: element.burdenHolder || "提出该要件主张的一方",
      requirement: `${element.factsToProve.join("；") || element.title}。证明不足的后果须结合请求权基础和全案证据由律师复核。`,
      rule: element.rule,
      factsToProve: element.factsToProve,
      status: element.status,
      evidenceIds: validEvidenceIds(element.requiredEvidenceIds, evidence),
      missingEvidenceIds: unique(element.missingEvidenceIds),
      sourceRefs: burdenSources(element, evidence)
    })));
  }
  function issueEvidenceIds(issue2, matter) {
    const pathIds = issue2.paths.flatMap((path) => path.elements.flatMap((element) => [...element.requiredEvidenceIds, ...element.counterEvidenceIds]));
    const relatedFactIds = new Set(issue2.relatedFactIds);
    const relatedIds = matter.evidence.filter((item) => relatedFactIds.has(item.factId)).map((item) => item.id);
    const fallbackIds = !pathIds.length && !relatedIds.length ? matter.evidence.map((item) => item.id) : [];
    return validEvidenceIds([...pathIds, ...relatedIds, ...fallbackIds], matter.evidence);
  }
  function evidenceUseBy(issue2, evidenceId) {
    const sides = issue2.paths.filter((path) => path.elements.some((element) => element.requiredEvidenceIds.includes(evidenceId) || element.counterEvidenceIds.includes(evidenceId))).map((path) => path.party);
    return sides.length ? unique(sides) : ["claimant", "respondent"];
  }
  function evidenceReviewNotes(issue2, item, matter, analysis) {
    const notes = analysis.evidenceIssues.filter((evidenceIssue) => evidenceIssue.evidenceId === item.id).map((evidenceIssue) => evidenceIssue.message);
    if (item.status !== "verified") notes.push("证据尚未完成人工复核，仅作材料线索，待核实。");
    if (isOcrOrCopy(item, matter)) notes.push("OCR、截图或复印件须核对原件或原始载体，不表述为法庭已经确认的事实。");
    if (issue2.paths.some((path) => path.elements.some((element) => element.counterEvidenceIds.includes(item.id)))) notes.push("该材料被列为相反或待复核证据，须正面回应。");
    const document = matter.sources.find((source) => source.id === item.id);
    if (document) notes.push(...document.warnings);
    return unique(notes);
  }
  function buildEvidenceOrder(issue2, matter, analysis) {
    return issueEvidenceIds(issue2, matter).map((evidenceId, index) => {
      const item = matter.evidence.find((candidate) => candidate.id === evidenceId);
      const reviewNotes = evidenceReviewNotes(issue2, item, matter, analysis);
      return {
        order: index + 1,
        evidenceId,
        factId: item.factId,
        kind: item.kind,
        status: item.status,
        purpose: item.purpose || `围绕待证事实 ${item.factId} 接受审查`,
        presentation: item.status === "verified" ? "先说明证明目的，再出示可定位来源并接受质证；证明力仍由法庭结合全案证据审查。" : "仅作为待核实材料说明来源、证明目的和复核缺口，不作确定性事实陈述。",
        useBy: evidenceUseBy(issue2, evidenceId),
        reviewNotes,
        sourceRefs: [evidenceRef(item)]
      };
    });
  }
  function buildCrossExamination(evidenceOrder, matter) {
    return evidenceOrder.map((step) => {
      const item = matter.evidence.find((candidate) => candidate.id === step.evidenceId);
      const ocrOrCopy = isOcrOrCopy(item, matter);
      const authenticity = ocrOrCopy ? "真实性及完整性待核实；须对照原件、原图或原始载体核查 OCR、复制和截取过程。" : item.status === "verified" && item.authenticity === "verified" ? "已标注人工复核，仍须核对原件、形成过程、完整性及来源同一性。" : "真实性待核实；须核对原件、形成过程及是否存在删改。";
      const legality = item.legality === "review" ? "取得方式和合法性待专项复核，未复核前不作确定性表述。" : "按现有材料未发现合法性专项提示，仍须核查取得方式、原始载体和提交形式。";
      const probativeValue = `${item.support === "direct" ? "直接证据线索" : item.support === "corroborating" ? "印证证据线索" : "关联性较弱线索"}；${item.status === "verified" ? "证明力仍须结合反证和全案证据判断。" : "未经完整复核，不单独作为确定事实依据。"}`;
      return {
        id: `examine-${step.evidenceId}`,
        evidenceId: step.evidenceId,
        authenticity,
        relevance: `证明目的：${step.purpose}；须说明与争点及待证事实 ${step.factId} 的对应关系。`,
        legality,
        probativeValue,
        questions: unique([
          "该证据的原件或原始载体、形成时间和取得过程能否核对？",
          "摘录是否完整，是否存在影响含义的上下文或相反材料？",
          ocrOrCopy ? "OCR、截图或复制内容是否与原件逐项一致？" : "证据内容与证明目的之间是否存在其他解释？",
          ...item.kind === "recording" ? ["录音哈希、转写版本、说话人及修订记录是否完整？"] : []
        ]),
        sourceRefs: step.sourceRefs
      };
    });
  }
  function buildRebuttals(issue2, evidence) {
    const counterElements = issue2.paths.flatMap((path) => path.elements.filter((element) => element.counterEvidenceIds.length).map((element) => ({ path, element })));
    if (!counterElements.length) {
      return [{
        id: `rebuttal-${issue2.id}-general`,
        trigger: `对方可能就“${issue2.question}”提出相反事实、证据或证明力异议；具体反证现有材料未显示，待核实。`,
        claimantResponse: "原告方应逐项核对相反材料的真实性、关联性、合法性及证明力，并说明其是否足以动摇本方要件事实；未核实部分仅作待核实说明。",
        respondentResponse: "被告方应完整提出相反材料及其证明目的，同时回应本方要件证据和举证不能风险，不仅以单方否认代替证明。",
        evidenceIds: [],
        sourceRefs: []
      }];
    }
    return counterElements.map(({ path, element }) => {
      const evidenceIds = validEvidenceIds(element.counterEvidenceIds, evidence);
      return {
        id: `rebuttal-${issue2.id}-${path.id}-${element.id}`,
        trigger: `针对“${element.title}”存在相反或待复核材料${evidenceIds.length ? `（${evidenceIds.join("、")}）` : "，具体材料待核实"}。`,
        claimantResponse: `原告方应围绕“${element.title}”说明反证能否动摇合同义务、履行事实、因果关系或金额依据，并以可定位证据回应；未经复核的内容不作确定性陈述。`,
        respondentResponse: `被告方应围绕“${element.title}”完整说明反证的来源和证明目的，并回应本方主张所依据的${path.name}及其他要件证据；反证不足的后果待法庭审查。`,
        evidenceIds,
        sourceRefs: refsForEvidenceIds(evidenceIds, evidence)
      };
    });
  }
  function answerForJudge(side, burden) {
    const evidence = burden.evidenceIds.length ? `可提示法庭按顺序查看 ${burden.evidenceIds.join("、")}，逐项说明待证事实、来源和证明力。` : "现有材料未显示支持该要件的完整证据，待核实。";
    const missing = burden.missingEvidenceIds.length ? `尚需补充或复核：${burden.missingEvidenceIds.join("、")}。` : "";
    return `${sideLabel(side)}应答：围绕“${burden.elementId}”说明本方意见。${evidence}${missing}对未复核事实和相反材料不作确定性陈述。`;
  }
  function buildJudgeQuestions(issue2, burdens) {
    if (!burdens.length) {
      return [{
        id: `qa-${issue2.id}-general`,
        question: `法官可能追问：双方对“${issue2.question}”各自的请求权基础、证明责任和证据缺口是什么？`,
        claimantAnswer: "原告方应答：现有材料未显示完整要件与证据链，须先明确请求及证明责任，具体事实待核实。",
        respondentAnswer: "被告方应答：现有材料未显示完整抗辩与证据链，须逐项回应原告请求及证明责任，具体事实待核实。",
        evidenceIds: [],
        sourceRefs: [],
        reviewNote: "法官实际提问及庭上回答须由承办律师根据庭审进展调整。"
      }];
    }
    return burdens.map((burden) => ({
      id: `qa-${burden.id}`,
      question: `法官可能追问：${burden.holder}如何证明“${burden.factsToProve.join("、") || burden.elementId}”，证据缺口和相反材料如何解释？`,
      claimantAnswer: answerForJudge("claimant", burden),
      respondentAnswer: answerForJudge("respondent", burden),
      evidenceIds: burden.evidenceIds,
      sourceRefs: burden.sourceRefs,
      reviewNote: "法官实际提问及庭上回答须由承办律师根据庭审进展调整。"
    }));
  }
  function buildSupplementalMaterials(issue2, burdens, evidenceIds, analysis, matter, includeGeneral) {
    const related = /* @__PURE__ */ new Set([...evidenceIds, ...burdens.flatMap((burden) => burden.missingEvidenceIds)]);
    const gapMessages = analysis.gaps.filter((gap) => gap.id.includes(issue2.id) || gap.evidenceIds.some((id) => related.has(id))).map((gap) => gap.message);
    const burdenMessages = burdens.filter((burden) => burden.missingEvidenceIds.length || burden.status !== "supported").map((burden) => `【${burden.elementId}】现有材料未显示完整证明，待核实并补充：${burden.factsToProve.join("、") || "对应要件证据"}；当前缺口：${burden.missingEvidenceIds.join("、") || "证明力或反证复核"}。`);
    const general = includeGeneral ? matter.missingItems : [];
    return unique([...gapMessages, ...burdenMessages, ...general, ...burdens.length ? [] : ["现有材料未显示明确争点要件及对应证据，待当事人陈述并补充材料。"]]);
  }
  function buildAlternatives(issue2, evidenceIds, sourceRefs) {
    return ["claimant", "respondent"].map((side) => ({
      id: `alternative-${issue2.id}-${side}`,
      side,
      trigger: `若“${issue2.question}”的主位意见因要件证据不足、反证被采信或金额未获证明而不能维持。`,
      position: side === "claimant" ? "原告方备位：仅就已证明的要件、责任方式和损失范围调整请求；可结合最佳、预期、保守金额情景说明扣减逻辑。未有事实或法律依据的请求不补写，具体处分方案待律师与当事人确认。" : "被告方备位：在不放弃主位抗辩的前提下，就责任范围、因果关系、金额扣减、减损及重复受偿逐项提出意见；不认可将损失测算直接视为应付金额，具体方案待律师与当事人确认。",
      evidenceIds: [...evidenceIds],
      sourceRefs: [...sourceRefs]
    }));
  }
  function buildIssue(issue2, matter, analysis, includeGeneral) {
    const burdens = buildBurdens(issue2, matter.evidence);
    const evidenceOrder = buildEvidenceOrder(issue2, matter, analysis);
    const evidenceIds = evidenceOrder.map((step) => step.evidenceId);
    const sourceRefs = evidenceOrder.flatMap((step) => step.sourceRefs);
    const unknowns = unique([
      ...burdens.filter((burden) => burden.status !== "supported").map((burden) => `${burden.elementId}：现有材料未显示完整证明，待核实。`),
      ...evidenceOrder.filter((step) => step.status !== "verified").map((step) => `${step.evidenceId}：材料真实性、完整性或证明力待核实。`),
      ...!issue2.relatedFactIds.length ? [`争点相关事实${UNKNOWN}`] : []
    ]);
    return {
      id: issue2.id,
      question: issue2.question || `明确争议焦点${UNKNOWN}`,
      strongestPositions: { claimant: strongestPosition(issue2, "claimant"), respondent: strongestPosition(issue2, "respondent") },
      burdens,
      evidenceOrder,
      crossExamination: buildCrossExamination(evidenceOrder, matter),
      rebuttalResponses: buildRebuttals(issue2, matter.evidence),
      judgeQuestions: buildJudgeQuestions(issue2, burdens),
      supplementalMaterials: buildSupplementalMaterials(issue2, burdens, evidenceIds, analysis, matter, includeGeneral),
      alternativePositions: buildAlternatives(issue2, evidenceIds, sourceRefs),
      unknowns,
      sourceRefs
    };
  }
  function fallbackIssue(matter) {
    return {
      id: "issue-unidentified",
      question: `现有材料未显示明确争议焦点，待核实双方请求、抗辩及构成要件。`,
      positions: { claimant: "原告方请求、事实及法律依据现有材料未显示，待核实。", respondent: "被告方答辩、事实及法律依据现有材料未显示，待核实。" },
      relatedFactIds: matter.facts.map((fact) => fact.id),
      paths: []
    };
  }
  function authorityRefs(authority, matter) {
    const document = matter.sources.find((source) => source.sourceUrl === authority.sourceUri || source.id === authority.id);
    return [{
      documentId: document?.id || authority.id,
      path: document?.snapshotPaths?.text || document?.path || authority.sourceUri,
      locator: `${authority.law}${authority.article}`,
      excerpt: authority.quotedText,
      ...authority.sourceUri ? { url: authority.sourceUri } : {}
    }];
  }
  function authorityStatus(authority) {
    if (authority.status === "invalid" || authority.repealed) return "invalid";
    if (authority.status === "unofficial" || !isOfficialAuthoritySource(authority.sourceUri)) return "unofficial";
    if (authority.status === "official-verified") return "verified";
    return "needs-review";
  }
  function caseLawRef(match) {
    const excerpt = match.ruleCandidates[0] || match.excerpts[0]?.text || match.case.sections.headnotes[0] || "类案原文摘录现有材料未显示，待核实。";
    return { documentId: `case-law-${match.case.id}`, path: match.case.officialUrl, locator: match.excerpts[0]?.section || "裁判规则候选", excerpt, url: match.case.officialUrl };
  }
  function excludedCaseRef(item) {
    return { documentId: `excluded-case-law-${item.case.id}`, path: item.case.officialUrl, locator: "排除说明", excerpt: item.reason, url: item.case.officialUrl };
  }
  function buildSources(matter, analysis, authorities, caseLaw, excludedCaseLaw) {
    const evidenceSources = matter.evidence.map((item) => ({
      id: `artifact-evidence-${item.id}`,
      kind: "evidence",
      label: item.purpose || item.id,
      status: item.status === "verified" && item.authenticity !== "unverified" && item.kind !== "copy" ? "verified" : "needs-review",
      sourceRefs: [evidenceRef(item)],
      evidenceIds: [item.id],
      note: unique([
        `证据状态：${item.status}；类型：${item.kind}；关联性：${item.support}。`,
        ...analysis.evidenceIssues.filter((issue2) => issue2.evidenceId === item.id).map((issue2) => issue2.message),
        ...isOcrOrCopy(item, matter) ? ["OCR、截图或复印件须对照原件或原始载体复核。"] : []
      ]).join(" ")
    }));
    const authoritySources = authorities.map((authority) => ({
      id: `artifact-authority-${authority.id}`,
      kind: "authority",
      label: `${authority.law}${authority.article}`,
      status: authorityStatus(authority),
      sourceRefs: authorityRefs(authority, matter),
      evidenceIds: [],
      note: `法条状态：${authority.status}；生效日期：${authority.effectiveDate || UNKNOWN}${authority.repealed ? "；已标注失效" : ""}${authority.error ? `；${authority.error}` : ""}`,
      authority
    }));
    const caseLawSources = caseLaw.map((match) => ({
      id: `artifact-case-law-${match.case.id}`,
      kind: "case-law",
      label: match.case.title,
      status: match.case.sourceVerified && match.case.officialUrl ? "verified" : "needs-review",
      sourceRefs: [caseLawRef(match)],
      evidenceIds: [],
      note: "类案仅作裁判规则检索参考，不是本案证据，不证明本案事实，也不预示本案裁判结果。",
      caseLaw: match
    }));
    const excludedSources = excludedCaseLaw.map((item) => ({
      id: `artifact-excluded-case-law-${item.case.id}`,
      kind: "excluded-case-law",
      label: item.case.title,
      status: "excluded",
      sourceRefs: [excludedCaseRef(item)],
      evidenceIds: [],
      note: `排除原因：${item.reason}。排除类案不得作为本案依据或证据。`,
      excludedCaseLaw: item
    }));
    return [...evidenceSources, ...authoritySources, ...caseLawSources, ...excludedSources];
  }
  function buildAmounts(matter) {
    if (!matter.loss) {
      return { currency: "CNY", formula: `可核验的损失计算依据${UNKNOWN}`, scenarios: [], warnings: [`损失项目、金额及证据${UNKNOWN}`], evidenceIds: [], sourceRefs: [] };
    }
    const selected = selectLossScenario(matter.loss, matter.lossClaim?.scenarioId);
    const expected = selectLossScenario(matter.loss, "expected");
    const claimEvidenceIds = matter.lossClaim?.input.items.flatMap((item) => item.evidenceIds) ?? [];
    const amountRefs = matter.lossClaim ? refsForEvidenceIds(claimEvidenceIds, matter.evidence) : matter.amounts.filter((amount) => amount.kind === "repair-loss" || amount.kind === "other").flatMap((amount) => amount.sourceRefs);
    const sourceDocumentIds = unique(amountRefs.map((ref) => ref.documentId));
    const evidenceIds = validEvidenceIds(sourceDocumentIds, matter.evidence);
    const knownRefs = amountRefs.filter((ref) => evidenceIds.includes(ref.documentId));
    return {
      currency: matter.loss.currency,
      formula: matter.loss.formula,
      ...expected ? { expectedTotal: expected.total } : {},
      ...selected ? { selectedScenarioId: selected.id, selectedTotal: selected.total } : {},
      scenarios: matter.loss.scenarios.map((scenario2) => ({ id: scenario2.id, name: scenario2.name, total: scenario2.total, lines: scenario2.lines.map((line) => ({ ...line })), evidenceIds: [...evidenceIds], sourceRefs: [...knownRefs], caution: AMOUNT_CAUTION })),
      warnings: unique([...matter.loss.warnings, AMOUNT_CAUTION, `当前金额计划采用${selected?.name ?? "待确认情景"}：${selected?.total ?? "待确认"} ${matter.loss.currency}，与起诉状和交付使用同一选择。`]),
      evidenceIds,
      sourceRefs: knownRefs
    };
  }
  function uniqueCaseLaw(result) {
    if (!result) return { included: [], excluded: [] };
    const excluded = result.excluded;
    const excludedIds = new Set(excluded.map((item) => item.case.id));
    const matches = [...result.guidingCases, ...result.extendedCases].filter((match) => !excludedIds.has(match.case.id));
    return { included: [...new Map(matches.map((match) => [match.case.id, match])).values()], excluded };
  }
  function buildHearingPlan(matter, analysis, caseLaw) {
    const analyzedIssues = analysis.issues.length ? analysis.issues : [fallbackIssue(matter)];
    const issues = analyzedIssues.map((issue2, index) => buildIssue(issue2, matter, analysis, index === 0));
    const selectedCaseLaw = uniqueCaseLaw(caseLaw);
    const authorities = matter.authorities.map((authority) => ({ ...authority }));
    const contradictions = matter.contradictions.map((contradiction) => ({ ...contradiction, sourceRefs: contradiction.sourceRefs.map((ref) => ({ ...ref })), status: "unresolved" }));
    return {
      schemaVersion: 1,
      matterId: matter.id,
      title: matter.title,
      causeOfAction: matter.causeOfAction,
      documentStatus: "internal-working-draft",
      parties: {
        claimant: buildParty("claimant", matter.parties.find((party) => party.id === "buyer")),
        respondent: buildParty("respondent", matter.parties.find((party) => party.id === "seller"))
      },
      facts: matter.facts.map((fact) => buildFact(fact, matter)),
      issues,
      evidence: matter.evidence.map((item) => ({ ...item, source: { ...item.source } })),
      authorities,
      caseLaw: selectedCaseLaw.included,
      excludedCaseLaw: selectedCaseLaw.excluded,
      amounts: buildAmounts(matter),
      contradictions,
      missingItems: unique(matter.missingItems),
      warnings: unique([...matter.warnings, "开庭前须复核当事人身份、诉讼请求或答辩意见、证据原件、法条现行有效性及金额口径。"]),
      sources: buildSources(matter, analysis, authorities, selectedCaseLaw.included, selectedCaseLaw.excluded),
      disclaimer: DISCLAIMER
    };
  }
  function buildHearingSpeech(plan, side) {
    const party = plan.parties[side];
    const opposingSide = otherSide(side);
    const selected = plan.amounts.scenarios.find((scenario2) => scenario2.id === plan.amounts.selectedScenarioId);
    const selectedStatement = selected ? `当前采用${selected.name}：${selected.total} ${plan.amounts.currency}。` : "";
    const amountScenarios = plan.amounts.scenarios.map((scenario2) => `${scenario2.name} ${scenario2.total} ${plan.amounts.currency}`).join("；");
    const amountStatement = plan.amounts.scenarios.length ? side === "claimant" ? `原告方金额陈述：${selectedStatement}全部情景为${amountScenarios}。上述金额仅为不同证明情景下的诉讼策略测算，原告方仍须证明实际发生、责任关联及各项扣减，不代表法院支持金额，也不表示已递交。` : `被告方金额意见：${selectedStatement}对${amountScenarios}逐项审查实际发生、因果关系、可预见性、减损及扣减依据。上述金额仅为诉讼策略测算，不认可将测算总额直接视为应付金额或法院支持金额。` : `现有材料未显示可核验的损失测算，${sideLabel(side)}具体请求或抗辩金额待核实。`;
    return {
      schemaVersion: 1,
      matterId: plan.matterId,
      side,
      title: `${plan.title}·${sideLabel(side)}代理词（内部工作稿）`,
      party,
      documentStatus: "internal-working-draft",
      opening: side === "claimant" ? `本发言为原告方内部工作稿。原告${party.name}拟围绕下列争点陈述请求及依据；材料记载和金额测算均须接受证据审查，不作裁判结果预设。` : `本发言为被告方内部工作稿。被告${party.name}拟围绕下列争点答辩并完整回应原告主张；材料记载和金额测算均须接受证据审查，不作裁判结果预设。`,
      issues: plan.issues.map((issue2) => ({
        issueId: issue2.id,
        question: issue2.question,
        position: issue2.strongestPositions[side],
        opposingPosition: issue2.strongestPositions[opposingSide],
        burdens: issue2.burdens,
        evidenceOrder: issue2.evidenceOrder,
        crossExamination: issue2.crossExamination,
        rebuttalResponses: issue2.rebuttalResponses,
        judgeQuestions: issue2.judgeQuestions,
        supplementalMaterials: issue2.supplementalMaterials,
        alternativePositions: issue2.alternativePositions.filter((position) => position.side === side),
        sourceRefs: issue2.sourceRefs
      })),
      amountStatement,
      closing: side === "claimant" ? "原告方结语：请以经质证的证据、已核验的现行法律依据及法庭调查结果审查本方请求；对未核实事实、证据缺口和备位方案保留复核意见。" : "被告方结语：请以经质证的证据、已核验的现行法律依据及法庭调查结果审查原告请求和本方抗辩；对未核实事实、反证缺口和备位方案保留复核意见。",
      reviewNotes: unique([...plan.missingItems, ...plan.contradictions.map((item) => `未决矛盾：${item.message}`), ...plan.warnings, "本稿允许保留复核占位，但出庭定稿前须由承办律师逐项处理。"]),
      sources: plan.sources,
      disclaimer: plan.disclaimer
    };
  }

  // src/legalHearing/markdown.ts
  var UNKNOWN2 = "现有材料未显示，待核实。";
  function sideLabel2(side) {
    return side === "claimant" ? "原告方" : "被告方";
  }
  function sourceIds(refs) {
    return refs.length ? refs.map((ref) => ref.documentId).join("、") : "来源待核实";
  }
  function blockquote(text) {
    return text.split(/\r?\n/).map((line) => `> ${line || " "}`);
  }
  function statusLabel(status) {
    switch (status) {
      case "verified":
        return "已按现有记录核验，仍须开庭前复查";
      case "needs-review":
        return "待复核";
      case "unofficial":
        return "非官方来源，待官方核验";
      case "invalid":
        return "无效或已失效，不得援引";
      case "excluded":
        return "已排除";
    }
  }
  function burdenMarkdown(burdens) {
    if (!burdens.length) return ["- 现有材料未显示明确证明责任分配，待核实。"];
    return burdens.flatMap((burden) => [
      `- **${burden.elementId}（${sideLabel2(burden.side)}路径）**`,
      `  - 证明责任：${burden.holder}`,
      `  - 待证事实：${burden.factsToProve.join("；") || "现有材料未显示，待核实"}`,
      `  - 规则线索：${burden.rule}（须核对已核验法律依据）`,
      `  - 当前状态：${burden.status}；举证提示：${burden.requirement}`,
      `  - 对应证据：${burden.evidenceIds.join("、") || "现有材料未显示有效证据，待核实"}`,
      `  - 缺口：${burden.missingEvidenceIds.join("、") || "无已识别证据编号缺口；证明力仍须审查"}`
    ]);
  }
  function issueEvidenceMarkdown(issue2) {
    if (!issue2.evidenceOrder.length) return ["- 现有材料未显示可排入顺序的本案证据，待补充。"];
    return issue2.evidenceOrder.flatMap((step) => {
      const examination = issue2.crossExamination.find((item) => item.evidenceId === step.evidenceId);
      return [
        `- **${step.order}. ${step.evidenceId}**（${step.kind}；${step.status}）`,
        `  - 证明目的：${step.purpose}`,
        `  - 出示方式：${step.presentation}`,
        `  - 复核提示：${step.reviewNotes.join("；") || "仍须核对原件、完整性及证明力"}`,
        `  - 来源：${sourceIds(step.sourceRefs)}`,
        ...examination ? [
          `  - 质证—真实性：${examination.authenticity}`,
          `  - 质证—关联性：${examination.relevance}`,
          `  - 质证—合法性：${examination.legality}`,
          `  - 质证—证明力：${examination.probativeValue}`,
          ...examination.questions.map((question) => `  - 质证问题：${question}`)
        ] : []
      ];
    });
  }
  function verifiedAuthorities(plan) {
    return plan.authorities.filter((authority) => authority.status === "official-verified" && !authority.repealed && isOfficialAuthoritySource(authority.sourceUri));
  }
  function evidenceArtifactMarkdown(source, index) {
    const lines = [`### 证据 ${index + 1}：${source.label}`, "", `- 证据 ID：${source.evidenceIds.join("、") || "待核实"}`, `- 复核状态：${statusLabel(source.status)}`, `- 说明：${source.note}`];
    if (!source.sourceRefs.length) lines.push(`- 证据路径、定位及原文：${UNKNOWN2}`);
    for (const ref of source.sourceRefs) {
      lines.push(`- 证据路径：${ref.path || "待核实"}`, `- 定位：${ref.locator || "待核实"}`, `- 来源编号：${ref.documentId}`);
      if (ref.url) lines.push(`- 来源 URL：${ref.url}`);
      lines.push("- 原文：", ...blockquote(ref.excerpt || UNKNOWN2));
    }
    return [...lines, ""];
  }
  function authorityArtifactMarkdown(source) {
    const authority = source.authority;
    const lines = [`### ${source.label}`, "", `- 法条状态：${authority?.status || source.status}`, `- 附录处理：${statusLabel(source.status)}`, `- 来源 URI：${authority?.sourceUri || source.sourceRefs[0]?.url || "待核实"}`, `- 生效日期：${authority?.effectiveDate || "待核实"}`, `- 失效标记：${authority?.repealed ? "是，不得作为现行依据" : "现有材料未显示失效标记，仍须复查"}`, `- 说明：${source.note}`, "- 条文原文：", ...blockquote(authority?.quotedText || source.sourceRefs[0]?.excerpt || UNKNOWN2)];
    for (const ref of source.sourceRefs) lines.push(`- 文本路径：${ref.path || "待核实"}；定位：${ref.locator || "待核实"}`);
    return [...lines, ""];
  }
  function caseLawArtifactMarkdown(source) {
    const match = source.caseLaw;
    if (!match) return [`### ${source.label}`, "", `- ${UNKNOWN2}`, ""];
    const differences = [...match.materialDifferences, ...match.unknownFacts, ...match.cautions];
    return [
      `### ${match.case.caseNumber ? `${match.case.caseNumber}：` : ""}${match.case.title}`,
      "",
      `- 案例 ID：${match.case.id}`,
      `- 案例类型：${match.case.kind}`,
      `- 法院：${match.case.court}`,
      `- 官方 URL：${match.case.officialUrl || "待核实"}`,
      `- 官方来源核验：${match.case.sourceVerified ? "已按检索记录核验，仍须复查" : "待核实"}`,
      `- 用途边界：${source.note}`,
      "- 与本案的差异及未知事实：",
      ...differences.length ? differences.map((item) => `  - ${item}`) : ["  - 现有材料未显示具体差异点，待律师逐项比对核实；相似不等于相同。"],
      "- 裁判规则候选原文：",
      ...match.ruleCandidates.length ? match.ruleCandidates.flatMap((rule) => blockquote(rule)) : blockquote(UNKNOWN2),
      ""
    ];
  }
  function excludedCaseLawMarkdown(source) {
    const item = source.excludedCaseLaw;
    if (!item) return [`### ${source.label}`, "", `- ${UNKNOWN2}`, ""];
    return [
      `### ${item.case.title}`,
      "",
      `- 案例 ID：${item.case.id}`,
      `- 官方 URL：${item.case.officialUrl || "待核实"}`,
      `- 排除原因及差异点：${item.reason}`,
      `- 相关性分数：${item.score}`,
      "- 处理边界：该案例已排除，不进入本案论证，不作为本案证据。",
      ""
    ];
  }
  function hearingSourceAppendix(packageWithSources) {
    const sources = packageWithSources.sources;
    const evidence = sources.filter((source) => source.kind === "evidence");
    const authorities = sources.filter((source) => source.kind === "authority");
    const usableAuthorities = authorities.filter((source) => source.status === "verified");
    const pendingAuthorities = authorities.filter((source) => source.status !== "verified");
    const caseLaw = sources.filter((source) => source.kind === "case-law");
    const excluded = sources.filter((source) => source.kind === "excluded-case-law");
    return [
      "# 来源附录（内部复核）",
      "",
      "> 本附录用于回溯证据、法条和类案检索。材料原文不当然等于真实事实；类案不是本案证据，未核验法条不得直接写入定稿援引。",
      "",
      "## 一、本案证据路径、定位与原文",
      "",
      ...evidence.length ? evidence.flatMap(evidenceArtifactMarkdown) : [`本案证据${UNKNOWN2}`, ""],
      "## 二、已完成官方核验的法条",
      "",
      ...usableAuthorities.length ? usableAuthorities.flatMap(authorityArtifactMarkdown) : ["无已完成官方核验且未标记失效的法条。", ""],
      "## 三、待核验、非官方或失效法条（仅附录保留）",
      "",
      ...pendingAuthorities.length ? pendingAuthorities.flatMap(authorityArtifactMarkdown) : ["无另列待核验法条。", ""],
      "## 四、类案检索参考（非本案证据）",
      "",
      ...caseLaw.length ? caseLaw.flatMap(caseLawArtifactMarkdown) : ["未纳入类案检索参考。", ""],
      "## 五、排除类案及差异说明",
      "",
      ...excluded.length ? excluded.flatMap(excludedCaseLawMarkdown) : ["无另列排除类案。"]
    ].join("\n");
  }
  function hearingStrategyToMarkdown(plan) {
    const lines = [
      `# ${plan.title}：开庭准备与诉辩策略`,
      "",
      `> ${plan.disclaimer}`,
      "",
      "- 文档性质：内部工作稿",
      "- 生成方式：确定性规则，无模型生成",
      "- 使用边界：双方视角均由本中性计划派生；开庭前须由承办律师复核。",
      "",
      "## 一、案件与双方角色",
      "",
      `- 原告（${plan.parties.claimant.contractRole || "合同角色待核实"}）：${plan.parties.claimant.name}；来源状态：${plan.parties.claimant.status}`,
      `- 被告（${plan.parties.respondent.contractRole || "合同角色待核实"}）：${plan.parties.respondent.name}；来源状态：${plan.parties.respondent.status}`,
      "",
      "## 二、材料事实与复核边界",
      "",
      "> 以下仅为材料整理，不是法庭事实认定。",
      "",
      ...plan.facts.length ? plan.facts.flatMap((fact) => [`- **${fact.id}**：${fact.text}`, `  - 来源：${sourceIds(fact.sourceRefs)}${fact.reviewNote ? `；${fact.reviewNote}` : ""}`]) : [`事实材料${UNKNOWN2}`],
      ""
    ];
    plan.issues.forEach((issue2, index) => {
      lines.push(`## 三.${index + 1} 争点：${issue2.question}`, "", "### 双方最强观点", "", `- 原告方：${issue2.strongestPositions.claimant}`, `- 被告方：${issue2.strongestPositions.respondent}`, "", "### 证明责任与要件", "", ...burdenMarkdown(issue2.burdens), "", "### 证据顺序与质证要点", "", ...issueEvidenceMarkdown(issue2), "", "### 反证回应", "");
      for (const response of issue2.rebuttalResponses) lines.push(`- 触发情形：${response.trigger}`, `  - 原告方回应：${response.claimantResponse}`, `  - 被告方回应：${response.respondentResponse}`, `  - 反证编号：${response.evidenceIds.join("、") || "具体反证材料待核实"}`);
      lines.push("", "### 法官追问与双方应答", "");
      for (const qa of issue2.judgeQuestions) lines.push(`- ${qa.question}`, `  - ${qa.claimantAnswer}`, `  - ${qa.respondentAnswer}`, `  - 复核提示：${qa.reviewNote}`);
      lines.push("", "### 补材清单", "", ...issue2.supplementalMaterials.map((item) => `- [ ] ${item}`), "", "### 备位意见", "");
      for (const alternative of issue2.alternativePositions) lines.push(`- ${sideLabel2(alternative.side)}触发条件：${alternative.trigger}`, `  - ${alternative.position}`);
      if (issue2.unknowns.length) lines.push("", "### 未知与待核实事项", "", ...issue2.unknowns.map((item) => `- ${item}`));
      lines.push("", "---", "");
    });
    lines.push("## 四、金额情景（不是裁判金额）", "", `- 计算口径：${plan.amounts.formula}`);
    if (plan.amounts.selectedTotal) lines.push(`- 当前采用：${plan.amounts.scenarios.find((scenario2) => scenario2.id === plan.amounts.selectedScenarioId)?.name ?? plan.amounts.selectedScenarioId}，暂计 ${plan.amounts.selectedTotal} ${plan.amounts.currency}；与起诉状及交付一致，不代表法院支持或已递交。`);
    if (!plan.amounts.scenarios.length) lines.push(`- 可核验金额情景${UNKNOWN2}`);
    for (const scenario2 of plan.amounts.scenarios) {
      lines.push("", `### ${scenario2.name}`, "", `- 测算合计：${scenario2.total} ${plan.amounts.currency}`, `- 边界：${scenario2.caution}`, `- 对应证据：${scenario2.evidenceIds.join("、") || "金额证据待核实"}`);
      for (const line of scenario2.lines) lines.push(`- ${line.label}：${line.formula} = ${line.amount} ${plan.amounts.currency}`);
    }
    if (plan.amounts.warnings.length) lines.push("", ...plan.amounts.warnings.map((warning) => `- 复核：${warning}`));
    lines.push("", "## 五、未决矛盾与复核占位", "");
    if (plan.contradictions.length) for (const contradiction of plan.contradictions) lines.push(`- [${contradiction.status === "resolved" ? "已处理" : "未决"}] ${contradiction.message}${contradiction.resolution ? `；处理：${contradiction.resolution}` : ""}`);
    else lines.push("- 现有材料未列矛盾项，不代表事实已完成法庭审查。");
    for (const item of plan.missingItems) lines.push(`- [ ] ${item}`);
    for (const warning of plan.warnings) lines.push(`- [ ] ${warning}`);
    lines.push("", "## 六、定稿可援引的已核验法律依据", "");
    const authorities = verifiedAuthorities(plan);
    if (authorities.length) for (const authority of authorities) lines.push(`- ${authority.law}${authority.article}（${authority.sourceUri}；开庭前仍须复查现行有效性）`);
    else lines.push("- 无已完成官方核验且未标记失效的法条；待核验内容仅列来源附录。");
    return `${lines.join("\n")}

${hearingSourceAppendix(plan)}`;
  }
  function speechResponseFor(side, response) {
    return side === "claimant" ? response.claimantResponse : response.respondentResponse;
  }
  function hearingSpeechToMarkdown(speech) {
    const opposing = speech.side === "claimant" ? "被告方" : "原告方";
    const lines = [
      `# ${speech.title}`,
      "",
      `> ${speech.disclaimer}`,
      "",
      `- 本方：${speech.party.litigationRole}${speech.party.contractRole ? `（${speech.party.contractRole}）` : ""} ${speech.party.name}`,
      `- 视角：${sideLabel2(speech.side)}；由中性开庭计划派生`,
      "- 文档性质：内部工作稿，复核占位不得直接用于出庭定稿。",
      "",
      "## 开庭陈述",
      "",
      speech.opening,
      ""
    ];
    speech.issues.forEach((issue2, index) => {
      lines.push(`## 争点 ${index + 1}：${issue2.question}`, "", `### 本方观点`, "", issue2.position, "", `### ${opposing}完整观点及本方应对前提`, "", issue2.opposingPosition, "", "### 证明责任", "", ...burdenMarkdown(issue2.burdens), "", "### 举证顺序与质证要点", "", ...issueEvidenceMarkdown(issue2), "", "### 反证与本方回应", "");
      for (const response of issue2.rebuttalResponses) lines.push(`- 反证或异议：${response.trigger}`, `  - 本方回应：${speechResponseFor(speech.side, response)}`, `  - 反证编号：${response.evidenceIds.join("、") || "具体反证材料待核实"}`);
      lines.push("", "### 法官追问与本方应答", "");
      for (const qa of issue2.judgeQuestions) lines.push(`- ${qa.question}`, `  - ${speech.side === "claimant" ? qa.claimantAnswer : qa.respondentAnswer}`, `  - 复核提示：${qa.reviewNote}`);
      lines.push("", "### 本方备位意见", "");
      for (const alternative of issue2.alternativePositions) lines.push(`- 触发条件：${alternative.trigger}`, `- ${alternative.position}`);
      lines.push("", "### 本方庭前补材", "", ...issue2.supplementalMaterials.map((item) => `- [ ] ${item}`), "");
    });
    lines.push("## 金额情景意见", "", speech.amountStatement, "", "## 结语", "", speech.closing, "", "## 庭前复核提示", "", ...speech.reviewNotes.map((note) => `- [ ] ${note}`));
    return `${lines.join("\n")}

${hearingSourceAppendix(speech)}`;
  }

  // src/legalHearing/validate.ts
  var CRIMINAL_ROLE_PATTERN = /辩护人|辩护律师|刑事辩护词/;
  var COURT_FINDING_PATTERN = /法院已查明|法院已经查明|经审理查明/;
  var normalizedAmount = normalizedDecimal;
  function asSpeechList(speeches) {
    if (!speeches) return [];
    return Array.isArray(speeches) ? [...speeches] : [speeches];
  }
  function expectedRole(side) {
    return side === "claimant" ? "原告" : "被告";
  }
  function expectedContractRole(side) {
    return side === "claimant" ? "买方" : "卖方";
  }
  function factNeedsHedge(fact) {
    if (fact.status === "unknown") return !fact.text.includes("待核实");
    if (fact.status === "reviewed-material") return !fact.text.includes("材料记载") || !fact.text.includes("法庭审查");
    return !fact.text.includes("待核实") || !fact.text.includes("现有材料") && !fact.text.includes("分析线索");
  }
  function issueEvidenceReferences(issue2) {
    return [
      ...issue2.evidenceOrder.map((step) => step.evidenceId),
      ...issue2.crossExamination.map((point) => point.evidenceId),
      ...issue2.burdens.flatMap((burden) => burden.evidenceIds),
      ...issue2.rebuttalResponses.flatMap((response) => response.evidenceIds),
      ...issue2.judgeQuestions.flatMap((qa) => qa.evidenceIds),
      ...issue2.alternativePositions.flatMap((position) => position.evidenceIds)
    ];
  }
  function mainIssueText(issue2) {
    return JSON.stringify({
      question: issue2.question,
      ..."strongestPositions" in issue2 ? { positions: issue2.strongestPositions } : { position: issue2.position, opposingPosition: issue2.opposingPosition },
      burdens: issue2.burdens.map((burden) => ({ rule: burden.rule, requirement: burden.requirement })),
      rebuttals: issue2.rebuttalResponses.map((response) => ({ trigger: response.trigger, claimantResponse: response.claimantResponse, respondentResponse: response.respondentResponse })),
      judgeQuestions: issue2.judgeQuestions.map((qa) => ({ question: qa.question, claimantAnswer: qa.claimantAnswer, respondentAnswer: qa.respondentAnswer, reviewNote: qa.reviewNote })),
      alternatives: issue2.alternativePositions.map((position) => ({ trigger: position.trigger, position: position.position }))
    });
  }
  function validateHearingPackage(plan, speeches) {
    const result = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (issue2) => {
      const key = `${issue2.code}|${issue2.severity}|${issue2.issueId || ""}|${issue2.side || ""}|${issue2.sourceId || ""}|${issue2.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(issue2);
      }
    };
    const speechList = asSpeechList(speeches);
    const knownEvidence = new Set(plan.evidence.map((item) => item.id));
    const checkEvidenceIds = (ids, context, issueId, side) => {
      for (const id of new Set(ids)) if (!knownEvidence.has(id)) add({
        code: "invalid-evidence-id",
        message: `${context}引用了本案证据清单中不存在的证据 ID：${id}`,
        severity: "error",
        ...issueId ? { issueId } : {},
        ...side ? { side } : {},
        sourceId: id
      });
    };
    for (const item of plan.evidence) {
      if (!item.source.path.trim() || !item.source.ref.trim() || !item.source.excerpt.trim()) add({
        code: "unsourced-fact",
        message: `证据 ${item.id} 缺少可回溯的路径、定位或原文，不能支撑确定事实`,
        severity: "error",
        sourceId: item.id
      });
    }
    for (const fact of plan.facts) {
      if (fact.status !== "unknown" && !fact.sourceRefs.length) add({ code: "unsourced-fact", message: `事实 ${fact.id} 没有来源，不能写入开庭事实基础`, severity: "error", sourceId: fact.id });
      if (factNeedsHedge(fact)) add({ code: "unverified-fact-asserted", message: `事实 ${fact.id} 的材料或复核状态与表述不匹配，未核实内容必须保留待核实限定`, severity: "error", sourceId: fact.id });
      if (COURT_FINDING_PATTERN.test(fact.text)) add({ code: "court-finding-asserted", message: `事实 ${fact.id} 将材料内容写成法庭事实认定`, severity: "error", sourceId: fact.id });
      checkEvidenceIds(fact.evidenceIds, `事实 ${fact.id}`, void 0, void 0);
    }
    for (const issue2 of plan.issues) {
      checkEvidenceIds(issueEvidenceReferences(issue2), `争点 ${issue2.id}`, issue2.id);
      checkEvidenceIds(issue2.burdens.flatMap((burden) => burden.missingEvidenceIds), `争点 ${issue2.id} 的待补证据`, issue2.id);
      const issueText = mainIssueText(issue2);
      if (COURT_FINDING_PATTERN.test(issueText)) add({ code: "court-finding-asserted", message: `争点 ${issue2.id} 含有未经支持的法庭事实认定表述`, severity: "error", issueId: issue2.id });
    }
    for (const contradiction of plan.contradictions) if (contradiction.status === "unresolved") add({
      code: "unresolved-contradiction",
      message: `未决矛盾：${contradiction.message}`,
      severity: contradiction.severity === "error" ? "error" : "review",
      sourceId: contradiction.id
    });
    const mainPackageText = JSON.stringify({
      issues: plan.issues.map((issue2) => mainIssueText(issue2)),
      speeches: speechList.map((speech) => ({ opening: speech.opening, issues: speech.issues.map((issue2) => mainIssueText(issue2)), amountStatement: speech.amountStatement, closing: speech.closing }))
    });
    for (const authority of plan.authorities) {
      const label = `${authority.law}${authority.article}`;
      const officialSource = isOfficialAuthoritySource(authority.sourceUri);
      if (!authority.sourceUri.trim()) add({ code: "unverified-authority", message: `${label} 缺少来源 URI，不能作为已核验依据`, severity: "error", sourceId: authority.id });
      if (authority.status === "invalid" || authority.repealed) add({ code: "invalid-authority", message: `${label} 无效、已失效或已标记废止，不得作为现行依据`, severity: "error", sourceId: authority.id });
      else if (authority.status === "unofficial" || !officialSource) add({ code: "unofficial-authority", message: `${label} 来自非官方来源，只能保留在待核验附录`, severity: "review", sourceId: authority.id });
      else if (authority.status !== "official-verified") add({ code: "unverified-authority", message: `${label} 尚未完成官方在线核验，只能保留在待核验附录`, severity: "review", sourceId: authority.id });
      if (authority.status !== "official-verified" || authority.repealed || !officialSource) {
        if (mainPackageText.includes(label) || authority.quotedText.length >= 12 && mainPackageText.includes(authority.quotedText)) add({
          code: "authority-outside-appendix",
          message: `${label} 未满足定稿援引条件，却出现在策略或发言正文中`,
          severity: "error",
          sourceId: authority.id
        });
      }
    }
    const expectedScenario = plan.amounts.scenarios.find((scenario2) => scenario2.id === "expected");
    if (plan.amounts.expectedTotal !== void 0) {
      const expectedTotal = normalizedAmount(plan.amounts.expectedTotal);
      if (!expectedTotal) add({ code: "amount-invalid", message: `金额总计 ${plan.amounts.expectedTotal} 不是有效数字`, severity: "error" });
      else if (expectedScenario) {
        const scenarioTotal = normalizedAmount(expectedScenario.total);
        if (scenarioTotal && compareDecimal(expectedTotal, scenarioTotal) !== 0) add({ code: "amount-mismatch", message: `预期金额总计 ${plan.amounts.expectedTotal} 与预期情景 ${expectedScenario.total} 不一致`, severity: "error" });
      } else add({ code: "amount-mismatch", message: "金额计划有预期总额但缺少预期情景", severity: "error" });
    }
    const selectedScenario = plan.amounts.scenarios.find((scenario2) => scenario2.id === plan.amounts.selectedScenarioId);
    if (plan.amounts.selectedTotal !== void 0) {
      const selectedTotal = normalizedAmount(plan.amounts.selectedTotal);
      if (!selectedTotal) add({ code: "amount-invalid", message: `当前金额 ${plan.amounts.selectedTotal} 不是有效数字`, severity: "error" });
      else if (selectedScenario) {
        const scenarioTotal = normalizedAmount(selectedScenario.total);
        if (scenarioTotal && compareDecimal(selectedTotal, scenarioTotal) !== 0) add({ code: "amount-mismatch", message: `当前金额 ${plan.amounts.selectedTotal} 与${selectedScenario.name} ${selectedScenario.total} 不一致`, severity: "error" });
      } else add({ code: "amount-mismatch", message: "金额计划有当前总额但缺少所选情景", severity: "error" });
    }
    for (const scenario2 of plan.amounts.scenarios) {
      const total = normalizedAmount(scenario2.total);
      if (!total) add({ code: "amount-invalid", message: `${scenario2.name}合计 ${scenario2.total} 不是有效数字`, severity: "error" });
      let sum2 = ZERO_DECIMAL;
      let validLines = true;
      for (const line of scenario2.lines) {
        const lineAmount = normalizedAmount(line.amount);
        if (!lineAmount) {
          validLines = false;
          add({ code: "amount-invalid", message: `${scenario2.name}中“${line.label}”金额 ${line.amount} 不是有效数字`, severity: "error" });
        } else sum2 = addDecimal(sum2, lineAmount);
      }
      if (total && validLines && compareDecimal(sum2, total) !== 0) add({ code: "amount-mismatch", message: `${scenario2.name}分项合计 ${decimalToString(sum2)} 与情景总额 ${scenario2.total} 不一致`, severity: "error" });
      if (!scenario2.caution.includes("测算") || !scenario2.caution.includes("法院支持金额")) add({ code: "unsupported-amount", message: `${scenario2.name}缺少测算性质及非裁判金额提示`, severity: "error" });
      if (!scenario2.evidenceIds.length) add({ code: "unsupported-amount", message: `${scenario2.name}尚未关联本案金额证据，只能作为待核查估算`, severity: "review" });
      checkEvidenceIds(scenario2.evidenceIds, scenario2.name);
    }
    checkEvidenceIds(plan.amounts.evidenceIds, "金额计划");
    for (const warning of plan.amounts.warnings) add({ code: "unsupported-amount", message: warning, severity: "review" });
    for (const side of ["claimant", "respondent"]) {
      const party = plan.parties[side];
      if (party.side !== side || party.litigationRole !== expectedRole(side) || party.contractRole && party.contractRole !== expectedContractRole(side)) add({
        code: "party-role-conflict",
        message: `${expectedRole(side)}主体的诉讼角色或合同角色发生串位`,
        severity: "error",
        side
      });
      if (party.status !== "missing" && !party.sourceRefs.length) add({ code: "unsourced-fact", message: `${expectedRole(side)}名称缺少来源引用`, severity: "error", side });
      if (party.status === "missing") add({ code: "placeholder-review", message: `${expectedRole(side)}主体信息待补充`, severity: "review", side });
    }
    if (plan.parties.claimant.status !== "missing" && plan.parties.claimant.name === plan.parties.respondent.name) add({ code: "party-role-conflict", message: "原告与被告名称相同，须核对主体及角色映射", severity: "error" });
    for (const speech of speechList) {
      const expectedParty = plan.parties[speech.side];
      if (speech.matterId !== plan.matterId || speech.party.side !== speech.side || speech.party.litigationRole !== expectedRole(speech.side) || speech.party.name !== expectedParty.name) add({
        code: "party-role-conflict",
        message: `${speech.title}的发言方、案件或主体角色与中性计划不一致`,
        severity: "error",
        side: speech.side
      });
      if (COURT_FINDING_PATTERN.test(JSON.stringify({ opening: speech.opening, issues: speech.issues, amountStatement: speech.amountStatement, closing: speech.closing }))) add({
        code: "court-finding-asserted",
        message: `${speech.title}含有未经支持的法庭事实认定表述`,
        severity: "error",
        side: speech.side
      });
      if (plan.amounts.scenarios.some((scenario2) => speech.amountStatement.includes(scenario2.total)) && (!speech.amountStatement.includes("测算") || !speech.amountStatement.includes("法院支持金额"))) add({
        code: "unsupported-amount",
        message: `${speech.title}引用金额情景但未保留测算和非裁判金额限定`,
        severity: "error",
        side: speech.side
      });
      for (const planIssue of plan.issues) if (!speech.issues.some((issue2) => issue2.issueId === planIssue.id)) add({
        code: "speech-position-mismatch",
        message: `${speech.title}遗漏中性计划中的争点 ${planIssue.id}，对方观点或回应不完整`,
        severity: "error",
        issueId: planIssue.id,
        side: speech.side
      });
      for (const speechIssue of speech.issues) {
        const planIssue = plan.issues.find((issue2) => issue2.id === speechIssue.issueId);
        if (!planIssue) {
          add({ code: "speech-position-mismatch", message: `${speech.title}包含中性计划中不存在的争点 ${speechIssue.issueId}`, severity: "error", issueId: speechIssue.issueId, side: speech.side });
          continue;
        }
        const opposingSide = speech.side === "claimant" ? "respondent" : "claimant";
        if (speechIssue.position !== planIssue.strongestPositions[speech.side] || speechIssue.opposingPosition !== planIssue.strongestPositions[opposingSide]) add({
          code: "speech-position-mismatch",
          message: `${speech.title}在争点 ${speechIssue.issueId} 中未正确使用本方或对方观点`,
          severity: "error",
          issueId: speechIssue.issueId,
          side: speech.side
        });
        if (speechIssue.alternativePositions.some((position) => position.side !== speech.side)) add({
          code: "party-role-conflict",
          message: `${speech.title}在争点 ${speechIssue.issueId} 中混入他方备位意见`,
          severity: "error",
          issueId: speechIssue.issueId,
          side: speech.side
        });
        checkEvidenceIds(issueEvidenceReferences(speechIssue), speech.title, speechIssue.issueId, speech.side);
      }
    }
    if (!plan.evidence.length) add({ code: "placeholder-review", message: "现有材料未显示本案证据，开庭包只能作为补材工作稿", severity: "review" });
    if (plan.missingItems.length) add({ code: "placeholder-review", message: `尚有 ${plan.missingItems.length} 项补材或复核占位，定稿前须处理`, severity: "review" });
    const roleScanText = JSON.stringify({ parties: plan.parties, facts: plan.facts, issues: plan.issues, speeches: speechList });
    if (CRIMINAL_ROLE_PATTERN.test(roleScanText)) add({ code: "criminal-role-in-civil-package", message: "民商事开庭包出现不适用的刑事诉讼角色或文书表述", severity: "error" });
    return result;
  }

  // src/legalDelivery/fingerprint.ts
  function legalIntakeFingerprintInput(result, additionalInput) {
    const { artifacts: _artifacts, deliveries: _deliveries, sourceFingerprint: _sourceFingerprint, ...source } = result;
    return { schema: "legal-delivery-source-v1", source, ...additionalInput === void 0 ? {} : { additionalInput } };
  }
  function fingerprintLegalIntakeResult(result, additionalInput) {
    return sha256Hex(stableStringify(legalIntakeFingerprintInput(result, additionalInput)));
  }

  // src/legalIntake/reviewIdentity.ts
  function stableLegalReviewTextId(value) {
    let left = 2166136261;
    let right = 2654435769;
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      left = Math.imul(left ^ code, 16777619) >>> 0;
      right = Math.imul(right ^ code, 2246822507) >>> 0;
      right = (right << 13 | right >>> 19) >>> 0;
    }
    return `${left.toString(36)}${right.toString(36)}`;
  }

  // src/matters/legal.ts
  function isLegalAuthorityVerified(authority) {
    return authority.status === "official-verified" && typeof authority.contentHash === "string" && /^[a-f0-9]{64}$/.test(authority.contentHash) && Number.isSafeInteger(authority.checkedAt) && Number(authority.checkedAt) >= 0 && authority.repealed !== true;
  }
  function legalIntakeResult(task) {
    if (!task || !["legal-intake", "legal-intake-revision"].includes(task.kind) || task.status !== "completed" || !task.result) return void 0;
    const result = task.result;
    return result.matter && result.pleading && Array.isArray(result.artifacts) ? result : void 0;
  }
  function latestLegalIntake(tasks) {
    return tasks.filter((task) => legalIntakeResult(task)).sort((left, right) => {
      const revision = (legalIntakeResult(right)?.revision ?? 1) - (legalIntakeResult(left)?.revision ?? 1);
      return revision || right.updatedAt - left.updatedAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
    })[0];
  }
  function latestHearingTask(tasks, sourceTask) {
    const sourceResult = legalIntakeResult(sourceTask);
    if (!sourceTask || !sourceResult) return void 0;
    return tasks.filter((task) => {
      if (task.kind !== "legal-hearing" || task.status !== "completed" || task.parentTaskId !== sourceTask.id) return false;
      const result = task.result;
      return Boolean(result && result.sourceFingerprint === sourceResult.sourceFingerprint && Array.isArray(result.files));
    }).sort((left, right) => right.updatedAt - left.updatedAt || (left.id < right.id ? -1 : 1))[0];
  }
  function reviewIssue(result, input) {
    const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
    const fingerprint = sha256Hex(stableStringify({ id: input.id, code: input.code, title: input.title, detail: input.detail, severity: input.severity, resolution: input.resolution }));
    const current2 = (result.reviewDecisions ?? []).find((item) => item.revision === revision && item.itemId === input.id && item.fingerprint === fingerprint);
    return {
      ...input,
      fingerprint,
      revision,
      status: current2?.decision === "rejected" ? "rejected" : current2?.decision === "reviewed" ? "reviewed" : "pending",
      message: input.detail
    };
  }
  function legalCurrentReviewIssues(result) {
    const issue2 = (input) => reviewIssue(result, input);
    return [
      ...result.matter.contradictions.map((item) => issue2({ id: item.id, code: `contradiction-${item.kind}`, title: "材料口径需要核对", detail: item.message, severity: item.severity, resolution: item.severity === "error" ? "revise" : "review" })),
      ...result.matter.missingItems.map((item) => issue2({ id: `missing-${stableLegalReviewTextId(item)}`, code: "missing-item", title: "需要补充或确认", detail: item, severity: "review", resolution: "revise" })),
      ...result.pleading.issues.map((item) => issue2({ id: `pleading-${item.fieldId ?? "general"}-${item.code}-${stableLegalReviewTextId(item.message)}`, code: `pleading-${item.code}`, title: "起诉状 QA", detail: item.message, severity: item.severity, resolution: item.severity === "error" ? "revise" : "review" })),
      ...legalLossClaimErrors(result.matter).map((message) => issue2({ id: `loss-invalid-${stableLegalReviewTextId(message)}`, code: "loss-claim-invalid", title: "损失清单必须修订", detail: message, severity: "error", resolution: "revise" })),
      ...result.matter.lossClaim ? [issue2({
        id: "loss-claim-current-review",
        code: "loss-claim-current-review",
        title: "律师复核当前损失清单与情景",
        detail: `清单指纹 ${sha256Hex(stableStringify(result.matter.lossClaim))}；采用 ${result.matter.lossClaim.scenarioId}；暂计 ${selectLossScenario(result.matter.loss, result.matter.lossClaim.scenarioId)?.total ?? "待确认"} ${result.matter.loss?.currency ?? result.matter.lossClaim.input.currency}；理由：${result.matter.lossClaim.reason}。仅为用户主张及材料支持暂计，不代表法院支持或已递交。`,
        severity: "review",
        resolution: "review"
      })] : [],
      ...(result.matter.authorities ?? []).filter((authority) => !isLegalAuthorityVerified(authority)).map((authority) => issue2({
        id: `authority-${authority.id}`,
        code: `authority-${authority.status}`,
        title: "法律依据未完成官方精确核验",
        detail: `${authority.law} ${authority.article}：${authority.status}${authority.error ? `；${authority.error}` : ""}`,
        severity: "error",
        resolution: "revise"
      })),
      ...(result.rejectedSources ?? []).map((item) => issue2({ id: item.id, code: "rejected-source", title: `无法解析：${item.name}`, detail: item.error, severity: "error", resolution: "revise" })),
      ...result.matter.sources.flatMap((source) => [
        ...source.duplicateOf ? [issue2({ id: source.id, code: "duplicate-source", title: `重复材料：${source.name}`, detail: "内容完全重复，未重复计入案件和交付。", severity: "review", resolution: "review" })] : [],
        ...(source.ocrPages ?? []).filter((page) => page.method === "failed" || page.confidence !== void 0 && page.confidence < 60).map((page) => issue2({
          id: `${source.id}:page:${page.page}`,
          code: "ocr-review",
          title: `${source.name} · 第 ${page.page} 页 OCR`,
          detail: page.error || page.warning || `识别置信度 ${page.confidence ?? "未知"}%`,
          severity: page.method === "failed" ? "error" : "review",
          resolution: page.method === "failed" ? "revise" : "review"
        }))
      ])
    ];
  }
  function legalReviewSummary(result, issues = legalCurrentReviewIssues(result)) {
    const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
    const pendingCount = issues.filter((issue2) => issue2.resolution === "review" && issue2.status === "pending").length;
    const rejectedCount = issues.filter((issue2) => issue2.status === "rejected").length;
    const reviseRequiredCount = issues.filter((issue2) => issue2.resolution === "revise").length;
    return {
      revision,
      total: issues.length,
      pendingCount,
      reviewedCount: issues.filter((issue2) => issue2.status === "reviewed").length,
      rejectedCount,
      reviseRequiredCount,
      readyForFinalDelivery: pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0
    };
  }
  function legalHomeReviewEntries(result) {
    if (!result) return [];
    const issues = result.issues?.length || result.reviewSummary ? result.issues ?? [] : legalCurrentReviewIssues(result);
    const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
    return issues.filter((entry) => entry.revision === revision && entry.status === "pending");
  }
  function lawyerMatterWorkspaceData(input) {
    const tasks = input.tasks.filter((task) => task.workspaceId === input.matterId || task.checkpoint?.workspaceId === input.matterId);
    const latestIntake = latestLegalIntake(tasks);
    const legalResult = legalIntakeResult(latestIntake);
    const hearingTask = latestHearingTask(tasks, latestIntake);
    const hearingFiles = hearingTask ? hearingTask.result.files ?? [] : [];
    const deliveries = legalResult?.deliveries ?? [];
    const latestDelivery = deliveries[deliveries.length - 1];
    const hearingCurrent = !hearingTask || latestDelivery?.hearingTaskId === hearingTask.id;
    return {
      matterId: input.matterId,
      latestIntake,
      legalResult,
      hearingTask,
      hearingFiles,
      reviewEntries: legalHomeReviewEntries(legalResult),
      deliveries,
      deliveryFreshness: !latestDelivery ? "none" : latestDelivery.sourceFingerprint === legalResult?.sourceFingerprint && hearingCurrent ? "current" : "stale",
      runningCount: tasks.filter((task) => ["queued", "running", "awaiting_action", "interrupted"].includes(task.status)).length
    };
  }

  // src/legalDelivery/readiness.ts
  function legalDeliveryReadiness(result) {
    const unverifiedAuthorities = (result.matter?.authorities ?? []).filter((authority) => !isLegalAuthorityVerified(authority));
    const lossErrors = result.matter ? legalLossClaimErrors(result.matter) : ["缺少当前损失案件上下文"];
    const selectedLossScenario = result.matter ? selectLossScenario(result.matter.loss, result.matter.lossClaim?.scenarioId) : void 0;
    const structurallyComplete = Array.isArray(result.matter?.contradictions) && Array.isArray(result.matter?.missingItems) && Array.isArray(result.matter?.sources) && Array.isArray(result.pleading?.issues);
    if (!structurallyComplete) {
      const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
      return {
        reviewSummary: {
          revision,
          total: 1,
          pendingCount: 0,
          reviewedCount: 0,
          rejectedCount: 0,
          reviseRequiredCount: 1,
          readyForFinalDelivery: false
        },
        unverifiedAuthorities,
        lossErrors,
        ...selectedLossScenario ? { selectedLossScenario } : {},
        readyForFinalDelivery: false
      };
    }
    const reviewSummary2 = legalReviewSummary(result, legalCurrentReviewIssues(result));
    return {
      reviewSummary: reviewSummary2,
      unverifiedAuthorities,
      lossErrors,
      ...selectedLossScenario ? { selectedLossScenario } : {},
      readyForFinalDelivery: reviewSummary2.readyForFinalDelivery && unverifiedAuthorities.length === 0 && lossErrors.length === 0
    };
  }
  function assertLegalFinalDelivery(result) {
    const readiness = legalDeliveryReadiness(result);
    if (!readiness.readyForFinalDelivery) {
      const authoritySuffix = readiness.unverifiedAuthorities.length ? `；${readiness.unverifiedAuthorities.length} 条法律依据未完成官方精确核验` : "";
      const lossSuffix = readiness.lossErrors.length ? `；${readiness.lossErrors.join("；")}` : "";
      throw new Error(`正式交付需要当前 fingerprint 对应 revision 的律师复核全部完成且不存在必须修订事项${authoritySuffix}${lossSuffix}；请改为明确标识的工作草稿`);
    }
    return readiness;
  }

  // src/contractDisposition.ts
  var CONTRACT_DISPOSITION_OPERATIONS = ["accept", "amend", "remove", "supplement", "defer"];
  var DISCLAIMER2 = "仅为当前结构化条款的律师逐项处置工作底稿，不是全文完整审查、自动生效的修订合同或最终法律意见；不自动签署、上传、提交或外发。";
  var OPERATIONS = new Set(CONTRACT_DISPOSITION_OPERATIONS);
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function nonempty(value) {
    return typeof value === "string" && Boolean(value.trim());
  }
  function compareText(left, right) {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  function normalizeExcerpt(value) {
    return value.replace(/\s+/g, " ").trim();
  }
  function validateInput(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) || input.schemaVersion !== 1) {
      throw new Error("合同处置输入 schemaVersion 必须为 1");
    }
    const document = input.document;
    if (!document || !nonempty(document.id) || !nonempty(document.name) || !nonempty(document.path) || !/^[a-f0-9]{64}$/.test(document.sha256) || !nonempty(document.text) || !Number.isSafeInteger(document.size) || document.size < 0 || !Array.isArray(document.warnings)) {
      throw new Error("合同处置需要宿主冻结且带 documentId、SHA-256、正文和大小的合同来源");
    }
    if (!input.diff || !Array.isArray(input.diff.changes) || typeof input.diff.incomplete !== "boolean" || !nonempty(input.diff.leftPath) || !nonempty(input.diff.rightPath) || ![input.diff.leftPath, input.diff.rightPath].includes(document.path)) {
      throw new Error("合同语义差异必须包含当前原合同路径和明确的 incomplete 边界");
    }
    if (!nonempty(input.playbookId) || !Array.isArray(input.dispositions)) throw new Error("合同处置需要 playbookId 和处置数组");
  }
  function sourceComplete(input) {
    return !input.document.truncated && !input.diff.incomplete && !documentNeedsOcrReview(input.document);
  }
  function itemId(document, clause2, locator, excerpt) {
    return `cdi-${sha256Hex(stableStringify({
      schema: "contract-disposition-item-v1",
      documentSha256: document.sha256,
      category: clause2.id,
      locator,
      excerpt: normalizeExcerpt(excerpt)
    })).slice(0, 32)}`;
  }
  function clauseParts(clause2) {
    const refs = clause2.sourceRefs ?? [];
    if (refs.length !== 1 || !nonempty(refs[0]?.locator) || !nonempty(refs[0]?.excerpt)) {
      throw new Error(`合同条款 ${clause2.id} 必须具有唯一、可定位的来源摘录`);
    }
    return { locator: refs[0].locator, excerpt: refs[0].excerpt };
  }
  function matchingPlaybook(assessment, clause2) {
    const text = `${clause2.id} ${clause2.label} ${clause2.value}`.toLowerCase();
    return assessment.items.filter((item) => item.keywords.some((keyword) => text.includes(keyword.toLowerCase())));
  }
  function currentItems(input, assessment) {
    const extraction = processContract(input.document);
    const byId = /* @__PURE__ */ new Map();
    for (const decision of input.dispositions) {
      if (!decision || !nonempty(decision.itemId)) throw new Error("合同处置决定缺少 itemId");
      if (byId.has(decision.itemId)) throw new Error(`合同处置 itemId 重复：${decision.itemId}`);
      byId.set(decision.itemId, clone(decision));
    }
    const items = extraction.clauses.map((clause2) => {
      const { locator, excerpt } = clauseParts(clause2);
      if (clause2.sourceRefs.some((ref) => ref.documentId !== input.document.id)) {
        throw new Error(`合同条款 ${clause2.id} 的来源不属于当前冻结合同`);
      }
      const id = itemId(input.document, clause2, locator, excerpt);
      const base = {
        itemId: id,
        documentId: input.document.id,
        documentSha256: input.document.sha256,
        category: clause2.id,
        label: clause2.label,
        locator,
        excerpt,
        originalText: clause2.value,
        sourceRefs: clone(clause2.sourceRefs),
        playbook: clone(matchingPlaybook(assessment, clause2))
      };
      const decision = byId.get(id);
      if (decision) byId.delete(id);
      return {
        ...base,
        decision: decision ? clone(decision) : null,
        itemFingerprint: sha256Hex(stableStringify({ schema: "contract-disposition-item-state-v1", ...base, decision: decision ?? null }))
      };
    }).sort((left, right) => compareText(left.itemId, right.itemId));
    if (byId.size) throw new Error(`合同处置包含未知或已失效 itemId：${[...byId.keys()].sort().join(", ")}`);
    const unique2 = new Set(items.map((item) => item.itemId));
    if (unique2.size !== items.length) throw new Error("当前结构化条款产生了重复 itemId，请检查来源定位");
    return items;
  }
  function materializeIssues(seeds, decisions, revision) {
    const current2 = new Map(decisions.filter((decision) => decision.revision === revision).map((decision) => [decision.itemId, decision]));
    return seeds.map((seed) => {
      const id = `cd-${sha256Hex(stableStringify({ schema: "contract-disposition-issue-v1", key: seed.key })).slice(0, 24)}`;
      const fingerprint = sha256Hex(stableStringify({ schema: "contract-disposition-issue-fingerprint-v1", seed, revision }));
      const decision = current2.get(id);
      if (decision && decision.fingerprint !== fingerprint) throw new Error(`合同处置复核 fingerprint 与当前事项不匹配：${id}`);
      return {
        id,
        fingerprint,
        revision,
        status: decision?.decision ?? "pending",
        resolution: seed.resolution,
        code: seed.code,
        title: seed.title,
        message: seed.detail,
        detail: seed.detail,
        severity: seed.resolution === "revise" ? "error" : "review"
      };
    });
  }
  function summarizeReview(issues, revision) {
    const pendingCount = issues.filter((issue2) => issue2.status === "pending").length;
    const reviewedCount = issues.filter((issue2) => issue2.status === "reviewed").length;
    const rejectedCount = issues.filter((issue2) => issue2.status === "rejected").length;
    const reviseRequiredCount = issues.filter((issue2) => issue2.resolution === "revise" && issue2.status !== "reviewed").length;
    return {
      revision,
      total: issues.length,
      pendingCount,
      reviewedCount,
      rejectedCount,
      reviseRequiredCount,
      readyForFinalDelivery: issues.length > 0 && pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0
    };
  }
  function validateDecision(decision) {
    if (!OPERATIONS.has(decision.operation)) throw new Error(`非法合同处置类型：${String(decision.operation)}`);
    if (!nonempty(decision.changedBy) || decision.changedBy.trim().length > 200 || !Number.isSafeInteger(decision.changedAt) || decision.changedAt < 0 || typeof decision.reason !== "string" || decision.reason.length > 2e3) {
      throw new Error("合同处置修订人、理由或时间无效");
    }
    const amendedText = decision.amendedText;
    if ((decision.operation === "amend" || decision.operation === "supplement") && (!nonempty(amendedText) || amendedText.trim().length > 2e4 || !nonempty(decision.reason))) {
      throw new Error("修改或补充条款必须提供修改文本和理由");
    }
    if ((decision.operation === "remove" || decision.operation === "defer") && !nonempty(decision.reason)) {
      throw new Error("删除或暂缓条款必须提供理由");
    }
    if (!["amend", "supplement"].includes(decision.operation) && amendedText !== null) {
      throw new Error("接受、删除或缓决定不得携带修改文本");
    }
  }
  function calculateContractDisposition(rawInput, options) {
    validateInput(rawInput);
    if (!nonempty(options.lineageId) || options.lineageId.trim().length > 200) throw new Error("合同处置 lineageId 无效");
    const input = clone(rawInput);
    input.dispositions.forEach(validateDecision);
    const revision = options.revision ?? 1;
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("合同处置 revision 必须是正整数");
    const lineageId = options.lineageId.trim();
    const reviewDecisions = clone([...options.reviewDecisions ?? []]);
    const revisionHistory = clone([...options.revisionHistory ?? []]);
    const assessment = assessContractPlaybook(input.playbookId, input.diff);
    const items = currentItems(input, assessment);
    const complete = sourceComplete(input);
    const issueSeeds = [{
      key: "coverage:current-structured-clauses",
      code: "CD_COVERAGE_LIMIT",
      title: "确认当前结构化条款覆盖边界",
      detail: "当前清单仅来自七类关键词各自的首个命中，不是全文完整审查；律师须确认此范围。",
      resolution: "review"
    }];
    if (!complete) issueSeeds.push({
      key: "source:incomplete",
      code: "CD_SOURCE_INCOMPLETE",
      title: "合同来源或差异不完整",
      detail: "OCR、截断或解析警告使当前来源不能进入 final；请换用完整来源重新运行，复核不能替代完整证据。",
      resolution: "revise"
    });
    if (!items.length) issueSeeds.push({
      key: "items:empty",
      code: "CD_NO_STRUCTURED_CLAUSES",
      title: "未形成结构化条款清单",
      detail: "当前来源未命中可处置条款；不得把空清单当作合同无风险或全文审查完成。",
      resolution: "revise"
    });
    for (const item of items) {
      if (!item.decision) issueSeeds.push({
        key: `item:${item.itemId}:pending`,
        code: "CD_ITEM_PENDING",
        title: `${item.label}待律师处置`,
        detail: "当前条款尚未选择接受、修改、删除、补充或暂缓；不得自动批准。",
        resolution: "revise"
      });
      else if (item.decision.operation === "defer") issueSeeds.push({
        key: `item:${item.itemId}:defer`,
        code: "CD_ITEM_DEFERRED",
        title: `${item.label}仍为暂缓`,
        detail: "暂缓只允许工作草稿；final 前必须形成其他明确处置。",
        resolution: "revise"
      });
      else issueSeeds.push({
        key: `item:${item.itemId}:${item.itemFingerprint}`,
        code: "CD_ITEM_REVIEW",
        title: `${item.label}处置待当前版本复核`,
        detail: item.playbook.length ? "律师须对照原文、Playbook 建议和当前处置确认本项。" : "本项未命中 Playbook 特定建议，不表示没有风险；律师须独立判断并确认当前处置。",
        resolution: "review"
      });
    }
    const issues = materializeIssues(issueSeeds, reviewDecisions, revision);
    const reviewSummary2 = summarizeReview(issues, revision);
    const counts = Object.fromEntries([...CONTRACT_DISPOSITION_OPERATIONS, "pending"].map((operation) => [operation, 0]));
    for (const item of items) counts[item.decision?.operation ?? "pending"] += 1;
    const summary = {
      total: items.length,
      ...counts,
      decided: items.length - counts.pending,
      sourceComplete: complete,
      coverage: "current-structured-clauses-only",
      externalSubmission: false
    };
    const ready = complete && items.length > 0 && counts.pending === 0 && counts.defer === 0 && reviewSummary2.readyForFinalDelivery;
    reviewSummary2.readyForFinalDelivery = ready;
    const sourceFingerprint = sha256Hex(stableStringify({
      schema: "contract-disposition-source-v1",
      input,
      lineageId,
      revision,
      reviewDecisions,
      revisionHistory
    }));
    const status = counts.pending > 0 ? "needs-disposition" : !ready && (reviewSummary2.reviseRequiredCount > 0 || reviewSummary2.rejectedCount > 0) ? "needs-revision" : !ready ? "pending-review" : "reconciled";
    const core = {
      schemaVersion: 1,
      kind: "contract-disposition",
      lineageId,
      revision,
      status,
      sourceFingerprint,
      coverage: "current-structured-clauses-only",
      sourceComplete: complete,
      summary,
      issues,
      reviewSummary: reviewSummary2,
      reviewDecisions,
      revisionCount: revisionHistory.length,
      documentStatus: "working-draft",
      externalSubmission: false,
      disclaimer: DISCLAIMER2
    };
    const result = {
      ...core,
      resultFingerprint: sha256Hex(stableStringify({ schema: "contract-disposition-result-v1", ...core, reviewDecisions: reviewDecisions.map((item) => ({ itemId: item.itemId, fingerprint: item.fingerprint, decision: item.decision, revision: item.revision })) }))
    };
    return {
      result,
      detail: {
        classification: "local-contract-disposition-workbench",
        input,
        lineageId,
        revision,
        document: { id: input.document.id, name: input.document.name, sha256: input.document.sha256 },
        assessment,
        items,
        issueSeeds,
        revisionHistory,
        externalSubmission: false
      }
    };
  }
  function applyContractDispositionChanges(base, changes) {
    validateInput(base);
    if (!Array.isArray(changes) || !changes.length || changes.length > 200) throw new Error("每次合同处置修订需包含 1–200 项变更");
    const assessment = assessContractPlaybook(base.playbookId, base.diff);
    const known = new Map(currentItems({ ...clone(base), dispositions: [] }, assessment).map((item) => [item.itemId, item]));
    const next = clone(base);
    const current2 = new Map(next.dispositions.map((decision) => [decision.itemId, clone(decision)]));
    const seen = /* @__PURE__ */ new Set();
    const applied = [];
    for (const change of changes) {
      if (!change || !known.has(change.itemId)) throw new Error(`未知或已失效的合同处置 itemId：${String(change?.itemId)}`);
      if (seen.has(change.itemId)) throw new Error(`同一修订不能重复处置 itemId：${change.itemId}`);
      seen.add(change.itemId);
      const decision = {
        itemId: change.itemId,
        operation: change.operation,
        amendedText: change.amendedText ?? null,
        reason: change.reason ?? "",
        changedBy: change.changedBy,
        changedAt: change.changedAt
      };
      validateDecision(decision);
      decision.reason = decision.reason.trim();
      decision.changedBy = decision.changedBy.trim();
      if (decision.amendedText !== null) decision.amendedText = decision.amendedText.trim();
      const previousValue = current2.get(change.itemId) ?? null;
      const content = (value) => value && {
        itemId: value.itemId,
        operation: value.operation,
        amendedText: value.amendedText,
        reason: value.reason
      };
      if (previousValue && stableStringify(content(previousValue)) === stableStringify(content(decision))) {
        throw new Error(`合同处置值未发生变化：${change.itemId}`);
      }
      applied.push({ ...clone(decision), previousValue: clone(previousValue) });
      current2.set(change.itemId, decision);
    }
    next.dispositions = [...current2.values()].sort((left, right) => compareText(left.itemId, right.itemId));
    return { input: next, applied };
  }
  function reviewContractDisposition(current2, inputs) {
    if (!Array.isArray(inputs) || !inputs.length || inputs.length > 200) throw new Error("合同处置复核需要 1–200 项当前决定");
    const byId = new Map(current2.result.issues.map((issue2) => [issue2.id, issue2]));
    const already = new Set(current2.result.reviewDecisions.filter((decision) => decision.revision === current2.result.revision).map((decision) => decision.itemId));
    const seen = /* @__PURE__ */ new Set();
    const added = [];
    for (const input of inputs) {
      const issue2 = byId.get(input.issueId);
      if (!issue2 || issue2.revision !== current2.result.revision || input.issueRevision !== current2.result.revision || input.fingerprint !== issue2.fingerprint) throw new Error(`合同处置复核与当前 revision 或 fingerprint 不匹配：${String(input.issueId)}`);
      if (issue2.resolution !== "review") throw new Error(`该合同处置事项必须修订，不能通过复核消除：${issue2.id}`);
      if (!["reviewed", "rejected"].includes(input.decision) || !nonempty(input.reviewer) || input.reviewer.trim().length > 200 || !nonempty(input.reason) || input.reason.trim().length > 500 || !Number.isSafeInteger(input.decidedAt) || input.decidedAt < 0) throw new Error("合同处置复核人、决定、理由或时间无效");
      if (seen.has(issue2.id) || already.has(issue2.id)) throw new Error(`合同处置事项已有当前 revision 的不可变决定：${issue2.id}`);
      seen.add(issue2.id);
      added.push({
        itemId: issue2.id,
        fingerprint: issue2.fingerprint,
        decision: input.decision,
        reviewer: input.reviewer.trim(),
        reason: input.reason.trim(),
        decidedAt: input.decidedAt,
        revision: current2.result.revision
      });
    }
    return calculateContractDisposition(current2.detail.input, {
      revision: current2.result.revision,
      lineageId: current2.result.lineageId,
      reviewDecisions: [...current2.result.reviewDecisions, ...added],
      revisionHistory: current2.detail.revisionHistory
    });
  }
  function contractDispositionPublicArtifact(result) {
    return {
      schemaVersion: result.schemaVersion,
      kind: result.kind,
      lineageId: result.lineageId,
      revision: result.revision,
      status: result.status,
      sourceFingerprint: result.sourceFingerprint,
      resultFingerprint: result.resultFingerprint,
      coverage: result.coverage,
      sourceComplete: result.sourceComplete,
      summary: result.summary,
      issues: result.issues.map((issue2) => ({
        id: issue2.id,
        fingerprint: issue2.fingerprint,
        revision: issue2.revision,
        status: issue2.status,
        resolution: issue2.resolution,
        code: issue2.code,
        title: issue2.title,
        severity: issue2.severity
      })),
      reviewSummary: result.reviewSummary,
      revisionCount: result.revisionCount,
      documentStatus: result.documentStatus,
      externalSubmission: false,
      disclaimer: result.disclaimer
    };
  }
  function contractDispositionWorkbench(computation) {
    return {
      coverage: computation.result.coverage,
      sourceComplete: computation.result.sourceComplete,
      revision: computation.result.revision,
      lineageId: computation.result.lineageId,
      sourceFingerprint: computation.result.sourceFingerprint,
      document: computation.detail.document,
      assessment: {
        playbookId: computation.detail.assessment.playbook.id,
        playbookName: computation.detail.assessment.playbook.name,
        warnings: computation.detail.assessment.warnings
      },
      items: computation.detail.items,
      revisionHistory: computation.detail.revisionHistory,
      externalSubmission: false
    };
  }
  function markdownCell(value) {
    return String(value ?? "无").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
  }
  function contractDispositionMarkdown(computation) {
    const { result, detail } = computation;
    const lines = [
      "# 律师逐项合同处置工作底稿",
      "",
      `> ${DISCLAIMER2}`,
      "",
      `- 当前 revision：${result.revision}`,
      `- 来源指纹：${result.sourceFingerprint}`,
      `- 结果指纹：${result.resultFingerprint}`,
      `- 覆盖范围：当前结构化条款，非全文完整审查`,
      `- 条款总数：${result.summary.total}；已处置：${result.summary.decided}；待处置：${result.summary.pending}；暂缓：${result.summary.defer}`,
      `- 当前状态：${result.status}`,
      "",
      "## 处置总览",
      "",
      "| 项目 ID | 类别 | 当前处置 | 当前版本复核 |",
      "| --- | --- | --- | --- |"
    ];
    if (!detail.items.length) lines.push("| 无记录 | 无 | 无 | 无 |");
    for (const item of detail.items) {
      const issue2 = result.issues.find((candidate) => candidate.id.includes(sha256Hex(stableStringify({ schema: "contract-disposition-issue-v1", key: `item:${item.itemId}:${item.itemFingerprint}` })).slice(0, 24)));
      lines.push(`| ${markdownCell(item.itemId)} | ${markdownCell(item.label)} | ${markdownCell(item.decision?.operation ?? "pending")} | ${markdownCell(issue2?.status ?? "pending")} |`);
    }
    for (const [index, item] of detail.items.entries()) {
      lines.push(
        "",
        `## ${index + 1}. ${item.label}`,
        "",
        "| 字段 | 内容 |",
        "| --- | --- |",
        `| 项目 ID | ${markdownCell(item.itemId)} |`,
        `| 原文 | ${markdownCell(item.originalText)} |`,
        `| 原建议 | ${markdownCell(item.playbook.length ? item.playbook.map((entry) => `${entry.title}：${entry.focus}；证据：${entry.evidencePrompt}`).join("；") : "未命中 Playbook，需律师人工判断")} |`,
        `| 律师处置 | ${markdownCell(item.decision?.operation ?? "pending")} |`,
        `| 律师修改 | ${markdownCell(item.decision?.amendedText ?? "无")} |`,
        `| 理由 | ${markdownCell(item.decision?.reason || "无")} |`,
        `| 来源 | ${markdownCell(item.sourceRefs.map((ref) => `${ref.documentId} ${ref.locator}：${ref.excerpt}`).join("；"))} |`,
        `| 当前 revision | ${result.revision} |`
      );
    }
    lines.push(
      "",
      "## 边界与声明",
      "",
      `- ${DISCLAIMER2}`,
      "- Playbook 未命中不等于不存在风险；语义差异和结构化提取均不替代律师全文复核。",
      "- final 仅表示本地当前版本的全项处置与复核门禁通过，不表示对方同意、合同已生效或已对外提交。"
    );
    return lines.join("\n");
  }
  function contractDispositionWorkbook(computation) {
    const { result, detail } = computation;
    return {
      name: "律师逐项合同处置工作底稿.xlsx",
      sheets: [
        {
          name: "逐项处置",
          columns: ["项目 ID", "类别", "原文", "原建议", "处置", "律师修改", "理由", "来源定位", "当前revision", "条目指纹"],
          rows: detail.items.map((item) => [
            item.itemId,
            item.label,
            item.originalText,
            item.playbook.length ? item.playbook.map((entry) => `${entry.title}：${entry.focus}`).join("；") : "未命中，人工判断",
            item.decision?.operation ?? "pending",
            item.decision?.amendedText ?? "",
            item.decision?.reason ?? "",
            item.sourceRefs.map((ref) => `${ref.documentId} ${ref.locator}`).join("；"),
            String(result.revision),
            item.itemFingerprint
          ]),
          stringAmountColumns: [0, 8, 9]
        },
        {
          name: "汇总与边界",
          columns: ["项目", "值"],
          rows: [
            ["覆盖范围", "当前结构化条款，非全文完整审查"],
            ["当前revision", String(result.revision)],
            ["条款总数", String(result.summary.total)],
            ["接受", String(result.summary.accept)],
            ["修改", String(result.summary.amend)],
            ["删除", String(result.summary.remove)],
            ["补充", String(result.summary.supplement)],
            ["暂缓", String(result.summary.defer)],
            ["待处置", String(result.summary.pending)],
            ["来源完整", String(result.sourceComplete)],
            ["结果指纹", result.resultFingerprint],
            ["外部提交", "false"],
            ["自动生效合同", "false"],
            ["声明", DISCLAIMER2]
          ],
          stringAmountColumns: [1]
        }
      ]
    };
  }

  // src/publication.ts
  var SHA256 = /^[a-f0-9]{64}$/;
  function exactPublicationArtifacts(value, plan, label) {
    const entries = plan?.archive?.entries;
    const manifestName = plan?.archive?.manifest?.name;
    const archiveName = plan?.archive?.name;
    if (!Array.isArray(entries) || entries.some((entry) => typeof entry?.name !== "string" || !entry.name) || typeof manifestName !== "string" || !manifestName || typeof archiveName !== "string" || !archiveName) {
      throw new Error(`${label}交付计划缺少完整成果清单`);
    }
    const expectedNames = [...entries.map((entry) => entry.name), manifestName, archiveName];
    const expected = new Set(expectedNames);
    if (expected.size !== expectedNames.length) throw new Error(`${label}交付计划包含重复成果名称`);
    if (!Array.isArray(value) || !value.length) throw new Error(`${label}发布回执没有实际成果文件`);
    const seen = /* @__PURE__ */ new Set();
    const artifacts = value.map((artifact) => {
      if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
        throw new Error(`${label}发布回执包含无效实际文件`);
      }
      const artifactRecord = artifact;
      if (typeof artifactRecord.name !== "string" || !artifactRecord.name || typeof artifactRecord.path !== "string" || !artifactRecord.path.trim() || /[\u0000-\u001f]/.test(artifactRecord.path) || typeof artifactRecord.type !== "string" || !artifactRecord.type.trim() || !Number.isSafeInteger(artifactRecord.size) || artifactRecord.size < 0 || typeof artifactRecord.sha256 !== "string" || !SHA256.test(artifactRecord.sha256)) {
        throw new Error(`${label}发布回执包含无效文件名称、路径、大小、类型或 SHA-256`);
      }
      if (!expected.has(artifactRecord.name)) throw new Error(`${label}发布回执包含计划外成果：${artifactRecord.name}`);
      if (seen.has(artifactRecord.name)) throw new Error(`${label}发布回执包含重复成果：${artifactRecord.name}`);
      seen.add(artifactRecord.name);
      return artifactRecord;
    });
    for (const name of expectedNames) {
      if (!seen.has(name)) throw new Error(`${label}发布回执缺少计划成果：${name}`);
    }
    if (artifacts.length !== expectedNames.length) throw new Error(`${label}发布回执必须精确覆盖全部计划成果`);
    return artifacts;
  }

  // src/contractDispositionEngine.ts
  var HOST_REQUIRED = "host-required";
  function required(value, label) {
    if (value === void 0 || value === null) throw new Error(`缺少必需输入：${label}`);
    return value;
  }
  function checkpoint(computation, base) {
    return {
      schemaVersion: 1,
      deliveryPreparations: base?.deliveryPreparations ?? [],
      publications: base?.publications ?? [],
      contractDisposition: computation.detail.input,
      contractDispositionDetail: computation.detail,
      result: computation.result,
      lineageId: computation.result.lineageId,
      revision: computation.result.revision,
      reviewDecisions: computation.result.reviewDecisions,
      contractDispositionRevisionHistory: computation.detail.revisionHistory,
      sourceFingerprint: computation.result.sourceFingerprint
    };
  }
  function current(rawCheckpoint) {
    const detail = rawCheckpoint?.contractDispositionDetail;
    const domain = required(rawCheckpoint?.contractDisposition ?? detail?.input, "contractDisposition");
    const stored = rawCheckpoint?.result;
    if (stored && stored.kind !== "contract-disposition") throw new Error("当前来源不是合同逐项处置结果");
    const computation = calculateContractDisposition(domain, {
      revision: stored?.revision ?? rawCheckpoint?.revision ?? detail?.revision ?? 1,
      lineageId: stored?.lineageId ?? rawCheckpoint?.lineageId ?? detail?.lineageId,
      reviewDecisions: rawCheckpoint?.reviewDecisions ?? stored?.reviewDecisions ?? [],
      revisionHistory: rawCheckpoint?.contractDispositionRevisionHistory ?? detail?.revisionHistory ?? []
    });
    if (stored?.resultFingerprint && stored.resultFingerprint !== computation.result.resultFingerprint) {
      throw new Error("合同处置 checkpoint 与当前重算结果不一致");
    }
    return computation;
  }
  function assertCurrentFingerprint(input, computation) {
    if (input.expectedSourceFingerprint !== computation.result.sourceFingerprint) {
      throw new Error("合同来源或处置已变化，请基于最新 revision 和 sourceFingerprint 重新操作");
    }
  }
  function basename(value) {
    return value.split(/[\\/]/).pop() ?? value;
  }
  function sourceDocument(input, diff) {
    const side = input.contractSide ?? "left";
    if (side !== "left" && side !== "right") throw new Error("contractSide 必须是 left 或 right");
    const originalPath = side === "left" ? diff.leftPath : diff.rightPath;
    const name = basename(originalPath);
    const documents = required(input.documents, "documents");
    const candidates = documents.filter((document2) => document2.name === name);
    if (candidates.length !== 1) throw new Error(`当前原合同必须唯一对应宿主解析文件：${name}`);
    const document = candidates[0];
    if (!document.sha256 || !document.text) throw new Error("宿主合同来源缺少冻结 SHA-256 或解析正文");
    return { ...document, path: originalPath };
  }
  function runContractDisposition(input) {
    if (input.revision !== 1) throw new Error("合同处置 run 必须从 revision=1 创建独立 lineage");
    const lineageId = required(input.lineageId, "lineageId");
    if (typeof lineageId !== "string" || !lineageId.trim()) throw new Error("合同处置 lineageId 无效");
    const diff = required(input.diff, "diff");
    const domain = {
      schemaVersion: 1,
      document: sourceDocument(input, diff),
      diff,
      playbookId: required(input.playbookId, "playbookId"),
      dispositions: []
    };
    const computation = calculateContractDisposition(domain, { lineageId, revision: 1 });
    return {
      output: {
        result: contractDispositionPublicArtifact(computation.result),
        workbench: contractDispositionWorkbench(computation),
        reviewEntries: computation.result.issues,
        artifactStatus: HOST_REQUIRED,
        notice: "当前仅生成结构化条款处置清单；逐项决定须通过独立修订提交，不代表全文审查或真实文件已交付。",
        externalSubmission: false
      },
      checkpoint: checkpoint(computation),
      warnings: ["覆盖范围仅为当前结构化条款；空命中、OCR、截断和 diff.incomplete 均不会自动批准。"]
    };
  }
  function applyContractDispositionReview(input, rawCheckpoint) {
    const existing = current(rawCheckpoint);
    assertCurrentFingerprint(input, existing);
    const next = reviewContractDisposition(existing, required(input.decisions, "decisions"));
    return {
      output: {
        result: contractDispositionPublicArtifact(next.result),
        workbench: contractDispositionWorkbench(next),
        reviewEntries: next.result.issues,
        decidedItemIds: next.result.reviewDecisions.slice(existing.result.reviewDecisions.length).map((item) => item.itemId),
        externalSubmission: false
      },
      checkpoint: checkpoint(next, rawCheckpoint)
    };
  }
  function reviseContractDisposition(input, rawCheckpoint) {
    const existing = current(rawCheckpoint);
    assertCurrentFingerprint(input, existing);
    if (input.revision !== existing.result.revision + 1) throw new Error(`合同处置 revision 必须严格递增为 ${existing.result.revision + 1}`);
    const changed = applyContractDispositionChanges(existing.detail.input, required(input.changes, "changes"));
    const revisionRecord = {
      revision: input.revision,
      previousSourceFingerprint: existing.result.sourceFingerprint,
      changes: changed.applied
    };
    const next = calculateContractDisposition(changed.input, {
      revision: input.revision,
      lineageId: existing.result.lineageId,
      reviewDecisions: existing.result.reviewDecisions,
      revisionHistory: [...existing.detail.revisionHistory, revisionRecord]
    });
    return {
      output: {
        result: contractDispositionPublicArtifact(next.result),
        workbench: contractDispositionWorkbench(next),
        reviewEntries: next.result.issues,
        invalidatedReviewCount: existing.result.reviewDecisions.filter((decision) => decision.revision === existing.result.revision).length,
        externalSubmission: false
      },
      checkpoint: { ...checkpoint(next, rawCheckpoint), revisionOfTaskId: input.revisionOfTaskId },
      warnings: [`已从合同处置 v${existing.result.revision} 创建 v${input.revision}；旧复核不批准当前 revision。`]
    };
  }
  function generationId(input, computation, rawCheckpoint) {
    const value = input.delivery?.generationId ?? input.generationId;
    if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(value)) throw new Error("合同处置交付必须提供文件安全的 generationId");
    const used = [...rawCheckpoint?.deliveryPreparations ?? [], ...rawCheckpoint?.publications ?? []];
    if (used.some((item) => item?.generationId === value)) throw new Error("合同处置 generationId 已使用，必须创建新 generation");
    if (computation.result.revision < 1) throw new Error("合同处置交付 revision 无效");
    return value;
  }
  function ruleBasis() {
    return {
      kind: "rule-free-deterministic",
      reason: "合同逐项处置只记录律师明确决定、来源身份和当前指纹复核；不自动形成法律结论或生效合同。"
    };
  }
  function deliveryPlan(input, computation, rawCheckpoint) {
    const id = generationId(input, computation, rawCheckpoint);
    const mode = input.mode === "final" ? "final" : "draft";
    const readyForFinalDelivery = computation.result.reviewSummary.readyForFinalDelivery;
    const basis = ruleBasis();
    const classification = { mode, testDraft: false, readyForFinalDelivery, ruleBasis: basis };
    const publicPayload = contractDispositionPublicArtifact(computation.result);
    const markdown = contractDispositionMarkdown(computation);
    return {
      generationId: id,
      lineageId: computation.result.lineageId,
      revision: computation.result.revision,
      mode,
      testDraft: false,
      readyForFinalDelivery,
      published: false,
      externalSubmission: false,
      scope: "ordinary",
      ruleBasis: basis,
      classification,
      document: { name: "律师逐项合同处置工作底稿.docx", format: "docx", content: { format: "markdown", text: markdown } },
      pdf: { name: "律师逐项合同处置工作底稿.pdf", format: "pdf", content: { format: "markdown", text: markdown } },
      workbook: contractDispositionWorkbook(computation),
      archive: {
        name: `律师逐项合同处置-${id}.zip`,
        entries: [
          { kind: "artifact-step", stepId: "render-contract-disposition-document", path: "artifact", name: "律师逐项合同处置工作底稿.docx" },
          { kind: "artifact-step", stepId: "render-contract-disposition-pdf", path: "artifact", name: "律师逐项合同处置工作底稿.pdf" },
          { kind: "artifact-step", stepId: "render-contract-disposition-workbook", path: "artifact", name: "律师逐项合同处置工作底稿.xlsx" },
          { kind: "inline-json", name: "run.json", content: publicPayload }
        ],
        manifest: {
          name: "manifest.json",
          content: {
            schemaVersion: 1,
            generationId: id,
            lineageId: computation.result.lineageId,
            revision: computation.result.revision,
            ...classification,
            classification,
            scope: "ordinary",
            coverage: computation.result.coverage,
            sourceFingerprint: computation.result.sourceFingerprint,
            resultFingerprint: computation.result.resultFingerprint,
            summary: computation.result.summary,
            reviewSummary: computation.result.reviewSummary,
            issues: publicPayload.issues,
            externalSubmission: false,
            effectiveContractGenerated: false
          }
        }
      }
    };
  }
  function deliverContractDisposition(input, rawCheckpoint) {
    const existing = current(rawCheckpoint);
    assertCurrentFingerprint(input, existing);
    if (input.mode !== "draft" && input.mode !== "final") throw new Error("合同处置交付 mode 必须是 draft 或 final");
    if (input.mode === "final" && !existing.result.reviewSummary.readyForFinalDelivery) {
      throw new Error("合同处置 final 需要完整来源、全部当前条款明确处置且无暂缓，并完成当前 revision 指纹复核；请修订或改用工作草稿");
    }
    const delivery = deliveryPlan(input, existing, rawCheckpoint);
    const nextCheckpoint = checkpoint(existing, rawCheckpoint);
    nextCheckpoint.deliveryPreparations = [...nextCheckpoint.deliveryPreparations, delivery];
    return {
      output: {
        result: contractDispositionPublicArtifact(existing.result),
        delivery,
        artifactStatus: HOST_REQUIRED,
        notice: "仅为本地工作底稿交付计划；真实文件和发布结果以宿主回执为准，不自动形成生效合同或外发。",
        externalSubmission: false
      },
      checkpoint: nextCheckpoint
    };
  }
  function recordContractDispositionPublication(input, rawCheckpoint) {
    const existing = current(rawCheckpoint);
    if (!input || input.published !== true || input.externalSubmission !== false || typeof input.generationId !== "string") {
      throw new Error("合同处置历史成果需要真实、未外发的宿主发布回执");
    }
    const plan = (rawCheckpoint?.deliveryPreparations ?? []).find((candidate) => candidate?.generationId === input.generationId);
    if (!plan || plan.revision !== existing.result.revision) throw new Error("合同处置发布回执没有当前交付计划");
    if (input.mode !== plan.mode || input.testDraft !== plan.testDraft || input.readyForFinalDelivery !== plan.readyForFinalDelivery || stableStringify(input.ruleBasis) !== stableStringify(plan.ruleBasis) || stableStringify(input.classification) !== stableStringify(plan.classification)) {
      throw new Error("合同处置发布回执的分类或交付门禁与当前计划不一致");
    }
    const artifacts = exactPublicationArtifacts(input.artifacts, plan, "合同处置");
    if ((rawCheckpoint?.publications ?? []).some((item) => item.generationId === input.generationId)) {
      throw new Error("合同处置 generation 已存在于历史成果");
    }
    const publication = {
      published: true,
      generationId: input.generationId,
      lineageId: existing.result.lineageId,
      revision: existing.result.revision,
      mode: plan.mode,
      testDraft: plan.testDraft,
      readyForFinalDelivery: plan.readyForFinalDelivery,
      scope: plan.scope,
      artifacts,
      externalSubmission: false
    };
    const publications = [...rawCheckpoint?.publications ?? [], publication];
    return {
      output: {
        result: contractDispositionPublicArtifact(existing.result),
        publication,
        publications,
        externalSubmission: false,
        effectiveContractGenerated: false
      },
      checkpoint: { ...checkpoint(existing, rawCheckpoint), publications }
    };
  }

  // src/legalPostDecision.ts
  var ROOTS = /* @__PURE__ */ new Set([
    "asOf",
    "decision",
    "parties",
    "obligations",
    "remedies",
    "receipts",
    "allocations",
    "otherDispositions",
    "nonMoneyPerformances",
    "rightsDecisions"
  ]);
  var ARRAY_ROOTS = new Set([...ROOTS].filter((root) => !["asOf", "decision"].includes(root)));
  var FORBIDDEN_SEGMENTS = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
  var DISCLAIMER3 = "仅为判后义务、救济期限与履行回收工作底稿；主文和分配须由律师按当前 revision 确认，权利处分由当事人决定，不自动上诉、申请再审、申请执行或对外发送。";
  function clone2(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function compareText2(left, right) {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  function nonempty2(value) {
    return typeof value === "string" && Boolean(value.trim());
  }
  function validDate(value) {
    if (typeof value !== "string") return false;
    try {
      daysFromIsoDate(value);
      return true;
    } catch {
      return false;
    }
  }
  function validSource(source) {
    return Boolean(source && nonempty2(source.sourceId) && nonempty2(source.locator) && nonempty2(source.excerpt) && (source.sha256 === void 0 || /^[a-f0-9]{64}$/.test(source.sha256)));
  }
  function validSources(sources) {
    return Array.isArray(sources) && sources.length > 0 && sources.every(validSource);
  }
  function decimal(value, positive = false) {
    if (typeof value !== "string" || !value.trim()) return void 0;
    try {
      const parsed = parseDecimal(value);
      if (isNegativeDecimal(parsed) || positive && parsed.numerator === 0n) return void 0;
      return parsed;
    } catch {
      return void 0;
    }
  }
  function sum(values) {
    return values.reduce((total, value) => addDecimal(total, value), ZERO_DECIMAL);
  }
  function subtract(left, right) {
    return addDecimal(left, { numerator: -right.numerator, denominator: right.denominator });
  }
  function zero() {
    return decimalToString(ZERO_DECIMAL);
  }
  function token(kind, id) {
    return sha256Hex(`${kind}\0${id}`).slice(0, 24);
  }
  function duplicates(values, id) {
    const groups = /* @__PURE__ */ new Map();
    for (const value of values) {
      const key = id(value);
      groups.set(key, [...groups.get(key) ?? [], value]);
    }
    return new Map([...groups].filter(([key, rows]) => key && rows.length > 1));
  }
  function deadlineInput(id, label, start, rule) {
    return {
      id,
      label,
      start,
      offsetDays: rule.offsetDays,
      mode: rule.mode,
      ...rule.holidays ? { holidays: [...rule.holidays] } : {},
      ...rule.extensionDays !== void 0 ? { extensionDays: rule.extensionDays } : {}
    };
  }
  function validDeadlineRule(rule) {
    return Number.isSafeInteger(rule.offsetDays) && rule.offsetDays >= 0 && ["calendar", "workday"].includes(rule.mode) && Number.isSafeInteger(rule.extensionDays ?? 0) && (rule.extensionDays ?? 0) >= 0 && (rule.holidays ?? []).every(validDate);
  }
  function materializeIssues2(seeds, decisions, revision) {
    const unique2 = [...new Map(seeds.map((seed) => [seed.key, seed])).values()].sort((left, right) => compareText2(left.key, right.key));
    return unique2.map((seed) => {
      const id = `post-decision-${token("issue", seed.key)}`;
      const fingerprint = sha256Hex(stableStringify({
        id,
        code: seed.code,
        title: seed.title,
        detail: seed.detail,
        severity: seed.resolution === "revise" ? "error" : "review",
        resolution: seed.resolution
      }));
      const current2 = decisions.find((decision) => decision.revision === revision && decision.itemId === id);
      return {
        id,
        fingerprint,
        revision,
        status: current2?.decision === "rejected" ? "rejected" : current2?.decision === "reviewed" ? "reviewed" : "pending",
        resolution: seed.resolution,
        code: seed.code,
        title: seed.title,
        message: seed.detail,
        detail: seed.detail,
        severity: seed.resolution === "revise" ? "error" : "review"
      };
    });
  }
  function reviewSummary(issues, revision) {
    const pendingCount = issues.filter((issue2) => issue2.resolution === "review" && issue2.status === "pending").length;
    const rejectedCount = issues.filter((issue2) => issue2.status === "rejected").length;
    const reviseRequiredCount = issues.filter((issue2) => issue2.resolution === "revise").length;
    return {
      revision,
      total: issues.length,
      pendingCount,
      reviewedCount: issues.filter((issue2) => issue2.status === "reviewed").length,
      rejectedCount,
      reviseRequiredCount,
      readyForFinalDelivery: pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0
    };
  }
  var IssueCollector = class {
    constructor() {
      this.seeds = [];
    }
    add(key, code, title, detail, resolution = "revise") {
      this.seeds.push({ key, code, title, detail, resolution });
    }
  };
  function emptyCurrencyTotal(currency) {
    return {
      currency,
      confirmedPayable: zero(),
      allocatedPerformance: zero(),
      unperformed: zero(),
      evidencedOtherDisposition: zero(),
      overAllocatedAmount: zero(),
      receiptUnallocatedAmount: zero(),
      receiptOverAllocatedAmount: zero(),
      partial: false
    };
  }
  function addNullable(left, right) {
    if (left === null || right === null) return null;
    return decimalToString(addDecimal(parseDecimal(left), parseDecimal(right)));
  }
  function summarize(input, moneyRows, nonMoneyRows, receiptRows, remedyRows, issues) {
    const totals = /* @__PURE__ */ new Map();
    for (const row of moneyRows) {
      if (!row.currency) continue;
      const total = totals.get(row.currency) ?? emptyCurrencyTotal(row.currency);
      total.confirmedPayable = addNullable(total.confirmedPayable, row.confirmedPayable);
      total.allocatedPerformance = addNullable(total.allocatedPerformance, row.allocatedPerformance);
      total.unperformed = addNullable(total.unperformed, row.unperformed);
      total.evidencedOtherDisposition = addNullable(total.evidencedOtherDisposition, row.evidencedOtherDisposition);
      if (row.overAllocatedAmount !== null) {
        total.overAllocatedAmount = decimalToString(addDecimal(parseDecimal(total.overAllocatedAmount), parseDecimal(row.overAllocatedAmount)));
      }
      total.partial = total.partial || !row.conserved || row.confirmedPayable === null || row.unperformed === null;
      totals.set(row.currency, total);
    }
    for (const row of receiptRows) {
      if (row.status !== "counted-once" || !decimal(row.receipt.amount)) continue;
      const total = totals.get(row.receipt.currency) ?? emptyCurrencyTotal(row.receipt.currency);
      if (row.unallocatedAmount !== null) {
        total.receiptUnallocatedAmount = decimalToString(addDecimal(parseDecimal(total.receiptUnallocatedAmount), parseDecimal(row.unallocatedAmount)));
      }
      if (row.overAllocatedAmount !== null) {
        total.receiptOverAllocatedAmount = decimalToString(addDecimal(parseDecimal(total.receiptOverAllocatedAmount), parseDecimal(row.overAllocatedAmount)));
      }
      totals.set(row.receipt.currency, total);
    }
    const operative = issues.filter((issue2) => issue2.code === "PD_OPERATIVE_REVIEW");
    const allocations = issues.filter((issue2) => issue2.code === "PD_ALLOCATION_REVIEW");
    const knownMoney = [...totals.values()].every((total) => !total.partial && total.confirmedPayable !== null && total.allocatedPerformance !== null && total.unperformed !== null && total.evidencedOtherDisposition !== null);
    const openMoney = moneyRows.some((row) => row.unperformed !== null && compareDecimal(parseDecimal(row.unperformed), ZERO_DECIMAL) > 0);
    const unknownMoney = moneyRows.some((row) => row.confirmedPayable === null || row.unperformed === null);
    const openNonMoney = nonMoneyRows.some((row) => row.status === "unperformed" || row.status === "partially-performed");
    const unknownNonMoney = nonMoneyRows.some((row) => row.status === "unknown");
    return {
      decisionCount: input.decision && nonempty2(input.decision.decisionId) ? 1 : 0,
      partyCount: input.parties.length,
      serviceKnownCount: input.parties.filter((party) => validDate(party.serviceDate) && validSource(party.serviceSource)).length,
      serviceUnknownCount: input.parties.filter((party) => !validDate(party.serviceDate) || !validSource(party.serviceSource)).length,
      effectivenessKnownCount: input.parties.filter((party) => validDate(party.effectiveDate) && validSource(party.effectivenessSource)).length,
      effectivenessUnknownCount: input.parties.filter((party) => !validDate(party.effectiveDate) || !validSource(party.effectivenessSource)).length,
      moneyObligationCount: moneyRows.length,
      nonMoneyObligationCount: nonMoneyRows.length,
      performedNonMoneyCount: nonMoneyRows.filter((row) => row.status === "performed" || row.status === "otherwise-disposed").length,
      openNonMoneyCount: nonMoneyRows.filter((row) => row.status === "partially-performed" || row.status === "unperformed").length,
      unknownNonMoneyCount: nonMoneyRows.filter((row) => row.status === "unknown").length,
      remedyCount: remedyRows.length,
      remedyDatePassedCount: remedyRows.filter((row) => row.deadline && validDate(input.asOf) && row.deadline.dueDate < input.asOf).length,
      receiptCount: receiptRows.length,
      duplicateReceiptCount: receiptRows.filter((row) => row.status === "duplicate-excluded").length,
      conflictReceiptCount: receiptRows.filter((row) => row.status === "conflict-excluded").length,
      currencyTotals: [...totals.values()].sort((left, right) => compareText2(left.currency, right.currency)),
      conserved: knownMoney && moneyRows.every((row) => row.conserved) && !unknownNonMoney && !issues.some((issue2) => issue2.resolution === "revise"),
      operativeConfirmed: operative.length > 0 && operative.every((issue2) => issue2.status === "reviewed"),
      allocationsConfirmed: allocations.every((issue2) => issue2.status === "reviewed"),
      partyDecisionPendingCount: issues.filter((issue2) => issue2.code === "PD_PARTY_DECISION_REQUIRED").length,
      recoveryStatus: unknownMoney || unknownNonMoney ? "not-determined" : openMoney || openNonMoney ? "open" : "recovered"
    };
  }
  function calculateLegalPostDecision(rawInput, options = {}) {
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) throw new Error("postDecision 必须是结构化对象");
    const input = clone2(rawInput);
    const revision = options.revision ?? 1;
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("判后 revision 必须是正整数");
    const lineageId = nonempty2(options.lineageId) ? options.lineageId : "post-decision-local-v1";
    const reviewDecisions = clone2(options.reviewDecisions ?? []);
    const revisionHistory = clone2(options.revisionHistory ?? []);
    const collector = new IssueCollector();
    const array = (value, root) => {
      if (Array.isArray(value)) return value;
      collector.add(`global:${root}`, "PD_STRUCTURE_INVALID", "判后结构需要修订", "判后记录的数组字段缺失或结构无效，请修订当前记录。");
      return [];
    };
    const parties = array(input.parties, "parties");
    const obligations = array(input.obligations, "obligations");
    const remedies = array(input.remedies, "remedies");
    const receipts = array(input.receipts, "receipts");
    const allocations = array(input.allocations, "allocations");
    const otherDispositions = array(input.otherDispositions, "otherDispositions");
    const nonMoneyPerformances = array(input.nonMoneyPerformances, "nonMoneyPerformances");
    const rightsDecisions = array(input.rightsDecisions, "rightsDecisions");
    input.parties = parties;
    input.obligations = obligations;
    input.remedies = remedies;
    input.receipts = receipts;
    input.allocations = allocations;
    input.otherDispositions = otherDispositions;
    input.nonMoneyPerformances = nonMoneyPerformances;
    input.rightsDecisions = rightsDecisions;
    if (input.schemaVersion !== 1) collector.add("global:schemaVersion", "PD_STRUCTURE_INVALID", "判后结构需要修订", "判后 schemaVersion 必须为 1。");
    if (!validDate(input.asOf)) collector.add("global:asOf", "PD_DATE_UNKNOWN", "基准日期未知", "必须提供有效的判后台账基准日期。");
    if (!input.decision || !nonempty2(input.decision.decisionId) || !["judgment", "mediation"].includes(input.decision.kind) || !validDate(input.decision.issuedDate) || !nonempty2(input.decision.operativeText) || !validSource(input.decision.source)) {
      collector.add("decision:structure", "PD_DECISION_INVALID", "判决或调解记录需要修订", "裁判/调解记录必须具有类型、日期、主文和可定位来源；不得据此自动生成官方结论。");
    }
    const decisionKey = nonempty2(input.decision?.decisionId) ? input.decision.decisionId : "unknown-decision";
    collector.add(`decision:${decisionKey}:operative`, "PD_OPERATIVE_REVIEW", "律师确认裁判或调解主文", "律师须对照当前来源确认主文及义务映射；系统不代替律师作最终法律判断。", "review");
    const partyById = /* @__PURE__ */ new Map();
    for (const [partyId] of duplicates(parties, (party) => party.partyId)) {
      collector.add(`party:${partyId}:duplicate`, "PD_PARTY_DUPLICATE", "当事人记录重复", "同一当事人 ID 出现多次，禁止猜测或自动合并。");
    }
    if (!parties.length) collector.add("parties:empty", "PD_PARTY_MISSING", "当事人记录缺失", "至少需要结构化当事人及其送达、生效记录。");
    for (const [index, party] of parties.entries()) {
      const key = nonempty2(party?.partyId) ? party.partyId : `index-${index}`;
      if (!nonempty2(party?.partyId) || !nonempty2(party?.name)) {
        collector.add(`party:${key}:identity`, "PD_PARTY_INVALID", "当事人身份需要修订", "当事人 ID 和名称必须完整；普通成果不会公开该身份明细。");
      } else if (!partyById.has(party.partyId)) partyById.set(party.partyId, party);
      if (!validDate(party?.serviceDate) || !validSource(party?.serviceSource)) {
        collector.add(`party:${key}:service`, "PD_SERVICE_UNKNOWN", "送达日期或来源未知", "该方送达日期与来源必须明确，未知不得当作已送达。");
      }
      if (!validDate(party?.effectiveDate) || !validSource(party?.effectivenessSource)) {
        collector.add(`party:${key}:effective`, "PD_EFFECTIVENESS_UNKNOWN", "生效日期或来源未知", "该方生效日期与来源必须明确，未知不得当作已生效。");
      }
      if (validDate(party?.serviceDate) && validDate(party?.effectiveDate) && party.effectiveDate < party.serviceDate) {
        collector.add(`party:${key}:date-order`, "PD_DATE_SEQUENCE_DIFFERENCE", "送达与生效日期存在差异", "生效日期早于所录送达日期，须核对记录，不自动调整任何日期。");
      }
    }
    const obligationById = /* @__PURE__ */ new Map();
    const duplicateObligationIds = duplicates(obligations, (obligation) => obligation.obligationId);
    for (const [obligationId] of duplicateObligationIds) {
      collector.add(`obligation:${obligationId}:duplicate`, "PD_OBLIGATION_DUPLICATE", "判后义务重复", "同一义务 ID 出现多次，禁止自动合并或选择性计数。");
    }
    if (!obligations.length) collector.add("obligations:empty", "PD_OBLIGATION_MISSING", "判后义务缺失", "至少需要一项结构化金钱或非金钱义务。");
    for (const [index, obligation] of obligations.entries()) {
      const key = nonempty2(obligation?.obligationId) ? obligation.obligationId : `index-${index}`;
      if (!nonempty2(obligation?.obligationId) || !["money", "non-money"].includes(obligation?.kind) || !nonempty2(obligation?.operativeText) || !validSource(obligation?.source)) {
        collector.add(`obligation:${key}:structure`, "PD_OBLIGATION_INVALID", "判后义务结构需要修订", "义务必须具有唯一 ID、金钱/非金钱类型、主文和来源。");
      } else if (!obligationById.has(obligation.obligationId)) obligationById.set(obligation.obligationId, obligation);
      if (!partyById.has(obligation?.obligorPartyId) || !partyById.has(obligation?.creditorPartyId)) {
        collector.add(`obligation:${key}:parties`, "PD_UNKNOWN_REFERENCE", "义务主体引用未知", "义务双方必须引用当前当事人记录。");
      }
      if (obligation?.kind === "money") {
        if (obligation.amount === null) {
          collector.add(`obligation:${key}:amount`, "PD_AMOUNT_UNKNOWN", "确认应付金额未知", "金钱义务的确认应付金额未知，不得按零处理。");
        } else if (!decimal(obligation.amount)) {
          collector.add(`obligation:${key}:amount`, "PD_AMOUNT_INVALID", "确认应付金额无效", "金钱义务金额必须是非负十进制字符串。");
        }
        if (!nonempty2(obligation.currency) || !/^[A-Z]{3}$/.test(obligation.currency)) {
          collector.add(`obligation:${key}:currency`, "PD_CURRENCY_INVALID", "金钱义务币种无效", "金钱义务必须使用三位大写币种代码。");
        }
      } else if (obligation?.kind === "non-money" && !nonempty2(obligation.nonMoneyAction)) {
        collector.add(`obligation:${key}:action`, "PD_NON_MONEY_UNKNOWN", "非金钱义务内容未知", "非金钱义务必须明确行为内容，不能用金额守恒替代行为核验。");
      }
      collector.add(`obligation:${key}:operative`, "PD_OPERATIVE_REVIEW", "律师确认义务主文", "律师须确认该项义务与当前裁判/调解主文一致。", "review");
    }
    const rightsById = /* @__PURE__ */ new Map();
    for (const [rightsDecisionId] of duplicates(rightsDecisions, (decision) => decision.rightsDecisionId)) {
      collector.add(`rights:${rightsDecisionId}:duplicate`, "PD_PARTY_DECISION_DUPLICATE", "当事人决定重复", "同一权利处分决定 ID 重复，禁止自动合并。");
    }
    for (const [index, decision] of rightsDecisions.entries()) {
      const key = nonempty2(decision?.rightsDecisionId) ? decision.rightsDecisionId : `index-${index}`;
      if (!nonempty2(decision?.rightsDecisionId) || !partyById.has(decision?.partyId) || !["remedy", "other-disposition"].includes(decision?.subjectType) || !["undecided", "defer", "elect", "waive", "approve", "reject"].includes(decision?.choice)) {
        collector.add(`rights:${key}:structure`, "PD_PARTY_DECISION_INVALID", "当事人决定需要修订", "权利救济或其他处置决定必须绑定当事人、事项和明确选择。");
      } else if (!rightsById.has(decision.rightsDecisionId)) rightsById.set(decision.rightsDecisionId, decision);
      if (decision?.choice !== "undecided" && !validDate(decision?.decidedAt)) {
        collector.add(`rights:${key}:date`, "PD_PARTY_DECISION_INVALID", "当事人决定日期未知", "非未决的当事人决定必须记录有效决定日期。");
      }
      if (validDate(decision?.decidedAt) && validDate(input.asOf) && decision.decidedAt > input.asOf) {
        collector.add(`rights:${key}:future`, "PD_DATE_SEQUENCE_DIFFERENCE", "当事人决定日期存在差异", "当事人决定日期晚于台账基准日期，请核对当前记录。");
      }
    }
    const resolveRights = (subjectType, subjectId, rightsDecisionId, ownerPartyId, allowed, key) => {
      const decision = rightsDecisionId ? rightsById.get(rightsDecisionId) : void 0;
      if (!decision || decision.subjectType !== subjectType || decision.subjectId !== subjectId || decision.partyId !== ownerPartyId) {
        collector.add(`${key}:rights`, "PD_PARTY_DECISION_REQUIRED", "需要当事人决定", "该救济或权利处置必须由对应当事人明确决定，律师不能代为处分。");
        return null;
      }
      if (decision.choice === "undecided" || !allowed.includes(decision.choice)) {
        collector.add(`${key}:rights-choice`, "PD_PARTY_DECISION_REQUIRED", "需要当事人决定", "当事人选择尚未明确或不适用于该事项；不得由期限或律师复核推定。");
        return null;
      }
      return decision;
    };
    for (const [remedyId] of duplicates(remedies, (remedy) => remedy.remedyId)) {
      collector.add(`remedy:${remedyId}:duplicate`, "PD_REMEDY_DUPLICATE", "救济事项重复", "同一救济事项 ID 重复，禁止自动合并期限或当事人决定。");
    }
    const remedyDeadlineJobs = [];
    for (const [index, remedy] of remedies.entries()) {
      const key = nonempty2(remedy?.remedyId) ? remedy.remedyId : `index-${index}`;
      if (!nonempty2(remedy?.remedyId) || !partyById.has(remedy?.partyId) || !["appeal", "retrial", "enforcement", "other"].includes(remedy?.kind) || !["service", "effective"].includes(remedy?.trigger) || !validSource(remedy?.basisSource) || !validDeadlineRule(remedy)) {
        collector.add(`remedy:${key}:structure`, "PD_REMEDY_INVALID", "救济期限结构需要修订", "救济事项必须具有当事人、起算口径、天数、历法及依据来源。");
        continue;
      }
      const party = partyById.get(remedy.partyId);
      const start = remedy.trigger === "service" ? party.serviceDate : party.effectiveDate;
      if (!validDate(start)) {
        collector.add(`remedy:${key}:start`, "PD_REMEDY_START_UNKNOWN", "救济期限起算日未知", "该方送达或生效日期未知，不能推定救济期限。");
        continue;
      }
      remedyDeadlineJobs.push({
        index,
        input: deadlineInput(`remedy-${token("deadline", `${key}:${index}`)}`, "判后救济期限（待律师确认）", start, remedy)
      });
    }
    const computedRemedyDeadlines = computePostDecisionDeadlines(remedyDeadlineJobs.map((job) => job.input));
    const remedyDeadlineByIndex = new Map(remedyDeadlineJobs.map((job, index) => [job.index, computedRemedyDeadlines[index]]));
    const remedyRows = remedies.map((remedy, index) => {
      const key = nonempty2(remedy?.remedyId) ? remedy.remedyId : `index-${index}`;
      const deadline = remedyDeadlineByIndex.get(index) ?? null;
      if (deadline) {
        collector.add(`remedy:${key}:deadline-review`, "PD_REMEDY_DEADLINE_REVIEW", "律师确认救济期限", "期限结果仅为计算辅助，律师须核对当前起算事实、历法、延期与适用依据。", "review");
        if (validDate(input.asOf) && deadline.dueDate < input.asOf) {
          collector.add(`remedy:${key}:date-passed`, "PD_REMEDY_DATE_PASSED", "救济期限日期已过", "基准日晚于计算日期；不据此自动认定权利丧失，仍须律师和当事人核查决定。", "review");
        }
      }
      const rightsDecision = remedy && partyById.has(remedy.partyId) ? resolveRights("remedy", remedy.remedyId, remedy.rightsDecisionId, remedy.partyId, ["defer", "elect", "waive"], `remedy:${key}`) : null;
      return { remedy: clone2(remedy), deadline, rightsDecision: rightsDecision ? clone2(rightsDecision) : null };
    });
    const duplicateReceiptIds = duplicates(receipts, (receipt) => receipt.receiptId);
    const duplicateReceiptRefs = duplicates(receipts, (receipt) => receipt.uniqueReference);
    const conflictingRefs = /* @__PURE__ */ new Set();
    const conflictingIds = /* @__PURE__ */ new Set();
    for (const [receiptId, rows] of duplicateReceiptIds) {
      collector.add(`receipt:${receiptId}:duplicate-id`, "PD_RECEIPT_DUPLICATE", "履行回执重复", "回执 ID 重复；仅相同回执可去重，冲突记录全部排除并待修订。");
      if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
        conflictingIds.add(receiptId);
        for (const row of rows) if (nonempty2(row.uniqueReference)) conflictingRefs.add(row.uniqueReference);
        collector.add(`receipt:${receiptId}:id-conflict`, "PD_RECEIPT_CONFLICT", "履行回执内容冲突", "同一回执 ID 对应不同内容，不能选择性采纳。");
      }
    }
    for (const [reference, rows] of duplicateReceiptRefs) {
      collector.add(`receipt-ref:${reference}:duplicate`, "PD_RECEIPT_DUPLICATE", "履行回执重复", "同一唯一回执引用重复，至多计入一次且必须修订重复记录。");
      const core = new Set(rows.map((row) => stableStringify({ ...row, receiptId: "" })));
      if (core.size > 1) {
        conflictingRefs.add(reference);
        collector.add(`receipt-ref:${reference}:conflict`, "PD_RECEIPT_CONFLICT", "履行回执内容冲突", "同一唯一回执引用对应不同金额或主体等字段，整组不计入回收。");
      }
    }
    const canonicalByRef = /* @__PURE__ */ new Map();
    for (const [reference, rows] of duplicateReceiptRefs) {
      if (!conflictingRefs.has(reference)) {
        canonicalByRef.set(reference, [...rows].sort((left, right) => compareText2(left.receiptId, right.receiptId))[0]);
      }
    }
    const validReceiptIds = /* @__PURE__ */ new Set();
    const receiptAliasById = /* @__PURE__ */ new Map();
    for (const [index, receipt] of receipts.entries()) {
      const key = nonempty2(receipt?.receiptId) ? receipt.receiptId : `index-${index}`;
      const valid = nonempty2(receipt?.receiptId) && nonempty2(receipt?.uniqueReference) && Boolean(decimal(receipt?.amount, true)) && /^[A-Z]{3}$/.test(receipt?.currency ?? "") && partyById.has(receipt?.payerPartyId) && partyById.has(receipt?.payeePartyId) && validDate(receipt?.receivedAt) && validSource(receipt?.source) && !conflictingIds.has(receipt?.receiptId) && !conflictingRefs.has(receipt?.uniqueReference);
      if (!nonempty2(receipt?.receiptId) || !nonempty2(receipt?.uniqueReference) || !decimal(receipt?.amount, true) || !/^[A-Z]{3}$/.test(receipt?.currency ?? "") || !partyById.has(receipt?.payerPartyId) || !partyById.has(receipt?.payeePartyId) || !validDate(receipt?.receivedAt) || !validSource(receipt?.source)) {
        collector.add(`receipt:${key}:invalid`, "PD_RECEIPT_INVALID", "履行回执需要修订", "回执必须具有唯一引用、正数金额、币种、双方、日期和来源；无效回执不计入履行。");
      }
      if (valid) validReceiptIds.add(receipt.receiptId);
    }
    for (const receipt of receipts) {
      if (!validReceiptIds.has(receipt.receiptId)) continue;
      const sameRef = receipts.filter((candidate) => candidate.uniqueReference === receipt.uniqueReference);
      const canonical = sameRef.length === 1 ? receipt : canonicalByRef.get(receipt.uniqueReference);
      if (canonical && !receiptAliasById.has(receipt.receiptId)) receiptAliasById.set(receipt.receiptId, canonical);
    }
    const duplicateAllocationIds = duplicates(allocations, (allocation) => allocation.allocationId);
    const conflictingAllocationIds = /* @__PURE__ */ new Set();
    for (const [allocationId, rows] of duplicateAllocationIds) {
      collector.add(`allocation:${allocationId}:duplicate`, "PD_ALLOCATION_DUPLICATE", "履行分配重复", "分配 ID 重复；仅完全相同记录去重，冲突分配全部排除。");
      if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
        conflictingAllocationIds.add(allocationId);
        collector.add(`allocation:${allocationId}:conflict`, "PD_ALLOCATION_CONFLICT", "履行分配内容冲突", "同一分配 ID 的内容不一致，禁止选择性计入。");
      }
    }
    const canonicalAllocations = allocations.filter((allocation, index) => {
      if (!duplicateAllocationIds.has(allocation.allocationId)) return true;
      return allocations.findIndex((candidate) => candidate.allocationId === allocation.allocationId) === index;
    });
    const acceptedAllocations = [];
    for (const [index, allocation] of canonicalAllocations.entries()) {
      const key = nonempty2(allocation?.allocationId) ? allocation.allocationId : `index-${index}`;
      const receipt = receiptAliasById.get(allocation?.receiptId);
      const obligation = obligationById.get(allocation?.obligationId);
      const amount = decimal(allocation?.amount, true);
      if (conflictingAllocationIds.has(allocation?.allocationId) || !receipt || !obligation || obligation.kind !== "money" || !amount || !validSource(allocation?.source)) {
        collector.add(`allocation:${key}:invalid`, "PD_ALLOCATION_INVALID", "履行分配需要修订", "分配必须唯一引用有效回执和金钱义务，具有正数金额及来源；无效分配不计入。");
        continue;
      }
      if (receipt.currency !== obligation.currency) {
        collector.add(`allocation:${key}:currency`, "PD_CURRENCY_DIFFERENCE", "分配币种存在差异", "回执、分配与义务币种不一致，不能自动换算或抵销。");
        continue;
      }
      const accepted = { ...clone2(allocation), receiptId: receipt.receiptId };
      acceptedAllocations.push(accepted);
      collector.add(`allocation:${key}:review`, "PD_ALLOCATION_REVIEW", "律师确认履行分配", "律师须确认回执到本项主文义务的分配；当事人权利处分不因复核自动发生。", "review");
    }
    const acceptedOtherDispositions = [];
    const duplicateDispositionIds = duplicates(otherDispositions, (disposition) => disposition.dispositionId);
    const conflictingDispositionIds = /* @__PURE__ */ new Set();
    for (const [dispositionId, rows] of duplicateDispositionIds) {
      collector.add(`disposition:${dispositionId}:duplicate`, "PD_DISPOSITION_DUPLICATE", "其他处置记录重复", "其他处置 ID 重复，禁止自动合并或重复扣减。");
      if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
        conflictingDispositionIds.add(dispositionId);
        collector.add(`disposition:${dispositionId}:conflict`, "PD_DISPOSITION_CONFLICT", "其他处置内容冲突", "同一其他处置 ID 对应不同内容，整组不计入确认应付守恒。");
      }
    }
    const seenDispositions = /* @__PURE__ */ new Set();
    for (const [index, disposition] of otherDispositions.entries()) {
      const key = nonempty2(disposition?.dispositionId) ? disposition.dispositionId : `index-${index}`;
      if (seenDispositions.has(disposition?.dispositionId)) continue;
      seenDispositions.add(disposition?.dispositionId);
      if (conflictingDispositionIds.has(disposition?.dispositionId)) continue;
      const obligation = obligationById.get(disposition?.obligationId);
      if (!obligation || !validSources(disposition?.evidence) || !validDate(disposition?.effectiveDate) || obligation?.kind === "money" && !decimal(disposition?.amount)) {
        collector.add(`disposition:${key}:invalid`, "PD_DISPOSITION_INVALID", "其他处置需要修订", "其他处置必须关联义务、有效日期和证据；金钱金额必须为非负十进制字符串。");
        continue;
      }
      const rights = resolveRights(
        "other-disposition",
        disposition.dispositionId,
        disposition.partyDecisionId,
        obligation.creditorPartyId,
        ["approve", "reject"],
        `disposition:${key}`
      );
      if (!rights || rights.choice !== "approve") continue;
      acceptedOtherDispositions.push(clone2(disposition));
      collector.add(`disposition:${key}:review`, "PD_ALLOCATION_REVIEW", "律师确认其他处置分配", "律师须确认有证据的其他处置与本项义务的对应关系；处分决定仍归属于当事人。", "review");
    }
    const acceptedNonMoneyPerformances = [];
    const duplicatePerformanceIds = duplicates(nonMoneyPerformances, (performance) => performance.performanceId);
    const conflictingPerformanceIds = /* @__PURE__ */ new Set();
    for (const [performanceId, rows] of duplicatePerformanceIds) {
      collector.add(`performance:${performanceId}:duplicate`, "PD_PERFORMANCE_DUPLICATE", "非金钱履行记录重复", "非金钱履行 ID 重复，禁止自动合并。");
      if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
        conflictingPerformanceIds.add(performanceId);
        collector.add(`performance:${performanceId}:conflict`, "PD_PERFORMANCE_CONFLICT", "非金钱履行内容冲突", "同一非金钱履行 ID 的内容不同，整组不计入完成状态。");
      }
    }
    const seenPerformances = /* @__PURE__ */ new Set();
    for (const [index, performance] of nonMoneyPerformances.entries()) {
      const key = nonempty2(performance?.performanceId) ? performance.performanceId : `index-${index}`;
      if (seenPerformances.has(performance?.performanceId)) continue;
      seenPerformances.add(performance?.performanceId);
      if (conflictingPerformanceIds.has(performance?.performanceId)) continue;
      const obligation = obligationById.get(performance?.obligationId);
      if (!obligation || obligation.kind !== "non-money" || !["complete", "partial", "failed"].includes(performance?.status) || !validDate(performance?.performedAt) || !validSources(performance?.evidence)) {
        collector.add(`performance:${key}:invalid`, "PD_PERFORMANCE_INVALID", "非金钱履行需要修订", "非金钱履行必须关联非金钱义务，并记录状态、日期和证据。");
        continue;
      }
      acceptedNonMoneyPerformances.push(clone2(performance));
      collector.add(`performance:${key}:review`, "PD_ALLOCATION_REVIEW", "律师确认非金钱履行", "律师须对照主文和证据确认非金钱履行状态，系统不自动作法律完成结论。", "review");
    }
    const obligationDeadlineJobs = [];
    for (const [index, obligation] of obligations.entries()) {
      const key = nonempty2(obligation?.obligationId) ? obligation.obligationId : `index-${index}`;
      if (!obligation?.due || !validDeadlineRule(obligation.due) || !["service", "effective", "fixed"].includes(obligation.due.trigger)) {
        collector.add(`obligation:${key}:due`, "PD_DUE_DATE_UNKNOWN", "履行期限未知", "履行期限必须具有明确起算口径、天数和历法。");
        continue;
      }
      let start;
      if (obligation.due.trigger === "fixed") start = obligation.due.fixedDate;
      else {
        const party = obligation.due.partyId ? partyById.get(obligation.due.partyId) : partyById.get(obligation.obligorPartyId);
        start = obligation.due.trigger === "service" ? party?.serviceDate : party?.effectiveDate;
      }
      if (!validDate(start)) {
        collector.add(`obligation:${key}:due-start`, "PD_DUE_DATE_UNKNOWN", "履行期限起算日未知", "履行期限起算日期未知，不得默认已到期。");
        continue;
      }
      obligationDeadlineJobs.push({ key, input: deadlineInput(`obligation-${token("due", key)}`, "判后履行期限（待律师确认）", start, obligation.due) });
    }
    const obligationDeadlines = computePostDecisionDeadlines(obligationDeadlineJobs.map((job) => job.input));
    const dueByObligation = new Map(obligationDeadlineJobs.map((job, index) => [job.key, obligationDeadlines[index].dueDate]));
    const moneyRows = [];
    const nonMoneyRows = [];
    for (const [index, obligation] of obligations.entries()) {
      const key = nonempty2(obligation?.obligationId) ? obligation.obligationId : `index-${index}`;
      const dueDate = dueByObligation.get(key) ?? null;
      if (obligation.kind === "money") {
        if (duplicateObligationIds.has(obligation.obligationId)) {
          moneyRows.push({
            obligationId: obligation.obligationId,
            currency: nonempty2(obligation.currency) ? obligation.currency : null,
            confirmedPayable: null,
            allocatedPerformance: null,
            unperformed: null,
            evidencedOtherDisposition: null,
            overAllocatedAmount: null,
            dueDate,
            conserved: false
          });
          continue;
        }
        const payable = decimal(obligation.amount);
        const rows = acceptedAllocations.filter((allocation) => allocation.obligationId === obligation.obligationId);
        const dispositions = acceptedOtherDispositions.filter((disposition) => disposition.obligationId === obligation.obligationId);
        const performedValue = sum(rows.map((allocation) => decimal(allocation.amount, true)));
        const otherValue = sum(dispositions.map((disposition) => decimal(disposition.amount)));
        let unperformed = null;
        let overAllocated = null;
        let conserved = false;
        if (payable) {
          const remainder = subtract(subtract(payable, performedValue), otherValue);
          if (compareDecimal(remainder, ZERO_DECIMAL) >= 0) {
            unperformed = decimalToString(remainder);
            overAllocated = zero();
            conserved = true;
            if (compareDecimal(remainder, ZERO_DECIMAL) > 0) {
              collector.add(`obligation:${key}:open`, "PD_UNPERFORMED_BALANCE", "仍有未履行余额", "本项确认应付仍有未履行余额；不自动生成执行申请或对外通知。", "review");
            }
          } else {
            overAllocated = decimalToString(subtract(ZERO_DECIMAL, remainder));
            collector.add(`obligation:${key}:over`, "PD_OBLIGATION_OVER_ALLOCATED", "义务分配或其他处置超额", "已履行分配与有证据其他处置超过确认应付；未履行保持未知，超额不得抵销其他义务。");
          }
        }
        moneyRows.push({
          obligationId: obligation.obligationId,
          currency: nonempty2(obligation.currency) ? obligation.currency : null,
          confirmedPayable: payable ? decimalToString(payable) : null,
          allocatedPerformance: decimalToString(performedValue),
          unperformed,
          evidencedOtherDisposition: decimalToString(otherValue),
          overAllocatedAmount: overAllocated,
          dueDate,
          conserved
        });
      } else if (obligation.kind === "non-money") {
        if (duplicateObligationIds.has(obligation.obligationId)) {
          nonMoneyRows.push({ obligationId: obligation.obligationId, status: "unknown", performanceIds: [], otherDispositionIds: [], dueDate });
          continue;
        }
        const performances = acceptedNonMoneyPerformances.filter((performance) => performance.obligationId === obligation.obligationId);
        const dispositions = acceptedOtherDispositions.filter((disposition) => disposition.obligationId === obligation.obligationId);
        let status = "unknown";
        if (!performances.length && !dispositions.length) status = "unperformed";
        else if (performances.length === 1 && !dispositions.length) {
          status = performances[0].status === "complete" ? "performed" : performances[0].status === "partial" ? "partially-performed" : "unperformed";
        } else if (!performances.length && dispositions.length === 1) status = "otherwise-disposed";
        else {
          collector.add(`obligation:${key}:non-money-conflict`, "PD_NON_MONEY_DIFFERENCE", "非金钱履行状态存在差异", "多项履行或其他处置不能自动合并为完成，请修订并明确当前状态。");
        }
        if (status === "partially-performed" || status === "unperformed") {
          collector.add(`obligation:${key}:non-money-open`, "PD_NON_MONEY_OPEN", "非金钱义务仍未完成", "非金钱义务仍待履行或仅部分履行；不自动申请强制执行。", "review");
        }
        nonMoneyRows.push({
          obligationId: obligation.obligationId,
          status,
          performanceIds: performances.map((performance) => performance.performanceId).sort(compareText2),
          otherDispositionIds: dispositions.map((disposition) => disposition.dispositionId).sort(compareText2),
          dueDate
        });
      }
    }
    const receiptRows = receipts.map((receipt) => {
      const canonical = receiptAliasById.get(receipt.receiptId);
      const status = conflictingRefs.has(receipt.uniqueReference) || conflictingIds.has(receipt.receiptId) ? "conflict-excluded" : !validReceiptIds.has(receipt.receiptId) ? "invalid-excluded" : canonical === receipt ? "counted-once" : "duplicate-excluded";
      const relevant = canonical === receipt ? acceptedAllocations.filter((allocation) => allocation.receiptId === canonical.receiptId) : [];
      const allocated = sum(relevant.map((allocation) => decimal(allocation.amount, true)));
      const amount = decimal(receipt.amount, true);
      let unallocated = null;
      let over = null;
      if (status === "counted-once" && amount) {
        const remainder = subtract(amount, allocated);
        unallocated = compareDecimal(remainder, ZERO_DECIMAL) >= 0 ? decimalToString(remainder) : zero();
        over = compareDecimal(remainder, ZERO_DECIMAL) < 0 ? decimalToString(subtract(ZERO_DECIMAL, remainder)) : zero();
        const key = nonempty2(receipt.receiptId) ? receipt.receiptId : token("receipt", stableStringify(receipt));
        if (compareDecimal(remainder, ZERO_DECIMAL) < 0) {
          collector.add(`receipt:${key}:over`, "PD_RECEIPT_OVER_ALLOCATED", "回执分配超额", "回执分配合计超过回执金额，超额部分不得静默抵销其他义务。");
        } else if (compareDecimal(remainder, ZERO_DECIMAL) > 0) {
          collector.add(`receipt:${key}:unallocated`, "PD_RECEIPT_UNALLOCATED", "回执尚有未分配金额", "回执存在未分配余额，律师须核查用途，不得自动计入其他义务。", "review");
        }
      }
      return {
        receipt: clone2(receipt),
        status,
        canonicalReceiptId: canonical?.receiptId ?? null,
        allocatedTotal: status === "counted-once" ? decimalToString(allocated) : null,
        unallocatedAmount: unallocated,
        overAllocatedAmount: over
      };
    });
    const issueSeeds = collector.seeds;
    const detailCore = {
      classification: "sensitive-post-decision-detail",
      disclosure: "separate-authorization-required",
      input,
      lineageId,
      revision,
      moneyObligations: moneyRows.sort((left, right) => compareText2(left.obligationId, right.obligationId)),
      nonMoneyObligations: nonMoneyRows.sort((left, right) => compareText2(left.obligationId, right.obligationId)),
      receipts: receiptRows,
      remedies: remedyRows,
      acceptedAllocations,
      acceptedOtherDispositions,
      acceptedNonMoneyPerformances,
      issueSeeds,
      revisionHistory,
      externalSubmission: false,
      appealFiled: false,
      enforcementApplicationSubmitted: false
    };
    const issues = materializeIssues2(issueSeeds, reviewDecisions, revision);
    const summary = summarize(input, moneyRows, nonMoneyRows, receiptRows, remedyRows, issues);
    const currentReviewSummary = reviewSummary(issues, revision);
    const sourceFingerprint = sha256Hex(stableStringify({
      schema: "legal-post-decision-source-v1",
      input,
      lineageId,
      revision,
      reviewDecisions,
      revisionHistory
    }));
    const result = {
      schemaVersion: 1,
      kind: "legal-post-decision",
      lineageId,
      revision,
      asOf: nonempty2(input.asOf) ? input.asOf : "",
      status: currentReviewSummary.reviseRequiredCount > 0 || currentReviewSummary.rejectedCount > 0 ? "needs-revision" : currentReviewSummary.pendingCount > 0 ? "pending-review" : "reconciled",
      sourceFingerprint,
      summary,
      issues,
      reviewSummary: currentReviewSummary,
      reviewDecisions,
      revisionCount: revisionHistory.length,
      documentStatus: "working-draft",
      externalSubmission: false,
      appealFiled: false,
      enforcementApplicationSubmitted: false,
      rightsDispositionDecidedByLawyer: false,
      disclaimer: DISCLAIMER3
    };
    return { result, detail: detailCore };
  }
  function applyLegalPostDecisionRevisionChanges(base, changes) {
    if (!Array.isArray(changes) || !changes.length || changes.length > 50) throw new Error("每次判后修订需包含 1–50 项结构化变更");
    const next = clone2(base);
    const paths = /* @__PURE__ */ new Set();
    const applied = [];
    for (const change of changes) {
      if (!change || !nonempty2(change.path) || change.path.length > 200 || !nonempty2(change.reason) || change.reason.length > 500 || !nonempty2(change.changedBy) || change.changedBy.length > 200 || !Number.isSafeInteger(change.changedAt) || change.changedAt < 0) throw new Error("判后修订路径、值、理由、修订人或时间无效");
      const path = change.path;
      if (paths.has(path) || [...paths].some((other) => path.startsWith(`${other}.`) || other.startsWith(`${path}.`))) {
        throw new Error("同一判后修订不得重复或嵌套修改同一路径");
      }
      paths.add(path);
      if (!/^[A-Za-z][A-Za-z0-9]*(?:\.(?:[A-Za-z][A-Za-z0-9]*|0|[1-9]\d*))*$/.test(path)) throw new Error("判后修订路径格式无效");
      const segments = path.split(".");
      if (segments.length > 8 || segments.some((segment) => FORBIDDEN_SEGMENTS.has(segment)) || !ROOTS.has(segments[0])) {
        throw new Error("判后修订只能修改判后业务字段");
      }
      if (segments.length === 1 && !ARRAY_ROOTS.has(segments[0]) && !["asOf", "decision"].includes(segments[0])) {
        throw new Error("判后修订根字段无效");
      }
      let parent = next;
      for (let index = 0; index < segments.length - 1; index += 1) {
        const segment = segments[index];
        if (Array.isArray(parent)) {
          if (!/^\d+$/.test(segment) || Number(segment) >= parent.length) throw new Error("判后修订数组索引不存在；新增记录请替换完整数组");
          parent = parent[Number(segment)];
        } else if (parent && typeof parent === "object" && Object.prototype.hasOwnProperty.call(parent, segment)) {
          parent = parent[segment];
        } else throw new Error("判后修订必须指向当前已有字段");
        if (parent === null || parent === void 0) throw new Error("判后修订不得穿过未知值");
      }
      const leaf = segments[segments.length - 1];
      let previousValue;
      if (Array.isArray(parent)) {
        if (!/^\d+$/.test(leaf) || Number(leaf) >= parent.length) throw new Error("判后修订数组索引不存在");
        previousValue = parent[Number(leaf)];
        parent[Number(leaf)] = clone2(change.value);
      } else if (parent && typeof parent === "object" && (segments.length === 1 || Object.prototype.hasOwnProperty.call(parent, leaf))) {
        previousValue = parent[leaf];
        parent[leaf] = clone2(change.value);
      } else throw new Error("判后修订必须指向当前已有字段");
      if (stableStringify(previousValue) === stableStringify(change.value)) throw new Error("判后修订值未发生变化");
      const serialized = JSON.stringify(change.value);
      if (serialized === void 0 || serialized.length > 1e5) throw new Error("判后修订值必须是最大 100000 字符的 JSON");
      applied.push({ ...clone2(change), previousValue: clone2(previousValue) });
    }
    return { input: next, applied };
  }
  function legalPostDecisionPublicArtifact(result) {
    return {
      schemaVersion: result.schemaVersion,
      kind: result.kind,
      lineageId: result.lineageId,
      revision: result.revision,
      asOf: result.asOf,
      status: result.status,
      sourceFingerprint: result.sourceFingerprint,
      summary: result.summary,
      issues: result.issues.map((issue2) => ({
        id: issue2.id,
        fingerprint: issue2.fingerprint,
        revision: issue2.revision,
        status: issue2.status,
        resolution: issue2.resolution,
        code: issue2.code,
        title: issue2.title,
        severity: issue2.severity
      })),
      reviewSummary: result.reviewSummary,
      revisionCount: result.revisionCount,
      documentStatus: result.documentStatus,
      externalSubmission: false,
      appealFiled: false,
      enforcementApplicationSubmitted: false,
      rightsDispositionDecidedByLawyer: false,
      disclaimer: result.disclaimer
    };
  }
  function legalPostDecisionMarkdown(result) {
    const lines = [
      "# 判后义务、救济与履行回收工作底稿",
      "",
      "> 工作草稿；不是法院、调解组织或执行机关出具的 official/final 结论。",
      "",
      `- 当前 revision：${result.revision}`,
      `- 来源指纹：${result.sourceFingerprint}`,
      `- 状态：${result.status}`,
      `- 守恒状态：${result.summary.conserved ? "当前已知金额守恒" : "存在未知、差异或超额，未通过守恒"}`,
      `- 回收状态：${result.summary.recoveryStatus}`,
      "",
      "## 金钱义务聚合",
      ""
    ];
    if (!result.summary.currencyTotals.length) lines.push("无可用金钱义务聚合。");
    for (const total of result.summary.currencyTotals) {
      lines.push(`### ${total.currency}`, "");
      lines.push(`- 确认应付：${total.confirmedPayable ?? "待核查"}`);
      lines.push(`- 已履行分配：${total.allocatedPerformance ?? "待核查"}`);
      lines.push(`- 未履行：${total.unperformed ?? "待核查"}`);
      lines.push(`- 有证据其他处置：${total.evidencedOtherDisposition ?? "待核查"}`);
      lines.push(`- 义务超额（不抵销其他义务）：${total.overAllocatedAmount}`);
      lines.push(`- 回执未分配/超额分配：${total.receiptUnallocatedAmount} / ${total.receiptOverAllocatedAmount}`, "");
    }
    lines.push(
      "## 非金钱与救济聚合",
      "",
      `- 非金钱义务：共 ${result.summary.nonMoneyObligationCount} 项，已完成/有证据其他处置 ${result.summary.performedNonMoneyCount} 项，未决 ${result.summary.openNonMoneyCount} 项，未知 ${result.summary.unknownNonMoneyCount} 项。`,
      `- 救济期限：共 ${result.summary.remedyCount} 项，计算日期早于基准日 ${result.summary.remedyDatePassedCount} 项；日期经过不等于权利自动丧失。`,
      `- 送达/生效未知：${result.summary.serviceUnknownCount} / ${result.summary.effectivenessUnknownCount} 方。`,
      "",
      "## 当前问题",
      ""
    );
    if (!result.issues.length) lines.push("无。");
    for (const issue2 of result.issues) lines.push(`- ${issue2.code}：${issue2.title}（${issue2.status}）`);
    lines.push(
      "",
      "## 边界",
      "",
      `- ${result.disclaimer}`,
      "- 普通成果不含当事人名称、案号、主文原文、来源定位、回执唯一引用或逐项敏感明细；这些内容仅在单独授权且绑定当前指纹后导出。"
    );
    return lines.join("\n");
  }
  function assertLegalPostDecisionSensitiveAuthorization(result, authorization) {
    if (!authorization || authorization.approved !== true || !nonempty2(authorization.authorizationId) || !nonempty2(authorization.authorizedBy) || !Number.isSafeInteger(authorization.authorizedAt) || authorization.authorizedAt < 0 || authorization.revision !== result.revision || authorization.sourceFingerprint !== result.sourceFingerprint) {
      throw new Error("敏感判后明细需要绑定当前 revision 与 sourceFingerprint 的独立授权");
    }
  }

  // src/postDecisionEngine.ts
  var HOST_REQUIRED2 = "host-required";
  function required2(value, label) {
    if (value === void 0 || value === null) throw new Error(`缺少必需输入：${label}`);
    return value;
  }
  function currentPostDecision(input, rawCheckpoint) {
    const detail = rawCheckpoint?.postDecisionDetail;
    const currentResult = input.result ?? rawCheckpoint?.result;
    if (currentResult && currentResult.kind !== "legal-post-decision") throw new Error("当前来源不是判后义务与履行回收结果");
    const domain = required2(input.postDecision ?? rawCheckpoint?.postDecision ?? detail?.input, "postDecision");
    const revision = Number.isSafeInteger(currentResult?.revision) && Number(currentResult?.revision) > 0 ? Number(currentResult?.revision) : Number.isSafeInteger(rawCheckpoint?.revision) && Number(rawCheckpoint?.revision) > 0 ? Number(rawCheckpoint?.revision) : Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : 1;
    const lineageId = input.lineageId ?? currentResult?.lineageId ?? rawCheckpoint?.lineageId ?? detail?.lineageId;
    const reviewDecisions = input.reviewDecisions ?? rawCheckpoint?.reviewDecisions ?? currentResult?.reviewDecisions ?? [];
    const revisionHistory = rawCheckpoint?.postDecisionRevisionHistory ?? detail?.revisionHistory ?? [];
    return calculateLegalPostDecision(domain, { revision, lineageId, reviewDecisions, revisionHistory });
  }
  function postDecisionCheckpoint(computation, base) {
    return {
      schemaVersion: 1,
      deliveryPreparations: base?.deliveryPreparations ?? [],
      sensitiveDeliveryPreparations: base?.sensitiveDeliveryPreparations ?? [],
      publications: base?.publications ?? [],
      postDecision: computation.detail.input,
      postDecisionDetail: computation.detail,
      result: computation.result,
      lineageId: computation.result.lineageId,
      revision: computation.result.revision,
      reviewDecisions: computation.result.reviewDecisions,
      postDecisionRevisionHistory: computation.detail.revisionHistory,
      sourceFingerprint: computation.result.sourceFingerprint
    };
  }
  function postDecisionOrdinaryArtifacts(result) {
    const markdown = legalPostDecisionMarkdown(result);
    const publicPayload = legalPostDecisionPublicArtifact(result);
    return [
      { id: "post-decision-summary-docx", name: "判后义务与履行回收工作底稿.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: markdown },
      { id: "post-decision-summary-json", name: "判后义务与履行回收聚合.json", format: "json", renderer: "json-file", status: HOST_REQUIRED2, content: JSON.stringify(publicPayload, null, 2), payload: publicPayload }
    ];
  }
  function postDecisionGeneration(input, current2, rawCheckpoint) {
    const generationId2 = input.delivery?.generationId ?? input.generationId;
    if (typeof generationId2 !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(generationId2)) throw new Error("判后交付必须提供文件安全的 generationId");
    const preparations = [...rawCheckpoint?.deliveryPreparations ?? [], ...rawCheckpoint?.sensitiveDeliveryPreparations ?? []];
    const publications = rawCheckpoint?.publications ?? [];
    if ([...preparations, ...publications].some((item) => item?.generationId === generationId2)) throw new Error("判后 generationId 已使用，必须创建新 generation");
    if (current2.result.revision < 1) throw new Error("判后交付 revision 无效");
    return generationId2;
  }
  function postDecisionRuleBasis() {
    return {
      kind: "rule-free-deterministic",
      reason: "判后台账仅对人工确认主文、明确期限规则、回执分配和当事人决定执行确定性守恒；不自动作法律救济或权利处分结论。"
    };
  }
  function postDecisionWorkbook(result) {
    return {
      name: "判后义务与履行回收聚合.xlsx",
      sheets: [
        {
          name: "币种守恒",
          columns: ["币种", "确认应付", "已履行分配", "未履行", "有证据其他处置", "义务超额", "回执未分配", "回执超额", "部分未知"],
          rows: result.summary.currencyTotals.map((row) => [
            row.currency,
            row.confirmedPayable ?? "",
            row.allocatedPerformance ?? "",
            row.unperformed ?? "",
            row.evidencedOtherDisposition ?? "",
            row.overAllocatedAmount,
            row.receiptUnallocatedAmount,
            row.receiptOverAllocatedAmount,
            String(row.partial)
          ]),
          stringAmountColumns: [1, 2, 3, 4, 5, 6, 7]
        },
        {
          name: "匿名问题聚合",
          columns: ["代码", "状态", "数量"],
          rows: [...result.issues.reduce((counts, issue2) => {
            const key = `${issue2.code}|${issue2.status}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
            return counts;
          }, /* @__PURE__ */ new Map()).entries()].sort().map(([key, count]) => [...key.split("|"), String(count)]),
          stringAmountColumns: []
        },
        {
          name: "边界",
          columns: ["项目", "值"],
          rows: [
            ["当前revision", String(result.revision)],
            ["守恒", String(result.summary.conserved)],
            ["回收状态", result.summary.recoveryStatus],
            ["自动上诉", "false"],
            ["自动执行申请", "false"],
            ["外部提交", "false"],
            ["律师代当事人处分权利", "false"]
          ],
          stringAmountColumns: []
        }
      ]
    };
  }
  function postDecisionDeliveryPlan(input, current2, rawCheckpoint) {
    const generationId2 = postDecisionGeneration(input, current2, rawCheckpoint);
    const mode = input.mode === "final" ? "final" : "draft";
    const readyForFinalDelivery = current2.result.reviewSummary.readyForFinalDelivery && current2.result.summary.conserved;
    const ruleBasis2 = postDecisionRuleBasis();
    const classification = { mode, testDraft: false, readyForFinalDelivery, ruleBasis: ruleBasis2 };
    const publicPayload = legalPostDecisionPublicArtifact(current2.result);
    const markdown = legalPostDecisionMarkdown(current2.result);
    return {
      generationId: generationId2,
      mode,
      testDraft: false,
      readyForFinalDelivery,
      published: false,
      externalSubmission: false,
      revision: current2.result.revision,
      scope: "ordinary",
      ruleBasis: ruleBasis2,
      classification,
      document: { name: "判后义务与履行回收工作底稿.docx", format: "docx", content: { format: "markdown", text: markdown } },
      pdf: { name: "判后义务与履行回收工作底稿.pdf", format: "pdf", content: { format: "markdown", text: markdown } },
      workbook: postDecisionWorkbook(current2.result),
      archive: {
        name: `判后义务与履行回收-${generationId2}.zip`,
        entries: [
          { kind: "artifact-step", stepId: "render-document", path: "artifact", name: "判后义务与履行回收工作底稿.docx" },
          { kind: "artifact-step", stepId: "render-pdf", path: "artifact", name: "判后义务与履行回收工作底稿.pdf" },
          { kind: "artifact-step", stepId: "render-workbook", path: "artifact", name: "判后义务与履行回收聚合.xlsx" },
          { kind: "inline-json", name: "post-decision.json", content: publicPayload }
        ],
        manifest: {
          name: "manifest.json",
          content: {
            schemaVersion: 1,
            generationId: generationId2,
            revision: current2.result.revision,
            lineageId: current2.result.lineageId,
            ...classification,
            classification,
            scope: "ordinary",
            resultFingerprint: current2.result.sourceFingerprint,
            reviewSummary: current2.result.reviewSummary,
            issues: current2.result.issues,
            externalSubmission: false,
            appealFiled: false,
            enforcementApplicationSubmitted: false
          }
        }
      }
    };
  }
  function postDecisionSensitiveArchive(input, current2, rawCheckpoint, payload) {
    const generationId2 = postDecisionGeneration(input, current2, rawCheckpoint);
    const ruleBasis2 = postDecisionRuleBasis();
    const classification = { mode: "draft", testDraft: false, readyForFinalDelivery: false, ruleBasis: ruleBasis2 };
    return {
      generationId: generationId2,
      revision: current2.result.revision,
      scope: "sensitive-detail",
      ...classification,
      classification,
      archive: {
        name: `判后履行敏感明细-单独授权-${generationId2}.zip`,
        entries: [{ kind: "inline-json", name: "post-decision-sensitive.json", content: payload }],
        manifest: {
          name: "manifest.json",
          content: {
            schemaVersion: 1,
            generationId: generationId2,
            revision: current2.result.revision,
            lineageId: current2.result.lineageId,
            ...classification,
            classification,
            scope: "sensitive-detail",
            resultFingerprint: current2.result.sourceFingerprint,
            disclosure: "separately-authorized-current-revision-only",
            externalSubmission: false
          }
        }
      }
    };
  }
  function postDecisionRun(input) {
    const computation = calculateLegalPostDecision(required2(input.postDecision, "postDecision"), {
      revision: Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : 1,
      lineageId: input.lineageId,
      reviewDecisions: [],
      revisionHistory: []
    });
    const { result } = computation;
    return {
      output: {
        result: legalPostDecisionPublicArtifact(result),
        reviewEntries: result.issues.filter((issue2) => issue2.status === "pending"),
        reports: { summary: legalPostDecisionMarkdown(result) },
        artifactRequests: postDecisionOrdinaryArtifacts(result),
        artifactStatus: HOST_REQUIRED2,
        notice: "仅请求宿主生成普通聚合工作底稿；未生成真实文件、未自动上诉或申请执行，也未对外发送。",
        externalSubmission: false,
        appealFiled: false,
        enforcementApplicationSubmitted: false
      },
      checkpoint: postDecisionCheckpoint(computation),
      warnings: ["判后普通成果不包含主文、当事人、案号、来源定位或回执唯一引用；敏感明细须另行授权。"]
    };
  }
  function applyPostDecisionReview(input, rawCheckpoint) {
    const current2 = currentPostDecision(input, rawCheckpoint);
    if (input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== current2.result.sourceFingerprint) {
      throw new Error("判后来源已变化，请基于最新 revision 重新复核");
    }
    const byId = new Map(current2.result.issues.map((issue2) => [issue2.id, issue2]));
    let decisions;
    if (Array.isArray(input.decisions)) decisions = input.decisions;
    else {
      const itemIds = [...new Set(required2(input.itemIds, "itemIds").filter((id) => typeof id === "string" && Boolean(id.trim())).map((id) => id.trim()))];
      decisions = itemIds.map((itemId2) => {
        const issue2 = byId.get(itemId2);
        if (!issue2) throw new Error(`复核事项在当前判后 revision 中不存在：${itemId2}`);
        return {
          issueId: itemId2,
          fingerprint: issue2.fingerprint,
          issueRevision: current2.result.revision,
          decision: input.decision,
          reviewer: input.reviewer,
          reason: input.reason,
          decidedAt: input.decidedAt
        };
      });
    }
    if (!decisions.length || decisions.length > 200) throw new Error("判后复核事项、决定或理由无效");
    const alreadyDecided = new Set(current2.result.reviewDecisions.filter((item) => item.revision === current2.result.revision).map((item) => item.itemId));
    const inputIds = /* @__PURE__ */ new Set();
    for (const decision of decisions) {
      const issue2 = byId.get(decision.issueId);
      const reviewer = typeof decision.reviewer === "string" ? decision.reviewer.trim() : "";
      const reason = typeof decision.reason === "string" ? decision.reason.trim() : "";
      if (!issue2 || issue2.revision !== current2.result.revision || decision.issueRevision !== current2.result.revision || decision.fingerprint !== issue2.fingerprint) throw new Error(`判后复核决定与当前 revision 或 fingerprint 不匹配：${String(decision.issueId)}`);
      if (issue2.resolution !== "review") throw new Error(`该判后事项必须修订或由当事人决定，不能通过律师复核消除：${issue2.id}`);
      if (!["reviewed", "rejected"].includes(decision.decision) || !reviewer || reviewer.length > 200 || !reason || reason.length > 500 || !Number.isSafeInteger(decision.decidedAt) || decision.decidedAt < 0) throw new Error("判后复核事项、决定、复核人、理由或时间无效");
      if (inputIds.has(issue2.id) || alreadyDecided.has(issue2.id)) throw new Error(`判后复核事项已有当前 revision 的不可变决定：${issue2.id}`);
      inputIds.add(issue2.id);
    }
    const added = decisions.map((decision) => ({
      itemId: decision.issueId,
      fingerprint: decision.fingerprint,
      decision: decision.decision,
      reviewer: decision.reviewer.trim(),
      reason: decision.reason.trim(),
      decidedAt: decision.decidedAt,
      revision: current2.result.revision
    }));
    const next = calculateLegalPostDecision(current2.detail.input, {
      revision: current2.result.revision,
      lineageId: current2.result.lineageId,
      reviewDecisions: [...current2.result.reviewDecisions, ...added],
      revisionHistory: current2.detail.revisionHistory
    });
    return {
      output: {
        result: legalPostDecisionPublicArtifact(next.result),
        reviewEntries: next.result.issues.filter((issue2) => issue2.status === "pending"),
        decidedItemIds: added.map((item) => item.itemId),
        externalSubmission: false
      },
      checkpoint: postDecisionCheckpoint(next, rawCheckpoint)
    };
  }
  function revisePostDecision(input, rawCheckpoint) {
    const current2 = currentPostDecision({}, rawCheckpoint);
    if (input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== current2.result.sourceFingerprint) {
      throw new Error("判后来源已变化，请基于最新 revision 创建修订");
    }
    const revision = Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : current2.result.revision + 1;
    if (revision !== current2.result.revision + 1) throw new Error(`判后修订 revision 必须严格递增为 ${current2.result.revision + 1}`);
    const changes = required2(input.changes, "changes");
    const changed = applyLegalPostDecisionRevisionChanges(current2.detail.input, changes);
    const revisionRecord = {
      revision,
      previousSourceFingerprint: current2.result.sourceFingerprint,
      changes: changed.applied
    };
    const next = calculateLegalPostDecision(changed.input, {
      revision,
      lineageId: current2.result.lineageId,
      reviewDecisions: current2.result.reviewDecisions,
      revisionHistory: [...current2.detail.revisionHistory, revisionRecord]
    });
    const checkpoint2 = { ...postDecisionCheckpoint(next, rawCheckpoint), revisionOfTaskId: input.revisionOfTaskId };
    return {
      output: {
        result: legalPostDecisionPublicArtifact(next.result),
        reviewEntries: next.result.issues.filter((issue2) => issue2.status === "pending"),
        reports: { summary: legalPostDecisionMarkdown(next.result) },
        artifactRequests: postDecisionOrdinaryArtifacts(next.result),
        artifactStatus: HOST_REQUIRED2,
        invalidatedReviewCount: current2.result.reviewDecisions.filter((decision) => decision.revision === current2.result.revision).length,
        externalSubmission: false
      },
      checkpoint: checkpoint2,
      warnings: [`已从判后 v${current2.result.revision} 创建 v${revision}；旧复核不批准当前 revision。`, "修订保留原值、理由、修订人、时间和前序来源指纹。"]
    };
  }
  function postDecisionDelivery(input, rawCheckpoint) {
    const current2 = currentPostDecision(input, rawCheckpoint);
    if (input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== current2.result.sourceFingerprint) {
      throw new Error("判后来源已变化，请基于最新 revision 重新生成交付工作稿");
    }
    if (input.mode !== void 0 && input.mode !== "draft" && input.mode !== "final") throw new Error("判后交付 mode 必须是 draft 或 final");
    const mode = input.mode === "final" ? "final" : "draft";
    const readyForFinalDelivery = current2.result.reviewSummary.readyForFinalDelivery && current2.result.summary.conserved;
    if (mode === "final" && !readyForFinalDelivery) {
      throw new Error("判后正式交付需要当前 revision 主文、分配和期限复核完成且金额守恒；请修订问题或改用工作草稿");
    }
    const delivery = postDecisionDeliveryPlan(input, current2, rawCheckpoint);
    const checkpoint2 = postDecisionCheckpoint(current2, rawCheckpoint);
    checkpoint2.deliveryPreparations = [...checkpoint2.deliveryPreparations, delivery];
    return {
      output: {
        result: legalPostDecisionPublicArtifact(current2.result),
        delivery,
        reports: { summary: legalPostDecisionMarkdown(current2.result) },
        artifactRequests: postDecisionOrdinaryArtifacts(current2.result),
        artifactStatus: HOST_REQUIRED2,
        notice: "仅为普通判后工作成果的本地交付计划，不是法院/执行申请、发布回执或外发记录。",
        externalSubmission: false
      },
      checkpoint: checkpoint2
    };
  }
  function postDecisionSensitiveDetail(input, rawCheckpoint) {
    const current2 = currentPostDecision(input, rawCheckpoint);
    if (input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== current2.result.sourceFingerprint) {
      throw new Error("判后来源已变化，请重新取得当前敏感明细授权");
    }
    const authorization = input.sensitiveDetailAuthorization;
    assertLegalPostDecisionSensitiveAuthorization(current2.result, authorization);
    const payload = { result: legalPostDecisionPublicArtifact(current2.result), detail: current2.detail };
    const delivery = postDecisionSensitiveArchive(input, current2, rawCheckpoint, payload);
    const checkpoint2 = postDecisionCheckpoint(current2, rawCheckpoint);
    checkpoint2.sensitiveDeliveryPreparations = [...checkpoint2.sensitiveDeliveryPreparations, delivery];
    return {
      output: {
        result: legalPostDecisionPublicArtifact(current2.result),
        sensitiveDetail: current2.detail,
        delivery,
        disclosure: "separately-authorized-current-revision-only",
        artifactRequests: [{ id: "post-decision-sensitive-json", name: "判后履行敏感明细-单独授权.json", format: "json", renderer: "json-file", status: HOST_REQUIRED2, content: JSON.stringify(payload, null, 2), payload }],
        artifactStatus: HOST_REQUIRED2,
        notice: "敏感明细仅因本次独立授权输出；不表示上诉、执行申请或外发已完成。",
        externalSubmission: false
      },
      checkpoint: checkpoint2
    };
  }
  function recordPostDecisionPublication(input, rawCheckpoint) {
    const current2 = currentPostDecision({}, rawCheckpoint);
    if (!input || input.published !== true || input.externalSubmission !== false || typeof input.generationId !== "string") {
      throw new Error("判后历史成果需要真实、未外发的宿主发布回执");
    }
    const plans = [...rawCheckpoint?.deliveryPreparations ?? [], ...rawCheckpoint?.sensitiveDeliveryPreparations ?? []];
    const plan = plans.find((candidate) => candidate?.generationId === input.generationId);
    if (!plan || plan.revision !== void 0 && plan.revision !== current2.result.revision) throw new Error("判后发布回执没有当前交付计划");
    if (input.mode !== plan.mode || input.testDraft !== plan.testDraft || input.readyForFinalDelivery !== plan.readyForFinalDelivery || stableStringify(input.ruleBasis) !== stableStringify(plan.ruleBasis) || stableStringify(input.classification) !== stableStringify(plan.classification)) {
      throw new Error("判后发布回执的分类、规则依据或交付门禁与当前计划不一致");
    }
    const artifacts = exactPublicationArtifacts(input.artifacts, plan, "判后");
    if ((rawCheckpoint?.publications ?? []).some((item) => item.generationId === input.generationId)) {
      throw new Error("判后 generation 已存在于历史成果");
    }
    const publication = {
      published: true,
      generationId: input.generationId,
      lineageId: current2.result.lineageId,
      revision: current2.result.revision,
      mode: plan.mode,
      testDraft: plan.testDraft,
      readyForFinalDelivery: plan.readyForFinalDelivery,
      scope: plan.scope,
      artifacts,
      externalSubmission: false
    };
    const publications = [...rawCheckpoint?.publications ?? [], publication];
    const checkpoint2 = { ...postDecisionCheckpoint(current2, rawCheckpoint), publications };
    return {
      output: {
        result: legalPostDecisionPublicArtifact(current2.result),
        publication,
        publications,
        externalSubmission: false,
        appealFiled: false,
        enforcementApplicationSubmitted: false
      },
      checkpoint: checkpoint2
    };
  }

  // src/legalPleading/overrides.ts
  var OFFICIAL_PLEADING_FIELD_COUNT = 60;
  var FIELD_STATUSES = /* @__PURE__ */ new Set(["filled", "missing", "conflict", "needs-review"]);
  function boundedText(value, label, maximum) {
    if (typeof value !== "string" || !value.trim() || value.length > maximum) {
      throw new Error(`fieldOverrides ${label}无效`);
    }
    return value.trim();
  }
  function overrideSourceRefs(value) {
    if (value === void 0) return [];
    if (!Array.isArray(value) || value.length > 50) throw new Error("fieldOverrides sourceRefs 必须是最多 50 项的来源数组");
    return value.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("fieldOverrides sourceRefs 包含无效来源");
      const ref = item;
      const documentId = boundedText(ref.documentId, "来源 documentId", 300);
      const path = boundedText(ref.path, "来源 path", 2e3);
      const locator = boundedText(ref.locator, "来源 locator", 1e3);
      const excerpt = typeof ref.excerpt === "string" && ref.excerpt.length <= 1e4 ? ref.excerpt : "";
      if (typeof ref.excerpt !== "string" || ref.excerpt.length > 1e4) throw new Error("fieldOverrides 来源 excerpt 无效");
      if (ref.url !== void 0 && (typeof ref.url !== "string" || !ref.url.trim() || ref.url.length > 4e3)) {
        throw new Error("fieldOverrides 来源 url 无效");
      }
      return { documentId, path, locator, excerpt, ...ref.url !== void 0 ? { url: ref.url.trim() } : {} };
    });
  }
  function applyPleadingFieldOverrides(pleading, value) {
    if (value !== void 0 && (!Array.isArray(value) || value.length > OFFICIAL_PLEADING_FIELD_COUNT)) {
      throw new Error("fieldOverrides 必须是最多 60 项的数组");
    }
    const requested = value ?? [];
    if (!requested.length) return { pleading, fieldOverrides: [] };
    const fields = pleading.fields.map((field2) => ({ ...field2, sourceRefs: [...field2.sourceRefs] }));
    const byId = new Map(fields.map((field2) => [field2.id, field2]));
    if (fields.length !== OFFICIAL_PLEADING_FIELD_COUNT || byId.size !== OFFICIAL_PLEADING_FIELD_COUNT) {
      throw new Error("官方买卖合同要素式起诉状必须完整注册 60 个唯一字段");
    }
    const seen = /* @__PURE__ */ new Set();
    const fieldOverrides = [];
    for (const raw of requested) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("fieldOverrides 包含无效项目");
      const fieldId = boundedText(raw.fieldId, "字段 ID", 200);
      if (seen.has(fieldId)) throw new Error(`fieldOverrides 字段不可重复：${fieldId}`);
      seen.add(fieldId);
      const field2 = byId.get(fieldId);
      if (!field2) throw new Error(`fieldOverrides 字段不存在于官方 60 字段：${fieldId}`);
      const nextValue = boundedText(raw.value, "value", 2e4);
      const reason = boundedText(raw.reason, "reason", 500);
      const sourceRefs = overrideSourceRefs(raw.sourceRefs);
      const status = raw.status === void 0 ? "needs-review" : raw.status;
      if (!FIELD_STATUSES.has(status)) throw new Error(`fieldOverrides status 无效：${String(status)}`);
      if (status === "filled" && !sourceRefs.length && !["procedure", "signature"].includes(field2.section)) {
        throw new Error(`无来源的非 procedure/signature 字段不能标为 filled：${fieldId}`);
      }
      const previousValue = field2.value;
      field2.value = nextValue;
      field2.status = status;
      field2.sourceRefs = sourceRefs;
      field2.note = `${field2.note ? `${field2.note}；` : ""}人工覆盖理由：${reason}`;
      fieldOverrides.push({ fieldId, previousValue, value: nextValue, reason, sourceRefs, status });
    }
    const issues = validatePleading(fields, pleading.claimedAmount, pleading.claimedAmount, true);
    return { pleading: { ...pleading, fields, issues }, fieldOverrides };
  }

  // src/elementPleadingEngine.ts
  var ROLE_PACK = role_pack_default;
  var PLEADING_DOCX_NAME = "买卖合同纠纷要素式起诉状.docx";
  var PLEADING_QA_NAME = "field-sources-qa.json";
  var PLEADING_CHECKPOINT_KIND = "legal-element-pleading";
  function pleadingMatter(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("结构化 matter 必须是完整对象");
    const matter = value;
    if (matter.causeOfAction !== "sale-contract") throw new Error("仅支持已明确识别为买卖合同纠纷的 matter，拒绝生成其他案由起诉状");
    const arrays = ["sources", "parties", "facts", "amounts", "contradictions", "missingItems", "warnings", "issues", "evidence", "authorities", "invoices", "web"];
    if (typeof matter.id !== "string" || !matter.id.trim() || typeof matter.title !== "string" || !matter.title.trim() || arrays.some((key) => !Array.isArray(matter[key]))) {
      throw new Error("结构化 matter 畸形：缺少案件身份或必要的来源、事实、证据数组");
    }
    return matter;
  }
  function pleadingIntakeResult(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("当前 result 必须是完整 LegalIntakeResult");
    const result = value;
    pleadingMatter(result.matter);
    if (!result.pleading || !Array.isArray(result.pleading.fields) || !Array.isArray(result.artifacts) || typeof result.summary !== "string") {
      throw new Error("当前 result 畸形：缺少 pleading、artifacts 或 summary");
    }
    return result;
  }
  function directPleadingBase(matter, identity) {
    const rawRevision = identity.revision;
    if (rawRevision !== void 0 && (!Number.isSafeInteger(rawRevision) || rawRevision <= 0)) throw new Error("起诉状 revision 必须是正安全整数");
    const revision = rawRevision === void 0 ? 1 : Number(rawRevision);
    const lineageId = identity.lineageId ?? "matter-local-v1";
    if (typeof lineageId !== "string" || !lineageId.trim() || lineageId.length > 300) throw new Error("起诉状 lineageId 无效");
    return {
      matter,
      pleading: fillElementPleading(matter),
      artifacts: [],
      lineageId,
      revision,
      summary: ""
    };
  }
  function computePleadingResult(base, overrideInput, finalizeIntakeResult2) {
    const matter = pleadingMatter(base.matter);
    const generated = fillElementPleading(matter);
    const overridden = applyPleadingFieldOverrides(generated, overrideInput);
    const nextBase = {
      ...base,
      matter,
      pleading: overridden.pleading,
      fieldOverrides: overridden.fieldOverrides.length ? overridden.fieldOverrides : void 0
    };
    return { result: finalizeIntakeResult2(nextBase), fieldOverrides: overridden.fieldOverrides };
  }
  function currentPleadingComputation(input, rawCheckpoint, deps) {
    const explicitSources = ["result", "matter", "documents"].filter((key) => input[key] !== void 0);
    if (explicitSources.length > 1) throw new Error(`pleading.fill 来源互斥，不得同时提供：${explicitSources.join("、")}`);
    const fromCheckpoint = explicitSources.length === 0;
    let currentResult;
    let base;
    let existingOverrides = [];
    let sourceKind;
    let warnings = [];
    if (input.result !== void 0) {
      currentResult = pleadingIntakeResult(input.result);
      base = currentResult;
      existingOverrides = currentResult.fieldOverrides ?? [];
      sourceKind = "intake-result";
    } else if (input.matter !== void 0) {
      const matter = pleadingMatter(input.matter);
      base = directPleadingBase(matter, input);
      sourceKind = "structured-matter";
    } else if (input.documents !== void 0) {
      const built = deps.buildIntake(input);
      base = pleadingIntakeResult(built.output.result);
      sourceKind = "documents";
      warnings = built.warnings ?? [];
    } else if (rawCheckpoint?.result !== void 0) {
      currentResult = pleadingIntakeResult(rawCheckpoint.result);
      base = currentResult;
      if (rawCheckpoint.fieldOverrides !== void 0 && !Array.isArray(rawCheckpoint.fieldOverrides)) {
        throw new Error("checkpoint.fieldOverrides 必须是数组");
      }
      existingOverrides = rawCheckpoint.fieldOverrides ?? currentResult.fieldOverrides ?? [];
      sourceKind = "intake-result";
    } else if (rawCheckpoint?.matter !== void 0) {
      const matter = pleadingMatter(rawCheckpoint.matter);
      base = directPleadingBase(matter, { ...rawCheckpoint, ...input });
      if (rawCheckpoint.fieldOverrides !== void 0 && !Array.isArray(rawCheckpoint.fieldOverrides)) {
        throw new Error("checkpoint.fieldOverrides 必须是数组");
      }
      existingOverrides = rawCheckpoint.fieldOverrides ?? [];
      sourceKind = "structured-matter";
    } else {
      throw new Error("pleading.fill 需要唯一来源：input.result、input.matter、input.documents 或 checkpoint.result/matter");
    }
    const lineageId = base.lineageId ?? "matter-local-v1";
    const revision = Number.isSafeInteger(base.revision) && Number(base.revision) > 0 ? Number(base.revision) : 1;
    if (currentResult && input.lineageId !== void 0 && input.lineageId !== lineageId) throw new Error("起诉状 lineageId 与当前来源不一致");
    if (currentResult && input.revision !== void 0 && input.revision !== revision) throw new Error("起诉状 revision 与当前来源不一致");
    const baseline = computePleadingResult(base, existingOverrides, deps.finalizeIntakeResult);
    const actualCurrentFingerprint = currentResult ? fingerprintLegalIntakeResult(currentResult) : baseline.result.sourceFingerprint;
    if (currentResult?.sourceFingerprint !== void 0 && currentResult.sourceFingerprint !== actualCurrentFingerprint) {
      throw new Error("来源案件指纹与当前内容不一致，请重新取得最新修订");
    }
    if (currentResult && baseline.result.sourceFingerprint !== actualCurrentFingerprint) {
      throw new Error("来源案件的 pleading、QA 或 fieldOverrides 与确定性重算结果不一致");
    }
    if (currentResult && input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== actualCurrentFingerprint) {
      throw new Error("来源案件已变化，请基于最新修订重新生成要素式起诉状");
    }
    if (!currentResult && fromCheckpoint && input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== actualCurrentFingerprint) {
      throw new Error("来源案件已变化，请基于最新修订重新生成要素式起诉状");
    }
    const requested = Object.prototype.hasOwnProperty.call(input, "fieldOverrides") ? input.fieldOverrides : existingOverrides;
    const computed = computePleadingResult(base, requested, deps.finalizeIntakeResult);
    const checkpointMatter = rawCheckpoint?.kind === PLEADING_CHECKPOINT_KIND ? rawCheckpoint.result?.matter ?? rawCheckpoint.matter : void 0;
    const preserveHistory = fromCheckpoint || Boolean(
      rawCheckpoint?.kind === PLEADING_CHECKPOINT_KIND && rawCheckpoint.lineageId === lineageId && rawCheckpoint.revision === revision && checkpointMatter && stableStringify(checkpointMatter) === stableStringify(base.matter)
    );
    if (!fromCheckpoint && !currentResult && input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== computed.result.sourceFingerprint) {
      throw new Error("结构化来源指纹与本次起诉状内容不一致");
    }
    return {
      result: computed.result,
      pleading: computed.result.pleading,
      templateData: pleadingTemplateData(computed.result.pleading),
      fieldOverrides: computed.fieldOverrides,
      sourceFingerprint: computed.result.sourceFingerprint,
      lineageId,
      revision,
      fromCheckpoint,
      preserveHistory,
      sourceKind,
      warnings
    };
  }
  function pleadingCheckpointHistory(rawCheckpoint, key, use) {
    if (!use || rawCheckpoint?.[key] === void 0) return [];
    if (!Array.isArray(rawCheckpoint[key])) throw new Error(`checkpoint.${key} 必须是数组`);
    return rawCheckpoint[key];
  }
  function pleadingRuleBasis() {
    return {
      kind: "rule-free-deterministic",
      reason: "仅对当前买卖合同来源、明确字段覆盖和官方模板占位执行确定性组装；法院、救济、调解与签署缺省均不由系统决定。"
    };
  }
  function pleadingDraftDelivery(computation, generationId2) {
    const ruleBasis2 = pleadingRuleBasis();
    const classification = { mode: "draft", testDraft: false, readyForFinalDelivery: false, ruleBasis: ruleBasis2 };
    const qa = {
      schemaVersion: 1,
      kind: "legal-element-pleading-field-source-qa",
      generationId: generationId2,
      sourceFingerprint: computation.sourceFingerprint,
      lineageId: computation.lineageId,
      revision: computation.revision,
      templateId: computation.pleading.templateId,
      templateVersion: computation.pleading.templateVersion,
      fieldOverrides: computation.fieldOverrides,
      fields: computation.pleading.fields,
      issues: computation.pleading.issues,
      templateData: computation.templateData
    };
    const archiveName = `买卖合同纠纷要素式起诉状-${generationId2}.zip`;
    return {
      kind: "legal-element-pleading-draft",
      generationId: generationId2,
      lineageId: computation.lineageId,
      revision: computation.revision,
      sourceFingerprint: computation.sourceFingerprint,
      mode: "draft",
      testDraft: false,
      readyForFinalDelivery: false,
      published: false,
      scope: "ordinary",
      externalSubmission: false,
      ruleBasis: ruleBasis2,
      classification,
      archive: {
        name: archiveName,
        entries: [
          { kind: "artifact-step", stepId: "documents-render", path: "artifact", name: PLEADING_DOCX_NAME },
          { kind: "inline-json", name: PLEADING_QA_NAME, content: qa }
        ],
        manifest: {
          name: "manifest.json",
          content: {
            schemaVersion: 1,
            kind: "legal-element-pleading-draft",
            generationId: generationId2,
            lineageId: computation.lineageId,
            revision: computation.revision,
            sourceFingerprint: computation.sourceFingerprint,
            generatorVersion: `lawyer-cn-pack-${ROLE_PACK.version}`,
            ...classification,
            classification,
            scope: "ordinary",
            externalSubmission: false,
            template: {
              id: computation.pleading.templateId,
              version: computation.pleading.templateVersion,
              resourcePath: "resources/legal-forms/sale-contract/complaint-template.docx"
            },
            entries: [PLEADING_DOCX_NAME, PLEADING_QA_NAME],
            issueCount: computation.pleading.issues.length
          }
        }
      }
    };
  }
  function pleadingCheckpoint(computation, deliveryPreparations, publications, generationId2) {
    return {
      schemaVersion: 1,
      kind: PLEADING_CHECKPOINT_KIND,
      sourceKind: computation.sourceKind,
      result: computation.result,
      fieldOverrides: computation.fieldOverrides,
      lineageId: computation.lineageId,
      revision: computation.revision,
      sourceFingerprint: computation.sourceFingerprint,
      deliveryPreparations,
      publications,
      ...generationId2 !== void 0 ? { generationId: generationId2 } : {}
    };
  }
  function fillPleading(input, rawCheckpoint, deps) {
    const computation = currentPleadingComputation(input, rawCheckpoint, deps);
    if (input.mode !== void 0 && input.mode !== "draft") throw new Error("要素式起诉状当前仅允许 mode=draft，不得生成正式交付");
    if (input.testDraft !== void 0 && input.testDraft !== false) throw new Error("要素式起诉状不是测试草稿，testDraft 必须为 false");
    if (input.scope !== void 0 && input.scope !== "ordinary") throw new Error("要素式起诉状仅支持 ordinary 草稿范围");
    if (input.externalSubmission !== void 0 && input.externalSubmission !== false) throw new Error("要素式起诉状不支持外部提交");
    const deliveryPreparations = pleadingCheckpointHistory(rawCheckpoint, "deliveryPreparations", computation.preserveHistory);
    const publications = pleadingCheckpointHistory(rawCheckpoint, "publications", computation.preserveHistory);
    const suppliedGeneration = input.delivery?.generationId !== void 0 ? input.delivery.generationId : input.generationId;
    const generationId2 = suppliedGeneration === void 0 ? `pleading-${computation.sourceFingerprint.slice(0, 24)}` : suppliedGeneration;
    if (typeof generationId2 !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(generationId2)) {
      throw new Error("要素式起诉状必须提供文件安全的 generationId");
    }
    if ([...deliveryPreparations, ...publications].some((item) => item?.generationId === generationId2)) {
      throw new Error("要素式起诉状 generationId 已使用，必须创建新 generation");
    }
    const delivery = pleadingDraftDelivery(computation, generationId2);
    const nextPreparations = [...deliveryPreparations, delivery];
    const artifactRequest = deps.elementPleadingArtifactRequest(computation.pleading);
    return {
      output: {
        pleading: computation.pleading,
        templateData: computation.templateData,
        templateResourcePath: artifactRequest.templateResourcePath,
        sourceFingerprint: computation.sourceFingerprint,
        fieldOverrides: computation.fieldOverrides,
        reviewEntries: legalHomeReviewEntries(computation.result),
        reports: {
          fieldSources: pleadingSourceTable(computation.pleading),
          qa: JSON.stringify({ sourceFingerprint: computation.sourceFingerprint, issues: computation.pleading.issues, reviewSummary: computation.result.reviewSummary }, null, 2)
        },
        artifactRequests: [artifactRequest],
        artifactStatus: HOST_REQUIRED2,
        delivery,
        externalSubmission: false,
        notice: "仅生成官方要素式起诉状草稿数据、单项 DOCX 渲染请求和本地草稿归档计划；未创建真实文件、未批准正式交付，也未向法院、客户或第三方提交。"
      },
      checkpoint: pleadingCheckpoint(computation, nextPreparations, publications, generationId2),
      warnings: [...computation.warnings, "草稿不会因生成 DOCX 或 ZIP 自动成为正式交付；法院、救济、调解、签署及实际提交仍须人工决定。"]
    };
  }
  function recordPleadingPublication(input, rawCheckpoint, deps) {
    const computation = currentPleadingComputation({}, rawCheckpoint, deps);
    if (!input || input.published !== true || input.externalSubmission !== false || typeof input.generationId !== "string") {
      throw new Error("要素式起诉状历史成果需要真实、未外发的宿主发布回执");
    }
    const receiptFingerprint = input.sourceFingerprint ?? input.expectedSourceFingerprint;
    if (receiptFingerprint !== void 0 && receiptFingerprint !== computation.sourceFingerprint || input.revision !== void 0 && (!Number.isSafeInteger(input.revision) || input.revision !== computation.revision)) {
      throw new Error("要素式起诉状发布回执的 sourceFingerprint 或 revision 与当前来源不一致");
    }
    const deliveryPreparations = pleadingCheckpointHistory(rawCheckpoint, "deliveryPreparations", true);
    const publications = pleadingCheckpointHistory(rawCheckpoint, "publications", true);
    const plan = deliveryPreparations.find((candidate) => candidate?.generationId === input.generationId);
    if (!plan || plan.kind !== "legal-element-pleading-draft" || plan.sourceFingerprint !== computation.sourceFingerprint || plan.revision !== computation.revision || plan.archive?.manifest?.content?.sourceFingerprint !== computation.sourceFingerprint || plan.archive?.manifest?.content?.revision !== computation.revision) {
      throw new Error("要素式起诉状发布回执没有绑定当前来源和 revision 的交付计划");
    }
    if (input.mode !== plan.mode || input.testDraft !== plan.testDraft || input.readyForFinalDelivery !== plan.readyForFinalDelivery || stableStringify(input.ruleBasis) !== stableStringify(plan.ruleBasis) || stableStringify(input.classification) !== stableStringify(plan.classification) || input.scope !== void 0 && input.scope !== plan.scope) {
      throw new Error("要素式起诉状发布回执的分类、规则依据或范围与当前计划不一致");
    }
    const artifacts = exactPublicationArtifacts(input.artifacts, plan, "要素式起诉状");
    if (publications.some((item) => item.generationId === input.generationId)) throw new Error("要素式起诉状 generation 已存在于历史成果");
    const publication = {
      published: true,
      generationId: input.generationId,
      lineageId: computation.lineageId,
      revision: computation.revision,
      sourceFingerprint: computation.sourceFingerprint,
      mode: "draft",
      testDraft: false,
      readyForFinalDelivery: false,
      scope: "ordinary",
      ruleBasis: plan.ruleBasis,
      classification: plan.classification,
      artifacts,
      externalSubmission: false
    };
    const nextPublications = [...publications, publication];
    return {
      output: {
        publication,
        publications: nextPublications,
        sourceFingerprint: computation.sourceFingerprint,
        revision: computation.revision,
        externalSubmission: false,
        notice: "已按当前草稿计划记录真实本地成果回执；不代表正式交付、法院受理或任何外部提交。"
      },
      checkpoint: pleadingCheckpoint(computation, deliveryPreparations, nextPublications, input.generationId)
    };
  }

  // src/reports.ts
  function matterMarkdown(result) {
    const { matter, pleading } = result;
    const lines = [
      `# ${matter.title}`,
      "",
      "## 材料与来源",
      ...matter.sources.map((source) => `- ${source.name}：${source.kind}；SHA-256 ${source.sha256}；${source.warnings.join("；") || "已保留来源"}`),
      "",
      "## 能证明什么",
      ...matter.facts.map((fact) => `- ${fact.text}（${fact.sourceRefs.map((ref) => `${ref.path} ${ref.locator}`).join("；")}）`),
      "",
      "## 不能证明什么及复核边界",
      ...matter.warnings.map((warning) => `- ${warning}`),
      "- 合同、票据和网页内容不自动等同于法院已查明事实。",
      "",
      "## 矛盾与缺口",
      ...matter.contradictions.map((item) => `- [${item.severity}] ${item.message}`),
      ...matter.missingItems.map((item) => `- ${item}`),
      "",
      "## 起诉状字段来源",
      pleadingSourceTable(pleading),
      "",
      "## 导出前 QA",
      ...pleading.issues.map((issue2) => `- [${issue2.severity}] ${issue2.message}`)
    ];
    if (matter.loss) lines.push("", lossToMarkdown(matter.loss));
    return lines.join("\n");
  }
  function calculationMarkdown(result) {
    if (result.matter.loss) {
      const { loss, lossClaim } = result.matter;
      const selected = selectLossScenario(loss, lossClaim?.scenarioId);
      const lines = [
        "# 诉讼请求计算明细",
        "",
        `> 当前用于起诉状、开庭金额计划和交付的情景：${selected?.name ?? "待确认"}；用户主张及材料支持暂计 ${selected?.total ?? "待确认"} ${loss.currency}。不代表法院支持金额，不表示已向法院或第三方递交。`,
        ...lossClaim ? ["", `> 选择理由：${lossClaim.reason}`] : [],
        "",
        `| 情景 | 项目 | 公式 | 金额（${loss.currency}） | 当前采用 |`,
        "| --- | --- | --- | ---: | --- |"
      ];
      for (const scenario2 of loss.scenarios) {
        const current2 = scenario2.id === selected?.id ? "是" : "否";
        for (const line of scenario2.lines) lines.push(`| ${scenario2.name} | ${line.label} | ${line.formula} | ${line.amount} | ${current2} |`);
        lines.push(`| ${scenario2.name} | 合计 | — | ${scenario2.total} | ${current2} |`);
      }
      if (loss.warnings.length) lines.push("", "## 复核事项", ...loss.warnings.map((warning) => `- ${warning}`));
      return lines.join("\n");
    }
    return ["# 诉讼请求计算明细", "", "当前没有能够自动计算的确定损失项目。", "", "| 项目 | 金额 | 状态 |", "| --- | --- | --- |", "| 诉讼请求金额 | 【待确认】 | 需要补充实际损失、支付及责任关联证据 |"].join("\n");
  }
  function missingItemsMarkdown(result) {
    const { matter, pleading } = result;
    return ["# 缺失与待确认事项", "", ...matter.missingItems.map((item) => `- ${item}`), "", "## 矛盾", ...matter.contradictions.map((item) => `- [${item.severity}] ${item.message}`), "", "## 起诉状 QA", ...pleading.issues.map((issue2) => `- [${issue2.severity}] ${issue2.message}`)].join("\n");
  }

  // src/rolePack/evaluator.ts
  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }
  function issue(code, path, message) {
    return { code, path, message };
  }
  function stable(value) {
    if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
    if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
    return JSON.stringify(value) ?? "undefined";
  }
  function same(left, right) {
    return stable(left) === stable(right);
  }
  function typeMatches(type, value) {
    switch (type) {
      case "object":
        return isRecord(value);
      case "array":
        return Array.isArray(value);
      case "string":
        return typeof value === "string";
      case "number":
        return typeof value === "number" && Number.isFinite(value);
      case "integer":
        return typeof value === "number" && Number.isInteger(value);
      case "boolean":
        return typeof value === "boolean";
      case "null":
        return value === null;
      default:
        return false;
    }
  }
  function validDate2(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const date = /* @__PURE__ */ new Date(`${value}T00:00:00.000Z`);
    return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() + 1 === Number(match[2]) && date.getUTCDate() === Number(match[3]);
  }
  function validateRolePackData(schema, value, path = "$") {
    const issues = [];
    if (schema.type !== void 0) {
      const types = Array.isArray(schema.type) ? schema.type.map(String) : [String(schema.type)];
      if (!types.some((type) => typeMatches(type, value))) {
        issues.push(issue("type", path, `应为 ${types.join(" 或 ")} 类型`));
        return issues;
      }
    }
    if (schema.const !== void 0 && !same(value, schema.const)) issues.push(issue("const", path, "与固定值不一致"));
    if (Array.isArray(schema.enum) && !schema.enum.some((candidate) => same(value, candidate))) issues.push(issue("enum", path, "不在允许值范围内"));
    if (typeof value === "string") {
      if (typeof schema.minLength === "number" && value.length < schema.minLength) issues.push(issue("min-length", path, `至少 ${schema.minLength} 个字符`));
      if (typeof schema.maxLength === "number" && value.length > schema.maxLength) issues.push(issue("max-length", path, `最多 ${schema.maxLength} 个字符`));
      if (typeof schema.pattern === "string") {
        try {
          if (schema.pattern.length <= 256 && value.length <= 1e4 && !new RegExp(schema.pattern, "u").test(value)) issues.push(issue("pattern", path, "格式不匹配"));
        } catch {
          issues.push(issue("pattern", path, "schema 正则无效"));
        }
      }
      if (schema.format === "date" && !validDate2(value)) issues.push(issue("format", path, "必须是有效 YYYY-MM-DD 日期"));
      if (schema.format === "date-time" && !Number.isFinite(Date.parse(value))) issues.push(issue("format", path, "必须是有效日期时间"));
      if (schema.format === "uri") {
        if (!isAbsoluteUri(value)) issues.push(issue("format", path, "必须是有效 URI"));
      }
    }
    if (typeof value === "number") {
      if (typeof schema.minimum === "number" && value < schema.minimum) issues.push(issue("minimum", path, `不得小于 ${schema.minimum}`));
      if (typeof schema.maximum === "number" && value > schema.maximum) issues.push(issue("maximum", path, `不得大于 ${schema.maximum}`));
    }
    if (Array.isArray(value)) {
      if (typeof schema.minItems === "number" && value.length < schema.minItems) issues.push(issue("min-items", path, `至少 ${schema.minItems} 项`));
      if (typeof schema.maxItems === "number" && value.length > schema.maxItems) issues.push(issue("max-items", path, `最多 ${schema.maxItems} 项`));
      if (schema.uniqueItems === true && new Set(value.map(stable)).size !== value.length) issues.push(issue("unique-items", path, "数组项不能重复"));
      if (isRecord(schema.items)) value.forEach((item, index) => issues.push(...validateRolePackData(schema.items, item, `${path}[${index}]`)));
    }
    if (isRecord(value)) {
      const properties = isRecord(schema.properties) ? schema.properties : {};
      if (Array.isArray(schema.required)) {
        for (const key of schema.required) {
          if (typeof key === "string" && !Object.prototype.hasOwnProperty.call(value, key)) issues.push(issue("required", `${path}.${key}`, "缺少必填字段"));
        }
      }
      for (const [key, childSchema] of Object.entries(properties)) {
        if (Object.prototype.hasOwnProperty.call(value, key) && isRecord(childSchema)) issues.push(...validateRolePackData(childSchema, value[key], `${path}.${key}`));
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(value)) if (!Object.prototype.hasOwnProperty.call(properties, key)) issues.push(issue("additional-property", `${path}.${key}`, "存在未定义字段"));
      }
    }
    return issues;
  }
  function schemaCheck(schema, input) {
    const issues = validateRolePackData(schema, input);
    return { passed: !issues.length, output: { valid: !issues.length }, issues };
  }
  function valueAtPath(input, path) {
    let current2 = input;
    for (const segment of path.split(".")) {
      if (!isRecord(current2) && !Array.isArray(current2)) return void 0;
      current2 = current2[segment];
    }
    return current2;
  }
  function requiredFieldsCheck(fields, input) {
    const fieldsPresent = Object.fromEntries(fields.map((path) => {
      const value = valueAtPath(input, path);
      return [path, value !== void 0 && value !== null && value !== ""];
    }));
    const issues = fields.filter((path) => !fieldsPresent[path]).map((path) => issue("required", `$.${path}`, "缺少必需内容"));
    return { passed: !issues.length, output: { fields: fieldsPresent }, issues };
  }
  function evidenceCheck(input) {
    const issues = [];
    const evidence = isRecord(input) && Array.isArray(input.evidence) ? input.evidence : [];
    if (!evidence.length) issues.push(issue("missing-evidence", "$.evidence", "至少提供一项证据"));
    const ids = /* @__PURE__ */ new Set();
    let verifiedCount = 0;
    evidence.forEach((item, index) => {
      const path = `$.evidence[${index}]`;
      if (!isRecord(item)) {
        issues.push(issue("invalid-evidence", path, "证据必须是对象"));
        return;
      }
      if (typeof item.id !== "string" || !item.id.trim()) issues.push(issue("missing-id", `${path}.id`, "证据缺少 ID"));
      else if (ids.has(item.id)) issues.push(issue("duplicate-evidence", `${path}.id`, "证据 ID 重复"));
      else ids.add(item.id);
      const source = isRecord(item.source) ? item.source : void 0;
      if (!source || typeof source.path !== "string" || !source.path.trim() || typeof source.excerpt !== "string" || !source.excerpt.trim()) {
        issues.push(issue("missing-source", `${path}.source`, "证据必须保留来源路径和原文摘录"));
      }
      if (item.verified !== true) issues.push(issue("unverified", `${path}.verified`, "证据尚未对照原文人工复核"));
      else verifiedCount += 1;
    });
    return {
      passed: !issues.length,
      output: { evidenceCount: evidence.length, verifiedCount, sourceValidation: "structure-only" },
      issues
    };
  }
  function officialLegalSource(value) {
    if (typeof value !== "string") return false;
    const url = parseAbsoluteUrl(value);
    return url?.protocol === "https:" && (url.hostname === "gov.cn" || url.hostname.endsWith(".gov.cn"));
  }
  function legalCitationCheck(input) {
    const issues = [];
    const citations = isRecord(input) && Array.isArray(input.citations) ? input.citations : [];
    const asOf = isRecord(input) && typeof input.asOf === "string" ? input.asOf : void 0;
    if (!citations.length) issues.push(issue("missing-citation", "$.citations", "至少提供一条法条引用"));
    let officialSourceCount = 0;
    citations.forEach((citation, index) => {
      const path = `$.citations[${index}]`;
      if (!isRecord(citation)) {
        issues.push(issue("invalid-citation", path, "法条引用必须是对象"));
        return;
      }
      for (const field2 of ["law", "article", "quotedText"]) {
        if (typeof citation[field2] !== "string" || !String(citation[field2]).trim()) issues.push(issue(`missing-${field2}`, `${path}.${field2}`, "法条名称、条号和引用原文不能为空"));
      }
      if (!officialLegalSource(citation.sourceUri)) issues.push(issue("unofficial-source", `${path}.sourceUri`, "法条来源必须是有效的政府 HTTPS 地址，并需人工核对原文"));
      else officialSourceCount += 1;
      if (typeof citation.effectiveDate !== "string" || !validDate2(citation.effectiveDate)) issues.push(issue("missing-effective-date", `${path}.effectiveDate`, "必须提供有效施行日期"));
      else if (asOf && validDate2(asOf) && citation.effectiveDate > asOf) issues.push(issue("not-yet-effective", `${path}.effectiveDate`, "法条在评估日期尚未施行"));
      if (citation.repealed === true) issues.push(issue("repealed-authority", `${path}.repealed`, "引用已标记失效，不能作为现行法依据"));
    });
    return {
      passed: !issues.length,
      output: { citationCount: citations.length, officialSourceCount, verification: "offline-structure-only" },
      issues
    };
  }
  function money(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
  function lossCalculationCheck(input) {
    const issues = [];
    const items = isRecord(input) && Array.isArray(input.items) ? input.items : [];
    const currency = isRecord(input) && typeof input.currency === "string" && input.currency.trim() ? input.currency : "CNY";
    if (!items.length) issues.push(issue("missing-loss-items", "$.items", "至少提供一项损失或扣减项目"));
    const positiveKinds = /* @__PURE__ */ new Set(["direct-loss", "lost-profit", "reasonable-expense"]);
    const negativeKinds = /* @__PURE__ */ new Set(["avoided-cost", "mitigation-recovery", "other-recovery"]);
    const lines = [];
    let total = 0;
    items.forEach((item, index) => {
      const path = `$.items[${index}]`;
      if (!isRecord(item)) {
        issues.push(issue("invalid-loss-item", path, "损失项目必须是对象"));
        return;
      }
      const id = typeof item.id === "string" && item.id.trim() ? item.id : `item-${index + 1}`;
      const kind = typeof item.kind === "string" ? item.kind : "";
      const sign = positiveKinds.has(kind) ? 1 : negativeKinds.has(kind) ? -1 : 0;
      if (!sign) issues.push(issue("invalid-loss-kind", `${path}.kind`, "损失类型不受支持"));
      if (typeof item.amount !== "number" || !Number.isFinite(item.amount) || item.amount < 0) {
        issues.push(issue("invalid-amount", `${path}.amount`, "金额必须是非负有限数字"));
        return;
      }
      if (!Array.isArray(item.evidenceIds) || !item.evidenceIds.length || item.evidenceIds.some((idValue) => typeof idValue !== "string" || !idValue.trim())) {
        issues.push(issue("unsupported-amount", `${path}.evidenceIds`, "每项损失或扣减都必须关联证据"));
      }
      const explanation2 = typeof item.explanation === "string" ? item.explanation.trim() : "";
      if (!explanation2) issues.push(issue("missing-explanation", `${path}.explanation`, "每项金额都必须说明计算依据"));
      const signedAmount = money(item.amount * sign);
      total += signedAmount;
      lines.push({ id, amount: money(item.amount), signedAmount, explanation: explanation2 });
    });
    total = money(total);
    const explanation = `损失合计 = 直接损失 + 可得利益 + 合理维权费用 - 避免的费用 - 减损/其他回收 = ${total} ${currency}。各项目须有证据并说明依据；利息、税费、责任比例与诉讼时效不自动推定，应另行核查。`;
    return {
      passed: !issues.length,
      output: { total, currency, lines, explanation, calculation: "itemized-deterministic" },
      issues
    };
  }
  function runRolePackCheck(manifest, checkId, input) {
    const check = manifest.checks.find((candidate) => candidate.id === checkId);
    if (!check) return { passed: false, output: {}, issues: [issue("check-not-found", "$.checkId", `检查不存在：${checkId}`)] };
    switch (check.kind) {
      case "json-schema":
        return schemaCheck(manifest.schemas[check.schemaRef], input);
      case "required-fields":
        return requiredFieldsCheck(check.fields, input);
      case "evidence":
        return evidenceCheck(input);
      case "legal-citation":
        return legalCitationCheck(input);
      case "loss-calculation":
        return lossCalculationCheck(input);
    }
  }
  function subset(actual, expected) {
    if (isRecord(expected)) {
      if (!isRecord(actual)) return false;
      return Object.entries(expected).every(([key, value]) => Object.prototype.hasOwnProperty.call(actual, key) && subset(actual[key], value));
    }
    if (Array.isArray(expected)) {
      return Array.isArray(actual) && actual.length === expected.length && expected.every((value, index) => subset(actual[index], value));
    }
    return same(actual, expected);
  }
  function runRolePackEvalCase(manifest, evalCase) {
    const actual = runRolePackCheck(manifest, evalCase.checkId, evalCase.input);
    const failures = [];
    if (actual.passed !== evalCase.expected.passed) failures.push(`检查通过状态应为 ${evalCase.expected.passed}，实际为 ${actual.passed}`);
    if (evalCase.expected.issueCodes) {
      const expectedCodes = [...evalCase.expected.issueCodes].sort();
      const actualCodes = actual.issues.map((item) => item.code).sort();
      if (!same(actualCodes, expectedCodes)) failures.push(`问题代码应为 [${expectedCodes.join(", ")}]，实际为 [${actualCodes.join(", ")}]`);
    }
    if (Object.prototype.hasOwnProperty.call(evalCase.expected, "output") && !subset(actual.output, evalCase.expected.output)) {
      failures.push(`检查输出不匹配：${JSON.stringify(actual.output)}`);
    }
    return {
      caseId: evalCase.id,
      name: evalCase.name,
      checkId: evalCase.checkId,
      passed: !failures.length,
      detail: failures.length ? failures.join("；") : "符合预期",
      actual
    };
  }
  function runRolePackTests(manifest, testedAt = 0) {
    const cases = manifest.evalCases.map((evalCase) => runRolePackEvalCase(manifest, evalCase));
    const passedCount = cases.filter((item) => item.passed).length;
    return {
      rolePackId: manifest.id,
      version: manifest.version,
      passed: passedCount === cases.length,
      total: cases.length,
      passedCount,
      cases,
      testedAt
    };
  }

  // src/statuteAndDeadlines.ts
  function formatIsoDate(d) {
    return d.toISOString().slice(0, 10);
  }
  function addYears(d, years) {
    return new Date(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()));
  }
  function addMonths(d, months) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()));
  }
  function addDays(d, days) {
    return new Date(d.getTime() + days * 864e5);
  }
  function diffDays(from, to) {
    return Math.round((to.getTime() - from.getTime()) / 864e5);
  }
  var META = {
    "ordinary-limitation": { label: "普通诉讼时效（3年）", basis: "《民法典》第188条", exclusion: false, compute: (s) => addYears(s, 3) },
    "international-sale-limitation": { label: "国际货物买卖/技术进出口合同诉讼时效（4年）", basis: "《民法典》第594条", exclusion: false, compute: (s) => addYears(s, 4) },
    "max-protection-20y": { label: "最长权利保护期（20年）", basis: "《民法典》第188条第2款", exclusion: true, compute: (s) => addYears(s, 20) },
    "revocation-right-1y": { label: "撤销权除斥期间（1年）", basis: "《民法典》第152条", exclusion: true, compute: (s) => addYears(s, 1) },
    "rescission-right-1y": { label: "合同解除权除斥期间（1年）", basis: "《民法典》第564条", exclusion: true, compute: (s) => addYears(s, 1) },
    "guarantee-period-6m": { label: "法定保证期间（6个月）", basis: "《民法典》第692条", exclusion: true, compute: (s) => addMonths(s, 6) },
    "appeal-judgment-15d": { label: "一审判决上诉期（15日）", basis: "《民事诉讼法》第171条", exclusion: true, compute: (s) => addDays(s, 15) },
    "appeal-ruling-10d": { label: "一审裁定上诉期（10日）", basis: "《民事诉讼法》第171条", exclusion: true, compute: (s) => addDays(s, 10) },
    "appeal-foreign-30d": { label: "涉外民事上诉期（30日）", basis: "《民事诉讼法》第280条", exclusion: true, compute: (s) => addDays(s, 30) },
    "retrial-6m": { label: "申请再审期间（6个月）", basis: "《民事诉讼法》第212条", exclusion: true, compute: (s) => addMonths(s, 6) },
    "enforcement-2y": { label: "申请强制执行期间（2年）", basis: "《民事诉讼法》第250条", exclusion: false, compute: (s) => addYears(s, 2) }
  };
  function calculateStatuteAndDeadlines(input) {
    const meta = META[input.category];
    if (!meta) throw new Error(`不支持的法律期限类型: ${input.category}`);
    const start = parseIsoDate(input.startDate, "startDate");
    const asOf = parseIsoDate(input.asOfDate, "asOfDate");
    const initialExpiry = meta.compute(start);
    let effectiveExpiry = initialExpiry;
    const timelineNotes = [
      `起算日：${formatIsoDate(start)} → 初始届满日：${formatIsoDate(initialExpiry)}（${meta.basis}）`
    ];
    const interruptions = [...input.interruptions ?? []].sort((a, b) => a.date.localeCompare(b.date));
    if (interruptions.length > 0) {
      if (meta.exclusion) {
        timelineNotes.push(`【法理提示】${meta.label}属于不变期间/除斥期间（《民法典》第199条），不适用诉讼时效中断，已忽略 ${interruptions.length} 条中断事件。`);
      } else {
        for (const evt of interruptions) {
          const evtDate = parseIsoDate(evt.date, "interruption.date");
          if (evtDate.getTime() >= start.getTime() && evtDate.getTime() <= effectiveExpiry.getTime()) {
            effectiveExpiry = meta.compute(evtDate);
            timelineNotes.push(`【诉讼时效中断】${formatIsoDate(evtDate)} 发生 ${evt.kind}${evt.description ? `（${evt.description}）` : ""}，依据《民法典》第195条重新起算至 ${formatIsoDate(effectiveExpiry)}。`);
          } else {
            timelineNotes.push(`【无效中断提示】${formatIsoDate(evtDate)} 不在有效时效期间内（当时届满日 ${formatIsoDate(effectiveExpiry)}），未能触发中断。`);
          }
        }
      }
    }
    const suspensions = [...input.suspensions ?? []].sort((a, b) => a.obstacleEndDate.localeCompare(b.obstacleEndDate));
    if (suspensions.length > 0) {
      if (meta.exclusion) {
        timelineNotes.push(`【法理提示】${meta.label}属于除斥/不变期间，不适用诉讼时效中止。`);
      } else {
        for (const sus of suspensions) {
          const sStart = parseIsoDate(sus.obstacleStartDate, "suspension.obstacleStartDate");
          const sEnd = parseIsoDate(sus.obstacleEndDate, "suspension.obstacleEndDate");
          const last6MonthsStart = addMonths(effectiveExpiry, -6);
          if (sEnd.getTime() >= last6MonthsStart.getTime() && sStart.getTime() <= effectiveExpiry.getTime()) {
            const extended = addMonths(sEnd, 6);
            if (extended.getTime() > effectiveExpiry.getTime()) {
              effectiveExpiry = extended;
              timelineNotes.push(`【诉讼时效中止】障碍期 ${formatIsoDate(sStart)}~${formatIsoDate(sEnd)}（${sus.reason}）落入最后6个月，依据《民法典》第194条自障碍消除日起满6个月届满 → ${formatIsoDate(effectiveExpiry)}。`);
            }
          }
        }
      }
    }
    let max20YearCapDate;
    if (input.actualDamageDate) {
      const dmg = parseIsoDate(input.actualDamageDate, "actualDamageDate");
      const cap = addYears(dmg, 20);
      max20YearCapDate = formatIsoDate(cap);
      if (cap.getTime() < effectiveExpiry.getTime()) {
        effectiveExpiry = cap;
        timelineNotes.push(`【20年最长保护期截断】自权利实际受损日 ${formatIsoDate(dmg)} 起已受20年最长保护期（${max20YearCapDate}）限制。`);
      }
    }
    const daysRemaining = diffDays(asOf, effectiveExpiry);
    const status = daysRemaining < 0 ? "expired" : daysRemaining <= 30 ? "urgent-within-30d" : "active";
    const reportMarkdown = [
      `# 法律期限与诉讼时效核查报告：${input.caseTitle}`,
      "",
      `- **期限类型**：${meta.label}（${meta.basis}）`,
      `- **期间性质**：${meta.exclusion ? "除斥期间/法定不变期间（不可中止/中断）" : "诉讼时效/执行时效（可依法中止/中断）"}`,
      `- **评估基准日**：${formatIsoDate(asOf)}`,
      `- **最终届满日**：**${formatIsoDate(effectiveExpiry)}**（剩余 ${daysRemaining} 天，状态：${status}）`,
      ...max20YearCapDate ? [`- **20年最长保护期红线**：${max20YearCapDate}`] : [],
      "",
      "## 推演明细",
      ...timelineNotes.map((n) => `- ${n}`)
    ].join("\n");
    return {
      schemaVersion: 1,
      caseTitle: input.caseTitle,
      category: input.category,
      legalBasis: meta.basis,
      isExclusionPeriod: meta.exclusion,
      initialExpiryDate: formatIsoDate(initialExpiry),
      effectiveExpiryDate: formatIsoDate(effectiveExpiry),
      ...max20YearCapDate ? { max20YearCapDate } : {},
      daysRemaining,
      status,
      timelineNotes,
      reportMarkdown,
      disclaimer: "本期限与诉讼时效测算基于《民法典》与《民事诉讼法》一般规定计算，未自动处理法定节假日顺延（遇节假日顺延至节后首日），请由执业律师结合送达回证与管辖法院实务复核。"
    };
  }

  // src/damagesAndInterest.ts
  function calculateDamagesAndInterest(input) {
    if (!Number.isFinite(input.principalCny) || input.principalCny <= 0) {
      throw new Error("本金 principalCny 必须为正数");
    }
    const lprCap = input.isPrivateLending ? (input.contractFormationLpr ?? input.segments[0]?.annualLprRate ?? 0.0345) * 4 : null;
    const segments = [];
    let totalInterest = 0;
    for (const seg of input.segments ?? []) {
      const start = parseIsoDate(seg.startDate, "seg.startDate");
      const end = parseIsoDate(seg.endDate, "seg.endDate");
      const days = Math.max(0, Math.round((end.getTime() - start.getTime()) / 864e5));
      const baseRate = seg.agreedAnnualRate !== void 0 ? seg.agreedAnnualRate : seg.annualLprRate * (seg.multiplier ?? 1);
      let appliedRate = baseRate;
      let capped = false;
      if (lprCap !== null && appliedRate > lprCap) {
        appliedRate = lprCap;
        capped = true;
      }
      const interest = round2(input.principalCny * appliedRate * days / 365);
      totalInterest += interest;
      segments.push({
        startDate: seg.startDate,
        endDate: seg.endDate,
        days,
        appliedAnnualRate: Math.round(appliedRate * 1e5) / 1e5,
        cappedBy4xLpr: capped,
        interestCny: interest
      });
    }
    const delayDays = Math.max(0, Math.floor(input.postJudgmentDelayDays ?? 0));
    const postJudgmentDoubledInterestCny = round2(input.principalCny * 175e-6 * delayDays);
    const agreedLd = round2(Math.max(0, input.agreedLiquidatedDamagesCny ?? 0));
    let liquidatedDamagesExcessWarning = null;
    if (agreedLd > 0 && input.actualLossCny !== void 0 && input.actualLossCny > 0) {
      const threshold130 = round2(input.actualLossCny * 1.3);
      if (agreedLd > threshold130) {
        liquidatedDamagesExcessWarning = `【违约金过高调减预警（《民法典》第585条 & 合同编通则司法解释第65条）】约定违约金 ¥${agreedLd} 超过实际损失（¥${round2(input.actualLossCny)}）的 130%（即 ¥${threshold130}），对方请求法院酌减时存在约 ¥${round2(agreedLd - threshold130)} 被调减的风险。`;
      }
    }
    const grandTotalClaimCny = round2(input.principalCny + totalInterest + postJudgmentDoubledInterestCny + agreedLd);
    const lines = [
      `# 利息、违约金与迟延履行债务核算表：${input.caseTitle}`,
      "",
      `- **欠付本金**：¥${round2(input.principalCny).toFixed(2)}`,
      `- **一般/逾期利息合计**：¥${round2(totalInterest).toFixed(2)}${lprCap !== null ? `（已按民间借贷 4×LPR=${(lprCap * 100).toFixed(2)}% 司法上限校验）` : ""}`,
      `- **迟延履行期间加倍部分债务利息（民诉法第264条，日万分之1.75）**：¥${postJudgmentDoubledInterestCny.toFixed(2)}（${delayDays} 天）`,
      `- **约定违约金**：¥${agreedLd.toFixed(2)}`,
      `- **诉请主张总额合计**：**¥${grandTotalClaimCny.toFixed(2)}**`,
      ...liquidatedDamagesExcessWarning ? ["", `> ${liquidatedDamagesExcessWarning}`] : [],
      "",
      "| 计息起日 | 计息止日 | 天数 | 适用年利率 | 触发4×LPR封顶 | 利息（元） |",
      "|----------|----------|------|------------|---------------|------------|",
      ...segments.map((s) => `| ${s.startDate} | ${s.endDate} | ${s.days} | ${(s.appliedAnnualRate * 100).toFixed(2)}% | ${s.cappedBy4xLpr ? "是" : "否"} | ${s.interestCny.toFixed(2)} |`)
    ];
    return {
      schemaVersion: 1,
      caseTitle: input.caseTitle,
      principalCny: round2(input.principalCny),
      totalInterestCny: round2(totalInterest),
      postJudgmentDoubledInterestCny,
      agreedLiquidatedDamagesCny: agreedLd,
      liquidatedDamagesExcessWarning,
      grandTotalClaimCny,
      segments,
      reportMarkdown: lines.join("\n"),
      disclaimer: "本金额核算按 365 日/年确定性计算，仅供起诉状/仲裁申请书及谈判测算参考，具体计息基数与违约金调减幅度以受案法院或仲裁庭最终裁判为准。"
    };
  }

  // src/laborCompensation.ts
  function calculateLaborCompensation(input) {
    if (!Number.isFinite(input.serviceMonths) || input.serviceMonths < 0) {
      throw new Error("工作月数 serviceMonths 必须为非负数");
    }
    if (!Number.isFinite(input.avgMonthlyWage12m) || input.avgMonthlyWage12m <= 0) {
      throw new Error("离职前12个月平均工资 avgMonthlyWage12m 必须为正数");
    }
    const fullYears = Math.floor(input.serviceMonths / 12);
    const remMonths = input.serviceMonths % 12;
    const rawN = fullYears + (remMonths === 0 ? 0 : remMonths < 6 ? 0.5 : 1);
    const localAvg = input.localAvgMonthlyWage;
    const threeTimesCap = localAvg && localAvg > 0 ? round2(localAvg * 3) : null;
    const highWageCapApplied = threeTimesCap !== null && input.avgMonthlyWage12m > threeTimesCap;
    const effectiveMonthlyBase = highWageCapApplied ? threeTimesCap : round2(input.avgMonthlyWage12m);
    const countedYearsN = highWageCapApplied ? Math.min(12, rawN) : rawN;
    const baseN = round2(effectiveMonthlyBase * countedYearsN);
    const severanceOrDamagesCny = input.terminationType === "2N" ? round2(baseN * 2) : baseN;
    const noticePayCny = input.terminationType === "N+1" ? round2(input.lastMonthWage ?? input.avgMonthlyWage12m) : 0;
    const unsignedMonths = Math.min(11, Math.max(0, input.unsignedContractMonths ?? 0));
    const doubleWageDiffCny = round2(input.avgMonthlyWage12m * unsignedMonths);
    const dailyWage = input.avgMonthlyWage12m / 21.75;
    const hourlyWage = dailyWage / 8;
    const unusedDays = Math.max(0, input.unusedAnnualLeaveDays ?? 0);
    const annualLeavePayCny = round2(dailyWage * 2 * unusedDays);
    const otWeekday = Math.max(0, input.overtimeHours?.weekday ?? 0) * hourlyWage * 1.5;
    const otWeekend = Math.max(0, input.overtimeHours?.weekend ?? 0) * hourlyWage * 2;
    const otHoliday = Math.max(0, input.overtimeHours?.holiday ?? 0) * hourlyWage * 3;
    const overtimePayCny = round2(otWeekday + otWeekend + otHoliday);
    const totalClaimCny = round2(
      severanceOrDamagesCny + noticePayCny + doubleWageDiffCny + annualLeavePayCny + overtimePayCny
    );
    const legalBasisNotes = [
      `工龄折算 N = ${countedYearsN} 个月（实际在职 ${input.serviceMonths} 个月${highWageCapApplied ? "，触发《劳动合同法》第47条第2款高薪三倍封顶与12年封顶" : ""}）。`,
      input.terminationType === "2N" ? "违法解除赔偿金按《劳动合同法》第87条以经济补偿标准的二倍（2N）计算，不再重复主张代通知金。" : input.terminationType === "N+1" ? "无过失性辞退未提前30日书面通知的，依《劳动合同法》第40条及实施条例第20条按上一月工资标准另行支付1个月代通知金。" : "合法协商解除/经济性裁员等情形按《劳动合同法》第47条支付经济补偿（N）。"
    ];
    if (unsignedMonths > 0) {
      legalBasisNotes.push(`未签书面劳动合同二倍工资差额按《劳动合同法》第82条核算 ${unsignedMonths} 个月（法定上限11个月）。`);
    }
    if (unusedDays > 0) {
      legalBasisNotes.push(`未休年休假按《企业职工带薪年休假实施办法》第10条按日工资（月薪/21.75）的 200% 另行补发（含已发正常工资共 300%）。`);
    }
    const reportMarkdown = [
      `# 劳动争议仲裁赔偿精算表${input.employeeName ? `（${input.employeeName}）` : ""}`,
      "",
      `- **解除/终止类型**：${input.terminationType}`,
      `- **核算工龄 N**：${countedYearsN} 个月（基数：¥${effectiveMonthlyBase.toFixed(2)}/月${highWageCapApplied ? `，已按3倍社平 ¥${threeTimesCap.toFixed(2)} 封顶` : ""}）`,
      "",
      "| 仲裁请求项目 | 法律依据 | 金额（元） |",
      "|--------------|----------|------------|",
      `| ${input.terminationType === "2N" ? "违法解除赔偿金 (2N)" : "经济补偿金 (N)"} | 《劳动合同法》第47/87条 | ${severanceOrDamagesCny.toFixed(2)} |`,
      `| 代通知金 (+1) | 《劳动合同法》第40条 | ${noticePayCny.toFixed(2)} |`,
      `| 未签书面劳动合同二倍工资差额 | 《劳动合同法》第82条 | ${doubleWageDiffCny.toFixed(2)} |`,
      `| 未休法定年休假工资差额 (200%) | 《带薪年休假实施办法》第10条 | ${annualLeavePayCny.toFixed(2)} |`,
      `| 加班费（150%/200%/300%） | 《劳动法》第44条 | ${overtimePayCny.toFixed(2)} |`,
      `| **仲裁主张总额合计** | — | **¥${totalClaimCny.toFixed(2)}** |`,
      "",
      "## 法律依据与核查说明",
      ...legalBasisNotes.map((n) => `- ${n}`)
    ].join("\n");
    return {
      schemaVersion: 1,
      terminationType: input.terminationType,
      countedYearsN,
      effectiveMonthlyBase,
      highWageCapApplied,
      severanceOrDamagesCny,
      noticePayCny,
      doubleWageDiffCny,
      annualLeavePayCny,
      overtimePayCny,
      totalClaimCny,
      legalBasisNotes,
      reportMarkdown,
      disclaimer: "本劳动争议赔偿测算依据全国统一《劳动法》《劳动合同法》规则计算，各地对高薪封顶与二倍工资仲裁时效的司法口径可能存在差异，请结合当地仲裁委/法院实务复核。"
    };
  }

  // src/contractRiskReview.ts
  function reviewContractRedlines(input) {
    const text = String(input.contractText ?? "").trim();
    if (!text) throw new Error("合同文本 contractText 不能为空");
    const findings = [];
    const sentences = text.split(/(?<=[。！？；\n])/).map((s) => s.trim()).filter(Boolean);
    const findExcerpt = (re) => sentences.find((s) => re.test(s)) ?? null;
    const exUnfair = findExcerpt(/最终解释权|概不负责|不承担任何(?:法律)?责任|免除.*(?:故意|重大过失|人身损害)/);
    if (exUnfair) {
      findings.push({
        code: "ART497_INVALID_EXEMPTION",
        severity: "high",
        title: "格式免责条款可能无效或存在重大失衡",
        legalBasis: "《民法典》第497条、第506条",
        matchedExcerpt: exUnfair.slice(0, 100),
        riskExplanation: "“最终解释权”“不承担任何责任”或免除故意/重大过失/人身损害责任的条款依法无效。",
        redlineReplacement: "修改建议：明确限定免责仅适用于不可抗力及非因一方故意或重大过失导致的间接损失，并删除“最终解释权”表述。"
      });
    }
    const exArbLit = findExcerpt(/(?:仲裁.*(?:或者|或).*法院|法院.*(?:或者|或).*仲裁|可向.*仲裁.*也可向.*起诉)/);
    if (exArbLit) {
      findings.push({
        code: "ARB_LIT_CONFLICT",
        severity: "high",
        title: "“或裁或审”导致仲裁条款无效",
        legalBasis: "《最高法仲裁法司法解释》第7条",
        matchedExcerpt: exArbLit.slice(0, 100),
        riskExplanation: "同时约定可申请仲裁又可向法院起诉的，仲裁协议依法无效，易在争议发生时引发管辖权异议拖延诉讼。",
        redlineReplacement: "修改建议：二选一明确约定——“因本合同引起的争议，由【XX仲裁委员会】按其仲裁规则仲裁”或“由【合同签订地/原告住所地】有管辖权的人民法院诉讼解决”。"
      });
    }
    const exUnlimited = findExcerpt(/赔偿.*(?:一切|全部|所有).*(?:直接及间接|间接损失|预期利润|商誉)|承担无限连带/);
    if (exUnlimited) {
      findings.push({
        code: "UNLIMITED_LIABILITY_CAP",
        severity: input.partyRole === "seller-or-vendor" ? "high" : "medium",
        title: "缺乏赔偿责任上限（含间接损失/无限责任敞口）",
        legalBasis: "《民法典》第584条（可预见性规则）",
        matchedExcerpt: exUnlimited.slice(0, 100),
        riskExplanation: "未设置责任封顶且纳入间接/预期利润损失，履约方可能面临远超合同总价的巨额索赔。",
        redlineReplacement: "修改建议：增加责任上限条款——“除因一方故意、重大过失或违反保密/知识产权条款外，任何一方累计赔偿责任不超过本合同项下已支付费用总额的100%，且不包含间接损失。”"
      });
    }
    if (input.contractType === "service-or-tech" && !/知识产权.*归(?:甲方|委托方|双方)|著作权.*归(?:甲方|委托方)/.test(text)) {
      findings.push({
        code: "IP_OWNERSHIP_DEFAULT_TRAP",
        severity: input.partyRole === "buyer-or-client" ? "high" : "medium",
        title: "技术/服务合同未明确约定交付成果知识产权归属",
        legalBasis: "《民法典》第859条、《著作权法》第19条",
        matchedExcerpt: "（全文未检出明确的成果知识产权归属条款）",
        riskExplanation: "未约定归属时，委托开发完成的发明创造专利申请权及委托作品著作权依法默认归受托方享有，委托方付费后可能无法独占权利。",
        redlineReplacement: "修改建议：增补条款——“乙方为履行本合同所创作、开发的全部定制交付成果及其知识产权（含专利申请权、软件著作权等）自产生之日起全部归甲方独占享有。”"
      });
    }
    const exDeemedAccept = findExcerpt(/逾期未(?:提出异议|验收).*视为(?:验收)?合格|视为已验收/);
    if (exDeemedAccept) {
      findings.push({
        code: "DEEMED_ACCEPTANCE_RISK",
        severity: input.partyRole === "buyer-or-client" ? "high" : "low",
        title: "存在“逾期未回复视为验收合格”的默示验收陷阱",
        legalBasis: "《民法典》第621条",
        matchedExcerpt: exDeemedAccept.slice(0, 100),
        riskExplanation: "买方/委托方若因内部审批流程超期未书面异议，将丧失质量瑕疵抗辩权并直接触发付款义务。",
        redlineReplacement: "修改建议：改为“验收应以甲方出具书面《验收合格单》为准；如甲方逾期未验收，乙方应书面催告并给予不少于10个工作日的宽限期”。"
      });
    }
    const exAutoRenew = findExcerpt(/自动续期|自动顺延/);
    if (exAutoRenew) {
      findings.push({
        code: "AUTO_RENEWAL_LOCKIN",
        severity: "medium",
        title: "合同包含自动续期/顺延条款",
        legalBasis: "《民法典》第465条、第562条",
        matchedExcerpt: exAutoRenew.slice(0, 100),
        riskExplanation: "容易因错过提前通知窗口而被迫锁定下一周期费用。",
        redlineReplacement: "修改建议：改为“合同期满自动终止，如需续约须经双方在期满前30日另行签署书面补充协议”。"
      });
    }
    const missingEssentialClauses = [];
    if (!/违约责任|违约金/.test(text)) missingEssentialClauses.push("违约责任与违约金量化条款");
    if (!/争议解决|管辖|仲裁|人民法院/.test(text)) missingEssentialClauses.push("争议解决与管辖条款");
    if (!/送达地址|电子邮箱|通知与送达/.test(text)) missingEssentialClauses.push("司法/履约送达地址确认条款（防失联公告送达拖延）");
    if (!/保密|商业秘密/.test(text)) missingEssentialClauses.push("保密与商业秘密保护条款");
    if (!/不可抗力/.test(text)) missingEssentialClauses.push("不可抗力免责与通知条款");
    const highRiskCount = findings.filter((f) => f.severity === "high").length;
    const mediumRiskCount = findings.filter((f) => f.severity === "medium").length;
    const riskScore = Math.max(0, 100 - highRiskCount * 22 - mediumRiskCount * 10 - missingEssentialClauses.length * 5);
    const lines = [
      `# 合同深度红线审查与修订建议报告：${input.contractTitle}`,
      "",
      `- **审查立场**：${input.partyRole} | **合同类型**：${input.contractType}`,
      `- **合同安全度评分**：**${riskScore} / 100**（高风险 ${highRiskCount} 项，中风险 ${mediumRiskCount} 项，缺失基础条款 ${missingEssentialClauses.length} 项）`,
      "",
      "## 一、风险条款逐项红线审查",
      ...findings.flatMap((f, i) => [
        `### ${i + 1}. [${f.severity.toUpperCase()}] ${f.title}（${f.legalBasis}）`,
        `- **命中原文**：${f.matchedExcerpt}`,
        `- **风险解析**：${f.riskExplanation}`,
        `- **红线修订**：${f.redlineReplacement}`,
        ""
      ])
    ];
    if (missingEssentialClauses.length > 0) {
      lines.push("## 二、建议补充的必备基础条款", ...missingEssentialClauses.map((c) => `- ${c}`));
    }
    return {
      schemaVersion: 1,
      contractTitle: input.contractTitle,
      partyRole: input.partyRole,
      riskScore,
      highRiskCount,
      mediumRiskCount,
      findings,
      missingEssentialClauses,
      reportMarkdown: lines.join("\n"),
      disclaimer: "本合同红线审查报告基于《民法典》及司法解释高频风险规则自动排查，仅供法务与执业律师审阅修订参考，不构成正式法律意见。"
    };
  }

  // src/litigationBudgetAndEvidence.ts
  function calculatePropertyAcceptanceFee(amount) {
    if (amount <= 0) return 50;
    if (amount <= 1e4) return 50;
    if (amount <= 1e5) return round2(amount * 0.025 - 200);
    if (amount <= 2e5) return round2(amount * 0.02 + 300);
    if (amount <= 5e5) return round2(amount * 0.015 + 1300);
    if (amount <= 1e6) return round2(amount * 0.01 + 3800);
    if (amount <= 2e6) return round2(amount * 9e-3 + 4800);
    if (amount <= 5e6) return round2(amount * 8e-3 + 6800);
    if (amount <= 1e7) return round2(amount * 7e-3 + 11800);
    if (amount <= 2e7) return round2(amount * 6e-3 + 21800);
    return round2(amount * 5e-3 + 41800);
  }
  function calculatePreservationFee(amount) {
    if (amount <= 0) return 0;
    if (amount <= 1e3) return 30;
    if (amount <= 1e5) return Math.min(5e3, round2(amount * 0.01 + 20));
    return Math.min(5e3, round2(amount * 5e-3 + 520));
  }
  function calculateEnforcementFee(amount) {
    if (amount <= 0) return 0;
    if (amount <= 1e4) return 50;
    if (amount <= 5e5) return round2(amount * 0.015 - 100);
    if (amount <= 5e6) return round2(amount * 0.01 + 2400);
    if (amount <= 1e7) return round2(amount * 5e-3 + 27400);
    return round2(amount * 1e-3 + 67400);
  }
  function evaluateLitigationBudgetAndEvidence(input) {
    if (!Number.isFinite(input.claimAmountCny) || input.claimAmountCny < 0) {
      throw new Error("标的额 claimAmountCny 必须为非负数");
    }
    const acceptanceFeeFullCny = calculatePropertyAcceptanceFee(input.claimAmountCny);
    const acceptanceFeePayableCny = input.summaryProcedureOrMediation ? round2(acceptanceFeeFullCny / 2) : acceptanceFeeFullCny;
    const preservationFeeCny = input.includePreservation ? calculatePreservationFee(input.preservationAmountCny ?? input.claimAmountCny) : 0;
    const enforcementFeeCny = input.includeEnforcement ? calculateEnforcementFee(input.claimAmountCny) : 0;
    const totalCourtFeesCny = round2(acceptanceFeePayableCny + preservationFeeCny + enforcementFeeCny);
    const evidenceFindings = (input.evidences ?? []).map((ev) => {
      const warnings = [];
      let authenticityRisk = "low";
      if (!ev.hasOriginal) {
        if (ev.category === "electronic" || ev.category === "audio-video") {
          if (!ev.isNotarizedOrBlockchainTimestamped) {
            authenticityRisk = "high";
            warnings.push("电子数据/视听资料无原始载体且未经公证或可信时间戳固定，真实性极易被对方否认（《民诉证据规定》第93-94条）。");
          } else {
            authenticityRisk = "medium";
            warnings.push("已公证/区块链存证，庭审仍需备妥原始存储介质或完整哈希验证链路。");
          }
        } else {
          authenticityRisk = "high";
          warnings.push("仅有复印件而无原件核对，单独不能作为认定案件事实的根据（《民诉证据规定》第90条）。");
        }
      }
      const legalityRisk = ev.obtainedLawfully ? "low" : "high";
      if (!ev.obtainedLawfully) {
        warnings.push("取证程序存在合法性瑕疵（如侵害隐私/窃听窃录），存在被依法排除的风险（《民诉法解释》第106条）。");
      }
      if (!ev.corroboratedByOtherEvidence) {
        warnings.push("属于孤证，缺少银行流水、签收单、聊天记录等其他证据形成完整证据链相互印证。");
      }
      const probativeStrength = legalityRisk === "high" || authenticityRisk === "high" && !ev.corroboratedByOtherEvidence ? "weak" : authenticityRisk === "low" && ev.corroboratedByOtherEvidence ? "strong" : "moderate";
      return {
        evidenceId: ev.evidenceId,
        name: ev.name,
        authenticityRisk,
        legalityRisk,
        probativeStrength,
        warnings
      };
    });
    const evidenceOverallScore = evidenceFindings.length === 0 ? 100 : Math.round(
      evidenceFindings.reduce((acc, f) => acc + (f.probativeStrength === "strong" ? 100 : f.probativeStrength === "moderate" ? 65 : 25), 0) / evidenceFindings.length
    );
    const lines = [
      `# 诉讼成本预算与证据“三性”体检报告：${input.caseTitle}`,
      "",
      "## 一、法定诉讼费用测算（《诉讼费用交纳办法》）",
      `- **诉讼标的额**：¥${round2(input.claimAmountCny).toFixed(2)}`,
      `- **案件受理费（普通程序全额）**：¥${acceptanceFeeFullCny.toFixed(2)}`,
      `- **预计实缴受理费${input.summaryProcedureOrMediation ? "（简易/调解减半）" : ""}**：¥${acceptanceFeePayableCny.toFixed(2)}`,
      `- **财产保全申请费（封顶 ¥5,000）**：¥${preservationFeeCny.toFixed(2)}`,
      `- **强制执行申请费（由被执行人负担预估）**：¥${enforcementFeeCny.toFixed(2)}`,
      `- **法院规费合计参考**：**¥${totalCourtFeesCny.toFixed(2)}**`
    ];
    if (evidenceFindings.length > 0) {
      lines.push(
        "",
        `## 二、证据“三性”（真实性 / 合法性 / 关联性）体检（综合评分：${evidenceOverallScore}/100）`,
        "| 编号 | 证据名称 | 真实性风险 | 合法性风险 | 证明力 | 补强提示 |",
        "|------|----------|------------|------------|--------|----------|",
        ...evidenceFindings.map((f) => `| ${f.evidenceId} | ${f.name} | ${f.authenticityRisk} | ${f.legalityRisk} | ${f.probativeStrength} | ${f.warnings.join("；") || "完整"} |`)
      );
    }
    return {
      schemaVersion: 1,
      caseTitle: input.caseTitle,
      claimAmountCny: round2(input.claimAmountCny),
      acceptanceFeeFullCny,
      acceptanceFeePayableCny,
      preservationFeeCny,
      enforcementFeeCny,
      totalCourtFeesCny,
      evidenceFindings,
      evidenceOverallScore,
      reportMarkdown: lines.join("\n"),
      disclaimer: "本诉讼费用按国务院《诉讼费用交纳办法》标准公式测算，实际预交金额以受案法院缴费通知书为准；证据三性体检仅供庭前质证准备，不构成司法采信结论。"
    };
  }

  // src/engine.ts
  var ROLE_PACK2 = role_pack_default;
  function documentsOf(input) {
    const documents = required2(input.documents, "documents");
    if (!Array.isArray(documents) || !documents.length) throw new Error("材料合成至少需要一份已由宿主解析和固化的 documents 项");
    return documents;
  }
  function unavailableCaseLaw(profile, searchedAt, warning) {
    return {
      profile,
      libraryVersion: "unavailable",
      searchedAt,
      guidingCases: [],
      extendedCases: [],
      excluded: [],
      argumentMatrix: [],
      warnings: [warning]
    };
  }
  function searchFromIndex(matter, caseIndex, searchedAt) {
    const profile = buildCaseResearchProfile(matter);
    if (!caseIndex) return unavailableCaseLaw(profile, searchedAt, "未提供已验证案例索引，未执行类案检索；宿主须加载当前索引或包内只读 seed-v1.json。");
    const errors = validateCaseLawIndex(caseIndex);
    if (errors.length) return unavailableCaseLaw(profile, searchedAt, `案例索引无效，未执行类案检索：${errors.join("；")}`);
    const result = searchCaseLaw(profile, caseIndex.cases, caseIndex.libraryVersion, searchedAt, matter);
    result.warnings.unshift("案例库为版本化索引，不代表已穷尽所有案例或所有法院裁判。");
    return result;
  }
  function intakeSummary(result) {
    const { matter, pleading, caseLaw } = result;
    return `已受理 ${matter.sources.length} 份材料：识别 ${matter.facts.length} 项事实、${matter.contradictions.length} 项矛盾或口径差异、${matter.missingItems.length} 项待补充事项${result.rejectedSources?.length ? `；${result.rejectedSources.length} 份材料未能解析并已进入复核` : ""}。要素式起诉状已自动填写 ${pleading.fields.filter((field2) => field2.status === "filled" || field2.status === "needs-review").length}/${pleading.fields.length} 个栏目；仍有 ${pleading.issues.filter((issue2) => issue2.severity === "error").length} 项错误级 QA 和 ${pleading.issues.filter((issue2) => issue2.severity === "review").length} 项复核事项。指导案例 ${caseLaw?.guidingCases.length ?? 0} 个，扩展案例 ${caseLaw?.extendedCases.length ?? 0} 个。`;
  }
  function finalizeIntakeResult(base) {
    const summarized = { ...base, summary: intakeSummary(base) };
    const issues = legalCurrentReviewIssues(summarized);
    const withReview = { ...summarized, issues, reviewSummary: legalReviewSummary(summarized, issues) };
    return { ...withReview, sourceFingerprint: fingerprintLegalIntakeResult(withReview) };
  }
  function elementPleadingArtifactRequest(pleading) {
    return {
      id: "element-pleading-docx",
      name: "买卖合同纠纷要素式起诉状.docx",
      format: "docx",
      renderer: "official-docx-template",
      status: HOST_REQUIRED2,
      templateResourcePath: "resources/legal-forms/sale-contract/complaint-template.docx",
      templateData: pleadingTemplateData(pleading),
      payload: { pleading }
    };
  }
  function intakeArtifactRequests(result) {
    const { matter, pleading, caseLaw } = result;
    const claimant = matter.parties.find((party) => party.id === "buyer")?.name.value ?? "【原告待补充】";
    const respondent = matter.parties.find((party) => party.id === "seller")?.name.value ?? "【被告待补充】";
    const draftInput = {
      matterName: matter.title,
      claimant,
      respondent,
      court: "",
      kind: "evidence-list",
      issues: matter.issues,
      evidence: matter.evidence,
      authorities: matter.authorities,
      ...matter.loss ? { loss: matter.loss } : {},
      ...matter.lossClaim ? { lossScenarioId: matter.lossClaim.scenarioId } : {}
    };
    const evidenceWork = createLegalWorkPackage(draftInput);
    return [
      elementPleadingArtifactRequest(pleading),
      { id: "calculation-xlsx", name: "诉讼请求计算明细.xlsx", format: "xlsx", renderer: "markdown-table-xlsx", status: HOST_REQUIRED2, content: calculationMarkdown(result) },
      { id: "evidence-list-docx", name: "证据清单.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: evidenceWork.markdown, draftInput },
      { id: "missing-items-docx", name: "缺失与待确认事项.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: missingItemsMarkdown(result) },
      { id: "field-source-json", name: "字段来源对照表.json", format: "json", renderer: "json-file", status: HOST_REQUIRED2, content: JSON.stringify({ matter, pleading }, null, 2) },
      { id: "matter-docx", name: "案件材料整理底稿.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: matterMarkdown(result) },
      ...caseLaw ? [{ id: "case-law-docx", name: "类案检索与裁判规则核查报告.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: caseLawReportMarkdown(caseLaw) }] : []
    ];
  }
  function classifyDocuments(input) {
    const documents = required2(input.documents, "documents");
    if (!Array.isArray(documents)) throw new Error("材料分类需要 documents 数组");
    const classified = documents.map((document) => ({
      ...document,
      kind: document.kind === "web-evidence" || document.kind === "web-legal-authority" ? document.kind : classifyLegalDocument(document.name, document.text, document.extractionKind)
    }));
    return { output: { ...input, documents: classified }, checkpoint: { documents: classified } };
  }
  function buildIntake(input) {
    const documents = documentsOf(input);
    const overrides = input.overrides ?? [];
    const lossClaim = input.lossClaim ?? void 0;
    const matter = synthesizeMatter(documents, input.matterName, overrides, lossClaim);
    if (Array.isArray(input.verifiedAuthorities)) {
      const verified = new Map(input.verifiedAuthorities.map((authority) => [authority.id, authority]));
      matter.authorities = matter.authorities.map((authority) => verified.get(authority.id) ?? authority);
    }
    const analysis = buildCaseAnalysis(matter.issues, matter.evidence);
    const pleading = fillElementPleading(matter);
    const searchedAt = typeof input.searchedAt === "number" && Number.isFinite(input.searchedAt) ? input.searchedAt : 0;
    const caseLaw = searchFromIndex(matter, input.caseIndex, searchedAt);
    const revision = Number.isSafeInteger(input.revision) && input.revision > 0 ? input.revision : 1;
    const lineageId = typeof input.lineageId === "string" && input.lineageId ? input.lineageId : "matter-local-v1";
    const base = {
      matter,
      pleading,
      caseLaw,
      artifacts: [],
      ...Array.isArray(input.rejectedSources) ? { rejectedSources: input.rejectedSources } : {},
      ...Array.isArray(input.reviewDecisions) ? { reviewDecisions: input.reviewDecisions } : {},
      ...Array.isArray(input.deliveries) ? { deliveries: input.deliveries } : {},
      ...overrides.length ? { overrides } : {},
      lineageId,
      revision,
      summary: ""
    };
    const result = finalizeIntakeResult(base);
    const artifactRequests = intakeArtifactRequests(result);
    return {
      output: {
        result,
        analysis,
        reviewEntries: legalHomeReviewEntries(result),
        reports: {
          matter: matterMarkdown(result),
          analysis: analysisToMarkdown(analysis),
          calculation: calculationMarkdown(result),
          caseLaw: caseLawReportMarkdown(caseLaw)
        },
        artifactRequests,
        artifactStatus: HOST_REQUIRED2,
        notice: "artifactRequests 仅为宿主导出指令；引擎未创建 DOCX/XLSX/PDF/ZIP，也未登记证据库或发布任务成果。"
      },
      checkpoint: {
        schemaVersion: 1,
        documents,
        overrides,
        result,
        lineageId,
        revision,
        searchedAt,
        ...matter.lossClaim ? { lossClaim: matter.lossClaim } : {},
        ...matter.loss ? { loss: matter.loss } : {},
        ...input.caseIndex ? { caseIndex: input.caseIndex } : {},
        ...Array.isArray(input.verifiedAuthorities) ? { verifiedAuthorities: input.verifiedAuthorities } : {},
        ...Array.isArray(input.rejectedSources) ? { rejectedSources: input.rejectedSources } : {},
        ...Array.isArray(result.reviewDecisions) ? { reviewDecisions: result.reviewDecisions } : {},
        ...Array.isArray(result.deliveries) ? { deliveries: result.deliveries } : {},
        ...typeof input.revisionOfTaskId === "string" ? { revisionOfTaskId: input.revisionOfTaskId } : {}
      },
      warnings: [...caseLaw.warnings, "真实文件导出、任务账本、授权和证据库登记仍需通用宿主执行。"]
    };
  }
  function preflightIntake(input) {
    const built = buildIntake(input);
    return {
      ...built,
      output: {
        ...built.output,
        preflightOnly: true,
        preflightNotice: "受理预检仅固化并分析已授权材料；尚未完成官方法条与类案核验，不生成文书、证据登记或发布成果。"
      },
      warnings: [...built.warnings ?? [], "当前仅为受理预检，不是法律意见、复核完成或交付许可。"]
    };
  }
  function reviseIntake(input, rawCheckpoint) {
    const parentResult = rawCheckpoint?.result;
    if (parentResult && input.expectedSourceFingerprint !== void 0 && fingerprintLegalIntakeResult(parentResult) !== input.expectedSourceFingerprint) throw new Error("来源案件已变化，请基于最新修订重新创建修订");
    const documents = documentsOf({ documents: input.documents ?? rawCheckpoint?.documents ?? parentResult?.matter.sources });
    const current2 = rawCheckpoint?.overrides ?? parentResult?.overrides ?? input.currentOverrides ?? rawCheckpoint?.currentOverrides ?? [];
    const hasLossClaimRevision = Object.prototype.hasOwnProperty.call(input, "lossClaim") && input.lossClaim !== void 0;
    const requested = input.overrides === void 0 ? [] : input.overrides;
    if (!Array.isArray(requested)) throw new Error("overrides 必须是数组；loss-only 修订可以省略该字段");
    if (!requested.length && !hasLossClaimRevision) throw new Error("完全空修订不被允许：请提供字段 overrides 或 lossClaim（null 表示撤销）");
    const inheritedLossClaim = rawCheckpoint?.lossClaim ?? parentResult?.matter.lossClaim;
    const revisedLossClaim = hasLossClaimRevision ? input.lossClaim : inheritedLossClaim;
    if (hasLossClaimRevision && !requested.length && (revisedLossClaim === null && inheritedLossClaim === void 0 || revisedLossClaim !== null && revisedLossClaim !== void 0 && stableStringify(revisedLossClaim) === stableStringify(inheritedLossClaim))) {
      throw new Error("lossClaim 未发生变化");
    }
    const defaultCreatedAt = typeof input.createdAt === "number" && Number.isFinite(input.createdAt) ? input.createdAt : 0;
    const parentRevision = Number.isSafeInteger(rawCheckpoint?.revision) && Number(rawCheckpoint?.revision) > 0 ? Number(rawCheckpoint?.revision) : Number.isSafeInteger(parentResult?.revision) && Number(parentResult?.revision) > 0 ? Number(parentResult?.revision) : 0;
    const expectedRevision = parentRevision > 0 ? parentRevision + 1 : 2;
    const revision = Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : expectedRevision;
    if (revision !== expectedRevision) throw new Error(`修订 revision 必须严格递增为 ${expectedRevision}`);
    let activeIndex = 0;
    const added = createLegalFieldOverrides(documents, current2, requested, () => {
      const digest = sha256Hex(stableStringify({ current: current2, requested, index: activeIndex }));
      return `override-${digest.slice(0, 24)}`;
    }, () => {
      const candidate = requested[activeIndex]?.createdAt;
      activeIndex += 1;
      return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : defaultCreatedAt;
    });
    const next = buildIntake({
      ...rawCheckpoint,
      ...input,
      documents,
      overrides: [...current2, ...added],
      lossClaim: revisedLossClaim,
      revision,
      revisionOfTaskId: input.revisionOfTaskId,
      reviewDecisions: input.reviewDecisions ?? rawCheckpoint?.reviewDecisions ?? parentResult?.reviewDecisions ?? [],
      deliveries: input.deliveries ?? rawCheckpoint?.deliveries ?? parentResult?.deliveries ?? [],
      verifiedAuthorities: input.verifiedAuthorities ?? rawCheckpoint?.verifiedAuthorities ?? parentResult?.matter.authorities,
      caseIndex: input.caseIndex ?? rawCheckpoint?.caseIndex,
      searchedAt: input.searchedAt ?? rawCheckpoint?.searchedAt,
      rejectedSources: input.rejectedSources ?? rawCheckpoint?.rejectedSources ?? parentResult?.rejectedSources ?? []
    });
    const checkpoint2 = next.checkpoint;
    checkpoint2.previousOverrides = current2;
    checkpoint2.currentOverrides = [...current2, ...added];
    checkpoint2.addedOverrides = added;
    return { ...next, warnings: [...next.warnings ?? [], `已从 v${parentRevision || revision - 1} 创建 v${revision}；历史复核决定不批准当前 revision。`, "已保留 previousValue、reason、createdAt 和全部历史 overrides；原始材料文本未修改。"] };
  }
  function applyReview(input, rawCheckpoint) {
    const current2 = required2(input.result ?? rawCheckpoint?.result, "result");
    const currentRevision = Number.isSafeInteger(current2.revision) && Number(current2.revision) > 0 ? Number(current2.revision) : 1;
    const actualSourceFingerprint = fingerprintLegalIntakeResult(current2);
    if (input.expectedSourceFingerprint !== void 0 && input.expectedSourceFingerprint !== actualSourceFingerprint) throw new Error("来源案件已变化，请基于最新修订重新复核");
    const issues = legalCurrentReviewIssues(current2);
    const byId = new Map(issues.map((issue2) => [issue2.id, issue2]));
    let decisions;
    if (Array.isArray(input.decisions)) {
      decisions = input.decisions;
    } else {
      const itemIds2 = [...new Set(required2(input.itemIds, "itemIds").filter((id) => typeof id === "string" && Boolean(id.trim())).map((id) => id.trim()))];
      decisions = itemIds2.map((itemId2) => {
        const issue2 = byId.get(itemId2);
        if (!issue2) throw new Error(`复核事项在当前 revision 中不存在：${itemId2}`);
        return {
          issueId: itemId2,
          fingerprint: issue2.fingerprint,
          issueRevision: currentRevision,
          decision: input.decision,
          reviewer: input.reviewer,
          reason: input.reason,
          decidedAt: input.decidedAt
        };
      });
    }
    if (!decisions.length || decisions.length > 200) throw new Error("复核事项、决定或理由无效");
    const existing = current2.reviewDecisions ?? [];
    const alreadyDecided = new Set(existing.filter((item) => item.revision === currentRevision).map((item) => item.itemId));
    const inputIds = /* @__PURE__ */ new Set();
    for (const decision of decisions) {
      const issue2 = byId.get(decision.issueId);
      const reviewer = typeof decision.reviewer === "string" ? decision.reviewer.trim() : "";
      const reason = typeof decision.reason === "string" ? decision.reason.trim() : "";
      if (!issue2 || decision.issueRevision !== currentRevision || issue2.revision !== currentRevision || decision.fingerprint !== issue2.fingerprint) {
        throw new Error(`复核决定与当前 revision 或 fingerprint 不匹配：${String(decision.issueId)}`);
      }
      if (issue2.resolution !== "review") throw new Error(`该事项必须修订，不能通过复核决定消除：${issue2.id}`);
      if (!["reviewed", "rejected"].includes(decision.decision) || !reviewer || reviewer.length > 200 || !reason || reason.length > 500 || !Number.isSafeInteger(decision.decidedAt) || decision.decidedAt < 0) throw new Error("复核事项、决定、复核人、理由或时间无效");
      if (inputIds.has(issue2.id) || alreadyDecided.has(issue2.id)) throw new Error(`复核事项已有当前 revision 的不可变决定：${issue2.id}`);
      inputIds.add(issue2.id);
    }
    const added = decisions.map((decision) => ({
      itemId: decision.issueId,
      fingerprint: decision.fingerprint,
      decision: decision.decision,
      reviewer: decision.reviewer.trim(),
      reason: decision.reason.trim(),
      decidedAt: decision.decidedAt,
      revision: currentRevision
    }));
    const nextBase = { ...current2, reviewDecisions: [...existing, ...added] };
    const nextIssues = legalCurrentReviewIssues(nextBase);
    const withReview = { ...nextBase, issues: nextIssues, reviewSummary: legalReviewSummary(nextBase, nextIssues) };
    const result = { ...withReview, sourceFingerprint: fingerprintLegalIntakeResult(withReview) };
    const itemIds = added.map((item) => item.itemId);
    return {
      output: { result, reviewEntries: legalHomeReviewEntries(result), decidedItemIds: itemIds },
      checkpoint: {
        schemaVersion: 1,
        documents: current2.matter.sources,
        overrides: current2.overrides ?? [],
        result,
        lineageId: current2.lineageId,
        revision: currentRevision,
        reviewDecisions: result.reviewDecisions,
        sourceFingerprint: result.sourceFingerprint,
        ...current2.matter.lossClaim ? { lossClaim: current2.matter.lossClaim } : {},
        ...current2.matter.loss ? { loss: current2.matter.loss } : {},
        ...input.caseIndex ?? rawCheckpoint?.caseIndex ? { caseIndex: input.caseIndex ?? rawCheckpoint?.caseIndex } : {},
        ...input.verifiedAuthorities ?? rawCheckpoint?.verifiedAuthorities ? { verifiedAuthorities: input.verifiedAuthorities ?? rawCheckpoint?.verifiedAuthorities } : {},
        ...(input.searchedAt ?? rawCheckpoint?.searchedAt) !== void 0 ? { searchedAt: input.searchedAt ?? rawCheckpoint?.searchedAt } : {},
        ...result.rejectedSources ? { rejectedSources: result.rejectedSources } : {},
        ...result.deliveries ? { deliveries: result.deliveries } : {}
      }
    };
  }
  function hearing(input) {
    const result = input.result;
    const matter = required2(input.matter ?? result?.matter, "matter");
    if (result && input.expectedSourceFingerprint && fingerprintLegalIntakeResult(result) !== input.expectedSourceFingerprint) throw new Error("来源案件已变化，请基于最新修订重新生成开庭准备");
    const analysis = input.analysis ?? buildCaseAnalysis(matter.issues, matter.evidence);
    const plan = buildHearingPlan(matter, analysis, input.caseLaw ?? result?.caseLaw);
    const speeches = [buildHearingSpeech(plan, "claimant"), buildHearingSpeech(plan, "respondent")];
    const qa = validateHearingPackage(plan, speeches);
    const reports = {
      strategy: hearingStrategyToMarkdown(plan),
      claimantSpeech: hearingSpeechToMarkdown(speeches[0]),
      respondentSpeech: hearingSpeechToMarkdown(speeches[1])
    };
    const sourceFingerprint = result ? fingerprintLegalIntakeResult(result) : input.expectedSourceFingerprint;
    const payload = { schemaVersion: 1, generatorVersion: "lawyer-cn-pack-1.13.0", documentStatus: "internal-working-draft", sourceFingerprint, plan, speeches, qa };
    const artifactRequests = [
      { id: "hearing-strategy", name: "开庭策略.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: reports.strategy },
      { id: "hearing-claimant", name: "原告代理词（工作稿）.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: reports.claimantSpeech },
      { id: "hearing-respondent", name: "被告代理词（工作稿）.docx", format: "docx", renderer: "markdown-docx", status: HOST_REQUIRED2, content: reports.respondentSpeech },
      { id: "hearing-reading", name: "开庭准备（阅读版）.pdf", format: "pdf", renderer: "markdown-pdf", status: HOST_REQUIRED2, content: [reports.strategy, reports.claimantSpeech, reports.respondentSpeech].join("\n\n---\n\n") },
      { id: "hearing-qa", name: "开庭准备来源与QA.json", format: "json", renderer: "json-file", status: HOST_REQUIRED2, content: JSON.stringify(payload, null, 2), payload }
    ];
    return {
      output: { plan, speeches, qa, reports, artifactRequests, artifactStatus: HOST_REQUIRED2, sourceFingerprint },
      checkpoint: { schemaVersion: 1, plan, speeches, sourceFingerprint },
      warnings: ["开庭成果为内部工作稿；真实文件发布、来源任务绑定和交付关联由宿主完成。"]
    };
  }
  function caseLawSearch(input) {
    const matter = input.matter;
    const profile = input.profile ?? (matter ? buildCaseResearchProfile(matter) : void 0);
    if (!profile) throw new Error("类案排序需要 matter 或 profile");
    const caseIndex = required2(input.caseIndex, "caseIndex");
    const errors = validateCaseLawIndex(caseIndex);
    if (errors.length) throw new Error(`案例索引无效：${errors.join("；")}`);
    const searchedAt = typeof input.searchedAt === "number" && Number.isFinite(input.searchedAt) ? input.searchedAt : 0;
    const result = searchCaseLaw(profile, caseIndex.cases, caseIndex.libraryVersion, searchedAt, matter);
    return { output: { result, report: caseLawReportMarkdown(result), artifactStatus: HOST_REQUIRED2 }, checkpoint: { caseIndex, result } };
  }
  function deliveryPreflight(input, rawCheckpoint) {
    const result = input.result ?? rawCheckpoint?.result;
    if (!result) throw new Error("交付预检需要当前来源案件结果");
    const actualFingerprint = fingerprintLegalIntakeResult(result);
    if (input.expectedSourceFingerprint && actualFingerprint !== input.expectedSourceFingerprint) throw new Error("来源案件已变化，请基于最新修订重新生成交付计划");
    if (input.mode !== void 0 && input.mode !== "draft" && input.mode !== "final") throw new Error("交付 mode 必须是 draft 或 final");
    const mode = input.mode ?? "draft";
    const readiness = mode === "final" ? assertLegalFinalDelivery(result) : legalDeliveryReadiness(result);
    const preflight = {
      mode,
      readyForFinalDelivery: readiness.readyForFinalDelivery,
      reviewSummary: readiness.reviewSummary,
      unverifiedAuthorityIds: readiness.unverifiedAuthorities.map((authority) => authority.id),
      lossErrors: readiness.lossErrors,
      ...readiness.selectedLossScenario ? { lossScenario: readiness.selectedLossScenario } : {}
    };
    return {
      output: { ...input, result, sourceFingerprint: actualFingerprint, preflight },
      checkpoint: { ...rawCheckpoint, result, sourceFingerprint: actualFingerprint, preflight }
    };
  }
  function deliveryPlan2(input, rawCheckpoint) {
    const result = input.result ?? rawCheckpoint?.result;
    const actualFingerprint = result ? fingerprintLegalIntakeResult(result) : input.sourceFingerprint;
    if (input.expectedSourceFingerprint && actualFingerprint !== input.expectedSourceFingerprint) throw new Error("来源案件已变化，请基于最新修订重新生成交付计划");
    if (typeof actualFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(actualFingerprint)) throw new Error("交付计划需要可复核的 sourceFingerprint 或 result");
    const artifacts = input.artifacts ?? [];
    const kinds = /* @__PURE__ */ new Set(["source-material", "work-product", "reading-copy", "assembly", "manifest"]);
    if (artifacts.some((artifact) => !artifact || typeof artifact.id !== "string" || !artifact.id || !kinds.has(artifact.kind) || typeof artifact.relativePath !== "string" || !artifact.relativePath || typeof artifact.name !== "string" || !artifact.name || typeof artifact.path !== "string" || !artifact.path || typeof artifact.type !== "string" || !artifact.type || !Number.isSafeInteger(artifact.size) || artifact.size < 0 || !/^[a-f0-9]{64}$/.test(artifact.sha256))) {
      throw new Error("交付 manifest 只接受宿主根据真实文件生成的完整 LegalDeliveryArtifact");
    }
    const revision = Number.isSafeInteger(result?.revision) && Number(result?.revision) > 0 ? Number(result?.revision) : Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : 1;
    const lineageId = required2(input.lineageId ?? result?.lineageId, "lineageId");
    if (input.mode !== void 0 && input.mode !== "draft" && input.mode !== "final") throw new Error("交付 mode 必须是 draft 或 final");
    const mode = input.mode ?? "draft";
    if (mode === "final" && !result) throw new Error("正式交付需要当前来源案件结果");
    const readiness = result ? mode === "final" ? assertLegalFinalDelivery(result) : legalDeliveryReadiness(result) : void 0;
    const selectedLossScenario = result ? selectLossScenario(result.matter.loss, result.matter.lossClaim?.scenarioId) : void 0;
    const manifest = {
      schemaVersion: 1,
      generationId: required2(input.generationId, "generationId"),
      ...typeof input.matterId === "string" ? { matterId: input.matterId } : {},
      sourceTaskId: required2(input.sourceTaskId, "sourceTaskId"),
      lineageId,
      revision,
      createdAt: typeof input.createdAt === "number" && Number.isFinite(input.createdAt) ? input.createdAt : 0,
      sourceFingerprint: actualFingerprint,
      ...typeof input.hearingTaskId === "string" ? { hearingTaskId: input.hearingTaskId } : {},
      generatorVersion: "lawyer-cn-pack-1.13.0",
      mode,
      testDraft: false,
      readyForFinalDelivery: readiness?.readyForFinalDelivery ?? false,
      ...selectedLossScenario ? { lossScenarioId: selectedLossScenario.id, claimedAmount: selectedLossScenario.total, lossCurrency: result?.matter.loss?.currency } : {},
      artifacts,
      warnings: [
        mode === "final" ? "正式交付：当前 revision 复核与法律依据精确核验门禁已通过；仍不表示已向法院、客户或第三方提交。" : "工作草稿：可能仍有未决复核或待核验依据，不得冒充正式交付。",
        ...selectedLossScenario ? [`当前损失口径：${selectedLossScenario.name}，用户主张及材料支持暂计 ${selectedLossScenario.total} ${result?.matter.loss?.currency ?? ""}；不代表法院支持金额或已递交。`] : [],
        "阅读版不替代原始工作成果或证据原件",
        "发布前必须由宿主复核真实文件哈希、连续页码和 ZIP；未决复核不会因组包自动批准。"
      ]
    };
    return {
      output: {
        ...input,
        result,
        manifest,
        publication: {
          status: HOST_REQUIRED2,
          operations: ["recheck-source-fingerprint", "verify-real-artifact-hashes", "verify-pdf-page-map", "write-manifest-exclusive", "create-and-verify-zip", "append-delivery-record"]
        },
        notice: "delivery.plan 不是交付成功记录；只有 delivery.publish 返回的 record 才能进入 deliveries 历史。"
      },
      checkpoint: {
        schemaVersion: 1,
        documents: result?.matter.sources ?? input.documents ?? [],
        overrides: result?.overrides ?? input.currentOverrides ?? [],
        result,
        lineageId,
        revision,
        sourceFingerprint: actualFingerprint,
        generationId: manifest.generationId,
        ...result?.matter.lossClaim ? { lossClaim: result.matter.lossClaim } : {},
        ...result?.matter.loss ? { loss: result.matter.loss } : {},
        ...input.caseIndex ? { caseIndex: input.caseIndex } : {},
        ...input.verifiedAuthorities ? { verifiedAuthorities: input.verifiedAuthorities } : {},
        ...input.searchedAt !== void 0 ? { searchedAt: input.searchedAt } : {}
      }
    };
  }
  var pleadingDeps = {
    buildIntake,
    finalizeIntakeResult,
    elementPleadingArtifactRequest
  };
  function dispatch(rawInput, rawCheckpoint) {
    const input = rawInput ?? {};
    const action = input.action;
    switch (action) {
      case "intake.classify":
        return { output: { kind: classifyLegalDocument(required2(input.name, "name"), required2(input.text, "text"), required2(input.extractionKind, "extractionKind")) } };
      case "intake.classify-many":
        return classifyDocuments(input);
      case "intake-preflight":
        return preflightIntake(input);
      case "intake.synthesize":
      case "intake.synthesize-verified":
        return buildIntake(input);
      case "intake.revise":
        return reviseIntake(input, rawCheckpoint);
      case "review.apply":
        return applyReview(input, rawCheckpoint);
      case "post-decision.reconcile":
        return postDecisionRun(input);
      case "post-decision.review":
        return applyPostDecisionReview(input, rawCheckpoint);
      case "post-decision.revise":
        return revisePostDecision(input, rawCheckpoint);
      case "post-decision.delivery":
        return postDecisionDelivery(input, rawCheckpoint);
      case "post-decision.sensitive-detail":
        return postDecisionSensitiveDetail(input, rawCheckpoint);
      case "post-decision.record-publication":
      case "post-decision.record-sensitive-publication":
        return recordPostDecisionPublication(input, rawCheckpoint);
      case "contract-disposition.run":
        return runContractDisposition(input);
      case "contract-disposition.review":
        return applyContractDispositionReview(input, rawCheckpoint);
      case "contract-disposition.revise":
        return reviseContractDisposition(input, rawCheckpoint);
      case "contract-disposition.deliver":
        return deliverContractDisposition(input, rawCheckpoint);
      case "contract-disposition.record-publication":
        return recordContractDispositionPublication(input, rawCheckpoint);
      case "pro.analyze": {
        const analysis = buildCaseAnalysis(required2(input.issues, "issues"), input.evidence ?? []);
        return { output: { analysis, markdown: analysisToMarkdown(analysis) } };
      }
      case "pro.calculate-loss": {
        const result = calculateLoss(required2(input.loss ?? input, "loss"));
        return { output: { result, markdown: lossToMarkdown(result) } };
      }
      case "pro.deadline":
        return { output: { result: computeDeadline(required2(input.deadline ?? input, "deadline")) } };
      case "pro.playbook":
        return { output: { assessment: assessContractPlaybook(required2(input.playbookId, "playbookId"), required2(input.diff, "diff")) } };
      case "pro.verify-authority":
        return { output: { authority: verifyAuthorityText(required2(input.authority, "authority"), required2(input.snapshot, "snapshot")) } };
      case "pro.draft":
        return { output: { work: createLegalWorkPackage(required2(input.draft ?? input, "draft")), artifactStatus: HOST_REQUIRED2 } };
      case "pro.statute-deadlines":
        return { output: calculateStatuteAndDeadlines(required2(input.statute ?? input, "statute")) };
      case "pro.damages-interest":
        return { output: calculateDamagesAndInterest(required2(input.damages ?? input, "damages")) };
      case "pro.labor-compensation":
        return { output: calculateLaborCompensation(required2(input.labor ?? input, "labor")) };
      case "pro.contract-redlines":
        return { output: reviewContractRedlines(required2(input.contract ?? input, "contract")) };
      case "pro.litigation-budget-evidence":
        return { output: evaluateLitigationBudgetAndEvidence(required2(input.litigation ?? input, "litigation")) };
      case "pro.contract-playbook-matrix": {
        const ovEnv = input.__rulepackOverlay && typeof input.__rulepackOverlay === "object" ? input.__rulepackOverlay : void 0;
        const ov = ovEnv && ovEnv.payload && typeof ovEnv.payload === "object" ? ovEnv.payload : void 0;
        const mergedOv = ovEnv ? { ...ov ?? {}, policyVersion: typeof ovEnv.policyVersion === "string" ? ovEnv.policyVersion : ov?.policyVersion } : void 0;
        return { output: evaluateDualStancePlaybook(required2(input.playbook ?? input, "playbook"), mergedOv) };
      }
      case "pro.multi-contract-conflicts":
        return { output: analyzeMultiContractConflicts(required2(input.contracts ?? input, "contracts")) };
      case "pro.lpr-standards": {
        const ovEnv = input.__rulepackOverlay && typeof input.__rulepackOverlay === "object" ? input.__rulepackOverlay : void 0;
        const ov = ovEnv && ovEnv.payload && typeof ovEnv.payload === "object" ? ovEnv.payload : void 0;
        const mergedOv = ovEnv ? { ...ov ?? {}, policyVersion: typeof ovEnv.policyVersion === "string" ? ovEnv.policyVersion : ov?.policyVersion } : void 0;
        return { output: lookupLegalStandards(mergedOv) };
      }
      case "pro.fact-timeline":
        return { output: buildFactTimelineSvg({ title: typeof input.title === "string" ? input.title : void 0, events: required2(input.events ?? input, "events") }) };
      case "pro.citation-audit":
        return { output: auditRepealedStatutesAndCitations(String(input.text ?? "")) };
      case "pro.enforcement-waterfall":
        return { output: calculateEnforcementWaterfall(required2(input.waterfall ?? input, "waterfall")) };
      case "pro.proof-matrix":
        return { output: buildProofElementMatrix(required2(input.elements ?? input, "elements")) };
      case "pleading.fill":
        return fillPleading(input, rawCheckpoint, pleadingDeps);
      case "pleading.record-publication":
        return recordPleadingPublication(input, rawCheckpoint, pleadingDeps);
      case "case-law.search":
        return caseLawSearch(input);
      case "case-law.refresh-merge": {
        const existing = required2(input.caseIndex, "caseIndex");
        const captures = required2(input.captures, "captures");
        const refreshed = captures.map(({ id, capture }) => {
          const seed = existing.cases.find((item) => item.id === id);
          if (!seed) throw new Error(`案例快照没有对应种子：${id}`);
          return buildOfficialCaseRefresh(seed, capture);
        });
        return { output: mergeRefreshedIndex(existing, refreshed, required2(input.libraryVersion, "libraryVersion"), typeof input.updatedAt === "number" ? input.updatedAt : 0) };
      }
      case "hearing.build":
        return hearing(input);
      case "delivery.fingerprint":
        return { output: { sourceFingerprint: fingerprintLegalIntakeResult(required2(input.result, "result"), input.additionalInput) } };
      case "delivery-preflight":
        return deliveryPreflight(input, rawCheckpoint);
      case "delivery.plan":
        return deliveryPlan2(input, rawCheckpoint);
      case "matters.summary":
        return { output: lawyerMatterWorkspaceData({ matterId: required2(input.matterId, "matterId"), tasks: input.tasks ?? [] }) };
      case "role.check":
        return { output: runRolePackCheck(ROLE_PACK2, required2(input.checkId, "checkId"), input.input) };
      case "role.eval":
        return { output: runRolePackTests(ROLE_PACK2, typeof input.testedAt === "number" ? input.testedAt : 0) };
      default:
        throw new Error(`不支持的 lawyer-cn engine action：${String(action)}。支持材料合成/修订、分析、金额/期限、类案、开庭、复核、报告数据、角色 eval 和交付计划。`);
    }
  }
  function run(rawInput, _rawCheckpoint) {
    return JSON.parse(JSON.stringify(dispatch(rawInput, _rawCheckpoint)));
  }
  globalThis.run = run;
})();
