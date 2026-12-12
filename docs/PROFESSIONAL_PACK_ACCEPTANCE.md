# MyAgent 1.4.0 职业包与发布候选验收记录

最终复验日期：2026-12-10。

## 验收范围与结论

本次覆盖十二个独立职业包：

`lawyer-cn`、`finance-cn`、`ip-cn`、`tax-cn`、`bid-cn`、`construction-cost-cn`、`hr-payroll-cn`、`insurance-claims-cn`、`compliance-cn`、`audit-assurance-cn`、`forensic-accounting-cn`、`customs-trade-cn`。

基础安装包只保留通用 Agent、`researcher`、`code-reviewer` 和职业包宿主。十二包均使用独立源码、lockfile、Manifest、QuickJS 引擎、订阅、签名、不可变版本和执行声明，不进入基础安装包。

**2026-11-23 十二包集体演进**：共同底座统一了生产 final/TEST-ONLY 草稿、签名 execution 的 `purpose` 与 `deliveryScope`、公开结果身份和严格发布回执；每包新增一条真实领域闭环（见下表），目标版本为 lawyer 1.10.0、finance 1.5.0、ip 1.2.0、tax 1.3.0、bid 1.2.0、construction 1.3.0、hr 1.4.0、insurance 1.4.0、compliance 1.2.0、audit 1.3.0、forensic 1.3.0、customs 1.3.0。十二包 `check`、真实离线导入、目标版本签名与总 catalog 已通过；本地开发签名，不是生产签名或正式门户发布。

**2026-11-28 三包深化演进**：`ip-cn`、`bid-cn`、`compliance-cn` 均升级为 **1.3.0**，补齐各自明确范围的内容级预检，并分别新增专利答复送达/后续通知、开标记录勾稽、保存期限处置关闭闭环。其余九包版本保持不变；十二包 `check`、真实离线导入、目标版本签名与总 catalog 均已通过。

**2026-11-29 不可变 lineage 恢复演进**：`bid-cn`、`tax-cn` 升级为 **1.4.0**，`finance-cn` 升级为 **1.6.0**。招投标为修订后 final-freeze 生成确定性 `frozen-source` 条目（来源清单严格取 activeFrozenPackage.manifest.artifacts）并持久化 `sourceReadStepId`，修订后归档绑定正确来源回执；发布回执与实际来源文件逐源核对 SHA-256/大小，缺源、错 grant、快照漂移失败关闭。税务新增多缴税款 `refund`/`other-disposition` 不可变处置：要求正数 Decimal、独立回执、人工理由/复核人/时间并绑定同一有效期间/lineage 的原始支付回执；新增 `overpaymentAmount`、`recordedRefundAmount`、`recordedOtherDispositionAmount`、`unresolvedOverpaymentAmount`，处置合计不得超过真实多缴，全额证据覆盖后多缴才可关闭且 `trustedNextPeriodOpening` 仅在全部守恒时产生；`taxRefund=false`，不自动退税。财务新增专用 `finance-revise-sources` execution 与显式 `sourceRevisions` 独立 revision payload：每项含 `add|replace`、`expectedPreviousSha256`、与新宿主 provenance 一致的 `newSha256`、完整新配置/预览/冻结身份、理由、复核人和时间；替换后用完整新预览重新物化全部对账、期末结账、固定资产和例外，既有金额覆盖、人工分配、pending 与 close 调整只可追加重放，目标或证据失效时拒绝。律师逐项合同处置与全量类案索引明确排除，需独立项目。三包 `check`、真实巡游、签名与总 catalog 均通过；本地开发签名，不是生产签名或正式门户发布。

**2026-11-30 第三轮九包恢复与主流程深化演进**：主题为让已经严密 fail-closed 的职业包在真实负面事实、晚到证据和资金退回后仍有可审计的正向出口，而不是逼用户删除历史、改凑来源或在引擎外手改成果。按三阶段串行、每阶段独立验收。全部复用现有 executions/capabilities，不新增宿主权限；新增记录只追加，不改写旧凭证、决定、签署、generation 或发布回执；旧 checkpoint/成果保持可读，不做静默历史迁移；测试规则、synthetic、pending 和未确认外部结果继续阻断相应 final。

- **阶段一（程序与晚到证据恢复）**：`compliance-cn`、`customs-trade-cn`、`ip-cn` 升级为 **1.4.0**。合规派生 `ruleResourceRequirement`，仅在无 active 跨境路线且无任何 confirmed/suspected/unknown 跨境事实时给出引擎派生的窄化 `no-cross-border-rule-required` final 依据（绑定 asOf/requestId/lineage/revision 与当前结果），宿主 backstop 只接受合规包当前派生的无路线依据，不开放任意包自定义「免规则」声明，unknown 不能成为绕过口；关务新增不可变 `correctionReceipts`（晚到回执、倒签/同代引用/冲突/重复/未验证失败关闭）与 RVC 不可变 supersessions（successor 必须基于 target 新增完整版本、禁止循环/分支/选旧版），`usedRules`/生产门禁只评价 active 版本，回执只是用户证据不宣称海关受理或认可；知识产权为 `PatentProceduralDeadline` 增加 `restoration`（pending/granted/rejected，人工提供 requestDueAt 不推定两个月、不读系统时钟推断已错过），证据完整的 missed 变为可人工 acknowledge 的负面事实，granted 需排序正确的日期、冻结来源和当前人工复核才解除恢复阻断，不把原期限伪报 completed。
- **阶段二（资金执行后的恢复）**：`forensic-accounting-cn` 升级为 **1.4.0**，`hr-payroll-cn`、`insurance-claims-cn` 升级为 **1.5.0**。法证会计 revise 白名单追加余额账户 seed/`appendBalanceAdjustments`/`appendBalanceClosures`，账户保存含引擎派生 `balanceFingerprint`（域分隔 SHA-256 纯 JS `boundedFingerprint`，避免长 canonical JSON 进入公开布局）的不可变 closureHistory，追加流水/调整后旧 closed 自动成为历史，仅零残差/零 pending/无阻断且证据完整可 closed，陈旧指纹/重复 ID/超额调整均拒绝；薪酬扩展逐人 `rowResults`（冻结表格唯一行验证、partially-matched）与 root/parent/retry/supersede 计划链，重发行只含同项目/期间/sourceFingerprint 下的正剩余额度，来源变化禁止沿旧 root，`salaryPaymentExecuted/bankPaid` 等继续恒 false；理赔沿 accept→accept 唯一无环链解析 effectiveDecision/effectiveExpense，新增独立冻结证据的 paymentReturns/recoveryReturns，统一 `claimantNetPaid=grossPaid-paymentReturned`、`netRecovery=grossRecovered-recoveryReturned`、`netPaid=claimantNetPaid-netRecovery`，限额使用 `openingUsed+claimantNetPaid-netRecovery`，原 allocation 的 ID/decisionId/expenseId/fingerprint 永不修改，不自动核赔、付款、退款或追偿。
- **阶段三（主流程与交接深化）**：`construction-cost-cn`、`audit-assurance-cn` 升级为 **1.4.0**，`lawyer-cn` 升级为 **1.11.0**。造价保留 `model−certified` 差额，非零时产生可复核 `PROGRESS_CERTIFICATE_DIFFERENCE`（需理由+冻结差额证据+当前 revision 人工确认），增加逐 BOQ 累计 retentionReleases（非负/不超扣留）与显式 settlementReconciliations/finalRows（覆盖全部已计量 BOQ、独立控制值与 signedChain 对账），数量断裂/重复 allocation/未知 BOQ 等仍 revise-required；审计 revise 增加逐项 `carryForward`（原 id/sourceRevision/fingerprint），`currentCompletion/currentSignOffs` 改为本代新记录+本代显式沿用，沿用项必须命中上一代有效记录+精确 fingerprint 且重新跑语义/金额守恒/全部门禁，签署沿用实质是本代人工再确认，不把旧签名静默当新签名；律师复用既有 `calculateLoss` 接入 `LegalLossClaimInput`（显式清单完整替换自动维修估算），intake.revise 支持 loss-only（缺省继承/null 撤销/完整替换、拒绝完全空修订），起诉状/计算报告/开庭/交付统一使用选定情景，非 CNY/重复项目/非法系数/未知 evidenceIds/未经当前指纹律师复核均阻断 final，索赔金额只是用户主张的暂计值不宣称法院支持或自动递交。

九包 `check`、真实签名宿主 E2E、主应用全量 Vitest、单包/组合/联合巡游、签名与总 catalog 均通过。九包新成果 26 份 DOCX/PDF/XLSX、316 页经 LibreOffice（`SAL_USE_VCLPLUGIN=mac`）+ pdfinfo + 144 DPI PNG 渲染复核；视觉复核发现保险工作簿「决定指纹」列直接输出完整 canonical JSON 导致狭长多页列的存量显示缺陷，已按既定指纹截断模式修复（DOCX/XLSX 均保留稳定前缀并注明完整值见 JSON 交付物），XLSX 由 34 页降至 31 页并经单包巡游复验。律师逐项合同处置与全量类案索引仍独立立项（本轮排除）；本地开发签名，不是生产签名或正式门户发布。

**2026-12-01 财务三阶段深化演进**：`finance-cn` 由 1.6.0 升级为 **1.7.0**（原计划分阶段至 1.9.0，三阶段合并为单一 1.7.0 发布），主题为「拉一批电子表给 agent → 财务包快速梳理出三表一附注工作底稿」，同时补齐 CPA 财管公式体系。全部复用现有 executions/capabilities，不新增宿主权限；新记录只追加，不改写旧凭证/结果/发布回执；产物始终是「三表一附注工作底稿/草稿」，不冒充法定财务报表、不形成审计意见/鉴证结论；不自动过账、写回账簿、核销、执行银行/税务外部操作；内置科目表与报表规则一律 `synthetic:true, testOnly:true` 标记，不冒充官方现行准则；不自动猜科目编造交易/金额/附注。

