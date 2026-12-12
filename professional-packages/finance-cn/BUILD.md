# finance-cn 1.12.0 独立源码包构建与宿主接口

本目录是独立的 `finance-cn` 专业包源码，不引用应用的 `src/**`、`electron/**` 或共享模块。运行时唯一外部算法依赖是 `decimal.js`，构建时内联进 QuickJS 入口。纯对账与期末结账都在本包内完成，不读取另一职业包源码。

## 独立构建

要求 Node.js 20+ 与 npm。在本目录执行：

```bash
npm install
npm run check
```

`check` 依次执行 TypeScript、构建、纯引擎、清单和构建后 QuickJS 测试。产物：

- `dist/engine.js`：无 import/require 的 ES2020 IIFE，可由 QuickJS 直接同步求值。
- `dist/finance-cn.manifest.json`：供发布工具使用的清单副本。
- `rules/structural-close-policy.json`：仅用于验证语义门禁的结构性测试资源，**不是官方会计准则或当前生产规则**。
- `pack.json`：从 `role-pack-source.ts`、`workspace.ts` 和 `executions.ts` 生成声明，写入引擎与规则资源的真实字节数和 SHA-256。

本步骤不签名、不安装、不发布。签名归档必须与 `manifest.files` 精确一致；开发签名、目录导入和正式生产发布是不同边界。

## 1.8.0 草稿与识别边界

- `UNVERIFIED_MATERIAL` 只表示材料未验真，不替代结构或算术错误；draft 可保留完整三表与附注，final 即使全部 reviewed 也拒绝。
- `rejectedSources` 是发现响应的独立分区，未识别、歧义、缺字段和重复文件不得进入确认或 `source.read`；重复内容按 `size + sha256` 判定，首份保留。
- 三表只声明资产负债表期初比较列，不宣称利润表或现金流已有完整比较期。真实验收产物为 TEST-ONLY 月结草稿。

## 1.12.0 会计分录差错检查

- `finance-journal-audit`（run/business）：`prepare-audit-sources` 只投影 `journalAudit` 命名空间（来源、可选期间、`options.hideInformational`），混入月结 `sources`/`closePolicy` 或沿用 revision>1 均在读取任何宿主文件前拒绝；`read-audit-sources`→`preview-audit-tables` 允许公式缓存单元格；`audit-journal-entries` 产出 `FinanceJournalAuditResult` 与 `finance-journal-audit` 检查点，警告携带边界声明。
- 37 条规则随结果公开（`rules`），未执行的规则附原因（`ruleStatuses`）：未提供期初余额跳过余额方向类规则，未提供科目表跳过科目类规则；`informational=false`（工作区复选框 `hideInformational`）只隐藏提示级发现。
- `finance-journal-audit-deliver`（deliver/delivery，`deliveryScope: 'sensitive'`）：只生成 `draft` + `sensitive-detail`，需要 `detailGranted` 与 `scopeGranted` 两项独立授权、未使用的 `generationId`、可选 `delivery.expectedFingerprint`（顶层 fingerprint 不作为授权）；归档含 DOCX/PDF/XLSX/`run.json`/`manifest.json`/ZIP，`ruleBasis.kind='rule-free-deterministic'`，不提供 final，不与月结核对 generation 合并。发布回执必须精确覆盖计划内文件名并经 `record-audit-publication` 登记。
- 差错检查检查点不能作为对账 review/revise/deliver 或财管工作台的父检查点；月结检查点同样不能作为分录检查或底稿交付的父检查点。
- 结果 schema 见 `finance-journal-audit-result`；发现携带 `subject`（一行定位）、`severityLabel/categoryLabel`、诊断线索与 `sourceRefs`；科目余额的本期借/贷方允许红字负数并在 schema 中区分非负的期末两侧。

## 1.11.1 比较期一致性补丁

