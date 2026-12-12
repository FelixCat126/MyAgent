# lawyer-cn 1.13.0

中国大陆民商事律师工作助手的确定性核心与声明式包。QuickJS 引擎不读取文件、不访问网络、不生成真实 DOCX/XLSX/PDF/ZIP；这些操作仍由既有宿主 capability/execution 完成。本版没有新增 capability。

## 显式损失索赔 `lossClaim`

`intake.synthesize` 与 `intake.revise` 接受：

```json
{
  "lossClaim": {
    "input": {
      "currency": "CNY",
      "items": [
        {
          "id": "lost-profit",
          "label": "停产损失",
          "kind": "lost-profit",
          "amount": "10000",
          "evidenceIds": ["source-document-id"],
          "explanation": "用户主张及现有材料支持的暂计依据",
          "expectedFactor": "0.8",
          "conservativeFactor": "0.25"
        }
      ],
      "interest": {
        "principal": "10000",
        "annualRate": "0.0345",
        "start": "2026-01-01",
        "end": "2026-01-11"
      }
    },
    "scenarioId": "conservative",
    "reason": "选择该清单和情景的复核理由"
  }
}
```

- `input` 复用 `LossInput`/`LossItem`，结果复用 `LossResult`/`LossScenario`，唯一算术入口仍是 `calculateLoss`。
- 显式清单完整替代自动维修票据估算，不与维修票据静默合并。没有显式 claim 的旧维修案件继续采用 `expected`，与 1.10.0 金额一致。
- `selectLossScenario` 是起诉状、计算报告（XLSX 导出请求）、开庭金额计划和交付 manifest 的统一情景入口；`LossResult.total` 仍保留为 expected 兼容字段，但不再作为这些成果各自取数的依据。
- matter 与 engine checkpoint 同时保存当前 `lossClaim` 和 `loss`。修订时 `lossClaim` 缺省表示继承，`null` 表示明确撤销并回到既有自动维修规则，提供对象表示完整替换；`overrides` 可省略，但完全没有字段或损失变更的修订会被拒绝。

## 复核、失效与正式交付

显式损失清单产生独立的当前清单指纹复核事项。律师复核决定必须匹配当前 revision 和事项 fingerprint；清单或情景变化会生成新 fingerprint，旧复核不会批准新结果。既有 `review.apply`、`intake.revise`、`hearing.build`、`delivery-preflight` 与 `delivery.plan` 继续使用，不新增动作。

final 预检会重新执行 `calculateLoss`，并阻断：

- 非 CNY 清单或结果；
- 重复项目 ID、非法情景系数、非法金额/利息或日期；
- 未知 `evidenceIds`；
- 保存的损失结果与当前清单不一致；
- 未经当前清单 fingerprint 律师复核，或其他既有复核/法条门禁未通过。

损失清单和情景进入来源 fingerprint，因此相关修订会使旧开庭成果、交付计划及历史交付显示为 stale。历史成果不被覆盖。

## 交付说明与金额边界

`artifactRequests` 和 `delivery.plan` 只是宿主工作指令，不是文件或交付回执。交付 manifest 新增 `lossScenarioId`、`claimedAmount` 和 `lossCurrency`，均来自统一情景选择。

**索赔额只是用户主张及现有材料支持下的暂计值，不表示法院已经或将会支持，也不表示已自动向法院、客户或任何第三方递交。** final 仅表示本地当前版本复核门禁通过；真实文件哈希、发布记录和外发仍由宿主及律师处理。

## 当前结构化合同逐项处置

1.12.0 新增独立 `contract-disposition.run/review/revise/deliver` 与 `contract-disposition.record-publication`，不与材料受理、损失索赔、开庭或判后台账混合。工作区分别选择左、右合同版本及当前原合同所在侧；宿主复用 `documents.parse` 冻结、哈希和解析文件，再由 `semantic.diff` 与既有 Playbook 生成有来源的建议。