- **阶段一（财管公式体系）**：新建 `financialMath.ts`（局部 Decimal clone，精度 100 万，乘/除指定精度 half-up、幂、开方、单笔/年金折现、IRR 牛顿+二分兜底迭代求根，不收敛时返回明确异常而非伪值，禁 JS 浮点）；`ratios.ts` 偿债（流动/速动/现金比率、资产负债率、产权比率、权益乘数、利息保障倍数）、营运（应收/存货/应付/总资产周转率+天数）、盈利（毛利率、营业净利率、总资产净利率、ROE、杜邦三因子分解），从 `calculateAccountingClose` 的试算平衡+底稿取数，平均余额类比率在比较期可用时用平均、否则标注用期末值；`cvp.ts` 本量利（边际贡献、保本点/保利点、安全边际、经营杠杆敏感性）；`leverage.ts` DOL/DFL/DTL；`capitalCost.ts` 债务成本、CAPM 股权成本、WACC；`investment.ts` NPV、IRR、回收期、现值指数；`valuation.ts` 债券估值、股票估值（零增长/固定增长股利贴现）、销售百分比法外部融资需求、可持续增长率。全部结果带输入来源追溯与公式展开（每个比率输出分子/分母取数明细）。
- **阶段二（三表一附注）**：新建 `statementModel.ts` 报表项目 taxonomy（行次、层级、小计、标准排序、流动/非流动分类、比较期）与内置规则资源（中国一般企业会计准则科目表+报表映射+现金流项目+附注模板，全部 `synthetic:true, testOnly:true`，映射仍须显式确认，不自动猜科目）；`statementBuilder.ts` 资产负债表（期末+期初比较列、流动/非流动分类与小计）、利润表（多步式：营业收入→营业利润→利润总额→净利润，含所得税费用行）、现金流量表（经营/投资/筹资分类+小计+现金净增加额，新增间接法补充资料，调整项须用户确认来源）；`notes.ts` 附注（会计政策、往来账龄、固定资产、税项等披露表组装，附注编号与报表项目关联）；支持标准科目余额表/序时账作为来源（解除「必须 invoice+bank」对纯结账场景的硬绑定，仅结账路径）。工作簿新增「资产负债表/利润表/现金流量表/附注」工作表，markdown 增三表+附注章节，产物标注「工作底稿/草稿」。
- **阶段三（批量文件智能识别，仅 XLSX/CSV）**：宿主侧新增 `workbook.discover` 能力（列出每个 XLSX/CSV 的 sheet 清单、实际 used range、表头候选行、样本行，复用严格读取上限）；包内 `sourceIdentify.ts` 基于文件名/sheet 名/表头别名库/内容特征识别候选 kind（invoice/bank/ledger/accounts/opening-balances/vouchers/fixed-assets）与候选列映射，输出置信度+候选类型+未识别原因，绝不静默定死；确认编排「附件→每文件/每 sheet 候选来源→用户确认/修正 kind 与映射→生成正式来源描述符→复用现有 source.read/table.preview/preflight 权威链」，低置信度/未识别项不得自动采用，未识别文件进入明确的 rejectedSources 清单而非整批失败；`workspace.ts` 来源区从「手填全部」改为「识别候选+确认」，保留手工修正能力。识别结果必须人工确认后才进入权威计算。

财务包自身 `check`（typecheck+build+Vitest+构建后 QuickJS，173/173 通过）、真实签名宿主 E2E、主应用全量 Vitest、单包真实巡游 **130/130 通过**、打包候选离线导入 **96/96**、发布冒烟 **48/48** 均通过；本地开发签名，不是生产签名或正式门户发布。

**宿主侧三处配套修复**（与本演进同期发现并纳入同一验收）：多选 source-picker 恢复自动回填（`sourceRecordsForSelection` 只记录用户显式选择的文件，不采纳任何类型识别，不违反「低置信度/未识别项不得自动采用」），修复了 discovery 声明抑制自动回填导致的嵌套 picker 拿错 mock 文件回归；`JsonControl` 挂载期「必填为空」错误在外部值由空变为有效时清除（确认/回填后旧值不再滞留，用户显式清空仍保留错误），修复了确认回填 JSON 控件仍报「列映射不能为空」；`workbookDiscoveryService` 按能力过滤授权（与任务流一致），修复了多 capability 授权集被 broker 按数量严格校验拒绝的 GRANT_NOT_FOUND。来源 picker 换路径时清除失效的 discoverySha256/discoverySize 发现哈希绑定，新文件必须重新识别并确认后才能再次应用哈希绑定（修复了 source-revision 用旧账簿的发现哈希误拒新授权文件的「来源已变化」误报）。

**2026-12-05 财务 1.8.0 月结与识别边界演进**：`finance-cn` 升级为 **1.8.0**，补齐两个计划内缺口，并把真实月结验收从「工作表存在」提升为「逐单元格金额与守恒」。全部复用现有 executions/capabilities，不新增宿主权限；旧 1.7 release 和 checkpoint 保留，不静默迁移或覆盖旧签名产物。

- **未验真材料分层**：凭证 `postedEvidence` 改为可选，新增可选 `verified` 列映射；缺证据、`verified=false`、空值或无法识别的核验状态保留在 draft 计算中并生成 `UNVERIFIED_MATERIAL` warning，不隐藏借贷不平、试算不平、现金流或报表勾稽错误。旧 postedEvidence-only 来源保持原结果形状和 fingerprint。`summarizeFinanceReview` 对当前 `UNVERIFIED_MATERIAL` 永远拒绝 final，即使全部 reviewed；人工复核只确认知悉，不替代证据。final readiness 统一在 pending 与 close warning 全部物化到权威结果后检查，修复了 pending 未验真 issue 在早检时尚未生成的绕过窗口；pending 重放只按动作 ID 精确去重，不再过滤结账凭证的未验真 warning。
- **识别失败清单**：`candidates` 与可选 `rejectedSources` 分区。未识别、歧义、缺必需字段和重复文件不参与确认、回填或 `source.read`，其他有效 Sheet 继续处理；重复文件按 `size + sha256` 保留首份。宿主增加独立 rejection 校验，旧包缺省为空数组；面板分为「可采用建议」和「已排除，不会回填」，全部拒绝时也显示原因且不出现确认按钮。同步补齐 `凭证ID`、固定资产、期初借方/贷方等表头别名，固定资产必须命中资产 ID 与原值，避免普通科目表被误排除。
- **真实三表修正与验收**：资产负债表和利润表的 subtotal/total 明细行回填真实计算值，不再出现独立标量正确而 XLSX 行值为 `0.00`；资产负债表期初差额也纳入守恒。间接法接受非零显式来源调整项，空或伪造 sourceRefs 失败关闭；应收/应付附注和固定资产金额与报表项目独立勾稽。只声明资产负债表期初比较列，不宣称利润表或现金流已有完整比较期；间接法生产 final 规则绑定不在本轮扩张，真实文件仍是 TEST-ONLY 月结草稿。

财务包 `check` **184/184**、主应用全量 Vitest **373 文件 2290/2290**、真实签名宿主 E2E **38/38**、财务全量真实巡游 **131/131**、独立 taxonomy/未验真月结巡游 **29/29** 均通过。巡游同时覆盖识别排除区不可采用、缺证据可 draft、reviewed 后 final 仍拒绝且零新发布。真实交付 XLSX 逐单元格核对资产负债期初/期末、多步式利润、三分类现金流、非零间接法和附注；DOCX/PDF/XLSX 经 LibreOffice `SAL_USE_VCLPLUGIN=mac` + pdfinfo + 144 DPI PNG 渲染复核（生成 PDF 6 页、DOCX 5 页、XLSX 37 页），未见裁切、重叠、数字粘连或异常空白页。本地开发签名，不是生产签名或正式门户发布。

**2026-12-06 财务 1.9.0 CPA 财管独立工作台**：`finance-cn` 升级为 **1.9.0**。此前 CVP/杠杆/资本成本/投资/估值虽然算法独立，却仍被「至少两个来源 + 完整对账 checkpoint」阻断；本轮新增 `run-financial-workbench` 与 `finance-workbench-preflight`，不读取月结来源、不生成月结 checkpoint、不作为 review/revise/deliver 父任务，也不继承或被月结继承。

- **受控公式变形与反求**：新增 `src/workbench.ts`，请求为 calculator + 强类型 input + 可选 solve/scenarios/sensitivity；CVP 目标利润反求销量、CAPM 反求 beta、WACC 反求指定成分 costRate、股票目标价值反求必要收益率，投资目标 NPV 和债券目标价值通过调整后现金流复用现有 IRR。所有 solved 都正向回代并保留真实 residual；无根、不收敛、非法域或未知目标不返回伪值。情景与敏感性只允许已声明的数值参数路径，禁止 `__proto__`、未知字段和跨计算器写入；百分比必须显式写成小数，不做隐式百分比转换。
- **统一公式追溯与独立导出**：`FinanceWorkbenchResult` 含 forward、primaryOutput/primaryValue、solve、scenarioRows、sensitivityRows、trace、warnings、boundary 和独立 fingerprint；trace 节点保留稳定 nodeId、expression、输入、值、scale 和 `user-parameter` 来源。`workbenchDelivery.ts` 生成只含计算摘要、公式追溯、反求、情景、敏感性和声明的 DOCX/PDF/XLSX，不带出空的月结匹配/分摊/期末未决表。
- **公开契约与真实文件身份**：补齐原 `financialManagement` 输入/输出 schema，并新增 `finance-workbench-input/result`、intent、workflow 和工具声明。`finance-workbench-preflight` 只由 engine + document.create + workbook.create 组成；真实导出文件可打开，但不调用 archive.create/publish.artifacts，不生成发布 generation 或写月结历史成果。ArtifactList 新增 `{artifact:{...}}` 包装解包，document/workbook 能力补真实 MIME type，真实文件显示为「宿主已生成 · 可查看」而非待生成计划。

财务包 `check` **192/192**、主应用全量 Vitest **373 文件 2292/2292**、真实签名宿主 E2E **39/39**、财务全量+工作台真实巡游 **136/136**、独立 taxonomy/未验真月结巡游 **29/29** 均通过。真实宿主验证无来源授权即可完成反求与导出、工作台不能作为父任务、随后月结仍无 parentTaskId 且 conserved 不变；DOCX/PDF/XLSX 内容含公式、反求、情景和敏感性。视觉复核生成 PDF 2 页、DOCX 2 页、XLSX 6 页，长公式、参数路径、敏感性数值列和边界说明均未见裁切或异常。旧 1.8 release/checkpoint 保留，不静默迁移；本地开发签名，不是生产签名或正式门户发布。

**2026-12-06 律师 1.12.0 当前结构化合同逐项处置**：`lawyer-cn` 由 1.11.0 升级为 **1.12.0**，落地此前独立立项的律师合同逐项处置，不扩展全量合同条款抽取或全量类案索引。新增 `contract-disposition.run/review/revise/deliver` 与真实发布回执，左右合同分别经 `documents.parse` 冻结、哈希和解析，再由 `semantic.diff` 与既有 Playbook 形成建议。每项以合同 SHA-256、locator、规范化摘录和类别派生稳定 itemId，律师通过独立 revision 提交 accept/amend/remove/supplement/defer，保存 previousValue、修改文本、理由、处置人和时间；旧复核不批准新 revision。final 必须来源完整、全部当前项明确处置、无 pending/defer 并完成当前 revision/issue/fingerprint 复核，门禁失败在文件 staging 前零 prepared/published/generation。公开 `result/run.json/manifest` 不含合同敏感原文、复核人身份或内部理由，完整内容仅进入用户显式生成的本地 DOCX/PDF/XLSX；不形成自动生效合同、最终法律意见或外部提交。

- 工作区使用既有声明式 source-picker、array/itemFields、review-list 和 artifact-list，不新增宿主权限、专用 IPC 或 React 页面。存在 `contractSide` 时宿主优先左右来源，避免继承旧 intake 的 `files` 错配新合同；该真实 UI 发现的问题已修复并回归。
- 律师包 `check` **24 文件 85/85**（含构建后 QuickJS）、职业包定向宿主与声明回归 **168/168**、主应用全量 Vitest **373 文件 2294/2294**、构建与巡游脚本 **27/27** 均通过。真实宿主 E2E 覆盖两版 DOCX→草稿→五类处置→暂缓 final 零发布→修订失效→当前复核→final，逐项核对 DOCX/PDF/XLSX/ZIP、公开投影、manifest 数量与逐文件 SHA，历史草稿字节不变。
- 真实签名 UI 巡游 `artifacts/tours/lawyer-1.12.0-single-v3/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` **83/83、0 失败**，覆盖来源选择、三阶段修订、部分处置 final 阻断、真实文件可打开以及欠费/撤销生命周期。合同草稿与 final 的 DOCX/PDF/XLSX 共 **26 页**全部直接逐页复核，视觉清单 `artifacts/visual/lawyer-1.12.0/VISUAL_ACCEPTANCE.json`；未见裁切、重叠、缺字、数字粘连或异常空白页。1.11.0 原始 RolePack 快照已从签名旧包恢复并核对 SHA，旧发布与历史 generation 未覆盖；本地开发签名，不是生产签名或正式门户发布。