- `priorPeriodActivity` 在物化时必须与规范化表格逐项目核对 Decimal 金额和 Sheet!Cell 主来源；只改活动或只改表格均失败关闭，显式零仍不是缺失。
- `finance-revise-sources` 替换任一比较期来源时必须同时提供更新后的 `priorPeriodActivity`，由全部新旧 TablePreview 重算比较列与 fingerprint；未变更比较来源不得单独修改活动。
- 名称明确的比较期表格缺 `item/code` 时，识别结果携带预期 kind 和 missingFields，由 discovery 列入 `missing-fields` 拒绝项，不能回退为普通银行或发票候选。

## 1.11.0 真实比较期三表与同比

- `prior-period-income` 使用 item+amount，`prior-period-cash-flow` 使用 code+amount；两者必须与 priorPeriodActivity 成对提供，来源哈希、完整预览和单元格来源均进入现有 checkpoint。
- 比较期间必须早于本期且不重叠；损益明细精确覆盖 taxonomy detail 项目，现金流明细精确覆盖当前 closePolicy.cashFlowItems。未知、重复、缺失、小计冒充明细、非法金额或错误 sourceId 均失败关闭，显式 0.00 不等于缺失。
- 利润表、现金流及资产负债表比较列都从双期数据重算，不能用 openingEvidence 或期初余额冒充上期损益。营业利润、利润总额、净利润、现金流分类净额和净增加额均独立汇总后计算变动额/变动率。
- `comparison.kind` 区分 year-over-year 与 period；零基期、负基期和跨零只给 delta 与原因。比较期间、来源、结果和异常进入 resultFingerprint，来源替换继续全量重放，旧复核不沿用。
- 交付工作簿只在右侧追加比较列，保留既有本期单元格位置；缺比较数据明确 not-provided，不补零。间接法只声明本期，不虚构比较期调整项。仍不形成法定报表、审计意见或投资结论。

## 1.10.0 杠杆白名单反求

- DOL 支持反求 EBIT/固定经营成本，DFL 支持反求 EBIT/利息费用，DTL 支持反求 EBIT/固定经营成本/利息费用，共七个组合；其它 output、参数和 trace 别名均返回 invalid。
- 使用 Decimal 一次分式解析，不用 IRR 或 JS 浮点。无根返回 no-root，连续无穷解返回 non-unique 且不选值；固定输入导致模型无定义时返回 invalid，候选落入零分母时返回 no-root。
- 每个候选只写入输入副本，再调用原 `calculateLeverage` 取得 verifiedValue。DTL 保留 DOL、DFL 各六位舍入后的乘积及真实 residual，不能用未舍入公式替代。
- 所有反求统一派生 `verification=exact|rounded-residual`；solved 只表示找到正向回代候选，不宣称输入唯一或精确命中。杠杆 notes 进入 warnings 和真实 DOCX/PDF/XLSX。
- 复用 1.9.0 独立执行链，不增加 capability、月结 checkpoint、发布 generation 或历史成果。

## 1.9.0 CPA 财管独立工作台

- `run-financial-workbench` 只接受 `workbench={calculator,input,solve?,scenarios?,sensitivity?}`，支持 CVP、杠杆、资本成本、投资和估值。反求仅使用白名单公式；NPV/债券目标通过调整后现金流复用 IRR，所有 solved 都回代并保留 residual。
- 独立分支在创建月结 checkpoint 之前返回，不读取 `source.read/table.preview`，不生成 `FinanceRunResult`、月结 fingerprint 或 publications，也不能作为 review/revise/deliver 父任务。
- `finance-workbench-preflight` execution 仅由 engine、`document.create` 和 `workbook.create` 组成；真实 DOCX/PDF/XLSX 只含用户参数、公式追溯、反求、情景、敏感性和边界声明，不归档、不发布 generation。
- 比率仍必须依赖真实 accountingClose；独立工作台不接受 ratios，不伪造三表。
- 1.8.0 checkpoint 不静默迁移；旧历史由旧 1.8.0 release 读取，新工作台重新创建独立任务。

