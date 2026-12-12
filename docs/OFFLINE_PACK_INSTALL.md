# 本地职业包安装指南

## 安装步骤

1. 打开 MyAgent 的 **设置 → 职业能力**。
2. 点击 **安装本地职业包**，选择下方对应的 `.myagentpack` 文件。
3. 主进程验证 Ed25519 签名、Manifest 和逐文件 SHA-256 后，确认包名、版本与权限。
4. 安装成功后，打开对应职业包的 **允许新选择** 开关。
5. 回到对话输入框旁的职业能力菜单，再选择该职业包。

“社区版包含”只表示使用授权，不表示已经安装。订阅模式下仍需要对应职业包的有效授权。安装不会自动改变当前对话，也不会把历史任务切换到新包 origin。

## 当前离线安装文件

| 职业包 | 文件 |
| --- | --- |
| 律师 | `release-packs/lawyer-cn/1.13.0.myagentpack` |
| 财务 | `release-packs/finance-cn/1.12.0.myagentpack` |
| 知识产权 | `release-packs/ip-cn/1.4.0.myagentpack` |
| 税务 | `release-packs/tax-cn/1.4.0.myagentpack` |
| 招投标 | `release-packs/bid-cn/1.4.0.myagentpack` |
| 工程造价 | `release-packs/construction-cost-cn/1.4.0.myagentpack` |
| 薪酬社保 | `release-packs/hr-payroll-cn/1.5.0.myagentpack` |
| 保险理赔 | `release-packs/insurance-claims-cn/1.5.0.myagentpack` |
| 企业合规 | `release-packs/compliance-cn/1.4.0.myagentpack` |
| 审计鉴证 | `release-packs/audit-assurance-cn/1.7.0.myagentpack` |
| 法务会计 | `release-packs/forensic-accounting-cn/1.4.0.myagentpack` |
| 跨境关务 | `release-packs/customs-trade-cn/1.5.0.myagentpack` |

以上十二个文件均使用 `myagent-community-offline-2026` 本地开发签名。对应公钥已追加到 `resources/professional-pack-keys/community-development.json`，私钥位于仓库外并设为 `0600`，不会随应用或职业包分发。

十二包均具有各自明确范围的内容级受理预检，但不宣称理解全部 DOCX/PDF、全部表格或全部业务流。预检只返回公开问题、来源概况和边界，不生成业务 checkpoint 或发布成果，也不能替代完整 run 或作为 review/revise/deliver 父任务。律师 1.13.0 另提供当前结构化合同条款逐项处置、不可变 revision、当前指纹复核和真实 DOCX/PDF/XLSX/ZIP，并要求合同处置及判后普通/敏感发布回执精确覆盖全部计划成果；新增从当前案件或结构化 `LegalMatterContext` 直接生成官方买卖合同要素式起诉状，60 栏显式补充、来源指纹校验、真实 DOCX/ZIP 草稿发布与对话下载，不宣称全文完整审查、任意自然语言案件抽取或自动生效合同/递交；财务 1.12.0 另提供真实比较期三表与同比分析（prior-period-income/cash-flow 权威来源、双期独立重算、零基/负基/跨零原因、YOY/period 识别），比较期活动与表格金额/单元格精确一致、比较期来源与活动共同替换，以及独立 CPA 财管工作台与 DOL/DFL/DTL 七组合白名单反求，不生成月结 checkpoint 或发布 generation；关务 1.5.0 另提供逐行逐税种多缴退款/其他处置、独立证据、不可变 revisionHistory 和未解决守恒门禁，不执行退款、申报或宣称海关认可；审计 1.7.0 另支持授权表格 add/replace、冻结来源全量重放、脱敏来源修订回执、唯一聚合签名资源真实读取和完整规则语义绑定，以及多行复合调整、目标级 signed/gross 错报评价、逐报表过账证据和当前聚合评价/签署双指纹绑定；缺资源、错哈希、同 ID 规则漂移、重复/反向/超额更正或陈旧评价失败关闭，不删除来源、不改变 kind、不隐式合并行，旧复核和签署不自动沿用。各包外部支付、申报、上传、签署、报税、付款、退款和正式生产提交仍按各自边界明确禁止或未接入；本地 final 不代表外部机构接受。

## 签名失败排查

如果出现“职业包签名或签名密钥校验失败”：

- 不要关闭验签，也不要导入来源不明的公钥。
- 检查安装文件的 `signature.keyId` 是否为本机信任项。
- 检查签名公钥是否匹配；keyId 相同但公钥不同仍会失败。
- 使用当前目录中的重签文件，不要使用历史旧包。

原始旧文件分别备份在 `release-packs/legacy-untrusted/`，未删除。

## 验证

逐包验签（agent 默认只运行此类纯后台检查）：

```bash
npx vitest run electron/pack-service/offlinePackages.test.ts --maxWorkers=1
```

以下仅记录旧的手动界面验收命令，agent 不再执行：

```bash
node scripts/offline-professional-pack-import-tour.mjs --all
```

验收报告：开发宿主为 `release/offline-import-tour/OFFLINE_IMPORT_TOUR_DEVELOPMENT.json`，重打候选为 `release/offline-import-tour/OFFLINE_IMPORT_TOUR.json`。2026-12-09 复核均为 `ok: true`，十二包均使用上表文件完成真实导入与对话选择，**每次 84/84 具名检查通过**，另有 12 条逐包文件记录，共 96 个结果项。每包均精确匹配总 catalog 的 latest、releaseId、归档字节数和 SHA-256，不再按目录中的第一个 `.myagentpack` 选版；该报告中的律师版本为 1.12.1、财务为 1.11.1、关务为 1.5.0、审计为 1.7.0；当前律师安装文件已升级为 1.13.0，本轮未执行其界面导入。**用户已进一步明确隐藏界面测试同样禁止，后续不再执行上述界面导入。**

律师 1.13.0 包内检查为 **25 文件 89/89**，真实签名宿主后台 E2E 为 **48/48**，法律宿主适配器为 **17/17**，对话相关测试为 **32/32**；财务 1.12.0 包内检查为 **38 文件 230/230**（新增会计分录差错检查 37 条规则单测与 QuickJS 独立运行/敏感底稿端到端），真实签名宿主后台 E2E 仍为 **49/49**（含新增分录检查+敏感底稿用例），纯 Node 离线验签 **13/13**；1.12.0 的界面导入**未运行**；关务 1.5.0 包内检查为 **10 文件 52/52 + 构建后 QuickJS 3/3**；审计 1.7.0 包内检查为 **67 项**，真实签名宿主后台 E2E 为 **46/46**；主应用最终串行全量回归为 **376 文件 2332/2332**，构建与巡游脚本为 **29/29**，纯 Node 离线验签为 **13/13**。律师 1.13.0 的发布冒烟和离线界面导入均**未运行**，不沿用历史结果作为本轮通过证据。以上结果不表示真实支付、正式门户发布、生产签名、真实退款或真实外部业务提交已经接入。