**2026-12-06 审计 1.5.0 授权来源新增与整源替换**：`audit-assurance-cn` 由 1.4.0 升级为 **1.5.0**，新增独立 `revise-sources` / `audit-assurance-cn-revise-sources`，解决此前 README、公开类型、引擎、execution、工作区和测试共同禁止 `revise + sources` 的真实晚到/错误表格修订缺口。表格 run 在 checkpoint 保存未经物化的 baseAudit、全部来源描述符/映射/完整预览/provenance 和 materializedRevision；修订只读取变更来源，从未变更冻结预览与新授权预览完整重放，不在当前结果上叠加行。只允许 add/replace，replace 绑定 expectedPreviousSha256 与新宿主 newSha256，禁止删除、改变 kind、未知/重复/计划外来源、截断表格、隐式行合并、跨 lineage 或错误 expectedRevision。旧 1.4 checkpoint 和纯结构化修订后缺少当前重放基线时，必须新建完整来源 lineage，不猜测迁移。

- 风险、重要性、抽样、错报、函证、更正报表、完成门禁和指纹全部按新 revision 重算；旧异常决定、完成记录和签署默认不成为当前，仅可按现有 carryForward 精确再确认。公开 `sourceRevisions`、DOCX/PDF/XLSX/result.json/manifest 只含 revision、操作、来源 ID、原/新 SHA 与消费行数，不含人员、理由、时间或原始路径；新增链仍为 TEST-ONLY 草稿，不形成审计意见、鉴证结论、过账或外发。
- 新旧 revise action 显式绑定，避免 execution 推断歧义。真实 UI 巡游修复三处输入继承问题：专用来源修订删除继承的完整 audit、新 run 清除跨 lineage carryForward，以及巡游工作簿单元格生成错位；引擎严格门禁未放宽。审计包 **11 文件 48/48 + QuickJS artifact 5/5（共 53 项）**、职业包宿主回归 **169/169**、构建与巡游脚本 **28/28**、主应用 **373 文件 2297/2297** 全部通过。
- 真实宿主 E2E 覆盖初始草稿→错误哈希/错误授权零新发布→有效 add/replace→当前复核→新草稿，旧 checkpoint 与旧 ZIP 字节不变。最终签名 UI+业务巡游 `artifacts/tours/audit-1.5.0-single-v4/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` **87/87、0 失败**。来源修订 DOCX 11 页、PDF 12 页全部直接复核，工作簿来源回执/空表/索引/Decimal 轨迹和 UI 关键页同步检查，视觉清单 `artifacts/visual/audit-1.5.0/VISUAL_ACCEPTANCE.json`；未见裁切、重叠、缺字或数字粘连。1.4.0 旧发布与历史 generation 未覆盖；本地开发签名，不是生产签名或正式门户发布。

**2026-12-07 职业包输入与交付完整性加固**：`lawyer-cn` 升级为 **1.12.1**，主应用保持 **1.4.0**。合同逐项处置、判后普通成果和独立授权敏感成果的发布记录统一从当前 `archive.entries + manifest + ZIP` 派生精确成果集合；缺失、重复、计划外或无效文件元数据均失败关闭，不再接受“只有一个 ZIP”作为完整历史。既有真实宿主步骤输入、generation/revision/classification 绑定、旧成果不可变、最小化公开投影和 `externalSubmission=false` 均保持不变，不新增 capability 或外部提交。

- 共享声明式工作区的 JSON 错误改按 `absolutePath` 隔离到具体数组行，合法行不再清除另一行的非法状态；错误提示使用唯一 ARIA ID。`maxItems` 从仅禁用添加按钮补齐为递归执行门禁，恢复或继承的超限数组不会被静默截断或提交。Tabs 增加 roving `tabIndex`、方向键/Home/End、焦点移动和 tab/tabpanel 关联，保留原单击与受控视图行为。
- 真实巡游发现并修复按视图恢复加密草稿的既有竞态：同一任务内切换视图时只合并该视图声明的字段，不再用旧整包快照覆盖其它视图的当前输入；任务或工作区切换仍整包恢复各自独立草稿，非默认视图的已保存内容也可恢复。包仓库枚举显式排除同一目录内的 `encrypted-drafts.json` 元数据文件，避免创建草稿后整个角色列表被误判为非法仓库条目。不迁移、删除或明文展开用户草稿。
- 定向验证已覆盖律师包 **24 文件 85/85**（typecheck、构建与 QuickJS）、真实签名宿主 E2E **41/41**、职业工作区及草稿/仓库回归、构建与巡游脚本 **29/29**、十二包离线签名与归档结构 **13/13**。主应用最终全量 Vitest 为 **375 文件 2313/2313**，生产构建通过；联合巡游、真实离线导入、发布候选和冒烟结果见下文最终记录。

**2026-12-10 律师 1.13.0 当前案件直接生成官方要素式起诉状**：`lawyer-cn` 由 1.12.1 升级为 **1.13.0**。新增独立 `pleading.fill` / `pleading.record-publication` 签名执行链，复用现有 `fillElementPleading`、60 栏 `PleadingField`、官方 DOCX 模板和 `documents.render`，支持从当前 `LegalIntakeResult`、结构化 `LegalMatterContext` 或已结构化 documents 直接出稿；三类来源互斥，非买卖合同、陈旧 fingerprint、重复 generation 和不完整发布回执均失败关闭。

- 新增受限 `fieldOverrides` 显式补充法院、救济选择、组织类型/职务、实际履行、调解意愿和签署等字段，保存 `previousValue/reason/sourceRefs/status`。无来源普通字段不得标为 `filled`，法院、救济、调解和签署缺省仍不由系统决定。草稿固定 `mode=draft`、`testDraft=false`、`readyForFinalDelivery=false`、`ruleBasis.kind=rule-free-deterministic`、`externalSubmission=false`，不开放单项 final，不自动签署、递交或外发。
- 官方 DOCX 经 `archive.create` / `publish.artifacts` 形成真实本地下载，ZIP 同时包含 `field-sources-qa.json` 和 `manifest.json`；发布回执精确覆盖计划文件。宿主单成果渲染补充兼容 `artifact`，`runtime.tasks` 对 `pleading.fill` 省略空值并保持 result/matter/documents 来源互斥，显式来源优先且历史 checkpoint 仍用于 generation 防重。
- 对话新增当前案件出稿入口：附件/URL 仍先走完整材料受理；只有明确生成/输出/起草/导出起诉状才选择同 workspace 最新已完成 revision。无案件、概念咨询或否定请求不伪造出稿；只有真实发布回执才通过 `projectProfessionalPackTask` 进入消息下载区。
- 包内 **25 文件 89/89**（含 QuickJS），真实签名宿主后台 E2E **48/48**，法律宿主适配器 **17/17**，对话相关测试 **32/32**，主应用最终串行全量 **376 文件 2332/2332**，构建与巡游脚本 **29/29**，生产构建通过。真实宿主分别验证无文件授权的结构化出稿和当前 checkpoint 出稿；解压 DOCX 内部 XML 核对当事人、诉讼请求金额、补充字段及无 `[[...]]` 模板 token，重复 generation 和陈旧指纹零发布，旧草稿 SHA 不变。
- 新签名包 `release-packs/lawyer-cn/1.13.0.myagentpack`，大小 **476,980 字节**，SHA-256 `2dcafe29f4d1fb753bedb3cd3d16c02959a4911a607543f228dc9962fc02a838`，keyId `myagent-community-offline-2026`，总 catalog 已刷新；归档内 30 个文件及 SHA 逐项匹配，旧 1.12.1 保留。按用户禁令，本轮不运行 Electron/Chromium/CDP、离线界面导入、业务巡游或发布冒烟；不将这些项目记为通过。

**2026-12-07 财务 1.10.0 CPA 杠杆白名单反求**：`finance-cn` 由 1.9.0 升级为 **1.10.0**。DOL 支持反求 EBIT/固定经营成本，DFL 支持反求 EBIT/利息费用，DTL 支持反求 EBIT/固定经营成本/利息费用，共七个有意义组合。使用 Decimal 一次分式解析；无根、固定非法域和连续无穷解分别返回 `no-root`、`invalid`、`non-unique`，绝不任选原输入或零。候选只写入输入副本并调用原 `calculateLeverage`，DTL 保留 DOL/DFL 各六位舍入后的真实乘积，不把未舍入 `(E+F)/(E-I)` 冒充验证。

- 所有反求统一派生 `verification=exact|rounded-residual` 和真实 residual；solved 只表示找到正向回代候选，不宣称输入唯一或非零残差精确命中。杠杆 notes 现在进入 warnings、UI 和 DOCX/PDF/XLSX；工作台新增只读反求详情及边界警告，情景/敏感性仍以原输入为基准。公开 schema 同步支持 non-unique/verification，不新增 capability、execution、月结 checkpoint 或发布 generation。
- 财务包 `check` **33 文件 196/196**（含构建后 QuickJS）、真实签名宿主 E2E **41/41**、主应用 **375 文件 2313/2313**、构建与巡游脚本 **29/29** 均通过。最终真实签名 UI 巡游 `artifacts/tours/finance-1.10.0-final-2026-12-07/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` **148/148、0 失败**，新增 DFL 精确反求、DTL 舍入残差和 DFL non-unique 三组真实 UI/文件断言；逐单元格核对解、回代、残差、verification、原因和公式追溯。
- 九份新杠杆 DOCX/PDF/XLSX 共 **28 页**直接复核，视觉修复消除了 DTL PDF 孤段尾页并把反求公式归入公式追溯工作表；最终无裁切、数字粘连、缺字或异常空白页。清单为 `artifacts/visual/finance-1.10.0-final/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`。开发宿主及既有 1.4.0 安装候选的十二包离线导入各 **96 项、0 失败**，实际导入财务 1.10.0；发布冒烟 **48/48**。
- 新签名包 `release-packs/finance-cn/1.10.0.myagentpack`，SHA-256 `6f38f6bb9b63969ddddd07b144e8f9cb8b324269a637b5d4cd6decdc0223bd4e`，总 catalog 已刷新。旧 1.9.0 保留；本轮未修改宿主或渲染端源码，未重复重打应用 DMG/ZIP。本地开发签名，不宣称法定报表、审计意见、估值结论、投资建议、真实支付或生产签名。

**2026-12-08 财务 1.11.0 真实比较期三表与同比分析**：`finance-cn` 由 1.10.0 升级为 **1.11.0**。此前只有资产负债表具有可信期初比较列，利润表 `opening` 错取期初余额，现金流没有比较期结构。新增 `prior-period-income`（item+amount）和 `prior-period-cash-flow`（code+amount）权威表格来源与 `priorPeriodActivity`，双期明细独立重算利润表、现金流及比较列；不把期初余额或 openingEvidence 冒充上期发生额。