## QuickJS 入口约定

根目录 `engine.ts` 将同步函数绑定为：

```ts
globalThis.run(input, checkpoint) // => { output, checkpoint, warnings }
```

`input` 是 plain JSON：

- `operation`：`run | revise | review | deliver`。
- `requestId` 与正整数 `revision`：每次调用显式提供。
- `run`：`revision=1`，至少包含 invoice 和 bank。启用期末结账时，还必须同时提供 accounts、opening-balances、vouchers 和 `closePolicy`。
- `revise`：需要上一检查点及下一 revision。普通 `finance-revise` 支持 `amountOverrides`、`mappingOverrides`、`manualAllocations`、`pendingActions`、`closeAdjustments`。未决处置必须独立创建 revision；普通 revise 的新表格 `sources` 和静默替换 `closePolicy` 明确拒绝。
- `finance-revise-sources`：专用 `source.read -> table.preview -> engine` 来源修订。顶层 `sources` 必须恰好包含变更来源的完整配置，`sourceRevisions[]` 以 `operation=add|replace`、`sourceId`、`expectedPreviousSha256`（replace 必填/add 禁止）、`newSha256`、理由、复核人和 ISO `reviewedAt` 绑定它们。引擎要求完整新 TablePreview/provenance，`newSha256` 与 `provenance.sha256` 完全一致；未变更来源沿用冻结副本。删除、kind 变化、缺失/额外描述符、重复变更、超过 30 个来源和混合其他修订 payload 均拒绝，不做隐式行合并。
- `finance-preflight-identify-sources`：专用两步只读预检。宿主 `workbook.discover` 返回 Sheet、范围、首行表头和文件 SHA-256，签名引擎 `identify-sources` 只返回未验真来源类型/映射建议，不返回业务数据行或 checkpoint。人工确认后，来源草稿携带 `discoverySha256/discoverySize`；`source.read` 在冻结前重新核对原件，任何字节变化都拒绝沿用旧确认。
- `review`：使用当前 requestId/revision，决定绑定当前 issueId、issue fingerprint 和 issueRevision。
- `deliver`：使用当前 requestId/revision 和新 generationId，scope 为 `redacted-summary` 或独立 `sensitive-detail`。

每个 `sources[]` 在调用引擎前必须含宿主读取的完整 `TablePreview`、授权 `path` 和匹配的 `provenance.originalPath/snapshotPath/size/sha256`。`sheet/range` 必须一致，`totalRows` 必须等于实际完整行数；截断、公式缓存、重复映射和数值型权威金额均失败或形成必须修订问题。

金额始终使用十进制字符串，不做浮点汇总、静默舍入或容差匹配。每次 run/revise/review/deliver 都从保存的原始 TablePreview 重新规范化和计算，不信任旧 normalized records、summary 或报告。来源修订后同样重算全部对账、期末结账、固定资产和 issues；历史金额、映射、人工分摊、未决处置和结账调整只在原目标及证据仍有效时重放，否则拒绝而非删除历史或覆盖替换行。完整来源修订链进入详细结果、报告、工作簿和 result fingerprint，旧复核不会批准新 revision。1.5.0 检查点不静默迁移，仍由原 1.5.0 pack 读取。

## 期末结账权威计算

启用 `closePolicy` 后，`accountingClose` 提供：

1. 凭证逐号借贷平衡、重复行/科目/期初检查、过账证据和来源追溯。
2. 逐科目 `期初 + 本期借贷 = 期末`，以及全账期初、发生额和期末试算平衡。
3. 应收应付按对手方、单据和到期日滚动，账龄区间合计与总账余额勾稽。
4. 显式现金科目和现金流项目的直接法现金流，净额与现金科目净变动桥接。
5. 资产负债表与利润表**工作底稿**，校验映射、报表平衡和本期利润只计入一次。显式 `taxonomy: prc-general-v1` 时，另生成带比较列/小计的资产负债、利润、现金流三表及附注工作底稿；taxonomy 和现金流分类均须显式提供，不自动猜科目映射。
6. 未验真处置证据 `verified=false` 必须与真实来源单元格一致，只追加 `unverified-draft` 和 `unverified-evidence` 当前复核问题，不清零；存在明确 `reviewed` 决定后以 `review-approved` 保留不可变清零效果，新 revision 的 final 仍需本代重新复核。