- 覆盖仅限 `processContract` 当前提取的七类关键词首个命中，**不是全文完整审查**。空命中、OCR、截断或 `diff.incomplete` 不会自动批准；未命中 Playbook 也不等于没有风险。
- 每项 `itemId` 由合同 SHA-256、定位、规范化摘录和类别确定性派生。律师通过独立 revision 提交 `accept/amend/remove/supplement/defer`，保存原值、修改文本、理由、处置人和时间；同一 item 不得在一次修订中重复提交。
- amend/supplement 必须有修改文本和理由，remove/defer 必须有理由。pending/defer 只允许 draft；final 还要求来源完整、全部当前项明确处置并完成当前 revision/issue/fingerprint 复核。旧 revision、旧 fingerprint 和跨 lineage 决定均失败关闭。
- `result` 与 ZIP 内 `run.json`、`manifest.json` 是最小化投影，不含合同敏感原文、复核人身份或内部理由；`workbench` 只供本地逐项处理，完整内容仅进入用户显式生成的本地 DOCX/PDF/XLSX 工作底稿。
- 真实 ZIP 含 `律师逐项合同处置工作底稿.docx/.pdf/.xlsx`、`run.json`、`manifest.json`，逐文件 SHA-256 由宿主按实际字节写入。历史 generation 不覆盖，`externalSubmission=false`、`effectiveContractGenerated=false`；不自动签署、上传、提交或外发，也不形成自动生效合同或最终法律意见。

本版仍不宣称全量合同条款抽取或全量类案索引。

## 1.12.1 发布回执完整性

合同逐项处置、判后普通成果和独立授权敏感成果的 `record-publication` 现在要求实际文件清单精确覆盖当前计划的全部 `archive.entries`、`manifest.json` 和 ZIP。缺失、重复、计划外或无效的名称、路径、类型、大小及 SHA-256 均失败关闭，不再把“只有一个 ZIP”当作完整发布历史。既有 generation/revision/classification 绑定、旧成果不可变和 `externalSubmission=false` 边界不变。

## 1.13.0 当前案件直接生成要素式起诉状

新增独立 `pleading.fill` / `pleading.record-publication` 执行链，可从当前 `LegalIntakeResult`、结构化 `LegalMatterContext` 或已结构化的 documents 直接生成官方买卖合同要素式起诉状。三种来源互斥；当前案件必须匹配最新 `sourceFingerprint`，非买卖合同、陈旧指纹、重复 generation 和不完整发布回执均失败关闭。

- 60 栏继续使用原 `fillElementPleading` 和官方 DOCX 模板；新增 `fieldOverrides` 显式补充法院、救济、组织类型、实际履行、调解和签署等字段，保存 `previousValue/reason/sourceRefs/status`。无来源普通字段不得标为 `filled`，法院、救济、调解和签署缺省仍不由系统决定。
- 单项官方 DOCX 经既有 `documents.render` 生成，再经 `archive.create` / `publish.artifacts` 形成真实本地草稿下载。ZIP 同时包含 `field-sources-qa.json` 与 `manifest.json`，发布回执精确覆盖全部计划文件。
- 草稿固定 `mode=draft`、`testDraft=false`、`readyForFinalDelivery=false`、`ruleBasis.kind=rule-free-deterministic`、`externalSubmission=false`，不开放单项 final，不自动签署、递交或外发。
- 对话入口只选择当前工作区最新已完成案件 revision；自由自然语言不会被冒充为已结构化案件。没有当前案件时先完成受理，不伪造起诉状。

## 构建与检查

```sh
npm --prefix professional-packages/lawyer-cn run check
```

该命令依次执行 TypeScript typecheck、esbuild 构建 `runtime/engine.js`、重新生成带文件哈希的 `manifest.json`，再运行 Vitest（含构建后 QuickJS 测试）。`package.json`、lock、`host-contract.json`、manifest 与 role-pack 的包版本均为 1.13.0；runtime/host API 协议仍为 1.0.0。