- 比较期间必须早于本期且不重叠；损益明细精确覆盖 taxonomy detail 项目，现金流明细精确覆盖 closePolicy.cashFlowItems。未知、重复、缺失、小计冒充明细、非法金额或错误 sourceId 均失败关闭，显式 0.00 不等于缺失。
- `buildStatementComparison()` 提供 prior/delta/rate 与 sourceRefs；零基期、负基期和跨零只给 delta 与原因（`zero-base`/`negative-base`/`sign-change`），不显示无穷大或伪 100%。`comparison.kind` 区分 `year-over-year` 与 `period`。小计、总计、净利润和现金净增加额均由各自汇总值独立计算。
- 交付工作簿在右侧追加比较列（变动额/变动率），保留既有本期单元格位置；缺比较数据明确 `—(not-provided)`，不补零。间接法只声明本期，不虚构比较期调整项。比较期间、来源、结果和异常进入 resultFingerprint，来源替换继续全量重放。
- 财务包 `check` **34 文件 203/203**（含构建后 QuickJS）、真实签名宿主 E2E **42/42**、主应用 **375 文件 2314/2314**、生产构建通过。真实宿主 E2E 覆盖 8 来源双期运行、敏感交付逐单元格比较列、期间重叠和语义漂移零发布。
- 开发宿主十二包离线导入 **96 项、0 失败**，实际导入财务 1.11.0；发布冒烟通过。本轮未修改宿主或渲染端源码，未重复重打应用 DMG/ZIP。
- 新签名包 `release-packs/finance-cn/1.11.0.myagentpack`，SHA-256 `59b922fe0fd650b0b2d3d60f5c77c350ebda80a8992065bef142125d7320493c`，总 catalog 已刷新。旧 1.10.0 保留。本地开发签名，不宣称法定报表、审计意见、投资建议、真实支付或生产签名。

**2026-12-07 审计 1.6.0 聚合规则资源语义绑定**：`audit-assurance-cn` 由 1.5.0 升级为 **1.6.0**。此前共享宿主 backstop 已能拒绝缺资源、错哈希、非生产或失效资源，但执行链没有读取并比较资源内的实际计算规则。新版在 `confirm-delivery-scope` 后增加真实 `pack.resource.read`，final 只允许一个聚合描述符，包内把资源内完整 `rules[]` 与当前 `checkpoint.audit.rules` 做 canonical 全量比较。版本、辖区、期间、有效期、来源、复核状态和计算比例/系数的任何漂移都在生成计划前失败；宿主原 backstop 继续作为第二道防线。

- `executions.ts`、角色权限和 Manifest 同步增加 `tools.invoke` 与聚合资源文件；draft 无 basis 时不读取资源，普通 run/revise/review 和来源 add/replace 协议不变。聚合 ruleSetId 只承担身份，不再把逐规则 ID 的描述符数组误当覆盖证明。`rules/structural-production-2099.json` 仅用于本地结构、签名和门禁验证，**不是官方现行审计准则或专业权威**，不新增生产权威性宣称。
- 包内普通测试 **49/49**、构建后 QuickJS **6/6**（共 **55 项**）通过；覆盖合法 final、缺 resource、非 production、身份/路径/SHA 错误、空/缺/多规则及版本、有效期、复核和计算参数漂移，失败均不追加 deliveryPreparations。真实宿主 E2E 通过合法 final 发布、历史草稿不变、缺资源/错 SHA 在读取步骤失败、独立漂移 lineage 在 prepare 前失败且无 staging/published generation；主应用 **375 文件 2313/2313**、生产构建及脚本 **29/29** 通过。
- 最终真实签名 UI 巡游 `artifacts/tours/audit-1.6.0-single-2026-12-07-v6/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` **99/99、0 失败**，覆盖生产输入、真实工作簿、完成签署、聚合 final 发布、manifest 边界和历史草稿不变。final DOCX/PDF/XLSX 共 **46 页**经 LibreOffice `SAL_USE_VCLPLUGIN=mac` 与直接联系表/关键页复核，未见裁切、缺字、数字粘连或异常空白页，清单 `artifacts/visual/audit-1.6.0/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`。
- 新签名包 `release-packs/audit-assurance-cn/1.6.0.myagentpack`，SHA-256 `74d62b9f8cbb3b98a8000795f42cb672ebe477437d13c4b45c81df2bab2cb00d`，总 catalog 已刷新。旧 1.5.0 保留；开发宿主和当前 1.4.0 候选离线导入各 **96 项、0 失败**，实际导入审计 1.6.0；发布冒烟 **48/48**。本轮未修改宿主或渲染端源码，未重复重打应用。本地开发签名，不形成审计意见、鉴证结论、真实支付或生产发布。

**2026-12-09 审计 1.7.0 多报表复合调整与聚合错报评价**：`audit-assurance-cn` 由 1.6.0 升级为 **1.7.0**。新增 `adjustment-lines` 真实长表来源，按 `(id,lineId)` 聚合多行复合分录并保留逐行来源单元格；管理层更正通过 `correctionAllocations` 分配到稳定的已知项目/推断总体目标，领域与认定由目标派生，跨报表影响必须分别提供过账证据。已知和推断错报分别保存 signed 与 gross absolute 汇总，禁止用 `+100/-100` 的净额隐藏风险；重复目标、未知目标、反向或超额更正、合计/报表影响不一致均失败关闭。

- `aggregate-misstatement-evaluation` 必须绑定当前 `scheduleFingerprint`；超过整体重要性时，还必须存在当前 `scope=aggregate`、已执行且已核实的进一步程序。两类人工签署除当前更正报表指纹外，还必须绑定当前聚合评价指纹；来源替换、分配或重要性变化会使旧评价和旧签署失效。普通结果、DOCX/XLSX/result.json/manifest 不含完整分录、客户明细、人员、理由或完整过账凭证，不自动形成审计意见、鉴证结论、专业签署、过账或外发。
- 包内普通测试 **12 文件 60/60**、构建后 QuickJS **2 文件 7/7**，共 **67 项**全绿，覆盖四行长表、跨两张报表分配、signed=0/gross=200、重复/超额/反向更正、未过账、陈旧评价、超过整体重要性程序门禁及来源替换失效。真实签名宿主后台 E2E **46/46**：新增四行复合分录、两报表/两过账证据、当前评价、四类签署和真实 ZIP，以及重复/超额分配在 staging/published 前阻断；原 44 项保持通过。主应用 **375 文件 2318/2318**、生产构建、构建与巡游脚本 **29/29**、纯 Node 离线验签 **13/13** 均通过。
- 真实宿主样本经后台 LibreOffice 渲染：DOCX **12 页**、XLSX **38 页**完成全部联系表和关键原图复核，未见裁切、重叠、缺字、数字粘连或异常空白页；清单 `artifacts/visual/audit-1.7.0/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`。既有 E2E 的 PDF 为 1 页测试替身，**不宣称本轮生产 PDF 排版通过**。
- 新签名包 `release-packs/audit-assurance-cn/1.7.0.myagentpack`，SHA-256 `37425c58ab592936e2814e2e445e034e7bc25cf58b2c48584bd0316804f397fc`，大小 **136,445 字节**，keyId `myagent-community-offline-2026`，总 catalog 已刷新，旧 1.6.0 保留。归档内 3 个文件的大小与 SHA-256 逐项匹配。本轮未修改应用生产宿主或渲染端源码，未重打 DMG/ZIP。
- 用户在 2026-12-09 再次明确：**隐藏 Electron/CDP 界面测试同样禁止**。本轮发布冒烟**未运行**，不沿用旧版 48/48 冒充本轮结果；后续不执行业务 UI 巡游、离线界面导入、发布冒烟或任何 Electron/Chromium 界面测试，只采用上述纯后台验证。

**2026-12-08 关务 1.5.0 多缴税费不可变处置**：`customs-trade-cn` 由 1.4.0 升级为 **1.5.0**。新增 revise-only `taxOverpaymentDispositions`，每项以 `paymentReceiptId` 链接更早 revision 的同行缴税记录，记录 `refund|other-disposition`、独立引用、日期、来源和逐税种 Decimal 金额。原 `remainingDifferences` 保持不变，另计算多缴、已退款、其他处置和未解决金额；不跨行、凭证或税种抵销。只有 `verified` 证据计入处置，未解决/超额/倒签/跨行/同代链接均失败关闭，不能仅确认通用差额进入 production final。

- 普通 DOCX/PDF/XLSX 仅含匿名行、状态、计数和逐税种汇总；完整处置引用、来源、人员和理由仅进入 `allowCustomsEvidence=true` 的独立敏感交付。多缴记录以 `tax-overpayment-disposition` 进入不可变 revisionHistory 和结果指纹；六个 action/execution、capabilities 与 checkpoint schemaVersion 不变，不执行退款、退税申请、会计写回、申报或外发。
- 关务包 `check` **10 文件 52/52 + 构建后 QuickJS 3/3**，覆盖部分/完全处置、混合多缴少缴、pending/rejected、超额、重复引用、金额不守恒和不可变历史。真实签名宿主 E2E 验证多缴 run、部分/完全 revision、普通/敏感 ZIP、逐单元格金额、指纹和删除历史零新增发布。
- 最终真实签名 UI 巡游 `artifacts/tours/customs-1.5.0-single-2026-12-08-v5/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` **73/73、0 失败**，包含 BigInt 分独立复算、普通/独立敏感成果及安装、更新、欠费、撤销生命周期。两 ZIP 的 DOCX/PDF/XLSX 共 **73 页**完成联系表与敏感宽表关键页复核，清单 `artifacts/visual/customs-1.5.0/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`。
- 新签名包 `release-packs/customs-trade-cn/1.5.0.myagentpack`，SHA-256 `c4c8ae1c8562df7337fac1fa944b6e81527116e79ae660fdc15c90bf6a761d24`，总 catalog 已刷新，旧 1.4.0 保留。本地开发签名，不宣称真实退款、海关受理/认可、生产支付或生产签名。

**2026-12-10 财务 1.12.0 会计分录差错检查**：`finance-cn` 由 1.11.1 升级为 **1.12.0**。新增独立 `finance-journal-audit`（run/business）与 `finance-journal-audit-deliver`（deliver/delivery，sensitive）：读取凭证表（借方+贷方两列或金额+方向单列；文本/数值/公式缓存、Excel 日期序列容错解析并逐项披露）及可选科目表、期初余额，按包内公开的 37 条规则输出差错/疑似/提示三级发现——借贷平衡（附除2法/除9法与逐行诊断）、科目使用、余额方向（现金/银行透支、期间滚动异常、往来重分类）、重复入账、损益结转、增值税配套、折旧/处置/坏账典型错账，并给出建议更正分录。

