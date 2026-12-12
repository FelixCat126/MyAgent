# finance-cn 1.1.0：期间滚动对账与未决余额闭环

日期：2026-11-11

## 目标与范围

本次选择 `finance-cn` 做深度演进。在保留 Decimal 精确金额、强引用、唯一 1:1/1:N/N:1、保守 N:M group-only 和不可变交付的基础上，建立：

**期初未决 → 本期分摊 → 期末复核 → 下期结转**。

不是模糊匹配、自动核销、自动过账、报税或审计结论生成功能。

## 已实现能力

### 1. 来源身份与授权

- 每个 `FinanceSourceRef` 携带 `sourceId`，主来源、字段来源、异常指纹和文件哈希均可追溯到具体文件。
- 无显式记录 ID 时，生成 ID 包含 sourceId；同 Sheet/Cell 的不同文件不再碰撞。
- 工作区使用一个多选 XLSX/CSV 入口，三份文件在一次显式授权中获得相同 release 绑定的 grant，不再因逐项单选而覆盖授权。
- 自动回填路径、名称和声明默认值；路径不需要用户手抄，新增来源行也保留合法 false 等默认值。

### 2. 期间与期初证据

- 新 run 必须提供 `period.id/start/end`，revise/review/deliver 继承当前 checkpoint。
- `openingEvidence` 记录上期 period、lineageId、revision 和真实 closingItems。
- 每个 `openingItem` 保留完整业务记录、期初金额和 `carriedFrom`，必须匹配上期期末项；重复结转、错误身份、错误金额或不存在引用均拒绝。
- 期初记录进入对应发票或银行匹配池，保留 opening 标识与原始来源链；与本期记录重复时保留异常，不静默去重。
- 本期期间外记录进入 deferred，不参与自动或人工分摊，并生成当前 `outside-period` 复核问题；缺日期记录保留待复核，不参与分摊。

### 3. 余额再分摊与期末守恒

- 每条记录生成可用金额、累计分配和剩余额度投影。
- 自动匹配策略保持保守；人工分摊可继续使用部分付款发票或超额流水的当前余额。
- 累计分配不得超过可用金额，同一记录对不得重复；1:N/N:1 按当前可用余额完整等额分配。
- N:M 和 group-only 继续零 allocation，不转为逐笔核销，全部余额进入期末未决。
- 发票侧与银行侧分别满足：

  **期初 + 本期新增 − 有效分配 = 期末未决**

- deferred 单独披露，不藏入守恒差额；期间不守恒会产生当前 error 并阻断 final。

### 4. 当前 revision 复核与交付门禁

- 当前问题公开 `id/fingerprint/revision/status/resolution`，技术字段由宿主派生；复核人、决定和理由必须人工填写。
- 历史决定保留，但只按当前 revision 判重；同一异常在新 revision 中必须重新复核。
- `resolution=revise` 的问题不能通过“已阅”消除；rejected、陈旧 fingerprint 和金额不守恒均阻断 final。
- `delivery.mode` 明确区分 `draft` 和 `final`：草稿可以保留未决并明确标识；final 必须通过当前业务门禁。
- 两种模式都不表示自动核销、过账、审计确认或外部提交。

### 5. 真实发布历史

- 财务交付链新增 `record-publication` 纯引擎步骤，在 `publish-artifacts` 后消费真实宿主回执。
- 只有真实、未外发、与当前计划 generation/lineage/revision 一致的回执才能写入 `checkpoint.publications`。
- 计划、manifest、发布目录、回执和历史成果使用同一 generationId；没有 manifest generation 的旧调用仍兼容 executionId。
- 伪造、错配、重复或缺 SHA-256 的回执被拒绝；deliveryPreparations 仍不是成果凭证。

## 主要实现位置