这些结果不表示正式过账、法定财务报表、审计意见或鉴证结论。系统不猜会计科目、不生成正式凭证、不写回账簿、不执行银行或税务外部操作。调整与精确冲销只能通过 `closeAdjustments` 追加到新 revision，原凭证、旧结果和旧成果不变。

## 跨期、预检与 final

- `openingEvidence` 必须包含上一公开结果的 `resultFingerprint`。每个上期 `closingItem` 必须进入 `openingItems`，或进入带来源、理由、复核人和时间的 `excludedClosingItems`；遗漏、重复、陈旧 revision 或金额不一致均拒绝。
- `finance-preflight` 只返回安全来源、聚合计数、静态 issue code/count 和守恒布尔摘要，不返回业务 checkpoint、明细、金额、路径、报告或 delivery/publication。
- 每个正常结果都有域分隔 SHA-256 `resultFingerprint`。它覆盖当前业务来源、对账、结账、调整和复核状态，但排除 deliveryPreparations/publications。
- final 必须提供最新 `expectedFingerprint`，完整结账来源与 `closePolicy`，以及唯一 `signed-rule-resources` 描述符。纯对账在 1.6.0 中仍可交付草稿，但不能冒充期末 final。
- 宿主 `pack.resource.read` 按精确 origin 校验真实资源、SHA、生产元数据和有效期；包内再比较全部结账口径、账龄、现金和报表映射语义。同 ID/有效 SHA 但语义不同，或 fingerprint 陈旧，均不发布。
- 结构性测试 final 只证明门禁可执行，不表示存在官方生产聚合规则。

## 普通与敏感交付

`redacted-summary` 只包含聚合计数、匿名问题代码、复核状态和守恒布尔结果。普通 DOCX/PDF/XLSX/run.json/manifest 不含交易或凭证明细、对手方、来源路径及复核自由文本。

`sensitive-detail` 需要 `detailGranted` 与 `scopeGranted` 两个独立显式授权，并使用 `finance-deliver-sensitive` execution、独立 generation 和发布范围。它生成完整凭证、试算、账龄、现金流、报表明细及敏感 run.json，不与普通 generation 合并，也不导出共享计算原表。

`deliveryPreparations` 只是计划。只有宿主真实发布成功并回写的 `publications` 才表示历史成果；`recordFinancePublication` 校验 generation、mode、scope、fingerprint、classification 和实际文件清单。

## 通用宿主能力

清单使用以下通用 capability，不是应用 IPC：

1. `workbook.discover`：只读返回授权 XLSX/CSV 的 Sheet、表头、范围和文件哈希，供识别确认，不读取为权威 TablePreview。
2. `source.read`：冻结授权原件并补充真实 provenance；若带来源发现哈希，先拒绝确认后已变化的原件。
3. `table.preview`：重新核验冻结副本，返回完整非截断表格。
4. `pack.resource.read`：按精确 origin 和唯一描述符读取并验证签名规则资源。
5. `document.create`：由计划的 document/pdf 模型生成真实 DOCX/PDF。
6. `workbook.create`：生成真实 XLSX，`stringAmountColumns` 指定列必须写成文本。
7. `archive.create`：按 render-document/render-pdf/render-workbook 和 inline-json 创建真实 ZIP 与 manifest。
8. `publish.artifacts`：原子保存不可变 generation，返回真实文件和 SHA 回执。

纯引擎不直接读文件、不调用模型、不生成真实文件、不发布、不外发。权限扩大、来源授权、人工复核和敏感交付授权均由宿主及用户显式处理。