- 包内 `check` **38 文件 230/230**（新增 21 条规则单测 + QuickJS 独立运行/敏感底稿计划/发布回执端到端 3 组），宿主校验器复验 bundle/rolePack 0 错误、11/11 eval。未提供期初余额跳过余额方向规则、未提供科目表跳过科目规则、`hideInformational` 只隐藏提示级，均随 `ruleStatuses` 披露。
- 真实签名宿主后台 E2E **49/49**（新增用例：真实 XLSX 凭证 → 借贷不平除2法线索 + 整笔重复 + 建议冲销 → 互不为父任务（对账 review/deliver 劫持均失败）→ 普通 scope 被 EXECUTION_NOT_ALLOWED 拒绝 → 单授权失败且不落盘 → 双授权独立 generation 发布 DOCX/PDF/XLSX/run.json/manifest/ZIP（真实字节、逐文件 SHA、`rule-free-deterministic`）→ 第二代追加且首代不变）。
- 对话入口 `financeJournalAssist`：显式“检查分录差错”意图 + 表格附件 → 一次性授权 → 签名发现引擎按表头别名自动映射（识别不出完整凭证表或歧义时不运行）→ 密封运行；对话文本只保持汇总级，凭证明细只在任务工作区显示。对话相关测试 51/51。
- 主应用串行全量回归 **377 文件 2340/2340**（宿主准入测试 sensitive 清单同步登记 `finance-journal-audit-deliver`），生产构建通过。
- 新签名包 `release-packs/finance-cn/1.12.0.myagentpack`，SHA-256 `1574ac1a6966528dc05041d184f8853df6264bdec2fc074e00bc4ede9199e679`，总 catalog 已刷新，旧 1.11.1 及更早保留；`offlinePackages.test.ts` 13/13。本地开发签名，不构成审计意见、鉴证结论或税务判断，不自动更正、过账或写回账簿。本轮**未运行**界面巡游、发布冒烟与离线导入巡游（历史记录不沿用）。

**2026-12-08 财务 1.11.1 比较期一致性与来源修订补丁**：`finance-cn` 由 1.11.0 升级为 **1.11.1**。比较期活动必须与规范化表格的项目、Decimal 金额和 Sheet!Cell 主来源精确一致；替换比较期来源必须同时提供更新后的 `priorPeriodActivity`，禁止沿用旧比较金额。名称明确的比较期表格缺 `item/code` 时进入 `missing-fields` 拒绝项，不回退为普通银行或发票；初始来源配置同步补齐两种类型及 `mapping.columns.item/code` 控件。

- 财务包 `check` **36 文件 208/208**，含比较期来源替换、QuickJS、识别/发现和初始 UI 声明断言。真实宿主 E2E 验证新原件与新活动共同替换后净利润比较基期由 300 重算为 400，交付为 `170 / 400 / -230 / -57.500000%`，旧 fingerprint 失效且初代归档不变。
- 最终真实签名 UI 巡游 `artifacts/tours/finance-1.11.1-single-2026-12-08-v17/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` **166/166、0 失败**，覆盖双期来源、比较列、BigInt 分独立复算、专用来源修订、两代敏感成果及既有财务全生命周期。两代 DOCX/PDF/XLSX 共 **104 页**完成联系表与比较页直接复核，清单 `artifacts/visual/finance-1.11.1-final/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`。
- 新签名包 `release-packs/finance-cn/1.11.1.myagentpack`，SHA-256 `7b083d1e4c11f61a4cea0d003b2a7269dd9de1292c1b21dbc5e67dbe94a1fc93`，总 catalog 已刷新，旧 1.11.0/1.10.0 保留。本地开发签名，不宣称法定报表、审计意见、投资建议、真实支付或生产签名。

本轮还修复了组合交付检查点的宿主节点上限：`electron/pack-execution/expressions.ts` 仍保留硬限制，但将可组合节点上限由 100,000 调整为 250,000，避免 8 来源比较期修订在 `record-publication` 阶段失败。QuickJS 输入字节、深度和运行时限制不变。主应用最终 **375 文件 2316/2316**、真实签名宿主 E2E **44/44**、构建与巡游脚本 **29/29**、生产构建均通过；重打 macOS 候选 DMG SHA-256 `fc84c33e81c4b2f9fc8ab0d3314403740589384cf2fe07b2ce8687f9348be099`、ZIP `8179bb56093742eb4e4b46310970eef060589ec6f512eef2f13859c29844c3c6`，`hdiutil verify`/ZIP 校验通过，asar **21,335** 条且无职业包源码、巡游成果或私钥命中。开发宿主和重打候选十二包离线导入各 **96 项、0 失败**，发布冒烟 **48/48**。真实支付、生产签名与 Apple Developer ID 未接入。

本轮在既有专业闭环上继续强化任务连续性、来源完整性、真实制品回执和生产规则语义：持久化驳回交付在 resume/runtime retry/重启后均不得继续执行；预检父任务在主进程服务边界统一拒绝；历史任务新选来源绑定精确 origin；持久化 pendingReview 重启后保留同一 reviewId/fingerprint；请求对账复用原 requestId/generationId；时间线和 footer 使用同一操作可用性规则。直接 IPC 与工作区执行同一 action/execution 精确绑定规则；`table.preview` 在读取前重新核对冻结副本 SHA-256 与大小；发布回执保留嵌套相对名称。既有 generation 仅在完整文件清单、总字节数和逐文件 SHA-256 全部一致时可复用。交付前 `pack.resource.read` 按精确 origin 读取唯一聚合资源并校验 SHA、生产元数据和有效期，薪酬 generic rule、理赔所选保单与财务 closePolicy 的结构化计算语义必须与实际输入全量一致；final 还必须匹配最新结果 fingerprint。无 basis 草稿不需要资源 I/O，语义不匹配时不创建发布目录。

表单预检与内容级受理预检严格分离：表单检查不创建任务；内容预检读取真实授权来源但不生成业务 checkpoint 或发布成果。内容级预检现已按各自明确范围覆盖十二包：知识产权限左右真实 PNG/JPEG 商标材料，招投标限真实报价表，合规限 DSR 请求/分派表；**不宣称这些包已经理解全部 DOCX/PDF 或全部工作流内容**。薪酬与理赔的表格行现已进入权威 run 计算，不再只冻结/预览；首版表格修订合并仍失败关闭，追溯更正和后续操作使用明确的结构化契约。财务六类真实源表现已进入对账与期末结账权威计算，预检只输出脱敏聚合投影，`revise + sources` 同样失败关闭。

预检任务不能替代完整 run，不能作为 review/revise/deliver 的父任务绕过完整业务执行。业务 issue 与宿主 `pendingReview` 门禁分离，复核中心不自动批准、驳回、修订、交付，也不通过普通 runtime retry 绕过职业包复核门。

各包继续验证本领域闭环：

**可核验来源与规则 → 结构化专业分析 → 人工处置和后续业务 → 当前 revision 复核 → 不可变修订 → 真实成果与历史追踪。**

| 职业包 | 验收的领域闭环 |
| --- | --- |
| 律师 | 材料受理、复核、不可变修订、开庭策略、代理文书和正式交付；判后义务—救济—履行回收；1.12.0 新增当前结构化合同条款逐项 accept/amend/remove/supplement/defer、稳定来源 itemId、不可变处置历史、当前 revision 指纹复核及真实 DOCX/PDF/XLSX/ZIP；1.12.1 要求合同处置与判后普通/敏感发布回执精确覆盖计划成果；不宣称全文完整审查，不自动上诉、执行申请、形成生效合同或外发 |
| 财务 | 六类真实源表驱动对账与期末结账、凭证借贷、试算平衡、往来辅助与账龄、直接法现金桥接、资产负债/利润工作底稿、完整跨期覆盖和不可变调整/冲销；支持固定资产卡片—追加/处置—折旧—总账勾稽与同一授权工作簿多表复用；1.10.0 新增 DOL/DFL/DTL 七组合白名单反求、non-unique 与 exact/rounded-residual 验证；1.11.0 新增真实比较期三表与同比分析，1.11.1 进一步要求比较期活动与表格金额/单元格精确一致、比较期来源与活动共同替换及初始 UI 控件完整；不生成正式凭证、不自动过账、不形成税务折旧或投资结论 |
| 知识产权 | 逐特征争点、双方解释、证据反证、程序期限和历史；本轮新增多版本专利修改—依据覆盖—答复影响重算：独立重建 DAG、新增特征人工依据、旧确认失效和重新采用；1.3.0 新增商标真实材料预检、答复送达回执精确绑定 generation/内容修订/采用版本及后续通知开启新答复周期，本地发布不冒充专利局送达；不判断可专利性、有效性、侵权、官方受理或程序结果，不自动提交 |
| 税务 | 进销项、留抵、缴纳记录、修正申报和下期接续；本轮新增历史更正后续期间级联重算：continuation DAG 拓扑、逐期 opening 仅取前一期最新期末、delta/留抵桥/回执去重与陈旧成果标识；逐期人工确认，不自动申报、缴税或退款 |
| 招投标 | 补遗影响、响应/偏差、审批、冻结、递交证据、人工澄清和发布历史；本轮新增分标段保证金缴纳—覆盖—退还/转抵对账：要求额/豁免/现金/保函/未覆盖与实缴守恒，回执去重和跨标段超额阻断；1.3.0 新增报价表 Decimal 预检、冻结报价与独立开标记录逐行/总额勾稽、差异人工复核及不可变开标后底稿；不上传、不 CA 签名、不递交、不排名、不推荐中标、不自动认定没收、废标或响应性结论 |
| 工程造价 | 变更、结算、支付关闭、正式纠错和发布历史；本轮新增逐 BOQ 累计计量—期中支付—结算衔接：以前累计+本期确认=当前累计，保留金/预付款回扣/其他扣款后与已付桥接，证书 allocation 防双计；不自动审定、付款或形成结算结论 |
| 薪酬 | 八类真实源表驱动核算、严格最小化预检、全历史问题投影与当前 revision 复核、独立控制值冲突保留、追溯更正、可信期初、公司级独立守恒和当前权威银行核对计划；本轮新增年度社保/公积金缴费基数核定：上一工资年度逐月工资、计薪月数、地区规则 clamp 和建议基数差异；不改历史工资、不自动申报、补缴或付款 |
| 保险理赔 | 八类真实交易源表驱动理算、严格最小化预检、人工核赔、支付/追偿时间与量化正数校验、已用限额守恒、结案/原子重开；本轮新增医疗明细—票据—第三方结算三向勾稽：数量×单价、明细合计=票据、支付方分配=结算单，重复/超额/未分配差额进入当前复核；不自动作承保、拒赔、责任或赔付结论 |
| 合规 | 出境路径候选、PIPIA、材料、办理回执、到期和事实变化复评；本轮新增数据主体权利请求 DSR 分派与完成验证：访问/复制/更正/删除/撤回、系统与接收方动作 pending/completed/failed/reasoned-not-applicable，主系统完成不能替代接收方；1.3.0 新增 DSR 真实表格预检、保存期限到期后的分系统/接收方处置、证据确认和独立人工关闭，批准保留例外不计为删除；不推导法定期限，不自动删除、导出或外发，不输出合规认证 |
| 审计鉴证 | 错报调整、更正后报表、完成阶段和人工签署；支持函证控制—回函差异—未回函替代程序、来源 add/replace 全量重放；1.6.0 新增唯一聚合签名资源真实读取与完整规则语义绑定，缺资源/错哈希/同 ID 语义漂移失败关闭；1.7.0 新增多行复合调整、目标级 signed/gross 错报评价、逐报表过账证据、当前聚合评价与签署双指纹绑定，重复/反向/超额更正失败关闭；只生成函证和工作底稿，不自动寄发、不形成审计意见 |
| 法务会计 | 替代解释排除、保管链、因果链和发现—证据—论证矩阵；本轮新增多账户余额勾稽—未达项调查—流水完整性关闭：期初+唯一流入-唯一流出±有证据调整=计算期末，pending/非零残差阻断关闭，禁止倒挤差额；不形成欺诈、责任或司法鉴定结论 |
| 跨境关务 | 申报/海关回执、保税台账、耗用、内销/出口、核销重算、补税和稽查差异；BOM—区域价值成分多版本推演与 active 取代链；1.5.0 新增逐行逐税种多缴退款/其他处置、独立证据、不可变 revisionHistory 和未解决守恒门禁；不执行退款或申报，不宣称海关认可 |