- `professional-packages/finance-cn/src/types.ts`：期间、来源链、余额、期末和 deferred 类型。
- `professional-packages/finance-cn/src/match.ts`：期初校验、期间归属、余额投影和守恒。
- `professional-packages/finance-cn/src/checkpoint.ts`：来源规范化、修订和从原始来源重算。
- `professional-packages/finance-cn/src/review.ts`：当前 revision 问题与 final readiness。
- `professional-packages/finance-cn/src/publication.ts`：真实发布回执绑定。
- `professional-packages/finance-cn/src/report.ts`、`delivery.ts`：期间/余额/复核/来源链报告和真实工作簿数据。
- `professional-packages/finance-cn/workspace.ts`、`executions.ts`：typed 声明与完整执行链。
- `professional-packages/finance-cn/role-pack-source.ts`：与真实输入输出一致的公开 schema、workflow 和 evalCase。
- `electron/pack-capability-adapters/index.ts`：发布 generation 对齐。
- `scripts/professional-pack-tour-finance-cn.mjs`：真实 UI 全生命周期巡游。

## 验证结果

| 项目 | 结果 |
| --- | --- |
| finance-cn 包内检查 | 13 个测试文件，74/74 通过，含 QuickJS 和公开 schema |
| 财务真实 UI 深度巡游 | 50/50 通过 |
| 十二包最终联合巡游 | 364/364 通过，十二包欠费/撤销生命周期均通过 |
| 应用全量回归 | 365 个测试文件，2129/2129 通过 |
| 发布冒烟 | 48/48 通过 |
| finance-cn 真实按钮离线导入 | 通过；单卡、成功提示、不自动切换、手动选择均验证 |
| DMG / asar | `hdiutil verify` 通过；21,328 个条目无职业包源码、发布目录或私钥 |

真实 UI 链路为：

**三来源运行 → 当前异常复核 → I1 剩余 40.00 人工分摊给 B2 → 新 revision 再复核 → final 交付 → 2026-02 期初结转**。

同时验证 pending final 明确失败、两版不可变复核决定、期末 I2=20.00、下期 carriedFrom、DOCX 内容、XLSX 文本金额、run.json、manifest、逐文件/ZIP SHA-256 和真实历史 publications。

### 文件与视觉验收

- DOCX 渲染三页，未发现裁切、重叠、异常空白或中文方框；长 ID/哈希会换行，内容完整。
- XLSX 渲染十三页，所有工作表内容可见；长 JSON 和路径较密集，但无越界或重叠。空 deferred 表保留表头，不伪造记录。
- 工作簿完整性管线通过：11 张工作表、零公式错误、零结构问题，权威金额为文本。
- 专用视觉审查代理因账号连接不可用未能启动；按备用流程直接检查全部渲染 PNG，不声称专用代理通过。

## 当前产物

- 签名财务包：`release-packs/finance-cn/1.1.0.myagentpack`
  - SHA-256：`87d8e78b0a86da9951b207aa7a78f36c17d5b70074b0bae481ef6d8a3b574d45`
  - releaseDigest：`384595182de96846c62cf144f4d705a864ebd28398e80545b3a4cea8b4ddfb5d`
- 财务单包巡游报告：`artifacts/tours/finance-v1-1-0/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`
- 十二包联合报告：`artifacts/tours/finance-v1-1-0-all-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`
- 财务最终成果样例：`artifacts/tours/finance-v1-1-0/财务对账最终交付-v2.zip`
- 最新应用 DMG：`release/MyAgent-1.4.0-arm64.dmg`
  - SHA-256：`8f843b44c3a3c218c284a603f4327e3e77376de48f0062b31906ed63926db233`
- 最新应用 ZIP：`release/MyAgent-1.4.0-arm64-mac.zip`
  - SHA-256：`32876f8a9b618ddadc11b40b730e81a8ec27b134278cd17e95de775b80940a65`

## 保留边界

- 当前职业包使用 `myagent-community-offline-2026` 本地开发签名，不是正式生产签名。
- 未接入真实支付、正式门户或外部提交；未做 Apple Developer ID 签名、公证或 autoUpdater。
- 不自动核销、写回账簿、报税或生成审计/监管结论。
- 旧版本签名文件和历史 origin 均保留；未删除用户数据，未提交代码。