公共宿主继续验证任务固定 `packId/version/releaseDigest`、历史 origin、真实文件投影、当前 issue/fingerprint 复核、draft/final 门禁和真实发布回执。任务不随活动包自动升级切换，旧任务不读取新包声明。revision 比较仅使用公开、脱敏投影，不读取密封 checkpoint 或 `pendingReview.stepOutput`；成果语义比较按需执行，不自动注册证据包、写回复核输入或交付。

## 自动化与真实界面验证

| 项目 | 最终结果 |
| --- | --- |
| 主应用全量 Vitest | **376 个测试文件，2332/2332 通过**（2026-12-10 律师 1.13.0 最终串行重跑）；含事件引擎真实目录监听用例——`fs.watch` 在本机 macOS（Node 22.14，kqueue 递归监听回归）静默失效，已为 `RuntimeEventEngine` 增加每根目录轮询兜底与刷新防重入后通过；entitlement 日期敏感夹具已改为动态到期日 |
| 十二包独立检查 | **149 个测试文件，869/869 用例通过**，均含构建后 QuickJS 验证；第三轮九包经批量编排逐包 `check=passed`（2026-11-30） |
| 构建与巡游脚本 Node 测试 | **29/29 通过**（2026-12-10 最终重跑） |
| 财务单包真实巡游（1.5.0） | **116/116 通过，0 失败** |
| 真实签名宿主 E2E | **48/48 通过**（2026-12-10），含预检无发布、预检父任务服务拒绝、action/execution 错位阻止、结构性 final 与同 ID 语义不匹配拒绝，以及律师结构化/当前案件出稿、真实发布下载、重复 generation/陈旧指纹零发布、审计复合调整跨报表分配、财务比较期来源替换、关务多缴处置、普通/敏感交付和独立财管工作台；纯后台执行，不启动 Electron |
| 薪酬社保/保险理赔单包真实巡游 | **68/68、83/83 通过，0 失败** |
| 第二轮三包单包真实巡游 | 财务 1.6.0 **126/126**、招投标 1.4.0 **80/80**、税务 1.4.0 **64/64** 通过，0 失败 |
| 财务单包真实巡游（1.7.0） | **130/130 通过，0 失败**（2026-12-01），含三来源修订、六来源期末结账、工作簿发现识别候选+确认、来源修订、普通/敏感草稿与 final 门禁、固定资产卡片/追加/处置、更新回滚、独立欠费和撤销 |
| 财务单包真实巡游（1.8.0） | **131/131 通过，0 失败**（2026-12-05）；独立 taxonomy/未验真月结巡游 **29/29** 通过，覆盖识别排除区、三表逐单元格、非零间接法、附注勾稽、未验真 draft 和 final 零发布 |
| 财务单包真实巡游（1.9.0） | **136/136 通过，0 失败**（2026-12-06），含 CPA 财管独立工作台、反求回代、情景/敏感性、真实导出文件状态和月结父链隔离；独立 taxonomy/未验真巡游 **29/29** 通过 |
| 财务单包真实巡游（1.11.1） | **166/166 通过，0 失败**（2026-12-08），新增比较期双期来源、独立 BigInt 分复算、专用来源修订和两代敏感 XLSX 逐单元格断言 |
| 财务 1.12.0 分录差错检查（本轮） | 包内 **230/230**、真实宿主后台 E2E **49/49**（新增分录检查+敏感底稿用例）；对话入口 51/51；**未运行**界面巡游与发布冒烟 |
| 关务单包真实巡游（1.5.0） | **73/73 通过，0 失败**（2026-12-08），覆盖多缴部分/完全处置、BigInt 分独立复算、普通/独立敏感交付和完整生命周期 |
| 审计单包真实巡游（1.6.0） | **99/99 通过，0 失败**（2026-12-07），覆盖聚合 final 发布、真实资源读取、manifest 边界和历史草稿不变；final 三份文档 46 页视觉复核通过 |
| 审计 1.7.0 纯后台验收 | 包内 **67/67**、真实签名宿主 **46/46**、纯 Node 验签 **13/13**；复合调整真实 ZIP 的 DOCX 12 页/XLSX 38 页视觉通过，PDF 测试替身不作排版通过；按用户最终禁令不运行新增 UI 巡游或发布冒烟 |
| 律师 1.13.0 纯后台验收 | 包内 **89/89**、真实签名宿主 **48/48**、法律适配器 **17/17**、对话相关 **32/32**、纯 Node 验签 **13/13**；结构化/当前案件官方 DOCX/ZIP、来源指纹和下载投影通过，重复 generation/陈旧指纹零发布；不运行 UI 巡游、离线界面导入或发布冒烟 |
| 第三轮九包单包/组合真实巡游 | 阶段一组合 **189/189**、阶段二组合 **243/243**；单包 合规 **65/65**、关务 **58/58**、知识产权 **70/70**、法证 **51/51**、律师 **51/51**；保险指纹列修复后单包复验 **100/100**，均 0 失败 |
| 最终十二包联合真实巡游 | **864/864 通过，0 失败**（2026-11-30，第三轮）；十二包均完成独立欠费与撤销生命周期，详见 `artifacts/tours/professional-evolution-third-round-2026-11-30/joint-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json` |
| 本轮十二包分组联合巡游 | 2026-12-07 最终代码：审计/招投标/合规/造价 **287/287**、关务/财务/税务 **252/252**、法务会计/薪酬 **146/146**、理赔/IP **169/169**，律师另 **83/83**；均 0 失败，报告见下文最终候选记录 |
| 真实离线导入与角色选择 | 开发宿主及打包候选十二包各 **96/96 结果项 `ok: true`**（2026-12-09，覆盖律师 1.12.1、财务 1.11.1、关务 1.5.0、审计 1.7.0 及全部当前版本），每包精确匹配 catalog latest、releaseId、字节数与 SHA-256；此次隐藏界面运行后，用户进一步明确隐藏模式同样禁止，后续不再执行此类界面验收 |
| 基础发布冒烟（打包候选） | 历史候选 **48 项通过**（2026-12-08）；**审计 1.7.0 本轮未运行**，不沿用历史结果作为本轮通过证据 |
| 主应用 TypeScript/Vite/Electron 构建及 macOS electron-builder | 通过；2026-12-10 已重打并校验当前 1.4.0 候选（`release/MyAgent-1.4.0-arm64.dmg`/`...-mac.zip`）。律师 1.13.0 对话入口与宿主修复已入包；asar 21,335 条无私钥/职业包源码/巡游产物命中，未做 Apple Developer ID、生产签名或公证，未启动候选 |
| 签名封包与哈希 | 十二包 `.myagentpack` 均通过实际 keyring 验证；下方 SHA-256 已重新读取文件核对 |
| DMG 结构校验 | `hdiutil verify` 通过 |
| macOS ZIP 完整性 | 通过 |
| 生产依赖审计 | 官方 npm 源返回 0；不覆盖下方开发/构建工具链告警 |

联合巡游覆盖本地 HTTPS 签名测试门户、未订阅拦截、验签安装、对话选择、真实来源和任务、run/review/revise/review/deliver、真实 DOCX/PDF/XLSX/JSON/ZIP、逐文件哈希、权限扩大确认、更新失败隔离、整包回滚固定、独立欠费、撤销及历史成果保留。十二包均完成独立欠费和撤销生命周期，历史 origin 不随升级变化。

两包巡游额外覆盖空表单检查、表单声明检查、真实内容预检、预检无业务 checkpoint、从预检后继续真实表格 run、来源问题显示和真实交付。薪酬追加全历史复核、独立控制值冲突、当前权威银行计划和聚合语义 final；理赔追加人工核赔、支付/追偿守恒、独立医疗材料隔离、所选保单语义 final、结案及原子重开。两包均验证同 ID/有效 SHA 但业务语义不匹配时不生成发布目录。敏感 ZIP 不包含共享计算工作簿，只含 `医疗原件` 工作表；普通与敏感同名 generation 不得合并。十二包真实签名宿主 E2E 均按各自明确范围验证预检没有发布目录，主进程另验证预检不能作为 review/revise/deliver 父任务；本轮三包 E2E 还覆盖真实 PNG/JPEG、报价 XLSX 和 DSR XLSX 的无 checkpoint 结果与敏感原文禁用。

财务单包巡游 **116/116** 覆盖三来源修订、六来源期末结账、当前复核、普通/敏感草稿与 final 门禁、固定资产卡片/追加/处置、同 ID 语义漂移零发布、完整跨期、第二次 generation、更新回滚、独立欠费和撤销。试算、账龄、现金桥接、资产负债表、利润表及固定资产勾稽均使用独立 BigInt 分复算；普通和敏感归档真实存在且旧哈希不变。财务 95 页视觉证据单独保存，不占用薪酬/理赔既有视觉结论。

本轮三包单包真实巡游均零失败：合规 **59/59**、知识产权 **61/61**、招投标 **72/72**，均覆盖各自预检、真实业务闭环、更新回滚、独立欠费和撤销。宿主继承只保留最新纯引擎状态与必要能力证据，交付历史不再重复携带旧 generation 中间产物；lawyer 的 `caseIndex`、最新复核指纹和 `sourceTaskId` 均通过真实修订/交付验证。

离线导入逐包执行真实“安装本地职业包”按钮、单卡展示、不自动切换当前对话、手动允许并选择。签名 keyId 不匹配的旧发布物没有覆盖；受影响包通过追加不可变版本重签，最终十二包均通过真实 keyring 与本地导入。

本轮同时保留并补强此前已验证的安全修复：人工驳回 deliver 后立即结束，且持久化驳回在 service resume、通用 runtime retry 和重启恢复后仍不执行后续 capability/publication；通用 Runtime 不能伪造职业包完成、步骤或 checkpoint；预检及未完成父任务不能绕过服务边界创建后续操作；并发同 requestId、不同输入明确冲突，IPC 响应丢失时 renderer 复用原请求对账；来源授权按任务 `grantIds` 和精确 origin 匹配，历史任务新选源不绑定 active release；持久化 pendingReview 重启保留原 reviewId/fingerprint；revoked/disabled 锁存；敏感任务恢复和普通 audit 脱敏；严格成果投影、final 一致性、原子发布和总 catalog 合并。

敏感成果按宿主声明的 `privacy.classification: sensitive` 处理，不信任渲染端自报。薪酬、医疗、身份、银行、家庭扣除、客户/供应商和成交价格等数据继续最小化、脱敏并独立授权；普通成果、诊断支持包和日志不得携带敏感原文、完整配置、会话、附件、运行状态或 checkpoint。敏感、过期、禁用个人记忆不得进入模型上下文。

## 真实成果逐页视觉验收

本轮薪酬社保与保险理赔的 6 份普通 DOCX/PDF/XLSX 交付物共 **43 页**，已全部逐页检查。使用 LibreOffice macOS 原生后端 `SAL_USE_VCLPLUGIN=mac` 转换，并以 `pdfinfo` 核对页数、`pdftoppm` 按 **144 DPI** 渲染全部页面。

| 职业包/成果 | 页数 |
| --- | ---: |
| 薪酬社保 DOCX/PDF/XLSX | 13 |
| 保险理赔普通 DOCX/PDF/XLSX | 30 |
| **合计** | **43** |

逐页检查未发现裁切、重叠、缺字、不可读表格或异常空白页。长指纹换行、自然分页和显式空台账/表头均未遮挡内容；TEST-ONLY 和工作草稿标识清晰。最终隔离巡游重新生成的 43 页 PNG 与逐页直接检查的渲染结果逐页 SHA-256 完全相同，因此最终验收逐项保留直接检查结果并记录像素一致性，不用旧文档路径冒充新证据。独立敏感证据 ZIP 不含 DOCX/PDF/XLSX，在清单中明确记录为 `no-renderable-documents`，其字节、嵌套条目和发布回执由真实巡游验收，不冒充可视页面。

持久化证据：

- 渲染与逐页来源哈希：`artifacts/visual/semantic-evolution-2026-11-22/VISUAL_RENDER_MANIFEST.json`
- 43 页逐项验收结论：`artifacts/visual/semantic-evolution-2026-11-22/VISUAL_ACCEPTANCE.json`

专用视觉审查代理因账号连接不可用未能启动，因此按备用流程直接逐页 Read PNG，**不声称专用代理审查通过**。ZIP 条目按不可信数据校验，拒绝绝对路径、反斜杠和 `..`，使用唯一输出名渲染。其余十包本轮仍通过联合真实巡游；本段只声明上述两包 43 页视觉结果，不把此前审计/法务 110 页或工程/关务 46 页历史验收计入本批页数。

## 财务 1.5.0 真实成果逐页视觉验收

本轮财务对账草稿、普通期末结账与敏感结账/固定资产底稿共 4 个 ZIP、12 份 DOCX/PDF/XLSX，合计 **95 页**。敏感 XLSX 27 页、固定资产敏感 XLSX 35 页，均已用 macOS LibreOffice 原生后端和 144 DPI PNG 渲染；页数与 `pdfinfo` 一致。

本轮修复并复核了空工作表、宽表横拆续页、数字列粘连和尾页孤立段落：所有空数组工作表现在都有 `无记录/not-provided` 行，空表横拆页同样保留；超过 12 列的宽表在续页首行显示`工作表：…（续表标识）`；账龄汇总 `0/180.00`、`30/200.00` 和 `复核状态` 的 revision/代码已可区分。敏感结账与固定资产底稿 XLSX 分别为 27 页和 35 页，长 ID、指纹和来源 JSON 完整保留。专用视觉代理不可用，按备用流程直接 Read PNG 检查缺陷页、首尾页和边界页，**不声称全部 95 页逐页代理通过**。

- 渲染清单：`artifacts/tours/collective-evolution-2026-11-23/visual-finance-4/VISUAL_MANIFEST.json`

## 本轮三包真实成果视觉复核

本轮合规、知识产权和招投标共 4 个 ZIP、9 份 DOCX/PDF/XLSX，修正孤页后合计 **129 页**。使用 LibreOffice macOS 原生后端 `SAL_USE_VCLPLUGIN=mac` 和 144 DPI PNG 渲染，页数与 `pdfinfo` 一致。已检查联系表及 DSR/保存处置、开标勾稽、答复送达/后续通知和尾页边界页，未见裁切、重叠、缺字、不可读表格或异常空白页；宽表续页、长指纹和 TEST-ONLY 标识仍可辨识。合规原尾页孤立免责声明已合并到首段，DOCX 从 13 页降为 12 页并重新巡游/渲染确认。

专用视觉代理不可用，按备用流程直接 Read PNG 检查缺陷页、首尾页和边界页，**不声称全部 129 页逐页代理通过**。

- 首轮渲染清单：`artifacts/visual/preflight-domain-evolution-2026-11-29/VISUAL_MANIFEST.json`
- 合规孤页修复后清单：`artifacts/visual/preflight-domain-evolution-2026-11-29-compliance-final/VISUAL_MANIFEST.json`

## 第二轮三包真实成果视觉复核

第二轮招投标 1.4.0、税务 1.4.0 和财务 1.6.0 的真实交付共 3 个 ZIP、10 份 DOCX/PDF/XLSX，合计 **70 页**（招投标 39 页含修订后 frozen-source 冻结原件工作表、税务 26 页、财务 5 页）。使用 LibreOffice macOS 原生后端 `SAL_USE_VCLPLUGIN=mac` 和 144 DPI PNG 渲染，已通过联系表与关键页（含 final ZIP 冻结来源页、多缴处置底稿、来源修订审计页及首尾页）检查，未见裁切、重叠、缺字、不可读表格或异常空白页。

专用视觉代理不可用，按备用流程直接检查联系表与关键页，**不声称全部 70 页逐页代理通过**。

- 渲染清单：`artifacts/visual/lineage-recovery-evolution-2026-11-29/VISUAL_MANIFEST.json`

## 第三轮九包真实成果视觉复核

第三轮九包新成果共 9 个 ZIP、26 份 DOCX/PDF/XLSX，合计 **316 页**（合规 20+6+5、关务 17+10+8、知识产权 8+7、法证 17+8+7、薪酬 5+6+5、理赔 34+10+8、造价 21+4+4、审计 28+10+9、律师 29+29+1，按 XLSX/PDF/DOCX 列示）。使用 LibreOffice macOS 原生后端 `SAL_USE_VCLPLUGIN=mac` 转换、`pdfinfo` 核对页数、`pdftoppm` 按 **144 DPI** 渲染全部页面，逐包生成联系表并检查首尾页与边界页。

视觉复核发现保险理赔工作簿「支付分配/追偿分配/支付退回/追偿退回/人工决定」表的「决定指纹」列直接输出完整 canonical JSON，挤成狭长多页列（属阶段二渲染时漏检的存量显示缺陷，非本轮引入）。已按既定「指纹截断」模式修复：DOCX 与 XLSX 均改为 `printableFingerprint` 保留 12 字符稳定前缀并注明「完整值见 JSON 交付物」，XLSX 由 34 页降至 **31 页**（九包合计由 316 页降为 **313 页**），新增包内断言并通过单包真实巡游 **100/100** 复验。修复后该包工作簿无狭长列、无裁切、无数字粘连。

其余八包联系表未见裁切、重叠、缺字、不可读表格或异常空白页；法证会计短指纹（域分隔 SHA-256 `boundedFingerprint`）版式正常，审计沿用历史表、关务更正回执/RVC 取代表、律师损失情景文档与阅读版/汇编均正常。专用视觉代理不可用，按备用流程直接 Read 联系表与关键页，**不声称全部页面逐页代理通过**。

- 渲染清单：`artifacts/visual/professional-evolution-third-round-2026-11-30/VISUAL_MANIFEST.json`
- 保险指纹列修复后渲染清单：`artifacts/visual/insurance-fp-fix-2026-11-30/VISUAL_MANIFEST.json`

## 最终基础应用候选

本轮 electron-builder 候选于 2026-12-10 重新打包并复核（主应用保持 1.4.0，包含律师 1.13.0 对话出稿入口、单成果渲染与 `pleading.fill` 来源 envelope 配套修复），以下哈希为本次产物重新计算，不沿用此前候选值。

- DMG：`release/MyAgent-1.4.0-arm64.dmg`
  - SHA-256：`a3d29cd1306ac791433ac8b8be2c5a579fd25ae56289153504547fd56b487025`
- macOS ZIP：`release/MyAgent-1.4.0-arm64-mac.zip`
  - SHA-256：`26be5c31268a1278e532fa29bbe7d53618aa068c21e71ab1c892fa03bbbc4626`

`hdiutil verify` 和 ZIP 完整性检查通过，`latest-mac.yml` 的 sha512 与两份产物逐一核对一致，`MyAgent-1.4.0-arm64.sha256` 已按本次产物重算。`app.asar` 共扫描 **21,335 个条目**，按职业包源码目录、独立发布目录、法律专用资源、巡游成果目录和实际私钥文件规则检查，命中项为 **0**；公开开发 keyring（含 `myagent-community-offline-2026`）随 asar 发布，不包含私钥。asar 主进程包含 `pleading.fill` 宿主防护，渲染入口包含当前案件出稿代码与“不会根据自由叙述伪造文书”边界。签名为 ad-hoc；本轮未启动候选，发布冒烟和离线界面导入均未运行。

此前 2026-12-07 的一次性超长联合巡游在税务入口因宿主退出中断，未形成最终报告，**不计为联合通过**。当时同一代码改用独立数据目录/门户的分组联合验收，以下历史报告均为 `ok:true`、0 个失败具名检查，**不作为本轮界面验收**：

- 审计 + 招投标 + 合规 + 造价：`artifacts/tours/professional-integrity-2026-12-07/group-audit-bid-compliance-construction/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`，**287/287**。
- 关务 + 财务 + 税务：`artifacts/tours/professional-integrity-2026-12-07/group-customs-finance-tax/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`，**252/252**。
- 法务会计 + 薪酬：`artifacts/tours/professional-integrity-2026-12-07/group-forensic-payroll/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`，**146/146**。
- 理赔 + 知识产权：`artifacts/tours/professional-integrity-2026-12-07/group-insurance-ip-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`，**169/169**，含理赔到期不影响 IP 新任务。
- 律师 1.12.1 单独完整巡游：`artifacts/tours/lawyer-1.12.1-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`，**83/83**。

各组会重复执行安装、更新、欠费和撤销等通用检查，因此不把上述数字相加冒充去重后的业务用例数。此前 2026-12-07 候选曾完成 **48/48 发布冒烟**及双宿主离线导入，均属于历史记录；本轮 1.13.0 未运行这些界面验收。

## 十二包最终不可变发布物与 SHA-256

总目录：`release-packs/catalog.json`（2026-12-10 更新），十二包 latest 均为当前目标版本（第三轮九包：compliance/ip/customs/forensic/construction/audit **1.4.0**、hr-payroll/insurance **1.5.0**；bid 1.4.0、tax 1.4.0；2026-12-01 财务三阶段演进 finance-cn 升级为 **1.7.0**，2026-12-05 月结与识别边界演进升级为 **1.8.0**，2026-12-06 CPA 财管独立工作台升级为 **1.9.0**，2026-12-07 杠杆白名单反求升级为 **1.10.0**，2026-12-08 真实比较期三表与同比分析升级为 **1.11.0** 并随即以比较期一致性/来源修订补丁升级为 **1.11.1**，2026-12-10 会计分录差错检查升级为 **1.12.0**，关务多缴税费不可变处置 customs-trade-cn 升级为 **1.5.0**；律师合同逐项处置、发布回执加固及当前案件直接出稿 lawyer-cn 升级为 **1.13.0**、审计来源修订、聚合规则语义绑定及复合调整/聚合评价 audit-assurance-cn 升级为 **1.7.0**，均已重签入库）。旧版本目录未删除；2026-11-28 首次本地签名误用 `myagent-pack-2026` 作为 keyId，归档在真实离线导入时被拒绝，随后以仓库外私钥对应的 `myagent-community-offline-2026` 重签修正；第三轮九包、财务、律师与本轮审计经批量编排 check+sign 合并刷新总 catalog，逐项解包核对 keyId/Ed25519/版本/文件 SHA-256 一致。最终文件 SHA-256 与 per-release catalog、总 catalog 一致。

- `release-packs/lawyer-cn/1.13.0.myagentpack`
  - `2dcafe29f4d1fb753bedb3cd3d16c02959a4911a607543f228dc9962fc02a838`
- `release-packs/finance-cn/1.12.0.myagentpack`
  - `1574ac1a6966528dc05041d184f8853df6264bdec2fc074e00bc4ede9199e679`
- `release-packs/ip-cn/1.4.0.myagentpack`
  - `5d97263f830c0ec69613b08d6e3348e650585c9d00ceb98a241fd2de45c787a2`
- `release-packs/tax-cn/1.4.0.myagentpack`
  - `55b496ae1041104b83fa6c53d54e8475204e3f54595609610fd8ddd9c2c8f0fb`
- `release-packs/bid-cn/1.4.0.myagentpack`
  - `c433a51fffe6fa359d86f846680d99f1b59feca3253411effca8a6a2c200730e`
- `release-packs/construction-cost-cn/1.4.0.myagentpack`
  - `0b96e7b210ae50691d48998f0c78f364a7edad343dfdc4d73bf0f09809afca4d`
- `release-packs/hr-payroll-cn/1.5.0.myagentpack`
  - `babe5ccfa845ce6565c3bf060e1b57456cf304e6f9e6c861ba90c321ae4dce36`
- `release-packs/insurance-claims-cn/1.5.0.myagentpack`
  - `378ab33cf8c724ea27d4dea431a376614f129599c4c2dbccaf59ad3e9e5b5812`
- `release-packs/compliance-cn/1.4.0.myagentpack`
  - `033a27afa9539f337d4f116d4a7f2767434979467bcd3bf024ee0152f9eb8165`
- `release-packs/audit-assurance-cn/1.7.0.myagentpack`
  - `37425c58ab592936e2814e2e445e034e7bc25cf58b2c48584bd0316804f397fc`
- `release-packs/forensic-accounting-cn/1.4.0.myagentpack`
  - `314a55ac9af52ce67dbfb5bc5f730fd399935296593a5b4e1d66743f6c0b5928`
- `release-packs/customs-trade-cn/1.5.0.myagentpack`
  - `c4c8ae1c8562df7337fac1fa944b6e81527116e79ae660fdc15c90bf6a761d24`

以上签名使用仓库外私钥和 `myagent-community-offline-2026`，属于**本地开发签名**，不是正式生产签名或正式门户发布。真实离线导入在开发宿主与打包候选应用上均通过。

## 报告与真实成果

- 律师 1.13.0 纯后台出稿与发布证据：`electron/pack-service/realProfessionalPacks.e2e.test.ts` 中结构化 matter 与当前 checkpoint 两条用例；签名归档 `release-packs/lawyer-cn/1.13.0.myagentpack`，真实 DOCX/ZIP 字节与下载投影已验证，不运行界面巡游
- 审计 1.7.0 纯后台真实宿主产物：`artifacts/tours/audit-1.7.0-host/`；视觉清单 `artifacts/visual/audit-1.7.0/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`（DOCX 12 页、XLSX 38 页直接联系表与关键页复核；PDF 测试替身不作视觉通过）
- 审计 1.6.0 真实签名巡游：`artifacts/tours/audit-1.6.0-single-2026-12-07-v6/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（99 项 0 失败）；视觉清单 `artifacts/visual/audit-1.6.0/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`（final DOCX/PDF/XLSX 共 46 页，直接联系表与关键页复核）
- 审计 1.5.0 真实签名巡游：`artifacts/tours/audit-1.5.0-single-v4/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（87 项 0 失败）；视觉验收 `artifacts/visual/audit-1.5.0/VISUAL_ACCEPTANCE.json` 与渲染清单 `VISUAL_RENDER_MANIFEST.json`（DOCX/PDF 全部 23 页及工作簿/UI 关键页直接复核）
- 律师 1.12.1 真实签名巡游：`artifacts/tours/lawyer-1.12.1-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（83 项 0 失败）；本轮未修改文档布局或渲染器，不沿用旧版视觉页数冒充本轮新增视觉验收
- 律师 1.12.0 真实签名巡游：`artifacts/tours/lawyer-1.12.0-single-v3/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（83 项 0 失败）；视觉验收 `artifacts/visual/lawyer-1.12.0/VISUAL_ACCEPTANCE.json` 与渲染清单 `VISUAL_RENDER_MANIFEST.json`（合同草稿/final 共 26 页直接逐页复核）
- 财务 1.11.1 比较期两代巡游：`artifacts/tours/finance-1.11.1-single-2026-12-08-v17/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（166 项 0 失败）；104 页视觉清单 `artifacts/visual/finance-1.11.1-final/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`
- 关务 1.5.0 多缴处置巡游：`artifacts/tours/customs-1.5.0-single-2026-12-08-v5/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（73 项 0 失败）；73 页视觉清单 `artifacts/visual/customs-1.5.0/VISUAL_MANIFEST.json` 与 `VISUAL_ACCEPTANCE.json`
- 财务 1.9.0 全量+工作台巡游：`artifacts/tours/finance-1.9.0-single-2026-12-06/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（136 项 0 失败）；独立 taxonomy/未验真巡游 `artifacts/tours/finance-1.9.0-taxonomy-2026-12-06/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（29 项 0 失败）；视觉清单 `artifacts/visual/finance-1.9.0/VISUAL_MANIFEST.json`（工作台 PDF 2 页、DOCX 2 页、XLSX 6 页，公式/反求/情景/敏感性及真实文件状态复核）
- 财务 1.8.0 全量真实巡游：`artifacts/tours/finance-1.8.0-single-2026-12-05/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（131 项 0 失败）；独立 taxonomy/未验真月结巡游 `artifacts/tours/finance-1.8.0-taxonomy-2026-12-05/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（29 项 0 失败）；视觉清单 `artifacts/visual/finance-1.8.0/VISUAL_MANIFEST.json`（生成 PDF 6 页、DOCX 5 页、XLSX 37 页，逐单元格三表/间接法/附注与识别排除区复核）
- 财务 1.7.0 单包真实巡游：`artifacts/tours/finance-1.7.0-single-2026-12-01/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（130 项 0 失败）；视觉渲染清单 `artifacts/visual/finance-1.7.0/`（含三来源草稿交付、来源新增替换复核、脱敏期末结账、敏感结账底稿、固定资产敏感底稿，LibreOffice `SAL_USE_VCLPLUGIN=mac`+pdfinfo+144 DPI PNG 复核无裁切/重叠/数字粘连/异常空白页）
- 第三轮九包联合巡游：`artifacts/tours/professional-evolution-third-round-2026-11-30/joint-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（864 项 0 失败）
- 第三轮九包视觉渲染：`artifacts/visual/professional-evolution-third-round-2026-11-30/VISUAL_MANIFEST.json`（9 ZIP、26 文档、316 页）；保险指纹列修复后 `artifacts/visual/insurance-fp-fix-2026-11-30/VISUAL_MANIFEST.json`
- 第三轮保险指纹修复后单包巡游：`artifacts/tours/professional-evolution-third-round-2026-11-30/insurance-fp-fix/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`（100 项 0 失败）
- 真实离线导入：开发宿主 `release/offline-import-tour/OFFLINE_IMPORT_TOUR_DEVELOPMENT.json` 与打包候选十二包 `release/offline-import-tour/OFFLINE_IMPORT_TOUR.json`（各 96 项、0 失败，2026-12-09；此后不再执行任何隐藏或可见界面导入）
- 基础发布冒烟：审计 1.7.0 本轮**未运行**；历史报告 `release/release-smoke.json` 仅保留作旧候选记录，不作为本轮通过证据
- 第二轮三包单包真实巡游：`artifacts/tours/lineage-recovery-evolution-2026-11-29/`（`bid` 80 项、`tax-2` 64 项、`finance-12` 126 项，均 0 失败）
- 第二轮视觉渲染清单：`artifacts/visual/lineage-recovery-evolution-2026-11-29/VISUAL_MANIFEST.json`（3 ZIP、10 文档、70 页）
- 本轮十二包联合巡游：`artifacts/tours/preflight-domain-evolution-2026-11-28/joint-final/PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json`
- 本轮三包单包真实巡游与可读成果：`artifacts/tours/preflight-domain-evolution-2026-11-28/` 下 `compliance-final`、`ip-check-final-2`、`bid-5` 等目录；其余九包沿用此前单包验收
- 本轮视觉渲染清单：`artifacts/visual/preflight-domain-evolution-2026-11-29/VISUAL_MANIFEST.json` 与 `artifacts/visual/preflight-domain-evolution-2026-11-29-compliance-final/VISUAL_MANIFEST.json`

## 工具链与依赖安全审计的未决项

官方 npm 源的生产依赖审计为 0，但完整开发/构建审计仍报告 **18 项：5 moderate、10 high、3 critical**，涉及 Electron、electron-builder、Vitest/esbuild 及其传递依赖。本轮没有使用 `npm audit fix --force` 强行升级 Electron、electron-builder、Vitest/Vite，也未宣称这些告警已经解决。

Electron 虽在 npm 中声明为开发依赖，但会进入桌面候选运行时，因此“生产依赖审计为 0”不能解释为 Electron 运行时无已知漏洞。当前锁定版本和后续升级矩阵见 `docs/TOOLCHAIN_UPGRADE_PLAN.md`，大版本升级另行实施，不与本批功能修改混合。

## 边界与未接入项

- 当前十二包使用本地开发签名，不是正式生产发布签名。私钥保留在仓库外，不进入应用或职业包。
- 本地签名测试门户不是正式商业门户，未接入真实订单、支付、退款、续期或 CDN；不能据此宣称真实收款或正式门户上线。
- 测试规则、synthetic/testOnly 数据和明确标识的测试草稿不冒充当前法律、税率、社保、市场价、审计/司法准则、海关、监管或保险结论，也不能经人工确认洗成生产 final。
- 不自动报税、缴税、退税或写回账簿；税务多缴处置仅为证据化记录（`taxRefund=false`），不自动申请退税或宣称税务机关接受；不自动废标、推荐中标、上传、CA 签名或递交；不发工资或伪造银行已付款结果；不自动作承保、拒赔、欺诈或责任结论；不输出“已合规”“监管认证”、审计意见或司法鉴定结论。
- 官方来源失败时保留上一有效版本，不伪造“已核验/当前有效”；权限扩大和新增官方域名必须显式确认。
- 未做 Apple Developer ID 签名、公证或应用 autoUpdater。
- 付费媒体或外部任务结果未知时不盲目重试；下载和解压文件按不可信数据处理。
- 用户数据、历史任务和既有成果未删除；本轮未提交代码。
